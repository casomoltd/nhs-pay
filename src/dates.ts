/**
 * Calendar-date arithmetic for the pension modules. Package-private:
 * deliberately not exported from the package root — consumers get
 * scenario-level APIs, not date plumbing. `PaidMonths` alone is, since a
 * public `PayPath` takes one.
 *
 * Three distinct period policies live here ON PURPOSE — do not
 * unify them:
 *  - periodInYearsMonths: complete calendar months on the
 *    day-clamped anniversary convention (the UK
 *    corresponding-date rule, Dodds v Walker [1981]) — what GAD
 *    factor lookups require.
 *  - yearsBetween: fractional 365.25-day years — what continuous
 *    compounding (revaluation, CPI deflation) requires.
 *  - monthsCountingPart: complete months with a part month of 16
 *    days or more counting as one — the scheme's count for a
 *    leaver's final year and the Treasury's for a first increase.
 * Feeding one into the other's consumer corrupts results.
 *
 * The platform has no period/duration type; Temporal
 * (PlainDate.until) is the coming standard and is used as a
 * dev-only test oracle (tests/period-oracle.test.ts). Migrate to
 * it when Node ships Temporal unflagged.
 */

import {invariant} from './errors.js';
import type {IsoMonth} from './iso-date.js';
import {isoMonthOf, monthToDate} from './iso-date.js';

/** A calendar period, or an age, in complete years and months plus the
 *  days beyond the last whole month: what a GAD factor table is read
 *  at. */
export interface Period {
  readonly years: number;
  readonly months: number;
  readonly days: number;
}

/** A run of calendar months a member is paid for: `count` of them,
 *  starting with `from`. */
export interface PaidMonths {
  readonly from: IsoMonth;
  readonly count: number;
}

/** Months in a year, and in a scheme year. */
export const MONTHS_PER_YEAR = 12;

const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
/** Milliseconds in a calendar day, for counting days between two dates. */
const MS_PER_DAY =
  HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;
/** The Julian year: the mean year over a leap cycle, so compounding over a
 *  span crossing 29 February neither gains nor loses a day. */
const DAYS_PER_YEAR = 365.25;
const MS_PER_YEAR = DAYS_PER_YEAR * MS_PER_DAY;
/** The most days a calendar month has, and so the most a period's days
 *  can count once its months are complete. */
const MOST_DAYS_IN_A_MONTH = 31;

/**
 * Days a part month must reach to count as a whole one: SI 2015/94
 * Sch 9 para 3(3) counts "an incomplete month that consists of at
 * least 16 days" as complete, and HM Treasury's Pensions Increase
 * tables band a pension's first increase the same way.
 */
export const PART_MONTH_COUNTS_AT_DAYS = 16;

/**
 * Calculate the period between two dates in complete years and
 * months plus remaining days, on the anniversary convention: a
 * month completes on the day-clamped monthly anniversary of
 * `from` (so 31 Jan → 28 Feb is one complete month). Requires
 * two valid Dates and `from <= to`; the postcondition invariant
 * guards the contract a calendar period must satisfy, because a
 * period with negative days for a month-end date would silently
 * defeat the ERF round-up downstream.
 */
export function periodInYearsMonths(
  from: Date,
  to: Date,
): Period {
  /* Checked before any arithmetic, and neither date is named by
     VALUE. An invalid Date makes every figure below NaN, so the
     closing invariant fires — and its message is built before
     `invariant` judges the condition, interpolating
     `toISOString()`, which throws RangeError on an invalid Date.
     The input that most needs a diagnostic is the one that would
     lose it. Guarding here is also what makes that interpolation
     total: toISOString throws only on a NaN time value, and
     nothing below can mint one. */
  invariant(
    !Number.isNaN(from.getTime()),
    'periodInYearsMonths: invalid from',
  );
  invariant(
    !Number.isNaN(to.getTime()),
    'periodInYearsMonths: invalid to',
  );
  let totalMonths =
    (to.getFullYear() - from.getFullYear()) * MONTHS_PER_YEAR
    + (to.getMonth() - from.getMonth());
  if (addMonthsClamped(from, totalMonths) > to) {
    totalMonths -= 1;
  }
  const anniversary = addMonthsClamped(from, totalMonths);
  const days = daysBetween(anniversary, to);
  const years = Math.floor(totalMonths / MONTHS_PER_YEAR);
  const months = totalMonths % MONTHS_PER_YEAR;

  invariant(
    years >= 0 && months >= 0 && months < MONTHS_PER_YEAR
      && days >= 0 && days <= MOST_DAYS_IN_A_MONTH,
    `periodInYearsMonths produced an invalid period `
      + `${years}yr ${months}mo ${days}d for `
      + `${from.toISOString()} → ${to.toISOString()}`,
  );
  return {years, months, days};
}

