/**
 * The final-salary engine the 1995 and 2008 Sections share. What
 * differs between them is statute — the denominator, the pay measure,
 * the lump sum, which factors apply — and each section holds its own
 * rules privately, so no caller can compose a combination the scheme
 * lacks, such as a 60 denominator on best-single-year pay. How each
 * measures final pay is `final-pay.ts`'s.
 */
import {dayAfter, daysBetween} from '../dates.js';
import {invariant} from '../errors.js';
import {factored} from '../factor-basis.js';
import type {Factored, FactorOutcome} from '../factor-basis.js';
import {isoToDate} from '../iso-date.js';
import type {IsoDate} from '../iso-date.js';
import type {PayPath} from '../pay-path.js';
import {moneyAt} from '../pension/money.js';
import type {ProjectionMoney} from '../pension/money.js';
import type {Prices} from '../pension/prices.js';
import type {ClosedSpan} from '../span.js';
import {joined, runEndsIn, runsOf} from './runs.js';
import type {Run, Spell} from './runs.js';

/** The fraction of final pay a year of membership earns: an 80th in the
 *  1995 Section, a 60th in the 2008. */
type Denominator = 80 | 60;

/** One section's statute, private to that section: each rule is the
 *  section's own behaviour, so the engine never branches on which
 *  section it is valuing. */
export interface FinalSalaryRules {
  readonly denominator: Denominator;
  /** The age the section's pension is payable unreduced, in whole
   *  years: what its early and late factors are measured from. */
  readonly pensionAge: number;
  /** Whether drawing after `pensionAge` raises the pension. The
   *  section's `pensionFactor` must agree, which
   *  `section-factors.test.ts` asserts. */
  readonly lateUplift: boolean;
  readonly finalPay: FinalPayRule;
  /** The rule for the part a partial retirement takes, over service to the
   *  day before the pension starts. */
  readonly partialFinalPay: FinalPayRule;
  /** Whether the section's rules say how two or more gaps of 12 months
   *  are compared: see `unreducedPension`. */
  readonly comparesSeveralGaps: boolean;
  readonly pensionFactor: FactorFor;
  /** The automatic lump sum, as a multiple of the unreduced pension,
   *  and the factor it is reduced by; null where the section pays
   *  none. */
  readonly automaticLumpSum: {
    readonly multiple: number;
    readonly factor: FactorFor;
  } | null;
}

/** How final pay is measured, and what that measure is called: one value, so
 *  a run can't name a measure it wasn't priced on. */
interface FinalPayRule {
  readonly measure: PayMeasure;
  /** Final pay in today's money over `service`, in date order, measured
   *  back from its last day. */
  readonly over: (
    payPath: PayPath, service: readonly ClosedSpan[],
  ) => number;
}

/** How much of a final-salary pension a drawing takes, and which final pay
 *  and factor it takes it on. */
export interface FinalSalaryTaking {
  /** Of all the member's service in the section, above 0 and up to 1. */
  readonly share: number;
  /** Whether the member takes it in a partial retirement and works on: it is
   *  then priced on the section's own measure for one (`partialFinalPay`),
   *  and on the factor for someone retiring from service. */
  readonly partialRetirement: boolean;
}

/** A factor for a final-salary benefit drawn on `drawn`. */
type FactorFor = (
  dateOfBirth: Date, leaving: Date, drawn: Date,
) => FactorOutcome;

/** Membership priced on one measure of final pay, in today's money. */
export interface FinalSalaryRun {
  /** In years. The pension is this over the section's denominator, times
   *  `finalPay`. Where a partial retirement splits the membership, it is the
   *  part a drawing takes. */
  readonly membership: number;
  readonly finalPay: number;
  /** How `finalPay` was measured. Runs of one award can differ: a partial
   *  retirement has a measure of its own for the service that runs to it. */
  readonly payMeasure: PayMeasure;
  /** The day `finalPay` is measured back from. */
  readonly measuredOn: IsoDate;
}

