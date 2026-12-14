/**
 * The months a scheme year is paid for, split by the partial retirements in
 * it: each belongs to one part, whichever days the member was away and
 * whichever day of a month a partial retirement falls on. Counted here from
 * the days served, over invented years drawn from a fixed seed.
 */
import {describe, expect, it} from 'vitest';
import {daysBetween, monthsOf} from '../src/dates.js';
import type {PaidMonths} from '../src/dates.js';
import {
  isoDate, isoDateOf, isoMonth, isoMonthOf, isoToDate,
} from '../src/iso-date.js';
import {monthsPaidByPart} from '../src/pension/served.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {between} from '../src/span.js';
import type {Span} from '../src/span.js';

const YEAR = schemeYearEnd(2027);
const MONTHS = monthsOf(isoMonth('2026-04'), 12);
const day = (iso: string) => isoToDate(isoDate(iso));
const CLOSES = day('2027-03-31');
const JOINED = day('2016-04-01');

/** Whole numbers below `n`, the same ones on every run. */
function numbers(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor(state / 2 ** 32 * n);
  };
}

const later = (from: Date, days: number) =>
  new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);

/** Days served in the calendar month opening on `opens`. */
function servedIn(opens: Date, served: readonly Span[]): number {
  const closes = later(
    new Date(opens.getFullYear(), opens.getMonth() + 1, 1), -1);
  return served.reduce((sum, {from, to}) => {
    const first = Math.max(isoToDate(from).getTime(), opens.getTime());
    const last = Math.min(
      (to === null ? closes : isoToDate(to)).getTime(), closes.getTime());
    return last < first
      ? sum
      : sum + daysBetween(new Date(first), new Date(last)) + 1;
  }, 0);
}

/** Service since 2016, away up to `breaks` times in the year, with a partial
 *  retirement counted to a day after some of the returns. */
function inventedYear(below: (n: number) => number, breaks: number) {
  const served: Span[] = [];
  const lastDays: Date[] = [];
  let from = JOINED;
  let on = later(day('2026-04-01'), below(60));
  for (let i = 0; i < breaks; i++) {
    const left = later(on, below(90));
    const back = later(left, 2 + below(60));
    if (back >= CLOSES) break;
    served.push(between(isoDateOf(from), isoDateOf(left)));
    from = back;
    on = later(back, below(45));
    if (below(3) > 0 && on < CLOSES) {
      lastDays.push(on);
      on = later(on, 1);
    }
  }
  served.push(between(isoDateOf(from), null));
  return {served, lastDays};
}

const monthsIn = (runs: readonly PaidMonths[]) =>
  runs.flatMap(({from, count}) => monthsOf(from, count).map(isoMonthOf));

describe('the months of a year with partial retirements in it', () => {
  it('are each in one part where 16 days or more were served, and in none '
    + 'where fewer were', () => {
    const below = numbers(2026);
    for (let i = 0; i < 400; i++) {
      const {served, lastDays} = inventedYear(below, 1 + below(3));
      const counted = monthsPaidByPart(YEAR, served, lastDays)
        .flatMap(monthsIn);
      const times = MONTHS.map((month) =>
        counted.filter((each) => each === isoMonthOf(month)).length);
      const due = MONTHS.map((month) =>
        servedIn(month, served) >= 16 ? 1 : 0);
      const told = JSON.stringify({served, lastDays});
      expect(times, told).toEqual(due);
    }
  });

  it('are all twelve for someone there all year', () => {
    const served = [between(isoDateOf(JOINED), null)];
    for (const lastDays of [['2026-04-16'], ['2026-04-15', '2027-02-16']]) {
      const parts = monthsPaidByPart(YEAR, served, lastDays.map(day));
      expect(parts.flatMap(monthsIn)).toEqual(MONTHS.map(isoMonthOf));
    }
  });
});
