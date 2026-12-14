/**
 * What a scheme year's service earns in the 2015 Section: its pensionable
 * pay for the months it is paid for, and the pension banked on it. The walk
 * that adds it to the pot is `ledger.ts`'s.
 */
import {MONTHS_PER_YEAR} from '../dates.js';
import type {PaidMonths} from '../dates.js';
import {invariant} from '../errors.js';
import {refuseSacrificeOverPay} from '../pay-path.js';
import type {PartYearPay, PayBasis} from '../pay-path.js';
import type {Span} from '../span.js';
import type {Prices} from './prices.js';
import {schemeYearEndDate} from './scheme-year.js';
import type {SchemeYearEnd} from './scheme-year.js';
import {monthsPaidByPart} from './served.js';
import {MEMBER_PHASES} from './uplift.js';
import type {MemberPhase} from './uplift.js';

/** What a ledger reads of a year's pay: a pay path's, or one flat
 *  figure the caller assumed. */
type LedgerPay = Omit<PartYearPay, 'basis'> & {
  readonly basis: PayBasis | typeof LEDGER_BASES.assumed;
};

/**
 * A year's pensionable pay for a ledger that reads a pay path, given
 * the months of the year the member is paid for: the figures in
 * today's money and what they rest on, or null for an active
 * year this ledger does not accrue in — the years after a remedy
 * window, when the member is still in service and their pot is still
 * revalued at the in-service rate, but their accrual belongs to
 * another ledger.
 */
export type PayIn = (
  schemeYearEnd: SchemeYearEnd, paid: PaidMonths,
) => LedgerPay | null;

/** The parts of a walk a year's earnings are worked from. */
interface PaidService {
  readonly payIn: PayIn;
  readonly served: readonly Span[];
  readonly prices: Prices;
}

/** The year whose earnings are asked for, and the member's phase in it. */
interface YearServed {
  readonly year: SchemeYearEnd;
  readonly phase: MemberPhase;
}

/** A year's pay and what it earns: null pay where nothing accrues. */
export interface YearEarnings {
  readonly given: ReturnType<PayIn>;
  readonly pensionableEarnings: number | null;
  readonly earned: number;
}

/** The 2015 Section's accrual denominator: a year's pension is its
 *  pensionable pay over 54. */
const ACCRUAL_DENOMINATOR = 54;

/**
 * 1/54 of pensionable pay, the 2015 CARE accrual rate — NHSBSA
 * 2015 Members' Guide (V13) p.6.
 *
 * Lives beside the arithmetic that applies it, so the row's own
 * slice and every figure a consumer reads come from one constant
 * rather than a literal here and a name somewhere else.
 */
export const ACCRUAL_RATE = 1 / ACCRUAL_DENOMINATOR;

/** What a ledger row's earnings rest on beyond a pay path's own bases:
 *  one flat figure the caller assumed, or nothing earned. */
const LEDGER_BASES = {
  assumed: 'assumed',
  none: 'none',
} as const;

export type EarningsBasis =
  | (typeof LEDGER_BASES)[keyof typeof LEDGER_BASES]
  | PayBasis;

/**
 * One figure held flat every year, in today's money: no promotion, no
 * progression, and every row saying its pay was assumed.
 */
export function flatPay(pay: number): PayIn {
  return () => ({
    beforeSacrifice: pay, sacrificed: 0, basis: LEDGER_BASES.assumed,
  });
}

/** A year's pensionable pay and its slice, in a part to each of `lastDays`,
 *  the day a partial retirement counts to, and one for what comes after: pay
 *  only while active, and only for the months served. One part in a year
 *  with none. Its sacrifice is set against the pay of every part, and of
 *  both sides of a gap. */
export function earningsByPart(
  asked: YearServed, req: PaidService, lastDays: readonly Date[],
): YearEarnings[] {
  const {year, phase} = asked;
  const parts = monthsPaidByPart(
    year, phase === MEMBER_PHASES.active ? req.served : [], lastDays);
  const all = parts.flat();
  const whole = payOver(year, all, req.payIn);
  if (whole !== null) refuseSacrificeOverPay(year, whole, monthsIn(all));
  return parts.map((months) => earningsOver(asked, req, months));
}

