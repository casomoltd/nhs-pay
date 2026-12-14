/**
 * Final pay: each legacy section's measure of a member's pay, in today's
 * money, back from the last day of their service.
 *
 * It is measured in one of two ways. A member in the scheme for all the
 * years a measure looks back over has the 12 months ending on each
 * anniversary of leaving, blended from the scheme years they straddle
 * (`yearsTo`). Where a gap falls inside those years, or the service is
 * shorter than they are, the days in the scheme are counted instead, 365 to
 * a year (`payInService`). The two agree where the scheme years compared
 * have 365 days. A 29 February in one parts them by a little, so neither
 * stands in for the other.
 *
 * What a pension is worth on it is `final-salary.ts`'s.
 */
import {dayAfter, daysBefore, daysBetween, yearsBefore} from '../dates.js';
import {invariant} from '../errors.js';
import {isoDateOf, isoToDate} from '../iso-date.js';
import type {PayPath} from '../pay-path.js';
import {
  schemeYearAfter, schemeYearEnd, schemeYearEndDate, schemeYearEndFor,
  schemeYearStartDate,
} from '../pension/scheme-year.js';
import type {SchemeYearEnd} from '../pension/scheme-year.js';
import {between, since, stretchesOf} from '../span.js';
import type {ClosedSpan} from '../span.js';

/** Up to 365 days of service: fewer only where it runs out. Its pay and its
 *  deductions are kept apart until the whole of it is added up, since a few
 *  days at one side of a gap can hold a whole month's deduction. */
interface ServedYear extends ServedPay {
  readonly days: number;
  /** The last of those days. */
  readonly to: Date;
}

/** Whole-time pay for some days of service (`PayPath.wholeTimePay`). */
interface ServedPay {
  /** In today's money, before any salary sacrifice. */
  readonly paid: number;
  /** The salary sacrifice of the months mostly inside the same days, so a
   *  month is counted once, on the side of a gap it mostly falls: our
   *  approximation. */
  readonly sacrificed: number;
}

/** SI 1995/300 reg C1(6): the last year and "the 2 consecutive years
 *  immediately preceding" it. */
const BEST_SINGLE_OF_YEARS = 3;
/** SI 2008/653 reg 2.A.10(5)(b) and (6): "1095 days" and "10 years". */
const CONSECUTIVE_YEARS = 3;
const CONSECUTIVE_WITHIN_YEARS = 10;
/** A year of service in days, as both regulations count one. */
const DAYS_PER_SERVICE_YEAR = 365;

/** The 1995 Section's final pay over `service`, whether or not it was in
 *  the scheme for all three years. */
export function bestSingleOver(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  return inServiceForLast(BEST_SINGLE_OF_YEARS, service)
    ? bestSingleOf3(payPath, leavingOf(service))
    : bestSingleServed(payPath, service);
}

/**
 * The 1995 Section's final pay for the part a partial retirement takes:
 * "pensionable pay in respect of the year immediately preceding the day on
 * which the reduction in the member's pensionable pay takes effect" (SI
 * 1995/300 reg C1(6B), SA-134). One year, and never the best of three.
 * `service` ends the day before that one.
 */
export function yearBeforePayCut(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  return inServiceForLast(1, service)
    ? yearsTo(payPath, leavingOf(service), 1)[0]
    : lastYearServed(payPath, service);
}

/** The 2008 Section's final pay over `service`, whether or not it was in
 *  the scheme for all ten years. */
export function bestMeanOver(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  return inServiceForLast(CONSECUTIVE_WITHIN_YEARS, service)
    ? meanOf3ConsecutiveIn10(payPath, leavingOf(service))
    : meanServed(payPath, service);
}

/**
 * The 1995 Section's measure: the best single year of the last three,
 * each year the 12 months ending on a leaving anniversary. SI 1995/300
 * reg C1(6): "final year's pensionable pay" is "pensionable pay in
 * respect of the member's last year of pensionable employment, ending on
 * the date the member ceases to be in such employment", unless "pensionable
 * pay was greater in either or both of the 2 consecutive years immediately
 * preceding the last year". For a member in the scheme throughout them;
 * `bestSingleServed` is for anyone else.
 */
export function bestSingleOf3(payPath: PayPath, leaving: Date): number {
  return Math.max(...yearsTo(payPath, leaving, BEST_SINGLE_OF_YEARS));
}

/**
 * The 2008 Section's measure: the best average of three consecutive
 * years in the last ten, measured back from leaving, each "revalued to
 * current terms", which a path already in today's money is. SI 2008/653
 * reg 2.A.10(5)(b) compares "the period of 1095 days immediately
 * preceding the relevant day (Period 1)", then "the period of 1095 days
 * which overlaps Period 1 by 730 days (Period 2)", "and so on", and
 * 2.A.10(6) takes the one that begins "within the period of 10 years
 * ending with the relevant day" with the highest pay; for a leaver,
 * 2.A.10(5)(a)(i) makes the relevant day "the day on which the member's
 * active membership ceases". For a member in the scheme throughout the ten
 * years; `meanServed` is for anyone else.
 */
