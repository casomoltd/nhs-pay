/**
 * Partial retirement: who may take it, how one share falls across what they
 * hold, and what it pays. SI 2015/95 reg 31 (SA-137), as SI 2023/952 reg 32
 * (SA-139) substituted it, makes one election of SI 1995/300 reg E5A
 * (SA-134), SI 2008/653 reg 2.D.5 (SA-135) and SI 2015/94 regs 84 to 86
 * (SA-136).
 */
import {LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE} from '../commutation.js';
import type {DatedAmount} from '../commutation.js';
import {dayBefore} from '../dates.js';
import {BenefitNotModelled, NOT_MODELLED} from '../errors.js';
import {isoDate, isoToDate} from '../iso-date.js';
import type {IsoDate} from '../iso-date.js';
import {MOST_PAY_KEPT} from '../pay-cuts.js';
import type {PayCut} from '../pay-cuts.js';
import {drawsOnProtectedAge} from '../pension/ages.js';
import type {ProjectionMoney} from '../pension/money.js';
import {ON_THE_LIMIT, PER_CENT} from '../values.js';
import type {Built} from './built.js';
import {careerPartAward, careerPartPension} from './career-average.js';
import {paidFrom} from './draw.js';
import {
  cutOn, isBuilding, lastSpell, refuseSecondDraw,
} from './events.js';
import type {SectionWithdrawal, Standing} from './events.js';
import {potsOn} from './pots.js';
import {windowIs2015} from './remedy.js';
import {SECTIONS} from './types.js';
import type {
  Award, Drawn, PartialTaking, RemedyBasis, SectionId,
} from './types.js';
import {finalSalaryValued, leftIn, legacyAward} from './valuation.js';

/** What a partial retirement is priced on besides the member. */
interface PartialTerms {
  readonly on: IsoDate;
  readonly taking: PartialTaking;
  readonly basis: RemedyBasis;
  /** The Lump Sum Allowance earlier draws left. */
  readonly allowance: DatedAmount;
  readonly drawnOn: Standing['drawnOn'];
}

/** A section the share can fall on. */
interface Source {
  readonly section: SectionId;
  /** The yearly pensions all of what is left in it would pay. */
  readonly held: readonly ProjectionMoney[];
  /** Its awards for a share of what is left in it. */
  readonly awardsFor: (share: number) => readonly Award[];
}

/** A source, and the share of it taken. */
interface Taken extends Source {
  readonly share: number;
}

/** The first day these rules were in force, when SI 2023/952, which comes
 *  "into force on 1st October 2023" (reg 1(2), SA-139), put reg E5A into the
 *  1995 Regulations and one election across the sections into SI 2015/95 reg
 *  31. The rules before it are not held here. */
const IN_FORCE_FROM = isoDate('2023-10-01');
/** "The option under this regulation may only be exercised on no more than
 *  two occasions": SI 1995/300 reg E5A(10); SI 2008/653 reg 2.D.5(7); SI
 *  2015/94 reg 84(7). */
const MOST_TIMES = 2;
/** SI 2015/95 reg 31(3)(a): "not ... less than the amount of pension
 *  payable by reference to 20% of the aggregate". */
const LEAST_SHARE = 0.2;
/** SI 2015/95 reg 31(3)(b), as SI 2024/281 reg 33 (SA-141) amended it:
 *  "not less than 0.05% of the member's lump sum and death benefit
 *  allowance". */
const LEAST_PENSION_PCT = 0.05;
const LEAST_PENSION = LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE
  * LEAST_PENSION_PCT / PER_CENT;

/** Refuse a partial retirement the member or the cut in hours rules out,
 *  whatever it would pay. */