/** A final-salary pension before any factor, and what it is measured
 *  from, in today's money. */
export interface UnreducedPension {
  /** One run where the service is continuous, or is worth more joined up;
   *  one for each side of a gap where it is worth more apart. */
  readonly runs: readonly FinalSalaryRun[];
  readonly pension: number;
  readonly automaticLumpSum: number;
}

/** A final-salary pension and lump sum, before and after factors. */
interface FinalSalaryBenefit {
  readonly pension: Factored;
  readonly automaticLumpSum: Factored<FactorOutcome | null>;
  readonly runs: readonly FinalSalaryRun[];
}

/** How a section measures final pay, named on each run of an award. The
 *  measuring itself is beside the name, in the section's own rules. */
export const PAY_MEASURES = {
  bestSingleOf3: 'best-single-of-3',
  meanOf3ConsecutiveIn10: 'mean-of-3-consecutive-in-10',
  /** The 1995 Section's, for the part a partial retirement takes. */
  yearBeforePayCut: 'year-before-pay-cut',
} as const;

export type PayMeasure = (typeof PAY_MEASURES)[keyof typeof PAY_MEASURES];

/** A pension valued whole, as one still held is. */
export const WHOLE_PENSION: FinalSalaryTaking = {
  share: 1, partialRetirement: false,
};

/** The divisor for membership's odd days: see `membershipYears`. */
const DAYS_PER_MEMBERSHIP_YEAR = 365;

/**
 * Value final-salary membership at a drawing.
 *
 * The pension is measured once, on pay at the end of the last spell its
 * final pay follows: membership may have frozen years earlier, but with
 * the final salary link the pay measure did not. In today's money that is
 * the figure; in cash it is the same figure carried to the drawing date at
 * the assumption, since pay and a deferred legacy pension both move with
 * prices.
 *
 * The factor reads that last day too, as the day the member left. A member
 * retiring partially hasn't left, so theirs reads the drawing itself, as one
 * retiring from service does.
 */
export function finalSalaryBenefit(
  rules: FinalSalaryRules,
  {spells, payPath, dateOfBirth, drawing, prices, taking}: {
    readonly spells: readonly Spell[];
    readonly payPath: PayPath;
    readonly dateOfBirth: Date;
    readonly drawing: Date;
    readonly prices: Prices;
    readonly taking: FinalSalaryTaking;
  },
): FinalSalaryBenefit {
  const last = spells.at(-1);
  invariant(last !== undefined, 'a final-salary benefit with no service');
  const leaving = taking.partialRetirement
    ? drawing
    : isoToDate(last.span.to);
  const {
    runs, pension: unreduced, automaticLumpSum: unreducedLump,
  } = unreducedPension(rules, spells, payPath, taking);
  const pensionFactor = rules.pensionFactor(dateOfBirth, leaving, drawing);
  const lump = rules.automaticLumpSum;
  const lumpFactor = lump === null
    ? null
    : lump.factor(dateOfBirth, leaving, drawing);
  const money = (real: number): ProjectionMoney =>
    moneyAt({real, nominal: prices.payAt(real, drawing)}, drawing);
  return {
    pension: factored(money(unreduced), pensionFactor),
    automaticLumpSum: factored(money(unreducedLump), lumpFactor),
    runs,
  };
}

