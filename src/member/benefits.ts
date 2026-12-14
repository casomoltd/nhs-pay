/**
 * A member's benefits across every section they hold: built once from
 * what the member told us, then given what happens next, one event at a
 * time. Each event gives new benefits and leaves the old ones as they
 * were, so a caller compares options by taking one object several ways.
 *
 * Everything ABOUT the member goes in once, when they are built; each
 * method takes only the question. So a caller never assembles the member
 * again per option, and no section, pay path or ledger is a thing it has
 * to build.
 *
 * Rules come in two tiers. Each section's own (denominator, pay
 * measure, pension age, lump sum, factors) belong to that section;
 * the ones a caller reads are each legacy section's, through
 * `MemberBenefits.legacy`. The rules over the whole set sit in the parts
 * beside this one: the vocabulary in `types.ts`, the accounts a record
 * makes in `service.ts`, the remedy in `remedy.ts`, two years' qualifying
 * service in `qualifying.ts`, what may happen next in `events.ts`, the
 * member's derived state in `built.ts`, their career average pots in
 * `pots.ts` and what one is worth in `career-average.ts`, final salary and
 * today's holdings in `valuation.ts`, what a draw pays in `draw.ts`, how a
 * partial retirement's share falls in `partial.ts`, and a tax year's pension
 * input per arrangement in `input-period.ts`.
 *
 * This module holds them together, with what needs more than one of them:
 * the order each method's checks run in, the Lump Sum Allowance left over,
 * and the records refused because the library can't value them yet.
 * `index.ts` is the door a caller comes through.
 */
import {standardLumpSumAllowance} from '../commutation.js';
import type {DatedAmount} from '../commutation.js';
import {npaDate} from '../dates.js';
import {BenefitNotModelled, NOT_MODELLED} from '../errors.js';
import {isoToDate} from '../iso-date.js';
import type {IsoDate} from '../iso-date.js';
import {
  firstJoinedOf, mayDrawOn, memberMinimumPensionAge, normalPensionAge,
} from '../pension/ages.js';
import {
  createPrices, createPublishedPrices, TODAYS_MONEY_CPI,
} from '../pension/prices.js';
import type {Prices} from '../pension/prices.js';
import {schemeYearEndDate} from '../pension/scheme-year.js';
import {answersFrom} from '../pension/seed.js';
import {builtAs} from './built.js';
import type {Built, Subject} from './built.js';
import {ledgersOf, section2015} from './career-average.js';
import {priceDraw} from './draw.js';
import {
  cutOn, EVENT_KINDS, lastSpell, refuseDrawing, refuseLeaving,
  refuseOptingOut, refuseOutOfOrder, refuseRejoining, refuseUnderAge,
  standingOf,
} from './events.js';
import type {MemberEvent, Standing} from './events.js';
import {inputPeriods, roughFrom} from './input-period.js';
import {pricePartial, refuseRetiringPartially} from './partial.js';
import {ownPots, windowOn} from './pots.js';
import type {Pot} from './pots.js';
import {
  refuseHeldUnderTwoYears, refusePartialUnderTwoYears, refuseUnderTwoYears,
} from './qualifying.js';
import {
  basisFor, basisToday, electionsFor, refuseDrawInRemedyPeriod, REMEDY,
  windowIs2015,
} from './remedy.js';
import {
  accountsOf, finalPayFollows, hasRemedy, lastLegacySpan, periodsOf,
} from './service.js';
import type {Accounts} from './service.js';
import {PAST_YEARS, REMEDY_BASES, SECTIONS} from './types.js';
import type {
  Assumptions, Drawn, LegacyRules, LegacySectionId, McCloudBasis, Member,
  MemberBenefits, PartialTaking, PastYears, RemedyBasis, Section2015Walk,
  SectionId, Taking,
} from './types.js';
import {holdings, refuseUnorderedGaps, RULES} from './valuation.js';

/** Benefits with what they remember, which no caller sees. */
interface Remembered extends MemberBenefits {
  readonly [STATE]: State;
}

