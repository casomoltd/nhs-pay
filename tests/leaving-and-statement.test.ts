/**
 * Leaving either side of a statement: its balance already holds whatever
 * happened before its 31 March, so a leaving there decides only that nothing
 * more is built, and one after it builds to the last day. The member is
 * invented, with £10,000 at 31 March 2026, so each balance is worked by hand.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {BeforeStatement} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {MemberBenefits} from '../src/member/index.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {flatPayMember, PAY, RISE, s2015} from './flat-pay-member.js';

const STATED = 10_000;
const CPI = 0.02;
const taking = {
  sections: [SECTIONS.s2015], cash: {kind: 'automatic-only'},
} as const;

/** Serving since 2016, at 2% a year. */
const serving = () => flatPayMember(
  [s2015('2016-04-01', null)], {stated: STATED, assumedCpi: CPI});
const leftOn = (day: string) => serving().leave(isoDate(day));
const closing = (
  benefits: MemberBenefits, year: number, ruler: 'cash' | 'todaysMoney',
) => benefits.section2015?.ledgers[ruler].closingAt(schemeYearEnd(year));

describe('leaving before the statement (SI 2015/94 Sch 9 paras 3 and 5, '
  + 'SA-136)', () => {
  const left = leftOn('2024-06-30');

  it('holds the balance flat from it, rising with prices alone', () => {
    for (const year of [2026, 2027, 2030]) {
      expect(closing(left, year, 'todaysMoney')).toBeCloseTo(STATED, 6);
      expect(closing(left, year, 'cash'))
        .toBeCloseTo(STATED * (1 + CPI) ** (year - 2026), 6);
    }
    const rows = left.section2015?.ledgers.cash.years ?? [];
    expect(rows.at(0)?.schemeYearEnd).toBe(2027);
    expect(rows.every(({earned}) => earned === 0)).toBe(true);
    expect(rows.every((row) => row.leaverAdjustment === null)).toBe(true);
  });

  it('is what they hold today and what a draw pays', () => {
    expect(left.now().total.real).toBeCloseTo(STATED, 6);
    const [award] = left.draw(isoDate('2030-06-01'), taking).awards;
    expect(award.pension.beforeFactor.real).toBeCloseTo(STATED, 6);
  });

  it('is the same from the record as from an event', () => {
    const recorded = flatPayMember(
      [s2015('2016-04-01', '2024-06-30')], {stated: STATED, assumedCpi: CPI});
    expect(recorded.now()).toEqual(left.now());
    expect(closing(recorded, 2030, 'cash')).toBe(closing(left, 2030, 'cash'));
  });

  it('takes a share of its first rise, where they left in the statement\'s '
    + 'own year (HM Treasury, pensions increase tables, SA-39)', () => {
    // Six months from 1 October 2025 to 6 April 2026.
    const inYear = leftOn('2025-09-30');
    expect(closing(inYear, 2027, 'cash'))
      .toBeCloseTo(STATED * (1 + CPI * 6 / 12), 6);
    expect(closing(inYear, 2028, 'cash'))
      .toBeCloseTo(STATED * (1 + CPI * 6 / 12) * (1 + CPI), 6);
  });

  it('still reads nothing before the statement', () => {
    expect(() => left.draw(isoDate('2025-06-01'), taking))
      .toThrow(BeforeStatement);
    expect(() => left.pensionInputPeriod(taxYearEnd(2026), CPI))
      .toThrow(BeforeStatement);
    const {arrangements: [own]} = left.pensionInputPeriod(taxYearEnd(2027), CPI);
    expect(own.pensionOpening).toBeCloseTo(STATED, 6);
    expect(own.pensionClosing).toBeCloseTo(STATED * (1 + CPI), 6);
  });

  it('draws a curve with no estimated years, for a balance of nothing', () => {
    const nothing = flatPayMember([s2015('2016-04-01', '2024-06-30')],
      {stated: 0});
    expect(nothing.section2015?.estimatedHistory).toBeNull();
    const curve = nothing.section2015?.curve ?? [];
    expect(curve.length).toBeGreaterThan(0);
    expect(curve.every(({real}) => real === 0)).toBe(true);
  });
});

describe('leaving after the pension age', () => {
  it('leaves today\'s holdings with no late factor in them: nothing is drawn',
    () => {
      // 71 today, past a 2015 Section pension age of 66, and 47.
      const held = (born: string) => flatPayMember(
        [s2015('2016-04-01', '2025-12-31')], {born}).now().total.real;
      expect(held('1955-01-01')).toBeCloseTo(held('1979-01-01'), 6);
    });
});

describe('leaving after the statement', () => {
  it('builds to that day, then holds flat', () => {
    const left = leftOn('2027-09-30');
    // A year and six months: the adjustment for the six, then no more.
    const held = ((STATED * RISE + PAY / 54) * RISE + PAY / 54 / 2)
      * (1 + 0.015 * 6 / 12);
    for (const year of [2028, 2029, 2033]) {
      expect(closing(left, year, 'todaysMoney')).toBeCloseTo(held, 6);
    }
  });

  it('builds nothing on the statement\'s own day, and one month\'s pension a '
    + 'month later',
    () => {
      const real = (day: string) => closing(leftOn(day), 2027, 'todaysMoney');
      expect(real('2026-03-30')).toBeCloseTo(STATED, 6);
      expect(real('2026-03-31')).toBeCloseTo(STATED, 6);
      expect(real('2026-04-30')).toBeCloseTo(
        (STATED * RISE + PAY / 54 / 12) * (1 + 0.015 / 12), 6);
    });
});

describe('the estimated years before the statement', () => {
  const historyOf = (benefits: MemberBenefits) => {
    const history = benefits.section2015?.estimatedHistory;
    if (!history) throw new Error('no estimated years');
    return history;
  };

  it('stop building at a leaving before it, and land on its balance', () => {
    const {ledger, to} = historyOf(leftOn('2022-09-30'));
    expect(ledger.closingAt(to)).toBeCloseTo(STATED, 6);
    const rows = ledger.years;
    expect(rows.map(({phase}) => phase)).toEqual([
      ...Array.from({length: 7}, () => 'active'),
      'deferred', 'deferred', 'deferred',
    ]);
    // In today's money, what they left with and no more.
    expect(rows.find((row) => row.schemeYearEnd === 2023)?.closing)
      .toBeCloseTo(STATED, 6);
    // Six and a half years of one flat pay, the adjustment for the half.
    const slices = Array.from({length: 6}, (_, i) => RISE ** (i + 1))
      .reduce((a, b) => a + b, 0) + 0.5;
    expect(historyOf(leftOn('2022-09-30')).impliedPay)
      .toBeCloseTo(STATED * 54 / (slices * (1 + 0.015 / 2)), 6);
  });

  it('are the same for a leaving on its day or later', () => {
    const rows = (benefits: MemberBenefits) => historyOf(benefits).ledger.years;
    expect(rows(leftOn('2026-03-31'))).toEqual(rows(serving()));
    expect(rows(leftOn('2030-01-01'))).toEqual(rows(serving()));
    expect(rows(leftOn('2026-03-30'))).not.toEqual(rows(serving()));
  });
});