export function refuseRetiringPartially(
  on: IsoDate, {share, hoursKept}: PartialTaking, standing: Standing,
): void {
  const refuse = (why: string): never => {
    throw new RangeError(`retirePartially: ${why}`);
  };
  if (isoToDate(on) < isoToDate(IN_FORCE_FROM)) {
    refuse(`on ${on}, before its rules were in force on ${IN_FORCE_FROM}`);
  }
  // "A member who is in pensionable employment" (reg E5A(1)) and stays in it
  // (reg 84(1)(b)), up to and after the day before the pay falls.
  if (!isBuilding(standing)) refuse('the member is not building a pension');
  if (isoToDate(lastSpell(standing.service).span.from) >= isoToDate(on)) {
    refuse(`on ${on}, the day they began building, not after it`);
  }
  refuseSecondDraw('retirePartially', on, standing);
  if (standing.cuts.length >= MOST_TIMES) {
    refuse(`more than ${MOST_TIMES} times`);
  }
  if (!(share >= LEAST_SHARE && share <= 1)) {
    refuse(`a share of ${share}, not from ${LEAST_SHARE} to 1`);
  }
  if (!(hoursKept > 0 && hoursKept < 1)) {
    refuse(`${hoursKept} of the hours kept, not between 0 and 1`);
  }
  refuseTooManyHours(cutOn(standing, on, hoursKept), refuse);
}

/**
 * Refuse hours over 90% of the average in the 12 months before. The law's
 * test is on pay received, and at one rate of pay the two are the same
 * share. A pay rise in those months makes the law's harder. Ignoring one is
 * our simplification, since pay before is a yearly figure and partly our
 * estimate, and the docs tell a member near 90% to check with their
 * employer.
 */
function refuseTooManyHours(
  {before, after}: PayCut, refuse: (why: string) => never,
): void {
  const most = MOST_PAY_KEPT * before;
  if (after > most * (1 + ON_THE_LIMIT)) {
    refuse(`${after} of their hours before any cut, over the ${most} that is `
      + '90% of the average in the 12 months before');
  }
}

/**
 * What a partial retirement pays, and the share it took of each section.
 *
 * The share is of every yearly pension it can fall on, added up before any
 * early or late factor: "The reduction is applied after the application of
 * the percentage the member has elected to take" (NHSBSA, partial retirement
 * employer factsheet V17, SA-158), which is how its member factsheet V8
 * (SA-147) and the Scottish agency's page (SA-153) both work theirs. It
 * takes the linked legacy section first, and none of the 2015 Section "until
 * the member has become entitled to and claimed all the benefits in" the
 * other (SI 2015/95 reg 31(2)). A legacy section with no link to 2015
 * Section service is decoupled (NHSBSA's final salary linking guide V3,
 * Examples 9 and 10, SA-146), and "any decoupled benefits are excluded from
 * partial retirement" (its supplementary form V5, SA-150), so nothing here
 * counts it and `draw` takes it.
 *
 * How it splits is worked in cash, as the scheme works it, and the same
 * shares are read in today's money: our reading.
 */
export function pricePartial(
  b: Built, {on, taking, basis, allowance, drawnOn}: PartialTerms,
): {
  readonly paid: Omit<Drawn, 'benefits'>;
  readonly taken: readonly SectionWithdrawal[];
} {
  refuseTwoPots(b, basis);
  const day = isoToDate(on);
  const taken = shareOut(sourcesOf(b, basis, day, drawnOn), taking.share);
  refuseLeaving1995(b, on, taken);
  const awards = taken.flatMap((t) => t.awardsFor(t.share));
  return {
    paid: {
      // A linked section's service ran on past 1 April 2008, so reg E7(1)
      // lets all of it be swapped for cash.
      ...paidFrom(
        b, {awards, fixed: []}, {on: day, cash: taking.cash, allowance}),
      section2015: null,
      remedyWindow: null,
    },
    taken: taken.map(({section, share}) =>
      ({section, share, countedTo: dayBefore(day)})),
  };
}

/**
 * One share of some yearly pensions, as the share it takes of each: the
 * first until it is used up, then the next. NHSBSA's form says it so: "You
 * must exhaust benefits from each Section before taking a percentage from
 * the next" (partial retirement supplementary form V5, SA-150). `yearly` is
 * in the order they are taken, legacy first.
 */