/** What a member's benefits remember. */
interface State {
  readonly subject: Subject;
  /** What has happened since the record, in order. */
  readonly events: readonly MemberEvent[];
  readonly chosen: McCloudBasis | null;
  readonly standing: Standing;
  readonly built: Built;
}

/** The price series each reading of the past is priced on. Total over
 *  `PastYears`, so a new reading fails the build until it has one. */
const CASH_SERIES: Record<PastYears, (cpi: number, asOf: Date) => Prices> = {
  [PAST_YEARS.assumed]: createPrices,
  [PAST_YEARS.published]: createPublishedPrices,
};

/** The key the state sits under. It is not exported from the package, so
 *  only benefits the library made carry one. */
const STATE: unique symbol = Symbol('member benefits');

/**
 * Build a member's benefits. Throws `PayPathUnavailable` where there
 * is no current pay to build pay from, `BenefitNotModelled` for service
 * the library does not model, and RangeError for a declaration that
 * cannot be true.
 *
 * `today` is required because it decides which answer comes back: it
 * is the date the figures are as at, so a figure reproduces as at it.
 */
export function memberBenefits(
  member: Member,
  assumptions: Assumptions,
  today: Date,
): MemberBenefits {
  // The service is checked first, so a record that can't be true is refused
  // before any pay is asked for.
  const standing = standingOf(member, []);
  checkedAccounts(member, standing);
  const born = isoToDate(member.dateOfBirth);
  const pricesAt = (cpi: number): Prices =>
    CASH_SERIES[assumptions.pastYears](cpi, today);
  // The Normal Pension Age is read before pay too, so a date of birth it
  // refuses is refused first.
  const npaOn = npaDate(born, normalPensionAge(born));
  return benefitsOf({
    member,
    history: {
      born: member.dateOfBirth, firstJoined: firstJoinedOf(member),
    },
    today,
    born,
    npaOn,
    prices: pricesAt(assumptions.assumedCpi),
    pricesAt,
    todaysPrices: createPrices(TODAYS_MONEY_CPI, today),
    orders: createPublishedPrices(assumptions.assumedCpi, today),
  }, [], null);
}

/** What a member's benefits remember. Throws TypeError for an object the
 *  library did not make, or a copy that lost it: the figures it would be
 *  asked for rest on a member and events it cannot name. */
export function stateOf(benefits: MemberBenefits): State {
  if (!(STATE in benefits)) {
    throw new TypeError(
      'benefits: not made by memberBenefits or one of its methods');
  }
  return (benefits as Remembered)[STATE];
}

/** The benefits after some events, on the McCloud choice made. */
function benefitsOf(
  subject: Subject, events: readonly MemberEvent[],
  chosen: McCloudBasis | null,
): MemberBenefits {
  const standing = standingOf(subject.member, events);
  const accounts = checkedAccounts(subject.member, standing);
  const built = builtAs(subject, accounts, standing);
  const state: State = {subject, events, chosen, standing, built};
  const inputs = inputPeriods(built);
  const own = once(() =>
    undrawnWalk(state, ownPots(built, null).at(-1) ?? null));
  const window = once(() =>
    undrawnWalk(state, windowOn(built, basisOf(state), null)));
  const benefits: Remembered = {
    [STATE]: state,
    ...held(state),
    get section2015() { return own(); },
    get remedyWindow() { return window(); },
    minimumPensionAgeOn: (drawing) =>
      memberMinimumPensionAge(subject.history, drawing),
    mayDrawOn: (drawing) => mayDrawOn(subject.history, drawing),
    now: () => heldToday(state),
    pensionInputPeriod: (taxYearEnd, assumedCpi) =>
      inputs(taxYearEnd, inputBasis(state), assumedCpi),
    chooseMcCloud: (basis) => choose(state, basis),
    leave(on) {
      refuseOutOfOrder('leave', on, standing, chosen);
      refuseLeaving(standing);
      return followedBy(state, {kind: EVENT_KINDS.leave, on});
    },
    optOut(on) {
      refuseOutOfOrder('optOut', on, standing, chosen);
      refuseOptingOut(standing);
      return followedBy(state, {kind: EVENT_KINDS.optOut, on});
    },
    rejoin(on) {
      refuseOutOfOrder('rejoin', on, standing, chosen);
      refuseRejoining(subject.member, on, standing);
      return followedBy(state, {kind: EVENT_KINDS.rejoin, on});
    },
    draw: (on, taking) => draw(state, on, taking),
    retirePartially: (on, taking) => retirePartially(state, on, taking),
  };
  return Object.freeze(benefits);
}

