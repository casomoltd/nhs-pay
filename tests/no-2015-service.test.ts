/**
 * Members with no 2015 Section pension of their own: the ones who left before
 * it opened, and the McCloud members who left before 1 April 2022, whose
 * 2015 Section service is all in the remedy window. The member is invented,
 * on £40,000 a year with no inflation, so a year of the 1995 Section is £500
 * and one of the 2008 is £666.67.
 */
import {describe, expect, it} from 'vitest';
import {isoDate} from '../src/iso-date.js';
import {firstYearOver, SECTIONS} from '../src/member/index.js';
import type {McCloudBasis, MemberBenefits} from '../src/member/index.js';
import {taxYearEnd} from '@casomoltd/paye-calc';
import {
  banked, eachYear, flatPayMember, s1995, s2008, s2015,
} from './flat-pay-member.js';

const automaticOnly = {kind: 'automatic-only'} as const;
const JUNE = isoDate('2026-06-01');
const heldToday = (benefits: MemberBenefits) =>
  benefits.now().bySection.map(({section, pension}) =>
    [section, Math.round(pension.real * 100) / 100]);

describe('a member who left before the 2015 Section opened', () => {
  const ten1995 = () => flatPayMember([s1995('2000-04-01', '2010-03-31')]);

  it('holds the legacy pension alone', () => {
    const benefits = ten1995();
    expect(benefits.sections).toEqual([SECTIONS.s1995]);
    expect(heldToday(benefits)).toEqual([[SECTIONS.s1995, 5_000]]);
    expect(benefits.now().total.real).toBeCloseTo(5_000, 6);
    expect(benefits.now().bySection[0].automaticLumpSum.real)
      .toBeCloseTo(15_000, 6);
    expect(benefits.section2015).toBeNull();
    expect(benefits.statementAnswersFrom).toBeNull();
    expect(benefits.remedy).toBe(false);
    expect(benefits.elections).toEqual([]);
  });

  it('draws it, and has nothing left', () => {
    const drawn = ten1995().draw(
      JUNE, {sections: [SECTIONS.s1995], cash: automaticOnly});
    expect(drawn.pension.real).toBeCloseTo(5_000, 6);
    expect(drawn.cash.real).toBeCloseTo(15_000, 6);
    expect(drawn.section2015).toBeNull();
    expect(drawn.benefits.sections).toEqual([]);
    expect(drawn.benefits.inputRoughFrom).toBeNull();
    expect(() => ten1995().draw(
      JUNE, {sections: [SECTIONS.s2015], cash: automaticOnly}))
      .toThrow(/never held/);
  });

  it('holds both legacy sections, each on its own final pay', () => {
    const both = flatPayMember([
      s1995('1998-04-01', '2004-03-31'), s2008('2010-04-01', '2013-03-31'),
    ], {paid: {2004: 48_000}});
    // Six years at £600, and three sixtieths of £40,000.
    expect(heldToday(both))
      .toEqual([[SECTIONS.s1995, 3_600], [SECTIONS.s2008, 2_000]]);
  });

  it('has one arrangement in a year\'s pension input, which doesn\'t grow',
    () => {
      const benefits = ten1995();
      const {arrangements} = benefits.pensionInputPeriod(taxYearEnd(2027), 0);
      expect(arrangements).toHaveLength(1);
      expect(arrangements[0].pensionClosing)
        .toBeCloseTo(arrangements[0].pensionOpening, 6);
      expect(firstYearOver({
        benefits: [benefits], today: new Date(2026, 2, 31), contributions: 0,
      })).toEqual({firstOver: null, roughFrom: null});
    });

  it('can come back, which starts a 2015 Section pot', () => {
    const back = ten1995().rejoin(isoDate('2026-04-01'));
    expect(back.sections).toEqual([SECTIONS.s1995, SECTIONS.s2015]);
    expect(back.section2015).not.toBeNull();
    // Nothing that happens after today is in today's holdings.
    expect(heldToday(back)).toEqual([[SECTIONS.s1995, 5_000]]);
  });

  it('has left, so can\'t leave, opt out or retire partially (SI 1995/300 '
    + 'reg E5A(1), SA-134: "a member who is in pensionable employment")',
  () => {
    expect(() => ten1995().leave(JUNE)).toThrow(/already left/);
    expect(() => ten1995().optOut(JUNE)).toThrow(/not building/);
    expect(() => ten1995().retirePartially(
      JUNE, {share: 1, hoursKept: 0.8, cash: automaticOnly}))
      .toThrow(/not building/);
  });
});