/**
 * A final-salary pension before any factor, in today's money: the
 * membership, over the denominator, times final pay. The one place the
 * formula is written, so the pension held today and the pension drawn
 * cannot come to disagree. No spells hold nothing.
 *
 * Service either side of a gap of 12 months or more is worked out twice,
 * and the member gets the better:
 *
 * - **apart**, each run on final pay "in respect of that particular
 *   period" (SI 1995/300 reg L4(8); SI 2008/653 reg 2.G.2);
 * - **joined up**, all of it on final pay at the end of the last run, where
 *   that "would be more favourable to the member" (reg L4(3)(a); reg
 *   2.G.3).
 *
 * A pension apart rises with prices from the end of its own run, and in
 * today's money that is the figure as measured.
 *
 * Two readings. A gap in the linked 2015 Section service counts as one in
 * the section's own, which rests on NHSBSA's worked examples and not on
 * words in the regulations ("Final salary linking", V3, Examples 3 and 4,
 * SA-146). And two or more such gaps are one comparison in the 1995
 * Section, all the runs apart or all joined, since L4(3)(a) joins service
 * either side of a break "and all such other breaks (if any)". The 2008
 * Section's reg 2.G.1(8) takes them pair by pair, in an order it does not
 * give, so a 2008 member with two is refused before this is reached.
 *
 * A partial retirement takes a share of the membership: "the specified
 * percentage of the pensionable service that that pension represents" (SI
 * 1995/300 reg E5A(11)(a); SI 2008/653 reg 2.D.5(9)(a)). Its own measure of
 * final pay prices whatever runs to the pay cut. Our reading: a run that
 * ended before it keeps its own final pay, since the year before the cut is
 * not in that run.
 *
 * Sources: SI 1995/300 (SA-134) and SI 2008/653 (SA-135).
 */
export function unreducedPension(
  rules: FinalSalaryRules,
  spells: readonly Spell[],
  payPath: PayPath,
  {share, partialRetirement}: FinalSalaryTaking,
): UnreducedPension {
  if (spells.length === 0) return {runs: [], pension: 0, automaticLumpSum: 0};
  invariant(
    rules.comparesSeveralGaps
      || runEndsIn(spells.map((s) => s.span)).length <= 1,
    'several long gaps in a section that does not say how they compare',
  );
  const together = joined(spells);
  const priced = (run: Run): FinalSalaryRun => {
    const toTheCut = partialRetirement && run.endedOn === together.endedOn;
    const {measure, over} = toTheCut ? rules.partialFinalPay : rules.finalPay;
    return {
      membership: membershipYears(run.counted) * share,
      finalPay: over(payPath, run.service),
      payMeasure: measure,
      measuredOn: run.endedOn,
    };
  };
  const apart = runsOf(spells)
    .filter((run) => run.counted.length > 0)
    .map(priced);
  const joinedUp = [priced(together)];
  const pensionOf = (priceds: readonly FinalSalaryRun[]) =>
    priceds.reduce((sum, {membership, finalPay}) =>
      sum + (membership / rules.denominator) * finalPay, 0);
  const better = pensionOf(apart) > pensionOf(joinedUp) ? apart : joinedUp;
  const pension = pensionOf(better);
  return {
    runs: better,
    pension,
    automaticLumpSum: (rules.automaticLumpSum?.multiple ?? 0) * pension,
  };
}

/**
 * Membership in years: whole years from the first day, then the days
 * left over as a fraction of 365. The legacy sections count
 * membership in years and days, so a window from 1 April to the
 * 31 March eleven years on is exactly 11. The 365-day divisor for the
 * odd days is this library's reading; the regulation's own rule for a
 * part year has not been read at source, and it moves nothing on a
 * window of whole scheme years:
 * https://github.com/casomoltd/nhs-pay/issues/23
 */
export function membershipYears(windows: readonly ClosedSpan[]): number {
  let total = 0;
  for (const span of windows) {
    const from = isoToDate(span.from);
    const end = dayAfter(isoToDate(span.to));
    let years = end.getFullYear() - from.getFullYear();
    const anniversary = (n: number) => new Date(
      from.getFullYear() + n, from.getMonth(), from.getDate(),
    );
    if (anniversary(years) > end) years -= 1;
    const days = daysBetween(anniversary(years), end);
    total += years + days / DAYS_PER_MEMBERSHIP_YEAR;
  }
  return total;
}

