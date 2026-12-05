// The pay-year rules a consumer asks of the award and source tables: when a
// pay year starts, whether a document landed after that and left arrears,
// and how many months of back pay a late award's first payslip carries.

import {describe, expect, it} from 'vitest';
import {payYear} from '@casomoltd/paye-calc';
import {backdatedMonths, paidInArrears} from '../src/index.js';
import type {PayAward} from '../src/index.js';
import {monthsBetween} from '../src/dates.js';
import {isoDate, isoMonth} from '../src/iso-date.js';
import {payYearStartDate} from '../src/pay-year.js';

describe('payYearStartDate', () => {
  it('is 1 April of the year the pay year opens in, not 6 April', () => {
    const start = payYearStartDate(payYear('2026-27'));
    expect([start.getFullYear(), start.getMonth(), start.getDate()])
      .toEqual([2026, 3, 1]);
  });
});

describe('paidInArrears', () => {
  it('owes arrears on a circular issued months into its year', () => {
    // HSC (AfC) 06/2025, Northern Ireland's 2025-26 AfC pay arrangements,
    // dated 3 December 2025 on its cover (#sa-52).
    expect(paidInArrears(isoDate('2025-12-03'), payYear('2025-26')))
      .toBe(true);
  });

  it('owes none on a circular issued before its year began', () => {
    // PCS(AFC)2026/1, which prints Scotland's 2026-27 AfC scales, issued
    // 23 January 2026 (#sa-13).
    expect(paidInArrears(isoDate('2026-01-23'), payYear('2026-27')))
      .toBe(false);
  });

  it('owes none on a circular issued on 1 April itself', () => {
    // PCS(DD)2026/01, Scotland's 2026-27 medical and dental circular,
    // issued 1 April 2026 (#sa-07).
    expect(paidInArrears(isoDate('2026-04-01'), payYear('2026-27')))
      .toBe(false);
  });
});

describe('monthsBetween', () => {
  it('counts whole calendar months, across a year end', () => {
    expect(monthsBetween(isoMonth('2026-04'), isoMonth('2026-09'))).toBe(5);
    expect(monthsBetween(isoMonth('2026-11'), isoMonth('2027-02'))).toBe(3);
    expect(monthsBetween(isoMonth('2026-04'), isoMonth('2026-04'))).toBe(0);
  });

  it('refuses an end before the start', () => {
    expect(() => monthsBetween(isoMonth('2026-09'), isoMonth('2026-04')))
      .toThrow(/2026-04 is before 2026-09/);
  });
});

describe('backdatedMonths', () => {
  const award = (expectedInPay?: string): PayAward => ({
    effectiveFrom: isoDate('2026-04-01'),
    ...(expectedInPay ? {expectedInPay: isoMonth(expectedInPay)} : {}),
  }) as PayAward;

  it('counts April to August for an award landing in September: five', () => {
    expect(backdatedMonths(award('2026-09'))).toBe(5);
  });

  it('counts nothing where no landing month was published', () => {
    expect(backdatedMonths(award())).toBeUndefined();
  });

  it('counts across a year end', () => {
    expect(backdatedMonths(award('2027-01'))).toBe(9);
  });

  it('refuses a landing month before the award took effect', () => {
    expect(() => backdatedMonths(award('2026-03')))
      .toThrow(/2026-03 is before 2026-04/);
  });
});