describe('a McCloud member who left before 1 April 2022 (PSPJOA 2022 s.1, '
  + 'SA-130)', () => {
  /** Thirteen years to 2015, then four in the remedy window. */
  const leftIn2019 = () => flatPayMember([
    s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', '2019-03-31'),
  ]);
  const draw1995 = {sections: [SECTIONS.s1995], cash: automaticOnly} as const;

  it('holds the window in the legacy section, and no 2015 Section', () => {
    const benefits = leftIn2019();
    expect(benefits.remedy).toBe(true);
    expect(benefits.sections).toEqual([SECTIONS.s1995]);
    expect(benefits.section2015).toBeNull();
    expect(heldToday(benefits)).toEqual([[SECTIONS.s1995, 8_500]]);
    expect(benefits.periods.map(({kind}) => kind))
      .toEqual(['ordinary', 'remedy-window']);
  });

  it('is paid seventeen years of final salary on legacy rules', () => {
    const {awards, cash} = leftIn2019().chooseMcCloud('legacy-basis')
      .draw(JUNE, draw1995);
    expect(awards).toHaveLength(1);
    expect(awards[0].pension.beforeFactor.real).toBeCloseTo(8_500, 6);
    expect(cash.real).toBeCloseTo(25_500, 6);
  });

  it('holds the 2015 Section once 2015 rules are chosen, with no other 2015 '
    + 'pension, and is paid the window by it (SI 2023/985 reg 12(5), SA-140)',
  () => {
    const choosing = leftIn2019().chooseMcCloud('section-2015-basis');
    expect(choosing.sections).toEqual([SECTIONS.s1995, SECTIONS.s2015]);
    expect(choosing.section2015).toBeNull();
    expect(leftIn2019().chooseMcCloud('legacy-basis').sections)
      .toEqual([SECTIONS.s1995]);
    // Four slices, each raised to the last, a whole year's adjustment, and
    // nothing since with no inflation.
    const pot = banked(eachYear(2016, 2019), 2020);
    expect(choosing.remedyWindow?.ledgers.todaysMoney.accruedAt(
      new Date(2019, 2, 31))).toBeCloseTo(pot, 6);
    expect(choosing.remedyWindow?.curve.at(-1)?.real).toBeCloseTo(pot, 6);

    const first = choosing.draw(JUNE, draw1995);
    expect(first.awards).toHaveLength(1);
    expect(first.pension.real).toBeCloseTo(6_500, 6);
    const then = first.benefits.draw(isoDate('2026-07-01'), {
      sections: [SECTIONS.s2015], cash: automaticOnly,
    });
    const [window] = then.awards;
    expect(window.section).toBe(SECTIONS.s2015);
    expect(window.pension.beforeFactor.real).toBeCloseTo(pot, 6);
    expect(then.section2015).toBeNull();
    expect(then.remedyWindow?.ledgers).toBe(window.ledgers);
    expect(then.benefits.sections).toEqual([]);
    expect(then.benefits.remedyWindow).toBeNull();
  });

  it('is paid thirteen on pay in the window, which final pay follows on 2015 '
    + 'rules too (PSPA 2013 Sch 7, SA-131)', () => {
    const {awards: [legacy]} = flatPayMember([
      s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', '2019-03-31'),
    ], {paid: {2019: 48_000}}).chooseMcCloud('section-2015-basis')
      .draw(JUNE, draw1995);
    // Thirteen eightieths of £48,000, not of the £40,000 of 2015.
    expect(legacy.pension.beforeFactor.real).toBeCloseTo(7_800, 6);
  });

  it('can\'t draw before 1 April 2022, and is told so before the choice and '
    + 'after it (our limit)', () => {
    const drawing = (benefits: MemberBenefits, on: string) => () =>
      benefits.draw(isoDate(on), draw1995);
    const chosen = leftIn2019().chooseMcCloud('legacy-basis');
    for (const benefits of [leftIn2019(), chosen]) {
      expect(drawing(benefits, '2022-03-31'))
        .toThrow(/draw: on 2022-03-31, before 1 April 2022/);
    }
    expect(drawing(chosen, '2022-04-01')).not.toThrow();
    expect(drawing(leftIn2019(), '2022-04-01')).toThrow(/comes first/);
  });

  it('is the same member whether the record or an event says they left',
    () => {
      const left = flatPayMember([
        s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', null),
      ]).leave(isoDate('2019-03-31'));
      expect(left.periods).toEqual(leftIn2019().periods);
      expect(left.now()).toEqual(leftIn2019().now());
    });

  it('has 2015 Section service of their own from 1 April 2022', () => {
    const leaving = (day: string) => flatPayMember([
      s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', day),
    ]).sections;
    expect(leaving('2022-03-31')).toEqual([SECTIONS.s1995]);
    expect(leaving('2022-04-01')).toEqual([SECTIONS.s1995, SECTIONS.s2015]);
  });

  it('keeps the window on coming back, and starts a 2015 Section pot', () => {
    const back = leftIn2019().rejoin(isoDate('2023-04-01'));
    expect(back.sections).toEqual([SECTIONS.s1995, SECTIONS.s2015]);
    expect(back.periods.map(({span}) => span)).toEqual([
      {from: '2002-04-01', to: '2015-03-31'},
      {from: '2015-04-01', to: '2019-03-31'},
      {from: '2023-04-01', to: null},
    ]);
  });

  it('has one arrangement on either choice', () => {
    const closing = (basis: McCloudBasis) => {
      const {arrangements} = leftIn2019().chooseMcCloud(basis)
        .pensionInputPeriod(taxYearEnd(2019), 0);
      expect(arrangements).toHaveLength(1);
      return arrangements[0].pensionClosing;
    };
    expect(closing('legacy-basis')).toBeCloseTo(8_500, 6);
    // On 5 April 2019, the leaver adjustment in it: that year's order was
    // applied on 1 April.
    expect(closing('section-2015-basis'))
      .toBeCloseTo(6_500 + banked(eachYear(2016, 2019), 2020), 6);
  });
});