export function meanOf3ConsecutiveIn10(
  payPath: PayPath, leaving: Date,
): number {
  // Three consecutive years starting inside the last ten can begin at any
  // of the eight latest offsets back from leaving.
  const windowsInside = CONSECUTIVE_WITHIN_YEARS - CONSECUTIVE_YEARS + 1;
  const years = yearsTo(payPath, leaving, CONSECUTIVE_WITHIN_YEARS);
  let best = 0;
  for (let back = 0; back < windowsInside; back++) {
    const sum = years.slice(back, back + CONSECUTIVE_YEARS)
      .reduce((a, b) => a + b, 0);
    best = Math.max(best, sum / CONSECUTIVE_YEARS);
  }
  return best;
}

/**
 * The 1995 Section's measure over `service`: the best of its last three
 * years, or for less than a year of it, its pay over "number of days
 * pensionable employment × 365" (SI 1995/300 reg C1(6)(b), SA-134).
 *
 * That the years before the last are years in the scheme, skipping a gap,
 * is the library's reading. C1(6)(a) says "the 2 consecutive years
 * immediately preceding the last year" and nothing about a gap in them.
 */
export function bestSingleServed(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  const years = payInService(payPath, service, BEST_SINGLE_OF_YEARS);
  const whole = wholeYears(years);
  return whole.length === 0
    ? annualRate(years)
    : Math.max(...whole.map((year) => annualRate([year])));
}

/** The pay of the last year of `service` and no other, or of all of it as a
 *  year's where it is shorter (`bestSingleServed`). */
export function lastYearServed(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  return annualRate(payInService(payPath, service, 1));
}

/**
 * The 2008 Section's measure over `service`: the best average of three
 * consecutive years in the last ten (SI 2008/653 reg 2.A.10, SA-135). The
 * three are counted "disregarding any breaks" (paragraph (8)), and the ten
 * are not, so they run on the calendar. With less than 1,095 days of
 * service in the ten, it is the pay for that service, "divided by the
 * number of days in that period and multiplied by 365" (paragraph (7)).
 */
export function meanServed(
  payPath: PayPath, service: readonly ClosedSpan[],
): number {
  const opens = dayAfter(
    yearsBefore(leavingOf(service), CONSECUTIVE_WITHIN_YEARS));
  const inside = service.flatMap((span) => since(span, opens) ?? []);
  const years = payInService(payPath, inside, CONSECUTIVE_WITHIN_YEARS);
  const whole = wholeYears(years);
  if (whole.length < CONSECUTIVE_YEARS) return annualRate(years);
  return Math.max(...whole
    .slice(CONSECUTIVE_YEARS - 1)
    .map((_, i) => annualRate(whole.slice(i, i + CONSECUTIVE_YEARS))));
}

/** Whether the member was in the scheme, with no gap, for the `count` years
 *  to the last day of `service`. */
function inServiceForLast(
  count: number, service: readonly ClosedSpan[],
): boolean {
  const opens = dayAfter(yearsBefore(leavingOf(service), count));
  const stretch = stretchesOf(service).at(-1);
  return stretch !== undefined && isoToDate(stretch.from) <= opens;
}

/** The last day of `service`, which its final pay is measured back from. */
function leavingOf(service: readonly ClosedSpan[]): Date {
  const last = service.at(-1);
  invariant(last !== undefined, 'final pay over no service');
  return isoToDate(last.to);
}

/**
 * Pay less the salary sacrifice taken from it. Each scheme year's sacrifice
 * fits its pay, or the path refused it. Pay here is even by day and
 * deductions fall by month, so a year of very uneven pay can still net
 * below nothing, which has no meaning as final pay and is not modelled.
 */
function afterSacrifice(
  before: number, sacrificed: number, to: Date,
): number {
  if (sacrificed > before) {
    throw new RangeError(
      `final pay: deductions exceed the ${before} measured to ${
        to.toDateString()}`,
    );
  }
  return before - sacrificed;
}

/**
 * The pay of the `count` years of 12 months ending on `leaving`, then on
 * each anniversary before it, latest first, in today's money. Both
 * regulations measure from the leaving date, while the path holds pay by
 * scheme year (1 April to 31 March), so each measured year takes the
 * share of the scheme year it ends in that has run by the leaving date
 * and the rest from the scheme year before, pay being even across a
 * year. The share counts the scheme year's own days, 365 or 366, so a
 * leaving on 31 March takes that scheme year whole and the year before
 * is not read at all. Two parts are this library's reading, each at most
 * a day in a year: anniversary years where 2.A.10 counts 1095-day
 * periods, and one share, from the leaving year, for every year back.
 * NHSBSA's own worked example splits each reported year's pay by days
 * across the reference years in the same way: "NHSBSA, Total Reckonable
 * Pay factsheet, 2008 Section, V4" (#sa-73), see docs/source-archive.md.
 *
 * A salary sacrifice is not even across a year, so it is not blended:
 * each measured year loses the deductions of its own twelve months,
 * ending with the last month counted at leaving. A deduction after
 * leaving is never read.
 *
 * It is whole-time pay throughout, so a member who works fewer hours after
 * a partial retirement keeps the final pay of the job
 * (`PayPath.wholeTimePay`).
 */
