/**
 * A run of days, and the gap between two of them: the one shape every
 * stretch of service takes, and the one place a gap is measured and service
 * is split at one. What a gap of a given length does is each rule's own,
 * where that rule is.
 */
import {addMonthsClamped, dayAfter, dayBefore} from './dates.js';
import {invariant} from './errors.js';
import {isoDateOf, isoToDate} from './iso-date.js';
import type {IsoDate} from './iso-date.js';

/** A run of days, both ends included. */
export interface Span {
  readonly from: IsoDate;
  /** Null while it is still going. */
  readonly to: IsoDate | null;
}

/** A run of days that has ended. */
export interface ClosedSpan extends Span {
  readonly to: IsoDate;
}

/** A length of time in calendar months, as the scheme's rules count one:
 *  12 months, or the 60 of five years. */
export interface Duration {
  readonly months: number;
}

/** The length the rules about leaving a section for good turn on. Final pay
 *  and a legacy section's two years' service turn on 12 months instead
 *  (`sections/runs.ts`). Which rule counts a gap of exactly this length is
 *  that rule's own: the bar on a return does
 *  (`movedByGap`), and the remedy, the final salary link and the 2015
 *  Section's account don't (`disqualifies`, `linkedTo`, `closesThePot`). */
export const FIVE_YEARS: Duration = {months: 60};

/** The run of days from one to another, or from one and still going.
 *  Throws RangeError for an end before its start. */
export function between(from: IsoDate, to: IsoDate): ClosedSpan;
export function between(from: IsoDate, to: IsoDate | null): Span;
export function between(from: IsoDate, to: IsoDate | null): Span {
  if (to !== null && isoToDate(to) < isoToDate(from)) {
    throw new RangeError(`a span from ${from} cannot end on ${to}`);
  }
  return {from, to};
}

/** The run of days `lasts` long that ends on `day`. */
export function endingOn(day: Date, {months}: Duration): ClosedSpan {
  return between(
    isoDateOf(dayAfter(addMonthsClamped(day, -months))), isoDateOf(day));
}

/** The days between two spans in date order; null where one runs straight
 *  into the next. Every rule about a gap reads this one function. */
export function gapBetween(earlier: Span, later: Span): ClosedSpan | null {
  invariant(earlier.to !== null, 'a gap after a span still going');
  const opens = dayAfter(isoToDate(earlier.to));
  const resumes = isoToDate(later.from);
  invariant(opens <= resumes, `${later.from} is before ${earlier.to} ended`);
  return opens.getTime() === resumes.getTime()
    ? null
    : between(isoDateOf(opens), isoDateOf(dayBefore(resumes)));
}

/** The gaps between spans in date order, where there is one. */
export function gapsIn(spans: readonly Span[]): ClosedSpan[] {
  return spans.slice(1).flatMap((span, i) => {
    const gap = gapBetween(spans[i], span);
    return gap === null ? [] : [gap];
  });
}

/** Spans in date order with each run straight into the next made one: the
 *  continuous stretches, with a gap between every two. */
export function stretchesOf(spans: readonly Span[]): Span[] {
  const stretches: Span[] = [];
  for (const span of spans) {
    const last = stretches.at(-1);
    const runsOn = last !== undefined && gapBetween(last, span) === null;
    if (runsOn) stretches.pop();
    stretches.push(runsOn ? between(last.from, span.to) : span);
  }
  return stretches;
}

/** Items in date order, in groups: an item starts a group of its own
 *  wherever `splits` says so of it and the one before. No group is empty. */
export function groupsSplitBy<T>(
  items: readonly T[], splits: (earlier: T, later: T) => boolean,
): [T, ...T[]][] {
  const groups: [T, ...T[]][] = [];
  for (const item of items) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (group === undefined || previous === undefined
      || splits(previous, item)) {
      groups.push([item]);
    } else {
      group.push(item);
    }
  }
  return groups;
}

/** Whether a gap is `lasts` or longer: "five years or more". */
export function lastsAtLeast(gap: ClosedSpan, lasts: Duration): boolean {
  return isoToDate(gap.to) >= lastDayOf(gap.from, lasts);
}

/** Whether a gap is longer than `lasts`, so one of exactly that length is
 *  not: "a period longer than 5 years". */
export function lastsLongerThan(gap: ClosedSpan, lasts: Duration): boolean {
  return isoToDate(gap.to) > lastDayOf(gap.from, lasts);
}

/** The part of a span on or before `day`; null where it starts after. */
export function upTo(span: Span, day: Date): ClosedSpan | null {
  if (isoToDate(span.from) > day) return null;
  const endsFirst = span.to !== null && isoToDate(span.to) <= day;
  return between(span.from, endsFirst ? span.to : isoDateOf(day));
}

/** The part of a span on or after `day`; null where it ends before. */
export function since(span: ClosedSpan, day: Date): ClosedSpan | null;
export function since(span: Span, day: Date): Span | null;
export function since(span: Span, day: Date): Span | null {
  if (span.to !== null && isoToDate(span.to) < day) return null;
  return isoToDate(span.from) >= day
    ? span
    : between(isoDateOf(day), span.to);
}

/** The last day of a length of time that starts on `from`. */
function lastDayOf(from: IsoDate, {months}: Duration): Date {
  return dayBefore(addMonthsClamped(isoToDate(from), months));
}
