/**
 * What a partial retirement takes out of a 2015 Section pot, and when: in a
 * year the member came back part way through a month, in the middle of a
 * month, and on 1 April. The member is invented, on £40,000 a year with no
 * inflation, so a month at that pay is a twelfth of `SLICE`, and no factor
 * is in any figure here.
 */
import {describe, expect, it} from 'vitest';
import {isoDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {Drawn, MemberBenefits} from '../src/member/index.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {flatPayMember, PAY, RISE, s2015, SLICE} from './flat-pay-member.js';

const cash = {kind: 'automatic-only'} as const;
const MONTH = SLICE / 12;
const before = ({awards}: Drawn) => awards[0].pension.beforeFactor.real;
const potOn = ({section2015}: MemberBenefits, year: number) =>
  section2015?.ledgers.todaysMoney.closingAt(schemeYearEnd(year)) ?? NaN;

describe('a partial retirement in the scheme year of a return', () => {
  /** Away from January 2026 to `back`, taking `share` on `cut`. */
  const taking = (
    back: string, cut: string, {share, hoursKept = 0.8}: {
      readonly share: number; readonly hoursKept?: number;
    },
  ) => flatPayMember([s2015('2016-01-04', '2025-12-31')])
    .rejoin(isoDate(back))
    .retirePartially(isoDate(cut), {share, hoursKept, cash});

  it('taking all of it leaves what is built after', () => {
    // The cut is on 10 March, so 22 days of it are after.
    const left = taking('2026-05-20', '2027-03-10', {share: 1})
      .benefits.leave(isoDate('2027-03-31'));
    // One month, with the leaver adjustment for twelve.
    expect(potOn(left, 2027)).toBeCloseTo(MONTH * 0.8 * RISE, 6);
    expect(before(left.draw(isoDate('2027-04-01'), {
      sections: [SECTIONS.s2015], cash,
    }))).toBeCloseTo(MONTH * 0.8 * RISE, 6);
  });

  it('taking half of it leaves the other half with what is built after', () => {
    const {benefits} = taking('2026-05-20', '2027-03-10', {share: 0.5});
    const whole = taking('2026-05-20', '2027-03-10', {share: 1});
    const row = whole.benefits.section2015?.ledgers.todaysMoney.years
      .find(({schemeYearEnd: year}) => year === 2027);
    const banked = row?.withdrawn[0].amount ?? NaN;
    expect(potOn(benefits, 2027)).toBeCloseTo(banked / 2 + MONTH * 0.8, 6);
    // Ten months to 9 March and one after it.
    expect(row?.earned).toBeCloseTo(MONTH * 10.8, 6);
  });

  it('pays October after it, for someone who leaves on the 22nd', () => {
    // 8 August to 14 October is two months. October has 22 days in it, eight
    // of them from the cut on, so it is the month after.
    const {benefits} = taking('2026-08-08', '2026-10-15', {share: 1});
    const left = benefits.leave(isoDate('2026-10-22'));
    // April to 22 October, the break counted: seven twelfths of 1.5%.
    expect(potOn(left, 2027))
      .toBeCloseTo(MONTH * 0.8 * (1 + 0.015 * 7 / 12), 6);
  });
});

describe('the month a partial retirement falls in', () => {
  /** Part of the pot on `cut`, on `hoursKept` of the hours. */
  const on = (benefits: MemberBenefits, cut: string, hoursKept: number) =>
    benefits.retirePartially(
      isoDate(cut), {share: 0.5, hoursKept, cash}).benefits;
  const paidIn2027 = ({section2015}: MemberBenefits) =>
    section2015?.ledgers.todaysMoney.years
      .find(({schemeYearEnd: year}) => year === 2027)?.pensionableEarnings;
  const since2016 = (to: string | null) =>
    flatPayMember([s2015('2016-01-04', to)]);
  const away = (benefits: MemberBenefits, left: string, back: string) =>
    benefits.leave(isoDate(left)).rejoin(isoDate(back));

  it('is paid once, at the pay most of it was on', () => {
    const benefits = on(
      flatPayMember([s2015('2022-04-01', null)], {stated: 10_000}),
      '2026-10-20', 0.8);
    expect(potOn(benefits, 2027))
      .toBeCloseTo((10_000 * RISE + MONTH * 7) / 2 + MONTH * 5 * 0.8, 6);
  });

  it('is paid where only the days on both sides of it make a month', () => {
    // May has 25 days in it, and 13 of them by the cut on the 20th.
    const back = away(since2016(null), '2026-05-05', '2026-05-12');
    expect(paidIn2027(on(back, '2026-05-20', 0.9)))
      .toBeCloseTo(PAY * (2 + 10 * 0.9) / 12, 6);
    // And the same in September, of a second break and a second cut.
    const twice = on(
      away(on(back, '2026-05-20', 0.9), '2026-09-05', '2026-09-12'),
      '2026-09-20', 0.9);
    expect(paidIn2027(twice))
      .toBeCloseTo(PAY * (2 + 4 * 0.9 + 6 * 0.81) / 12, 6);
  });

  it('is paid for a return days before it', () => {
    // Back on 7 September: 24 days of it, and 14 by the cut on the 21st.
    const back = since2016('2025-12-31').rejoin(isoDate('2026-09-07'));
    expect(paidIn2027(on(back, '2026-09-21', 0.5)))
      .toBeCloseTo(PAY * (1 + 6 * 0.5) / 12, 6);
  });

  it('doesn\'t take the place of the month they came back in', () => {
    // 5 May to 17 June is one month, which is June, and May has 27 days.
    const back = since2016('2025-12-31').rejoin(isoDate('2026-05-05'));
    expect(paidIn2027(on(back, '2026-06-18', 0.5)))
      .toBeCloseTo(PAY * (2 + 9 * 0.5) / 12, 6);
  });
});

describe('a partial retirement on 1 April', () => {
  const taken = flatPayMember([s2015('2022-04-01', null)], {stated: 10_000})
    .retirePartially(isoDate('2027-04-01'), {share: 0.5, hoursKept: 0.8, cash});
  const {todaysMoney} = taken.benefits.section2015?.ledgers ?? {};
  const whole = 10_000 * RISE + SLICE;

  it('leaves the pot whole at the close of 31 March', () => {
    expect(potOn(taken.benefits, 2027)).toBeCloseTo(whole, 6);
    expect(todaysMoney?.accruedAt(new Date(2027, 2, 31)))
      .toBeCloseTo(whole, 6);
    expect(todaysMoney?.atDate(new Date(2027, 2, 31))).toBeCloseTo(whole, 6);
    expect(todaysMoney?.accruedAt(new Date(2027, 3, 1)))
      .toBeCloseTo(whole / 2, 6);
    expect(potOn(taken.benefits, 2028))
      .toBeCloseTo(whole / 2 * RISE + SLICE * 0.8, 6);
  });

  it('leaves a statement\'s own balance whole on its day', () => {
    const {benefits} = flatPayMember(
      [s2015('2022-04-01', null)], {stated: 10_000},
    ).retirePartially(
      isoDate('2026-04-01'), {share: 0.5, hoursKept: 0.8, cash});
    const ledger = benefits.section2015?.ledgers.todaysMoney;
    expect(potOn(benefits, 2026)).toBe(10_000);
    expect(ledger?.accruedAt(new Date(2026, 2, 31))).toBe(10_000);
    expect(ledger?.accruedAt(new Date(2026, 3, 1))).toBe(5_000);
  });
});