/** The rules a member's remedy window counts on for what they hold: the
 *  legacy ones until they choose. */
function basisOf({chosen}: State): McCloudBasis {
  return chosen ?? REMEDY_BASES.legacy;
}

/** What a member's benefits say of themselves, with nothing to work out. */
function held(state: State): Pick<
  MemberBenefits,
  | 'sections' | 'periods' | 'remedy' | 'elections' | 'legacy' | 'payPath'
  | 'prices' | 'allowanceLeft' | 'inputRoughFrom' | 'statementAnswersFrom'
> {
  const {chosen, standing, built} = state;
  const statedPot = ownPots(built, null).at(0);
  return {
    sections: sectionsOf(state).filter((s) => !standing.drawnOn.has(s)),
    periods: periodsOf(built),
    remedy: built.remedy,
    elections: electionsFor(built.remedy, chosen),
    legacy: built.legacy.map((account) => rulesOf(account.section)),
    payPath: built.run.payPath,
    prices: built.prices,
    allowanceLeft: allowanceLeft(built, standing),
    inputRoughFrom: roughFrom(built, [
      ...standing.drawnOn.values(),
      ...standing.withdrawals.map(({countedTo}) => countedTo),
    ]),
    statementAnswersFrom: statedPot === undefined
      ? null
      : answersFrom(statedPot.seed),
  };
}

/** The benefits after one more event. */
function followedBy(
  {subject, events, chosen}: State, event: MemberEvent,
): MemberBenefits {
  return benefitsOf(subject, [...events, event], chosen);
}

/** The benefits with the remedy window's basis chosen. That one choice, made
 *  once, covers every draw is our assumption. */
function choose(
  {subject, events, chosen, built}: State, basis: McCloudBasis,
): MemberBenefits {
  if (!built.remedy) {
    throw new RangeError('chooseMcCloud: a McCloud choice for a member with '
      + 'no remedy window');
  }
  if (chosen !== null) {
    throw new RangeError(`chooseMcCloud: already chosen, ${chosen}`);
  }
  return benefitsOf(subject, events, basis);
}

/** One draw, and what is held after it. */
function draw(state: State, on: IsoDate, taking: Taking): Drawn {
  const {subject, standing, built, chosen} = state;
  refuseDrawInRemedyPeriod('draw', on, built.remedy);
  const basis = basisFor('draw', built.remedy, chosen);
  refuseOutOfOrder('draw', on, standing, chosen);
  refuseDrawing(
    subject.member, on, taking, {held: sectionsOf(state), standing});
  refuseUnderAge('draw', on, subject.history);
  const day = isoToDate(on);
  refuseUnderTwoYears(
    'draw', built, {sections: taking.sections, basis, day});
  const paid = priceDraw(built, {
    on: day, taking, basis,
    allowance: allowanceLeft(subject, standing),
  });
  return {
    ...paid,
    benefits: followedBy(state, {
      kind: EVENT_KINDS.draw, on, sections: taking.sections,
      lumpSum: paid.cash.real,
    }),
  };
}

/** One partial retirement, and what is held after it. It is priced on the
 *  pay path with its own cut in it, so that where current pay is as at a day
 *  after the cut, pay before it is worked back up. */
