/**
 * The 2008 Section: a pension of 1/60 of reckonable pay for each year of
 * membership, reckonable pay being the best average of three consecutive
 * years' pay in the last ten, a pension age of 65, no automatic lump sum,
 * and a late-retirement uplift. These are the rules of the NHS Pension
 * Scheme Regulations 2008 (SI 2008/653) as this library reads them; of
 * the regulations, only reckonable pay's reg 2.A.10 has been read at
 * source for these tests.
 *
 * Every expected figure is worked by hand from pay the test declares and a
 * factor transcribed from its published table, never from the library.
 */
import {describe, expect, it} from 'vitest';
import {isoDate, isoMonth} from '../src/iso-date.js';
import {memberBenefits, SECTIONS} from '../src/member/index.js';
import type {Member} from '../src/member/index.js';
import {buildPayPath, PAY_BASES} from '../src/pay-path.js';
import type {PayPath, Sacrifice} from '../src/pay-path.js';
import {createPrices} from '../src/pension/prices.js';
import {meanOf3ConsecutiveIn10} from '../src/sections/final-pay.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {drawTogether, spanOf} from './helpers.js';

/** A pay path from a table of scheme-year pay, for a measure to read. */
const pathOf = (pay: Readonly<Partial<Record<number, number>>>): PayPath => ({
  payFor: (year) => ({
    pay: readPay(pay, year), basis: PAY_BASES.declared, sacrificed: 0,
  }),
  payForMonths: () => {
    throw new RangeError('a final-salary measure reads whole years');
  },
  payBeforeSacrifice: (year) => readPay(pay, year),
  sacrificedOver: () => 0,
  wholeTimePay: (year) =>
    ({beforeSacrifice: readPay(pay, year), sacrificed: 0}),
});

function readPay(
  pay: Readonly<Partial<Record<number, number>>>, year: number,
): number {
  const amount = pay[year];
  if (amount === undefined) throw new RangeError(`no pay for ${year}`);
  return amount;
}

describe('reckonable pay', () => {
  // Leaving on 31 March 2031, the last ten years are the scheme years
  // ending 2022 to 2031; the three-year windows inside them end from 2024
  // to 2031.
  const LEFT = new Date(2031, 2, 31);
  const years = (from: number, amounts: number[]) =>
    Object.fromEntries(amounts.map((a, i) => [from + i, a]));

  it('is the best average of three consecutive years, not the latest', () => {
    // 2025-2027 average 40,000; every later window is lower.
    const pay = pathOf(years(2020, [
      30000, 30000, 30000, 30000, 30000,
      39000, 40000, 41000, 35000, 35000, 35000, 35000,
    ]));
    expect(meanOf3ConsecutiveIn10(pay, LEFT)).toBeCloseTo(40000, 9);
  });

  it('ignores a better window that ends outside the last ten years', () => {
    // 2019-2021 average 50,000, but 2021 is the eleventh year back.
    const pay = pathOf(years(2019, [
      50000, 50000, 50000, 20000, 20000, 20000, 20000,
      20000, 20000, 20000, 20000, 21000, 22000,
    ]));
    expect(meanOf3ConsecutiveIn10(pay, LEFT)).toBeCloseTo(21000, 9);
  });

  it('reads a window starting in the tenth year back', () => {
    // 2022-2024 is the earliest window inside ten years ending 2031.
    const pay = pathOf(years(2021, [
      90000, 45000, 45000, 45000, 20000, 20000,
      20000, 20000, 20000, 20000, 20000,
    ]));
    expect(meanOf3ConsecutiveIn10(pay, LEFT)).toBeCloseTo(45000, 9);
  });
});

