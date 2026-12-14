/**
 * What a legacy section is worth to a member on final salary: an award drawn
 * on a day, and the value a tax year's pension input reads on a date. With
 * it, today's holdings in every section, whose 2015 Section row is
 * `career-average.ts`'s. All of it reads the member as `built.ts` derived
 * them. `draw.ts` decides which awards a draw has and sums them.
 */
import {dayBefore} from '../dates.js';
import {BenefitNotModelled, NOT_MODELLED} from '../errors.js';
import type {PayPath} from '../pay-path.js';
import {moneyAt, sumMoney} from '../pension/money.js';
import {lessShares} from '../pension/withdrawals.js';
import {
  finalSalaryBenefit, unreducedPension, WHOLE_PENSION,
} from '../sections/final-salary.js';
import type {
  FinalSalaryRules, FinalSalaryTaking, UnreducedPension,
} from '../sections/final-salary.js';
import {runEndsIn} from '../sections/runs.js';
import type {Spell} from '../sections/runs.js';
import {RULES_1995} from '../sections/section-1995.js';
import {RULES_2008} from '../sections/section-2008.js';
import {upTo} from '../span.js';
import type {Span} from '../span.js';
import type {Built} from './built.js';
import {accruedToday} from './career-average.js';
import {potsOn, withdrawalsFrom} from './pots.js';
import {windowIs2015} from './remedy.js';
import {legacyPeriodsOf, ownPeriodsOf} from './service.js';
import type {LegacyAccount} from './service.js';
import {ACCRUALS, SECTIONS} from './types.js';
import type {
  Award, Holdings, LegacySectionId, McCloudBasis, RemedyBasis, SectionId,
  ServicePeriod,
} from './types.js';

/** A legacy account as final salary values it under an election. */
interface FinalSalaryValued {
  /** The section whose rules value it. */
  readonly section: LegacySectionId;
  /** The periods that earn it membership. */
  readonly valued: readonly ServicePeriod[];
  /** The service its final pay follows and that earns it none, in date
   *  order after `valued`. */
  readonly followed: readonly Span[];
}

/** A final-salary pension and automatic lump sum, unreduced, in today's
 *  money. */
type FinalSalaryHeld = Pick<UnreducedPension, 'pension' | 'automaticLumpSum'>;

/** Each legacy section's statute. */
export const RULES: Record<LegacySectionId, FinalSalaryRules> = {
  [SECTIONS.s1995]: RULES_1995,
  [SECTIONS.s2008]: RULES_2008,
};

/** The legacy periods final salary values under an election: every one on
 *  the legacy basis; on the 2015 basis the section's own service alone,
 *  the remedy window leaving it for the 2015 Section. Its final pay
 *  follows the window either way, and the linked 2015 Section service. */
export function finalSalaryValued(
  legacy: LegacyAccount, basis: RemedyBasis,
): FinalSalaryValued {
  const {section, window, linkedTo} = legacy;
  return windowIs2015(basis)
    ? {
      section, valued: ownPeriodsOf(legacy),
      followed: [...window, ...linkedTo],
    }
    : {section, valued: legacyPeriodsOf(legacy), followed: linkedTo};
}

/** How much of a legacy section's service partial retirements have left: 1
 *  where they took none. */
export function leftIn(b: Built, section: LegacySectionId): number {
  return lessShares(1, withdrawalsFrom(b, section));
}

/** What the member holds today in the sections not `drawn`, with the remedy
 *  window on `basis` (`basisToday`): unreduced, since nothing here is drawn.
 *  A member who has left holds their deferred benefits, final pay measured
 *  at leaving. A row per section, so every 2015 Section pot, a window's
 *  included, is one figure. */