function retirePartially(
  state: State, on: IsoDate, taking: PartialTaking,
): Drawn {
  const {subject, standing, built, chosen} = state;
  refuseDrawInRemedyPeriod('retirePartially', on, built.remedy);
  const basis = basisFor('retirePartially', built.remedy, chosen);
  refuseOutOfOrder('retirePartially', on, standing, chosen);
  refuseRetiringPartially(on, taking, standing);
  refuseUnderAge('retirePartially', on, subject.history);
  refusePartialUnderTwoYears(built, basis, isoToDate(on), standing.drawnOn);
  const cut = cutOn(standing, on, taking.hoursKept);
  const atTheCut = builtAs(
    subject, built, {...standing, cuts: [...standing.cuts, cut]});
  const {paid, taken} = pricePartial(atTheCut, {
    on, taking, basis, drawnOn: standing.drawnOn,
    allowance: allowanceLeft(subject, standing),
  });
  return {
    ...paid,
    benefits: followedBy(state, {
      kind: EVENT_KINDS.retirePartially, on, hoursKept: taking.hoursKept,
      taken, lumpSum: paid.cash.real,
    }),
  };
}

/** Today's holdings: what had happened by today, and nothing after. */
function heldToday(state: State): ReturnType<typeof holdings> {
  const {subject, events, chosen, standing, built} = state;
  const happened = events.filter(({on}) => isoToDate(on) <= subject.today);
  if (happened.length < events.length) {
    return heldToday(stateOf(benefitsOf(subject, happened, chosen)));
  }
  const {drawnOn, cuts} = standing;
  const basis = basisToday(chosen, drawnOn.size > 0 || cuts.length > 0);
  refuseUnearned('now', state, basis, subject.today);
  return holdings(built, basis, new Set(drawnOn.keys()));
}

/** The basis a tax year's pension input is read on. Refuses a member without
 *  a pension to come in every section, on today or a later day: the one
 *  they stop building on, or the first of a return with no end. */
function inputBasis(state: State): RemedyBasis {
  const {subject: {today}, chosen, standing, built} = state;
  const basis = basisFor('pensionInputPeriod', built.remedy, chosen);
  const {from, to} = lastSpell(standing.service).span;
  const last = isoToDate(to ?? from);
  refuseUnearned(
    'pensionInputPeriod', state, basis, last > today ? last : today);
  return basis;
}

/**
 * Refuse a member short of two years in any section not drawn, since what
 * they hold would count a pension they may not get. What they are still
 * building on that day isn't refused: it may yet qualify, and until it does
 * the figure is what they have built and isn't theirs to keep. An earlier
 * spell that a break too long to join cut off from it can't, so it is.
 */
function refuseUnearned(
  asked: keyof MemberBenefits, state: State, basis: RemedyBasis, day: Date,
): void {
  const sections = sectionsOf(state)
    .filter((section) => !state.standing.drawnOn.has(section));
  refuseHeldUnderTwoYears(asked, state.built, {sections, basis, day});
}

/** A 2015 Section pot, walked with none of it in payment: what a partial
 *  retirement left, where there was one. Null with no pot, and once the
 *  section is drawn. */
function undrawnWalk(
  {built, standing}: State, pot: Pot | null,
): Section2015Walk | null {
  if (pot === null || standing.drawnOn.has(SECTIONS.s2015)) return null;
  return section2015(built, pot, ledgersOf(built, pot, null), null);
}

/** The Lump Sum Allowance earlier draws left, in today's money, and never
 *  below zero: "so much of that allowance as is left after deducting the
 *  previously-used amount, or ... if none is left ... nil" (ITEPA 2003
 *  s.637Q(4), SA-133). Cash over it is taxed rather than refused. */
function allowanceLeft(
  {prices}: Subject, {lumpSums}: Standing,
): DatedAmount {
  const whole = standardLumpSumAllowance(prices);
  return {...whole, amount: Math.max(0, whole.amount - lumpSums)};
}

/** Every section a member has held, in order. A remedy window is enough to
 *  hold the 2015 Section, once they choose its rules. */
function sectionsOf(state: State): SectionId[] {
  const {built} = state;
  const in2015 = built.pots2015.length > 0
    || (built.remedy && windowIs2015(basisOf(state)));
  return [
    ...built.legacy.map((account) => account.section),
    ...(in2015 ? [SECTIONS.s2015] : []),
  ];
}