/** A year's parts as one: what it is said to have earned is always what was
 *  banked in them. */
export function addedUp(parts: readonly YearEarnings[]): YearEarnings {
  return parts.reduce((sum, part) => ({
    given: sum.given ?? part.given,
    pensionableEarnings:
      sum.pensionableEarnings === null || part.pensionableEarnings === null
        ? sum.pensionableEarnings ?? part.pensionableEarnings
        : sum.pensionableEarnings + part.pensionableEarnings,
    earned: sum.earned + part.earned,
  }));
}

/** What a row's earnings rest on: nothing, where nothing was earned. */
export function basisOf({given, earned}: YearEarnings): EarningsBasis {
  return earned === 0 || given === null ? LEDGER_BASES.none : given.basis;
}

/** How many months some runs of them hold. */
function monthsIn(runs: readonly PaidMonths[]): number {
  return runs.reduce((sum, {count}) => sum + count, 0);
}

/** The pay and its slice for some months of a year. */
function earningsOver(
  {year, phase}: YearServed, {payIn, prices}: PaidService,
  months: readonly PaidMonths[],
): YearEarnings {
  const given = payOver(year, months, payIn);
  const pensionableEarnings = given === null
    ? null
    : payFor({year, prices, given, months: monthsIn(months)});
  // The one nonsense the shape still permits. An invariant
  // rather than three row subtypes: nothing about a row's
  // BEHAVIOUR differs by phase, so there is nothing to dispatch
  // and subtypes would override nothing.
  invariant(
    phase === MEMBER_PHASES.active || pensionableEarnings === null,
    `${phase} year ${year} carries pensionable earnings`,
  );
  return {
    given,
    pensionableEarnings,
    earned: pensionableEarnings === null
      ? 0
      : pensionableEarnings * ACCRUAL_RATE,
  };
}

/** A year's pay over the months it was paid for, the sacrifices of each run
 *  of them added up and their yearly rates averaged by the month; null
 *  where it was paid for none, or the ledger does not accrue in it. */
function payOver(
  year: SchemeYearEnd, months: readonly PaidMonths[], payIn: PayIn,
): ReturnType<PayIn> {
  let sum: ReturnType<PayIn> = null;
  let counted = 0;
  for (const run of months) {
    const pay = payIn(year, run);
    sum = sum === null || pay === null ? pay : {
      ...pay,
      beforeSacrifice: rateOver(sum.beforeSacrifice, counted,
        pay.beforeSacrifice, run.count),
      sacrificed: sum.sacrificed + pay.sacrificed,
    };
    counted += run.count;
  }
  return sum;
}

/** The yearly rate over two runs of months. They differ only where pay was
 *  cut between them. */
function rateOver(
  rate: number, months: number, nextRate: number, nextMonths: number,
): number {
  return rate === nextRate
    ? rate
    : (rate * months + nextRate * nextMonths) / (months + nextMonths);
}

/**
 * Nominal pay for the months served in a year, less the salary
 * sacrifice taken in them. The 1/54 divisor is never pro-rated — only
 * the pay is, and never the sacrifice, which is already the months'
 * own.
 */
function payFor({
  year, prices, given, months,
}: {
  year: SchemeYearEnd;
  prices: Prices;
  given: LedgerPay;
  months: number;
}): number {
  // Today's money in, this year's cash out. One conversion, so
  // the figure cannot pick up growth on the way. At a zero
  // assumption it is the identity, which is what makes the
  // today's-money run credit pay / 54 every year.
  const asAt = schemeYearEndDate(year);
  const whole = prices.payAt(given.beforeSacrifice, asAt);
  const paid = (whole * months) / MONTHS_PER_YEAR;
  // Priced only where there is one: this runs for every row of every walk.
  return given.sacrificed === 0
    ? paid
    : paid - prices.payAt(given.sacrificed, asAt);
}
