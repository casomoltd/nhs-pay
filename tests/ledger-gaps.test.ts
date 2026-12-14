/**
 * A 2015 Section pot over service with gaps in it: SI 2015/94 Sch 9 paras
 * 2, 3 and 18 (SA-136). Pay is £54,000, so a whole year's slice is £1,000,
 * and prices are flat, so a year in service rises 1.5% and a year after
 * leaving not at all. Every figure is worked by hand from those two. The
 * member is invented.
 */
import {describe, expect, it} from 'vitest';
import {isoDate, isoMonth, isoToDate} from '../src/iso-date.js';
import {buildPayPath} from '../src/pay-path.js';
import {flatPay} from '../src/pension/earnings.js';
import type {PayIn} from '../src/pension/earnings.js';
import {buildLedger} from '../src/pension/ledger.js';
import type {LedgerYear, MemberLedger} from '../src/pension/ledger.js';
import {createPrices} from '../src/pension/prices.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {seedFromJoinDate} from '../src/pension/seed.js';
import {restoredOnReturn} from '../src/pension/uplift.js';
import type {Span} from '../src/span.js';
import {spanOf} from './helpers.js';

const TODAY = new Date(2026, 8, 23);
const FLAT_PRICES = createPrices(0, TODAY);
const SALARY = 54_000;
const IN_SERVICE = 1.015;

/** The pot over some spells of service, walked through 2030. */
function walkOver(
  served: readonly Span[], payIn: PayIn = flatPay(SALARY),
): MemberLedger {
  const last = served[served.length - 1];
  return buildLedger({
    seed: seedFromJoinDate(isoToDate(served[0].from)),
    payIn,
    exitDate: last.to === null ? null : isoToDate(last.to),
    served,
    drawnInFull: null,
    withdrawals: [],
    prices: FLAT_PRICES,
    through: schemeYearEnd(2030),
  });
}

const rowEnding = ({years}: MemberLedger, year: number): LedgerYear => {
  const row = years.find((r) => r.schemeYearEnd === year);
  if (row === undefined) throw new Error(`no row ending ${year}`);
  return row;
};

describe('a gap the member comes back from (Sch 9 para 18)', () => {
  // Two years, then five away to the day, then back.
  const ledger = walkOver([
    spanOf('2016-04-01', '2018-03-31'), spanOf('2023-04-01', null),
  ]);
  const atLeaving = 1_000 * IN_SERVICE + 1_000;

  it('earns nothing and rises at the in-service rate every year', () => {
    for (const year of [2019, 2020, 2021, 2022, 2023]) {
      expect(rowEnding(ledger, year)).toMatchObject({
        phase: 'active', earned: 0, pensionableEarnings: null,
        earningsBasis: 'none', leaverAdjustment: null,
        uplift: {percent: 1.5},
      });
    }
    expect(ledger.closingAt(schemeYearEnd(2023)))
      .toBeCloseTo(atLeaving * IN_SERVICE ** 5, 9);
  });

  it('carries on building after it', () => {
    expect(rowEnding(ledger, 2024).earned).toBeCloseTo(1_000, 9);
    expect(ledger.closingAt(schemeYearEnd(2024)))
      .toBeCloseTo(atLeaving * IN_SERVICE ** 6 + 1_000, 9);
  });

  it('leaves no leaver adjustment on the year they first left', () => {
    expect(rowEnding(ledger, 2018).leaverAdjustment).toBeNull();
    expect(ledger.closingAt(schemeYearEnd(2018))).toBeCloseTo(atLeaving, 9);
  });
});

describe('a member still building', () => {
  it('needs no leaving date', () => {
    const ledger = walkOver([spanOf('2025-04-01', null)]);
    expect(ledger.years.map((row) => row.phase))
      .toEqual(Array(5).fill('active'));
    expect(ledger.years.every((row) => row.leaverAdjustment === null))
      .toBe(true);
  });
});