/** The accounts a member's service makes, refused where the library does
 *  not yet value them. */
function checkedAccounts(
  member: Member, {service, drawnOn}: Standing,
): Accounts {
  const accounts = accountsOf(service);
  refuseUnmodelled(member, accounts, drawnOn);
  refuseServiceAfterItsDraw(accounts, drawnOn);
  return accounts;
}

/**
 * Refuse a legacy section that has gained days after the day it was drawn.
 * Coming back inside the remedy period does it: the years that follow are a
 * remedy window, which goes on the legacy section (PSPJOA 2022 s.4(9)(a),
 * SA-130), and a section already drawn pays no more, so nothing would pay
 * them. A partial retirement can't lead here: it needs 1 October 2023 or
 * later, after the window closed.
 */
function refuseServiceAfterItsDraw(
  {legacy}: Accounts, drawnOn: Standing['drawnOn'],
): void {
  for (const account of legacy) {
    const drawn = drawnOn.get(account.section);
    if (drawn !== undefined
      && isoToDate(lastLegacySpan(account).to) > drawn) {
      throw new BenefitNotModelled(
        NOT_MODELLED.remedyAfterLegacyDraw,
        `remedy service in ${account.section}, whose pension was drawn `
          + 'before it',
      );
    }
  }
}

/** Refuse a member whose service the library does not yet value. */
function refuseUnmodelled(
  member: Member, accounts: Accounts, drawnOn: Standing['drawnOn'],
): void {
  const {legacy, pots2015} = accounts;
  if (member.statement !== null && pots2015.length > 1) {
    throw new BenefitNotModelled(
      NOT_MODELLED.two2015Pots,
      'a statement for a member with two 2015 Section pots: no source read '
        + 'here says which one it covers',
    );
  }
  // One drawn in full is fixed: its benefits "cannot be recalculated" for
  // later service (SI 2015/95 reg 16, SA-137).
  for (const account of legacy.filter(({section}) => !drawnOn.has(section))) {
    refuseUnorderedGaps(account.section, finalPayFollows(account));
  }
  // Deferred until the split of a pre-rollback balance is read:
  // https://github.com/casomoltd/nhs-pay/issues/20
  if (hasRemedy(accounts) && statementBeforeRollback(member)) {
    throw new BenefitNotModelled(
      NOT_MODELLED.statementBeforeRollback,
      `a statement from before rollback on ${REMEDY.rollback}, which `
        + 'counts the remedy years in the 2015 Section',
    );
  }
  if (member.statement !== null && pots2015.length === 0) {
    throw new RangeError('member: a 2015 Section balance, for a member with '
      + 'no 2015 Section service');
  }
  // Deferred until part-time final-salary membership is modelled:
  // https://github.com/casomoltd/nhs-pay/issues/26
  if (member.pay.partTime === true && legacy.length > 0) {
    throw new BenefitNotModelled(
      NOT_MODELLED.partTimeLegacy,
      'part-time pay with 1995 or 2008 Section service, which counts '
        + 'part-time membership pro rata on whole-time final pay',
    );
  }
}

/** Whether the member's statement closes before rollback, and so still
 *  counts the remedy years in the 2015 Section. */
function statementBeforeRollback(member: Member): boolean {
  return member.statement !== null
    && schemeYearEndDate(member.statement.yearEnd)
      < isoToDate(REMEDY.rollback);
}

/** A legacy section's rules, as `MemberBenefits.legacy` states them. */
function rulesOf(section: LegacySectionId): LegacyRules {
  const rules = RULES[section];
  return {
    section,
    pensionAge: rules.pensionAge,
    denominator: rules.denominator,
    automaticLumpSum: rules.automaticLumpSum?.multiple ?? null,
    lateUplift: rules.lateUplift,
  };
}

/** A value worked out the first time it is asked for. */
function once<T>(work: () => T): () => T {
  let done: {readonly value: T} | null = null;
  return () => {
    done ??= {value: work()};
    return done.value;
  };
}