export function shareOfEach(
  yearly: readonly number[], share: number,
): number[] {
  let wanted = share * yearly.reduce((sum, pension) => sum + pension, 0);
  return yearly.map((pension) => {
    const reached = share === 1 ? 1 : wanted / pension;
    wanted -= pension;
    if (pension === 0 || reached < ON_THE_LIMIT) return 0;
    return reached > 1 - ON_THE_LIMIT ? 1 : reached;
  });
}

/**
 * Refuse a member with two 2015 Section pots, our limit, since two sources
 * differ. The regulations take the share of both: "if M is also a deferred
 * member, the deferred member's account must be adjusted by reducing" it too
 * (SI 2015/94 Sch 9 para 21(1)(c), SA-136). NHSBSA's form leaves "any
 * decoupled benefits" out (SA-150).
 *
 * A remedy window on the 2015 rules is one pot with the service after it,
 * unless a gap of more than five years follows: no service is linked to its
 * section then (`service.ts`, `linkedTo`).
 */
function refuseTwoPots(b: Built, basis: RemedyBasis): void {
  const windowApart = windowIs2015(basis)
    && b.legacy.some(({window, linkedTo}) =>
      window.length > 0 && linkedTo.length === 0);
  if (b.pots2015.length > 1 || windowApart) {
    throw new BenefitNotModelled(
      NOT_MODELLED.two2015Pots,
      'a partial retirement for a member with two 2015 Section pots, since '
        + 'the regulations and NHSBSA\'s form differ on which one it takes',
    );
  }
}

/** The sections a share can fall on, in the order it does: the linked
 *  legacy section's final salary, then the 2015 Section, where a remedy
 *  window on its rules gives up the same share as the member's own pot. */
function sourcesOf(
  b: Built, basis: RemedyBasis, on: Date, drawnOn: Standing['drawnOn'],
): Source[] {
  if (drawnOn.has(SECTIONS.s2015)) {
    throw new RangeError('retirePartially: the 2015 Section is drawn');
  }
  const linked = b.legacy.filter(({section, linkedTo}) =>
    linkedTo.length > 0 && !drawnOn.has(section));
  const pots = potsOn(b, basis, null);
  return [
    ...linked.map((account) => {
      const awardFor = (share: number) =>
        legacyAward(b, finalSalaryValued(account, basis), on, {
          share: leftIn(b, account.section) * share, partialRetirement: true,
        });
      return {
        section: account.section,
        held: [awardFor(1).pension.beforeFactor],
        awardsFor: (share: number) => [awardFor(share)],
      };
    }),
    {
      section: SECTIONS.s2015,
      held: pots.map((pot) => careerPartPension(b, pot, {on, share: 1})),
      awardsFor: (share) =>
        pots.map((pot) => careerPartAward(b, pot, {on, share})),
    },
  ];
}

/** One share of everything, as the share of each source it reaches. Refuses
 *  a member who holds too little for one. */
function shareOut(
  sources: readonly Source[], share: number,
): readonly Taken[] {
  const heldIn = (ruler: 'nominal' | 'real') => sources.map(({held}) =>
    held.reduce((sum, pension) => sum + pension[ruler], 0));
  const today = heldIn('real').reduce((sum, pension) => sum + pension, 0);
  if (today < LEAST_PENSION) {
    throw new RangeError(`retirePartially: ${today} a year held in all, `
      + `under the least of ${LEAST_PENSION}`);
  }
  const shares = shareOfEach(heldIn('nominal'), share);
  return sources
    .map((source, i) => ({...source, share: shares[i]}))
    .filter((taken) => taken.share > 0);
}

/** Refuse leaving any of the 1995 Section behind on a protected pension
 *  age: "the specified percentage must be 100%" (SI 1995/300 reg
 *  E5A(8)). */
function refuseLeaving1995(
  b: Built, on: IsoDate, taken: readonly Taken[],
): void {
  const leaves1995 = taken.some(({section, share}) =>
    section === SECTIONS.s1995 && share < 1);
  if (leaves1995 && drawsOnProtectedAge(b.history, on)) {
    throw new RangeError('retirePartially: part of the 1995 Section, on a '
      + 'protected pension age that takes all of it');
  }
}
