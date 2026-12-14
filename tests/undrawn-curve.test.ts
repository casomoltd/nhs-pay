/**
 * The curve and the ledgers of a 2015 Section pot nobody has drawn: how far
 * they go for someone past their pension age, or with a partial retirement
 * or a return still to come. The members are invented, on £40,000 a year,
 * and valued on 31 March 2026, so the curve's point for that day is what
 * they hold.
 */
import {describe, expect, it} from 'vitest';
import {isoDate} from '../src/iso-date.js';
import type {MemberBenefits, Membership} from '../src/member/index.js';
import type {MemberLedger} from '../src/pension/ledger.js';
import {
  banked, eachYear, flatPayMember, s1995, s2015, SLICE,
} from './flat-pay-member.js';

describe('a 2015 Section pot not drawn years past the pension age', () => {
  it.each<[string, string, Membership[]]>([
    ['still building at 73', '1953-01-01', [s2015('2015-04-01', null)]],
    ['left at 73, eight years ago', '1945-01-01',
      [s2015('2015-04-01', '2018-03-31')]],
  ])('is drawn to today and at least five years on: %s', (_, born, service) => {
    const benefits = flatPayMember(service, {born});
    const curve = benefits.section2015?.curve ?? [];
    const today = curve.filter(({accrued}) => accrued).at(-1);
    expect(today?.real).toBeCloseTo(benefits.now().total.real, 6);
    const age = 2026 - Number(born.slice(0, 4));
    expect(Math.floor(today?.age ?? NaN)).toBe(age);
    // Five years from today is three months past a birthday, and the curve
    // goes to the year end after it.
    expect(Math.floor(curve.at(-1)?.age ?? NaN)).toBe(age + 6);
  });

  it('is walked that far too, for someone who left', () => {
    const {section2015} = flatPayMember(
      [s2015('2015-04-01', '2018-03-31')],
      {born: '1945-01-01', assumedCpi: 0.02});
    const curve = section2015?.curve ?? [];
    const today = curve.filter(({accrued}) => accrued).at(-1);
    expect(curve.at(-1)?.nominal)
      .toBeCloseTo((today?.nominal ?? NaN) * 1.02 ** 6, 6);
  });

  it('is drawn for the McCloud years on 2015 rules too', () => {
    const {remedyWindow} = flatPayMember([
      s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', '2018-03-31'),
    ], {born: '1945-01-01'}).chooseMcCloud('section-2015-basis');
    expect(remedyWindow?.curve.some(({accrued, age}) =>
      accrued && Math.floor(age) === 81)).toBe(true);
  });
});

describe('a 2015 Section pot with something still to come years past the '
  + 'pension age', () => {
  const JUNE_2034 = isoDate('2034-06-01');
  const in2035 = (ledger?: MemberLedger) =>
    ledger?.years.find(({schemeYearEnd}) => schemeYearEnd === 2035);
  /** The curve at the end of that year, when they are 75. */
  const at75 = ({section2015}: MemberBenefits) =>
    section2015?.curve.find(({age}) => Math.floor(age) === 75)?.real;

  it('shows a partial retirement on its curve and in every ledger', () => {
    const {awards: [award], benefits} =
      flatPayMember([s2015('2016-04-01', null)]).retirePartially(JUNE_2034, {
        share: 0.5, hoursKept: 0.8, cash: {kind: 'automatic-only'},
      });
    for (const walks of [benefits.section2015?.ledgers, award.ledgers]) {
      expect(in2035(walks?.cash)?.withdrawn).toHaveLength(1);
      expect(in2035(walks?.todaysMoney)?.withdrawn).toHaveLength(1);
    }
    // Two months to the cut and ten after it, on four fifths of the hours.
    const opens = banked(eachYear(2017, 2034), 2035);
    expect(at75(benefits)).toBeCloseTo(
      (opens + SLICE / 6) / 2 + SLICE * 0.8 * 10 / 12, 6);
  });

  it('shows what a return builds', () => {
    const back = flatPayMember([s2015('2016-04-01', '2030-03-31')])
      .rejoin(JUNE_2034);
    // The break is inside five years, so the pot rises through it.
    expect(at75(back)).toBeCloseTo(
      banked(eachYear(2017, 2030), 2035) + SLICE * 10 / 12, 6);
  });
});
