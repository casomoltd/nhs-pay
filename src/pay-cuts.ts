/**
 * The hours a member gives up to retire partially, and the level each cut
 * leaves them at: 1 with no cut, 0.8 on four fifths of the hours. Pay falls
 * with the hours and the whole-time rate doesn't, so `pay-path.ts` multiplies
 * by a level for pay received and divides by it for whole-time pay. Whether a
 * cut allows a partial retirement is `member/partial.ts`'s.
 */
import {
  dayBefore, daysBetween, monthAfterLastCounted, MONTHS_PER_YEAR, monthsOf,
} from './dates.js';
import type {PaidMonths} from './dates.js';
import {isoMonthOf, isoToDate} from './iso-date.js';
import {schemeYearEndFor} from './pension/scheme-year.js';
import type {SchemeYearEnd} from './pension/scheme-year.js';
import type {ClosedSpan} from './span.js';

/** One cut, each side of it a share of the hours the member worked with no
 *  cut at all, above nought. */
export interface PayCut {
  /** The first day on the lower hours. */
  readonly on: Date;
  /** The average over the 12 months before it. */
  readonly before: number;
  /** From that day. */
  readonly after: number;
}

/** The most a member's pay may be, over what it was in the 12 months before
 *  a partial retirement, on the day and for 12 months from it: "90% or less"
 *  (SI 1995/300 regs E5A(1)(c) and E5B(1)(b), SA-134; SI 2008/653 regs
 *  2.D.5(1)(d) and 2.D.6(1)(b), SA-135; SI 2015/94 regs 84(2)(a) and
 *  86(2)(a), SA-136). The same share holds for hours, at one rate of pay. */
export const MOST_PAY_KEPT = 0.9;

/** The level of hours on a day. `cuts` are in date order throughout. */
export function levelOn(cuts: readonly PayCut[], day: Date): number {
  return cuts.filter(({on}) => on <= day).at(-1)?.after ?? 1;
}

/** The average level over a run of days, each counted alike. */
export function levelOverDays(
  cuts: readonly PayCut[], span: ClosedSpan,
): number {
  const from = isoToDate(span.from);
  const to = isoToDate(span.to);
  const inside = cuts.filter(({on}) => on > from && on <= to);
  if (inside.length === 0) return levelOn(cuts, from);
  let opens = from;
  let sum = 0;
  for (const {on} of inside) {
    sum += levelOn(cuts, opens) * daysBetween(opens, on);
    opens = on;
  }
  sum += levelOn(cuts, opens) * (daysBetween(opens, to) + 1);
  return sum / (daysBetween(from, to) + 1);
}

/** The average level over a run of months, each wholly on one side of a
 *  cut: a month is paid at the old rate where 16 days or more of it were.
 *  Our reading, borrowed from how the scheme counts service in a part month
 *  (`served.ts`): no source read here says how a cut inside a month is
 *  paid. */
export function levelOverMonths(
  cuts: readonly PayCut[], {from, count}: PaidMonths,
): number {
  if (cuts.length === 0) return 1;
  const byMonth = cuts.map((cut) => ({...cut, on: firstMonthOf(cut)}));
  const levels = monthsOf(from, count).map((month) => levelOn(byMonth, month));
  const steady = levels.every((level) => level === levels[0]);
  return steady
    ? levels.at(0) ?? 1
    : levels.reduce((sum, level) => sum + level, 0) / levels.length;
}

/** The scheme years that start after a cut and share a month with the 12
 *  from it: the ones whose whole figure says what the member was paid while
 *  the cut had to last. */
export function yearsHeldDown(cut: PayCut): SchemeYearEnd[] {
  const opens = firstMonthOf(cut);
  const months = monthsOf(isoMonthOf(opens), MONTHS_PER_YEAR);
  const years = new Set(months.map((month) => schemeYearEndFor(month)));
  const cutYear = schemeYearEndFor(dayBefore(opens));
  return [...years].filter((year) => year > cutYear);
}

/** The first month paid at the lower rate. */
function firstMonthOf({on}: PayCut): Date {
  return monthAfterLastCounted(dayBefore(on));
}