describe('a 2008 Section member with a remedy window', () => {
  const TODAY = new Date(2026, 8, 23);
  // Invented: nobody is behind these figures. Joined and left on scheme
  // year boundaries so membership is whole years, and the ten scheme years
  // before leaving are declared, so reckonable pay is worked here.
  const declared = {
    2017: 30000, 2018: 31000, 2019: 36000, 2020: 37000, 2021: 38000,
    2022: 33000, 2023: 34000, 2024: 35000, 2025: 35000, 2026: 35000,
  };
  const member: Member = {
    dateOfBirth: isoDate('1975-01-01'),
    service: [
      {section: SECTIONS.s2008, span: spanOf('2009-04-01', '2022-03-31')},
      {section: SECTIONS.s2015, span: spanOf('2022-04-01', null)},
    ],
    pay: {
      declared: Object.entries(declared).map(([year, todaysMoney]) =>
        ({schemeYearEnd: schemeYearEnd(Number(year)), todaysMoney})),
      current: {todaysMoney: 35000, asAt: isoDate('2026-09-01')},
      ladder: null,
      partTime: false,
      sacrifices: [],
      statedBeforeSacrifice: [],
    },
    statement: null,
  };
  const benefits = memberBenefits(member, {assumedCpi: 0, pastYears: 'assumed'}, TODAY);

  it('states the 2008 Section\'s rules: sixtieths, 65, no lump sum, an uplift',
    () => {
      expect(benefits.remedy).toBe(true);
      expect(benefits.legacy).toEqual([{
        section: SECTIONS.s2008, pensionAge: 65, denominator: 60,
        automaticLumpSum: null, lateUplift: true,
      }]);
    });

  it('prices a late drawing from preserved benefits by hand', () => {
    const position = drawTogether(benefits, {
      leaving: isoDate('2026-03-31'),
      drawing: isoDate('2042-03-31'),
      basis: 'legacy-basis',
      cash: {kind: 'automatic-only'},
    });
    const [legacy] = position.awards;
    expect(legacy.section).toBe(SECTIONS.s2008);
    if (legacy.provenance.accrual !== 'final-salary') {
      throw new Error('the 2008 award is not final salary');
    }
    // Membership 1 April 2009 to 31 March 2022, the remedy window on the
    // legacy basis: thirteen years.
    const [run, ...others] = legacy.provenance.runs;
    expect(others).toEqual([]);
    expect(run.membership).toBeCloseTo(13, 9);
    // Reckonable pay over the ten years to 2025-26: the best three
    // consecutive are 2018-19 to 2020-21, averaging 37,000.
    expect(run.finalPay).toBeCloseTo(37000, 6);
    expect(legacy.pension.beforeFactor.real).toBeCloseTo(13 * 37000 / 60, 6);
    expect(legacy.automaticLumpSum.after.real).toBe(0);
    // Drawn at 67 years 2 months: NHSBSA Early and Late Retirement Factors
    // Table 2-416, issued 8 July 2026, age 67, 2 months: 1.082.
    expect(legacy.pension.factor.factor).toBeCloseTo(1.082, 9);
    expect(legacy.pension.after.real).toBeCloseTo(13 * 37000 / 60 * 1.082, 6);
  });
});

describe('reckonable pay with a salary sacrifice', () => {
  // Invented. Born in 1950, past the last row of GAD's curve, so pay
  // before a sacrifice is 36,500 in every year, in today's money at no
  // inflation. Leaving 31 March 2028, the last ten years are the scheme
  // years 2018-19 to 2027-28, whole.
  const LEFT = new Date(2028, 2, 31);
  const reckonable = (sacrifice: Sacrifice) => meanOf3ConsecutiveIn10(
    buildPayPath(isoDate('1950-01-01'), {
      declared: [],
      current: {todaysMoney: 36_500, asAt: isoDate('2026-09-01')},
      ladder: null,
      partTime: false,
      sacrifices: [sacrifice],
      statedBeforeSacrifice: [],
    }, createPrices(0, new Date(2026, 8, 1))),
    LEFT,
  );

  it('is untouched when three consecutive years stand clear of it', () => {
    // A lease from October 2024 to September 2027 lowers 2024-25 to
    // 2027-28. 2018-19 to 2023-24 are clear, so the best three are too.
    expect(reckonable({
      monthlyCash: 510, from: isoMonth('2024-10'), to: isoMonth('2027-09'),
    })).toBeCloseTo(36_500, 9);
  });

  it('is lower when every window overlaps it', () => {
    // 100 a month through all ten years takes 1,200 off each, so off
    // every three-year average.
    expect(reckonable({
      monthlyCash: 100, from: isoMonth('2018-04'), to: isoMonth('2028-03'),
    })).toBeCloseTo(36_500 - 1_200, 9);
  });
});