describe('a leave and a return inside one scheme year', () => {
  it('pays for the months served on both sides, and adjusts nothing', () => {
    // April to August and November to March: ten months.
    const row = rowEnding(walkOver([
      spanOf('2024-04-01', '2025-08-31'), spanOf('2025-11-01', null),
    ]), 2026);
    expect(row.earned).toBeCloseTo(1_000 * 10 / 12, 9);
    expect(row.leaverAdjustment).toBeNull();
    expect(row.closing).toBeCloseTo(1_000 * IN_SERVICE + 1_000 * 10 / 12, 9);
  });

  it('counts a month split by the gap once', () => {
    const monthsIn = (...served: readonly Span[]) =>
      rowEnding(walkOver(served), 2026).earned * 12 / 1_000;
    // A day off on 16 July. July has 30 days served between its two sides
    // and neither has 16, so counted apart it would be lost. September is
    // away altogether: April to August, and October.
    expect(monthsIn(
      spanOf('2025-04-01', '2025-07-15'), spanOf('2025-07-17', '2025-08-31'),
      spanOf('2025-10-01', '2025-10-31'),
    )).toBeCloseTo(6, 9);
    // A day off on 21 July, and gone on 10 September: April to August. Each
    // side rounded up to whole months would count July twice.
    expect(monthsIn(
      spanOf('2025-04-01', '2025-07-20'), spanOf('2025-07-22', '2025-09-10'),
    )).toBeCloseTo(5, 9);
  });

  it('adjusts once on the final leaving, counting the gap as service', () => {
    // Away July to September 2025, gone for good on 31 December. Six months
    // of pay, and nine for the adjustment: para 3(1) counts from the
    // beginning of the leaving year, and para 2 takes the break as service.
    const ledger = walkOver([
      spanOf('2024-04-01', '2025-06-30'), spanOf('2025-10-01', '2025-12-31'),
    ]);
    const row = rowEnding(ledger, 2026);
    expect(row.earned).toBeCloseTo(500, 9);
    expect(row.leaverAdjustment).toMatchObject({months: 9, percent: 1.125});
    expect(row.closing)
      .toBeCloseTo((1_000 * IN_SERVICE + 500) * 1.01125, 9);
    expect(rowEnding(ledger, 2027).uplift?.percent).toBe(0);
  });

  it('takes a salary sacrifice only in the months served', () => {
    // £510 a month all year, away July to September: nine payslips.
    const path = buildPayPath(isoDate('1950-01-01'), {
      declared: [],
      current: {todaysMoney: SALARY, asAt: isoDate('2026-09-23')},
      ladder: null, partTime: false, statedBeforeSacrifice: [],
      sacrifices: [{
        monthlyCash: 510, from: isoMonth('2025-04'), to: isoMonth('2026-03'),
      }],
    }, FLAT_PRICES);
    const row = rowEnding(walkOver([
      spanOf('2025-04-01', '2025-06-30'), spanOf('2025-10-01', null),
    ], (year, paid) => path.payForMonths(year, paid)), 2026);
    expect(row.pensionableEarnings)
      .toBeCloseTo(SALARY * 9 / 12 - 9 * 510, 6);
  });
});

describe('service that is not one walk\'s', () => {
  it('is refused where a gap starts another pot', () => {
    expect(() => walkOver([
      spanOf('2016-04-01', '2018-03-31'), spanOf('2023-04-02', null),
    ])).toThrow(/more than five years/);
  });

  it('is refused where it disagrees with the leaving', () => {
    expect(() => buildLedger({
      seed: seedFromJoinDate(new Date(2024, 3, 1)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2026, 2, 31),
      served: [spanOf('2024-04-01', null)],
      drawnInFull: null,
      withdrawals: [],
      prices: FLAT_PRICES,
      through: schemeYearEnd(2030),
    })).toThrow(/service to null, leaving on 2026-03-31/);
  });
});

describe('a balance stated during a gap the member came back from', () => {
  it('loses the adjustment and swaps each rise for the higher one', () => {
    // Left 30 September 2020, stated at 31 March 2023, 2% CPI throughout.
    // The adjustment was 3.5% x 6/12. The April 2021 rise was 2% x 6/12 and
    // the April 2022 rise 2%; each becomes 3.5%.
    const ratio = restoredOnReturn(
      {lastDay: new Date(2020, 8, 30), months: 6}, schemeYearEnd(2023),
      createPrices(0.02, TODAY),
    );
    expect(ratio).toBeCloseTo(
      1 / 1.0175 * (1.035 / 1.01) * (1.035 / 1.02), 12);
  });
});
