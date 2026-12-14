/**
 * The part-year rise a 2015 Section pot takes on a last day of service, a
 * leaver's or the day before a partial retirement: its rate, the months it
 * counts and the adjustment made of them (SI 2015/94 Sch 9, SA-136).
 */
import {dayAfter, monthsCountingPart, MONTHS_PER_YEAR} from '../dates.js';
import {isoToDate} from '../iso-date.js';
import {activeRatePct} from '../revaluation.js';
import type {Span} from '../span.js';
import type {CpiEntry, Prices} from './prices.js';
import {schemeYearEndFor, schemeYearStartDate} from './scheme-year.js';

/**
 * The leaver index adjustment (SI 2015/94 Sch 9 para 3): the
 * in-service rate for the leaving year, scaled by the months served
 * in it, applied to the whole accrued balance on the last day.
 */
export interface AppliedLeaverAdjustment {
  /** The last day of pensionable service, the day it applies; for a
   *  partial retirement, the day before its pension starts. */
  readonly on: Date;
  /** Percentage points on the whole accrued balance: the leaving
   *  year's in-service rate × months / 12, a share of it rather than
   *  a year's rate, and never below zero (para 3(2A)). */
  readonly percent: number;
  /** Months of the leaving year to the last day, a part month of 16 days
   *  or more counting as one (para 3(3)), and a gap the member came back
   *  from inside five years counting as served (para 2). */
  readonly months: number;
  /** The CPI row the in-service rate derives from, as an uplift
   *  carries its own. */
  readonly from: CpiEntry;
}

/** The parts of a walk a leaver adjustment is worked from. */
export interface WalkedService {
  readonly served: readonly Span[];
  readonly prices: Prices;
}

/** The leaver index adjustment for a last day, which a partial retirement
 *  has as a leaving does (para 1, "the relevant last day"). */
export function leaverAdjustmentOn(
  on: Date, {served, prices}: WalkedService,
): AppliedLeaverAdjustment {
  const months = monthsToLeaving(served, on);
  const from = prices.cpiFor(schemeYearEndFor(on));
  return {on, percent: leaverIndexPercent(from.cpi, months), months, from};
}

/**
 * The leaver index percentage, on the whole accrued balance (SI 2015/94
 * Sch 9 para 3): the in-service rate for the leaving year's Order, times
 * the months of that year to the last day over 12, and never below zero
 * (para 3(2A)).
 */
export function leaverIndexPercent(cpi: number, months: number): number {
  return Math.max(0, activeRatePct(cpi) * months / MONTHS_PER_YEAR);
}

/**
 * The months a leaver adjustment counts: SI 2015/94 Sch 9 para 3(1)'s "A",
 * the complete months from the beginning of the leaving year to the last
 * day, a part month of 16 days or more as one (para 3(3)). A gap of five
 * years or less counts, since someone who comes back from one "is taken to
 * be in pensionable service during the break" (para 2).
 *
 * In the year a member joined, it counts from the join. Para 3 does not
 * say that; it is the library's reading.
 */
export function monthsToLeaving(
  served: readonly Span[], exitDate: Date,
): number {
  const yearOpens = schemeYearStartDate(schemeYearEndFor(exitDate));
  const first = served.at(0);
  const joined = first === undefined ? yearOpens : isoToDate(first.from);
  return monthsCountingPart(
    joined > yearOpens ? joined : yearOpens, dayAfter(exitDate));
}