describe('a record of legacy service past 31 March 2022 with 2015 service '
  + 'after it', () => {
  it.each([['1995', s1995], ['2008', s2008]] as const)(
    'can\'t be true in the %s Section either', (_, inSection) => {
      const to = (last: string, next: string) => () => flatPayMember(
        [inSection('2010-04-01', last), s2015(next, null)]);
      expect(to('2022-03-31', '2022-04-01')).not.toThrow();
      expect(to('2022-04-01', '2022-04-02')).toThrow(RangeError);
      expect(to('2022-04-01', '2022-04-02')).toThrow(/when it closed/);
    });
});

describe('a record of legacy service alone that can\'t be true', () => {
  it('runs past 31 March 2022 (SI 1995/300 reg B3(A1), SA-134; SI 2008/653 '
    + 'reg 2.B.2(A1), SA-135)', () => {
    const to = (day: string | null) => () =>
      flatPayMember([s1995('2002-04-01', day)]);
    expect(to('2022-03-31')).not.toThrow();
    expect(to('2022-04-01')).toThrow(RangeError);
    expect(to(null)).toThrow(/when it closed/);
    expect(() => flatPayMember([s2008('2012-04-01', null)]))
      .toThrow(/when it closed/);
  });

  it('comes with a 2015 Section balance', () => {
    expect(() => flatPayMember(
      [s1995('2000-04-01', '2010-03-31')], {stated: 1_000}))
      .toThrow(/no 2015 Section service/);
  });
});