/**
 * Months from `from` to `to`, a part month of at least 16 days
 * counting as one: the scheme's count for a leaver's final year and
 * the Treasury's for a pension's first increase.
 */
export function monthsCountingPart(from: Date, to: Date): number {
  if (to <= from) return 0;
  const {years, months, days} = periodInYearsMonths(from, to);
  const partCounts = days >= PART_MONTH_COUNTS_AT_DAYS;
  return years * MONTHS_PER_YEAR + months + (partCounts ? 1 : 0);
}

/** A calendar month as a count of months, so two months compare and
 *  subtract as numbers: consecutive months differ by one. */
export function monthNumber(date: Date): number {
  return date.getFullYear() * MONTHS_PER_YEAR + date.getMonth();
}

/**
 * The first day of the month after the last one counted for service
 * ending on `lastDay`: that month counts where 16 days or more of it
 * were served, the scheme's rule for a part month. Read from the day
 * of the month alone, so it places a count {@link monthsCountingPart}
 * made on the calendar.
 */
export function monthAfterLastCounted(lastDay: Date): Date {
  const counts = lastDay.getDate() >= PART_MONTH_COUNTS_AT_DAYS;
  return new Date(
    lastDay.getFullYear(), lastDay.getMonth() + (counts ? 1 : 0), 1,
  );
}

/** Whole calendar months from `from` to `to`: April to September is five.
 *  Refuses a `to` before `from`, which has no count. */
export function monthsBetween(from: IsoMonth, to: IsoMonth): number {
  const months = monthNumber(monthToDate(to)) - monthNumber(monthToDate(from));
  invariant(months >= 0, `monthsBetween: ${to} is before ${from}`);
  return months;
}

/** The month `months` before the one `date` falls in. */
export function monthsBefore(date: Date, months: number): IsoMonth {
  return isoMonthOf(
    new Date(date.getFullYear(), date.getMonth() - months, 1),
  );
}

/** The first day of each of `count` calendar months, in order, starting
 *  with `from`. */
export function monthsOf(from: IsoMonth, count: number): Date[] {
  const first = monthToDate(from);
  return Array.from({length: count}, (_, i) =>
    new Date(first.getFullYear(), first.getMonth() + i, 1));
}

/** The day after `date`: the end of a last day, as a period's end. */
export function dayAfter(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

/** The day before `date`, as the last day of what ends before it. */
export function dayBefore(date: Date): Date {
  return daysBefore(date, 1);
}

/** The day `count` days before `date`. */
export function daysBefore(date: Date, count: number): Date {
  return new Date(
    date.getFullYear(), date.getMonth(), date.getDate() - count);
}

/** The same day `count` years before `date`, or 28 February for a 29
 *  February in a year without one. */
export function yearsBefore(date: Date, count: number): Date {
  return addMonthsClamped(date, -count * MONTHS_PER_YEAR);
}

/** Fractional years between two dates, in 365.25-day years —
 * for compounding, never for factor-table lookups (see the
 * module header). */
export function yearsBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / MS_PER_YEAR;
}

/**
 * NPA date = date of birth + NPA years. A 29 Feb birth date in
 * a non-leap target year rolls over to 1 Mar via the Date
 * constructor — DELIBERATE: that is the E&W age-attainment
 * convention (a person born 29 Feb attains an age on 1 Mar in a
 * common year), so do not "fix" this with day-clamping, which
 * would move NPA a day earlier to 28 Feb.
 */
export function npaDate(
  dateOfBirth: Date,
  npa: number,
): Date {
  return new Date(
    dateOfBirth.getFullYear() + npa,
    dateOfBirth.getMonth(),
    dateOfBirth.getDate(),
  );
}

/** The latest of some dates. */
export function latest(...dates: readonly Date[]): Date {
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

/** The earliest of some dates. */
export function earliest(...dates: readonly Date[]): Date {
  return new Date(Math.min(...dates.map((d) => d.getTime())));
}

/** Whole days from `from` to `to`, rounded to absorb the hour a clock
 *  change shifts local midnight by. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

/** `date` plus `n` months, day-of-month clamped to the target
 * month's length (31 Jan + 1mo = 28 Feb). */
export function addMonthsClamped(date: Date, n: number): Date {
  const lastDay = new Date(
    date.getFullYear(),
    date.getMonth() + n + 1,
    0,
  ).getDate();
  return new Date(
    date.getFullYear(),
    date.getMonth() + n,
    Math.min(date.getDate(), lastDay),
  );
}

// A deliberate failure for the CI proof.
const proofFailure: number = "not a number";
void proofFailure;