export function holdings(
  b: Built, basis: McCloudBasis, drawn: ReadonlySet<SectionId>,
): Holdings {
  const {today} = b;
  const bySection: Holdings['bySection'][number][] = [];
  const flat = (x: number) => moneyAt({nominal: x, real: x}, today);
  for (const legacy of b.legacy.filter((l) => !drawn.has(l.section))) {
    const {pension, automaticLumpSum} = finalSalaryHeldOn(
      b.run.payPath, finalSalaryValued(legacy, basis), today,
    );
    const left = leftIn(b, legacy.section);
    bySection.push({
      section: legacy.section,
      pension: flat(pension * left),
      automaticLumpSum: flat(automaticLumpSum * left),
    });
  }
  const pots = potsOn(b, basis, null);
  if (pots.length > 0 && !drawn.has(SECTIONS.s2015)) {
    bySection.push({
      section: SECTIONS.s2015,
      pension: flat(accruedToday(b, pots)),
      automaticLumpSum: flat(0),
    });
  }
  return {
    bySection, total: sumMoney(bySection.map((x) => x.pension), today),
  };
}

/**
 * A legacy section's final-salary award drawn on `on`, over the periods
 * valued on final salary, which the election decides. The day that counts
 * for it is the draw, or the last day its final pay reaches where that is
 * sooner: final pay is measured back from it, and a member still in service
 * on the draw is an active one to the factor. Once "put into payment, those
 * benefits cannot be recalculated" for later service (SI 2015/95 reg 16,
 * SA-137), so service after the draw never reaches here.
 *
 * A partial retirement on `on` starts with the lower pay, so the day that
 * counts for it is the one before: "the day before the reduction in
 * pensionable pay ... takes effect" (SI 1995/300 reg E5A(12), SA-134; SI
 * 2008/653 reg 2.D.5(8), SA-135). Its 1995 lump sum is "equal to 3 times"
 * the part of the pension taken, "before any reduction", and is then
 * reduced on its own (SI 1995/300 reg E6(2) and (7)).
 */
export function legacyAward(
  b: Built, account: FinalSalaryValued, on: Date, taking: FinalSalaryTaking,
): Award {
  const {section} = account;
  const rules = RULES[section];
  const {partialRetirement} = taking;
  const benefit = finalSalaryBenefit(rules, {
    spells: spellsTo(account, partialRetirement ? dayBefore(on) : on),
    payPath: b.run.payPath, dateOfBirth: b.born, drawing: on,
    prices: b.run.prices, taking,
  });
  return {
    section,
    periods: account.valued,
    pension: benefit.pension,
    automaticLumpSum: benefit.automaticLumpSum,
    ledgers: null,
    provenance: {
      accrual: ACCRUALS.finalSalary,
      denominator: rules.denominator,
      runs: benefit.runs,
    },
  };
}

/**
 * A legacy section's final-salary pension and automatic lump sum held on
 * `on`, unreduced, in today's money: membership to that day, on final pay
 * measured back from it, as a leaving on it is measured. Where its service
 * ended before `on`, both are measured at the end of it. A pension input
 * reads this for a section already drawn too, whose gaps nothing has refused
 * since.
 */
export function finalSalaryHeldOn(
  payPath: PayPath, account: FinalSalaryValued, on: Date,
): FinalSalaryHeld {
  const {section} = account;
  const spells = spellsTo(account, on);
  refuseUnorderedGaps(section, spells.map(({span}) => span));
  const {pension, automaticLumpSum} = unreducedPension(
    RULES[section], spells, payPath, WHOLE_PENSION,
  );
  return {pension, automaticLumpSum};
}

/** Refuse final pay over service with two or more gaps of 12 months, in a
 *  section that doesn't say how they compare: SI 2008/653 reg 2.G.1(8)
 *  (SA-135) compares the later service "as if it were the earlier service
 *  (and so on)", and not in which order. */
export function refuseUnorderedGaps(
  section: LegacySectionId, service: readonly Span[],
): void {
  if (!RULES[section].comparesSeveralGaps && runEndsIn(service).length > 1) {
    throw new BenefitNotModelled(
      NOT_MODELLED.finalPayBreaks,
      '2008 Section final pay across two or more gaps of 12 months, whose '
        + 'order of comparison the regulations do not give',
    );
  }
}

/** The spells a legacy section's pension is worked out over, to `day`. */
function spellsTo(
  {valued, followed}: FinalSalaryValued, day: Date,
): Spell[] {
  return [
    ...valued.map(({span}) => ({span, counts: true})),
    ...followed.map((span) => ({span, counts: false})),
  ].flatMap(({span, counts}) => {
    const served = upTo(span, day);
    return served === null ? [] : [{span: served, counts}];
  });
}
