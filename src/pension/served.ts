/**
 * The service a 2015 Section walk is told of: which gap ends it, and the
 * months a scheme year pays for. A leaver adjustment counts months of its
 * own (`leaver.ts`). The two counts differ where a member left and came back
 * in the year they finally leave, since the gap is paid nothing and still
 * counts as service.
 */
import {
  dayAfter, monthAfterLastCounted, monthNumber, monthsBefore,
  monthsCountingPart, MONTHS_PER_YEAR, monthsOf, PART_MONTH_COUNTS_AT_DAYS,
} from '../dates.js';
import type {PaidMonths} from '../dates.js';
import {isoDateOf, isoMonthOf, isoToDate} from '../iso-date.js';
import {
  between, FIVE_YEARS, gapBetween, lastsLongerThan, since, stretchesOf, upTo,
} from '../span.js';
import type {ClosedSpan, Span} from '../span.js';
import {schemeYearEndDate, schemeYearStartDate} from './scheme-year.js';
import type {SchemeYearEnd} from './scheme-year.js';
import {firstWalkedYear} from './seed.js';
import type {LedgerSeed} from './seed.js';

/**
 * Whether a gap closes a pot, so a return after it starts another. A break
 * "not exceeding 5 years" keeps the account, and one "of more than 5 years"
 * leaves it as a deferred member's and opens a new one (SI 2015/94 Sch 9
 * paras 18 and 19, SA-136). A gap of exactly five years keeps it.
 */
export function closesThePot(gap: ClosedSpan): boolean {
  return lastsLongerThan(gap, FIVE_YEARS);
}

/** Whether the gap between two spans, where there is one, closes a pot. */
export function potClosesBetween(earlier: Span, later: Span): boolean {
  const gap = gapBetween(earlier, later);
  return gap !== null && closesThePot(gap);
}

/**
 * Service with no gap, from the first day `seed`'s walk covers to the last
 * day of it, or on with no end for a member still building. Empty where
 * the member left before a walk from a stated balance opens. Throws
 * RangeError for a member who left before they joined.
 */
export function servedThroughout(
  seed: LedgerSeed, exitDate: Date | null,
): Span[] {
  const {accruingFrom} = seed;
  const opens = accruingFrom ?? schemeYearStartDate(firstWalkedYear(seed));
  if (exitDate === null) return [between(isoDateOf(opens), null)];
  if (accruingFrom !== null && exitDate < accruingFrom) {
    throw new RangeError(`left on ${exitDate.toDateString()}, before joining `
      + `on ${opens.toDateString()}`);
  }
  return exitDate < opens
    ? []
    : [between(isoDateOf(opens), isoDateOf(exitDate))];
}

/**
 * The first day of each calendar month of a scheme year the member is paid
 * for, in date order; none where they served no day of it.
 *
 * A year with one stretch of service counts its months from the first day
 * of it to the last, a part month of 16 days or more as one. A year with a
 * gap in it counts each calendar month once, where 16 days or more of it
 * were served on either side of the gap: counting each stretch on its own
 * could round one month up twice. Both are the library's reading. The
 * scheme credits 1/54 of the pay actually earned (SI 2015/94 Sch 9 para
 * 28(2)(b)), and pay held as a yearly figure is scaled by the months.
 *
 * The months are placed on the calendar so a salary sacrifice is taken in
 * the months the pay is. One stretch ends with the last month counted: the
 * leaving month where 16 days or more of it were served, or March. That a
 * deduction follows the months pay does is the library's assumption; no
 * source read says how payroll treats a part month.
 */
function monthsPaidIn(
  year: SchemeYearEnd, served: readonly Span[],
): Date[] {
  const pieces = stretchesOf(served).flatMap((span) => within(span, year));
  if (pieces.length > 1) return monthsAroundGaps(year, pieces);
  return pieces.flatMap(({from, to}) => {
    const lastDay = isoToDate(to);
    const count = monthsCountingPart(isoToDate(from), dayAfter(lastDay));
    return monthsOf(monthsBefore(monthAfterLastCounted(lastDay), count), count);
  });
}

/**
 * The same months as runs with none missing, in parts: one to each day in
 * `lastDays`, which are in date order, and one for the rest of the year.
 * They are what is banked by a partial retirement, then what is built after
 * it.
 *
 * The months to a day are counted as a leaving on it would be, since that is
 * what the pension taken was priced on, and nothing that happens later may
 * change them. The part after has every other month the year is paid for, a
 * month before the day among them where too little of it was served by then.
 * So no month is paid twice or left out, and the year is its parts added up.
 * For a member who joined or came back part way through a month that can be a
 * month more than the year would have in one count. Our reading, as the
 * counts are.
 */
export function monthsPaidByPart(
  year: SchemeYearEnd, served: readonly Span[], lastDays: readonly Date[],
): PaidMonths[][] {
  const counted = new Set<number>();
  return [...lastDays, null].map((lastDay) => {
    const toThen = lastDay === null
      ? served
      : served.flatMap((span) => upTo(span, lastDay) ?? []);
    const months = monthsPaidIn(year, toThen)
      .filter((month) => !counted.has(monthNumber(month)));
    for (const month of months) counted.add(monthNumber(month));
    return runsOf(months);
  });
}

/** The part of a span in one scheme year, or nothing. */
function within(span: Span, year: SchemeYearEnd): ClosedSpan[] {
  const opened = since(span, schemeYearStartDate(year));
  const piece = opened && upTo(opened, schemeYearEndDate(year));
  return piece ? [piece] : [];
}

/** Some months, in date order, as runs with none missing. */
function runsOf(months: readonly Date[]): PaidMonths[] {
  const runs: {from: PaidMonths['from']; count: number}[] = [];
  let next: number | null = null;
  for (const month of months) {
    const run = runs.at(-1);
    if (run !== undefined && monthNumber(month) === next) run.count += 1;
    else runs.push({from: isoMonthOf(month), count: 1});
    next = monthNumber(month) + 1;
  }
  return runs;
}

/** The calendar months of `year` with 16 days or more in `pieces`. */
function monthsAroundGaps(
  year: SchemeYearEnd, pieces: readonly ClosedSpan[],
): Date[] {
  return monthsOf(isoMonthOf(schemeYearStartDate(year)), MONTHS_PER_YEAR)
    .filter((opens) =>
      daysServedIn(opens, pieces) >= PART_MONTH_COUNTS_AT_DAYS);
}

/** The days of the calendar month opening on `opens` that were served. */
function daysServedIn(opens: Date, pieces: readonly ClosedSpan[]): number {
  let days = 0;
  for (let day = opens; day.getMonth() === opens.getMonth();
    day = dayAfter(day)) {
    const served = pieces.some(({from, to}) =>
      isoToDate(from) <= day && day <= isoToDate(to));
    if (served) days += 1;
  }
  return days;
}