function yearsTo(payPath: PayPath, leaving: Date, count: number): number[] {
  const last = schemeYearEndFor(leaving);
  const opened = schemeYearStartDate(last);
  const daysIn = daysBetween(opened, schemeYearStartDate(schemeYearAfter(last)));
  const share = (daysBetween(opened, leaving) + 1) / daysIn;
  const payOver = (year: SchemeYearEnd, from: Date, to: Date) =>
    payPath.wholeTimePay(year, between(isoDateOf(from), isoDateOf(to)));
  /** Pay in a scheme year up to the leaving day's anniversary in it. */
  const payTo = (back: number) => {
    const year = schemeYearEnd(last - back);
    return payOver(
      year, schemeYearStartDate(year), yearsBefore(leaving, back));
  };
  /** And from the day after. */
  const payAfter = (back: number) => {
    const year = schemeYearEnd(last - back);
    return payOver(
      year, dayAfter(yearsBefore(leaving, back)), schemeYearEndDate(year));
  };
  const leftOnYearEnd = share === 1;
  return Array.from({length: count}, (_, back) => {
    const ending = payTo(back);
    if (leftOnYearEnd) {
      return afterSacrifice(
        ending.beforeSacrifice, ending.sacrificed, leaving);
    }
    const opening = payAfter(back + 1);
    return afterSacrifice(
      share * ending.beforeSacrifice + (1 - share) * opening.beforeSacrifice,
      ending.sacrificed + opening.sacrificed, leaving);
  });
}

/** The last `count` years of `service`, latest first: 365 days in the
 *  scheme each, so a year can take days from both sides of a gap. */
function payInService(
  payPath: PayPath, service: readonly ClosedSpan[], count: number,
): ServedYear[] {
  const years: ServedYear[] = [];
  let year = nothingServed(leavingOf(service));
  for (const {from, to} of [...service].reverse()) {
    let day = isoToDate(to);
    while (years.length < count && day >= isoToDate(from)) {
      const left = daysBetween(isoToDate(from), day) + 1;
      const taken = Math.min(left, DAYS_PER_SERVICE_YEAR - year.days);
      const piece = between(
        isoDateOf(daysBefore(day, taken - 1)), isoDateOf(day));
      const {paid, sacrificed} = paidOver(payPath, piece);
      year = {
        days: year.days + taken,
        paid: year.paid + paid,
        sacrificed: year.sacrificed + sacrificed,
        to: year.days === 0 ? day : year.to,
      };
      day = daysBefore(day, taken);
      if (year.days === DAYS_PER_SERVICE_YEAR) {
        years.push(year);
        year = nothingServed(day);
      }
    }
  }
  return year.days > 0 ? [...years, year] : years;
}

function nothingServed(to: Date): ServedYear {
  return {days: 0, paid: 0, sacrificed: 0, to};
}

function wholeYears(years: readonly ServedYear[]): ServedYear[] {
  return years.filter((year) => year.days === DAYS_PER_SERVICE_YEAR);
}

/** Pay as a year's, over all the days it was paid for, once each year's
 *  deductions are off it. What is left of a year at the far end has no year
 *  of its own to be set against, so it is added to the one after it. */
function annualRate(years: readonly ServedYear[]): number {
  const whole = wholeYears(years);
  const short = years.find((year) => !whole.includes(year));
  const last = whole.at(-1);
  const checked = short === undefined || last === undefined ? years : [
    ...whole.slice(0, -1),
    {
      days: last.days + short.days, paid: last.paid + short.paid,
      sacrificed: last.sacrificed + short.sacrificed, to: last.to,
    },
  ];
  const pay = checked.reduce((sum, {paid, sacrificed, to}) =>
    sum + afterSacrifice(paid, sacrificed, to), 0);
  const days = checked.reduce((sum, year) => sum + year.days, 0);
  return pay / days * DAYS_PER_SERVICE_YEAR;
}

/** Whole-time pay for a run of days, at each scheme year's pay over 365, and
 *  the salary sacrifice still to come off it. Steady pay is then the same
 *  final pay whether or not a leap day falls in the year. */
function paidOver(payPath: PayPath, span: ClosedSpan): ServedPay {
  let paid = 0;
  let sacrificed = 0;
  const to = isoToDate(span.to);
  const last = schemeYearEndFor(to);
  let opens = isoToDate(span.from);
  for (let year = schemeYearEndFor(opens); year <= last;
    year = schemeYearAfter(year)) {
    const closes = year === last ? to : schemeYearEndDate(year);
    const days = daysBetween(opens, closes) + 1;
    const pay = payPath.wholeTimePay(
      year, between(isoDateOf(opens), isoDateOf(closes)));
    paid += pay.beforeSacrifice * days / DAYS_PER_SERVICE_YEAR;
    sacrificed += pay.sacrificed;
    opens = dayAfter(closes);
  }
  return {paid, sacrificed};
}
