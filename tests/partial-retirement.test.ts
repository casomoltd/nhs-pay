/**
 * Partial retirement: what one share of everything takes, what it leaves,
 * and what the scheme refuses. The member is invented, on £40,000 a year
 * with no inflation and past 60, where GAD's curve is flat, so a pension is
 * worked by hand from years, pay and the in-service rise of 1.5%. Early and
 * late factors are `section-factors.test.ts`'s: the pension before one is
 * the figure checked here. The pay cut itself is `pay-cuts.test.ts`'s.
 */
import {describe, expect, it} from 'vitest';
import {
  LUMP_SUM_ALLOWANCE, LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE,
} from '../src/commutation.js';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {Drawn, MemberBenefits, SectionId} from '../src/member/index.js';
import {
  flatPayMember, PAY, RISE, s1995, s2008, s2015, TWENTY_YEARS,
} from './flat-pay-member.js';
import type {FlatPayGiven} from './flat-pay-member.js';

const automaticOnly = {kind: 'automatic-only'} as const;
const maximum = {kind: 'maximum'} as const;
const fourFifths = {hoursKept: 0.8, cash: automaticOnly} as const;
const CUT = isoDate('2026-04-01');

/** £10,000 a year of the 1995 Section, and £2,000 of the 2015 Section to
 *  someone leaving on 31 March 2026. */
const held12000 = (given: FlatPayGiven = {}) =>
  flatPayMember(TWENTY_YEARS, {stated: 2_000 / RISE, ...given})
    .chooseMcCloud('legacy-basis');

/** The pension before any factor that a draw took from one section. */
const from = ({awards}: Drawn, section: SectionId) =>
  addedUp(awards.filter((award) => award.section === section));
const inAll = ({awards}: Drawn) => addedUp(awards);
const addedUp = (awards: Drawn['awards']) =>
  awards.reduce((sum, {pension}) => sum + pension.beforeFactor.real, 0);
/** How the first award measured final pay. */
const measureOf = ({awards: [{provenance}]}: Drawn) =>
  provenance.accrual === 'final-salary' ? provenance.runs[0] : null;

describe('the examples the administrators print', () => {
  it('80% of £10,000 and £2,000 is £9,600, all of it 1995 (NHSBSA, partial '
    + 'retirement factsheet V8, SA-147; SPPA, SA-153, "Overall")', () => {
    const part = held12000().retirePartially(
      CUT, {share: 0.8, ...fourFifths});
    expect(part.awards.map((a) => a.section)).toEqual([SECTIONS.s1995]);
    expect(part.pension.real).toBeCloseTo(9_600, 6);
    // "£9,600 x 3 = £28,800".
    expect(part.cash.real).toBeCloseTo(28_800, 6);

    // "There's £400 of 1995 Section left and all of 2015 Scheme": £2,000,
    // raised by that April's order and held a day.
    const leaving = isoDate('2026-04-02');
    const rest = part.benefits.leave(leaving).draw(leaving, {
      sections: [SECTIONS.s1995, SECTIONS.s2015], cash: automaticOnly,
    });
    expect(from(rest, SECTIONS.s1995)).toBeCloseTo(400, 6);
    expect(from(rest, SECTIONS.s2015)).toBeCloseTo(2_000, 6);
  });

  it('80% of the 1995 pension alone is £8,000 and £24,000, which is two '
    + 'thirds of everything (SPPA, SA-153, "Single Scheme")', () => {
    const part = held12000().retirePartially(
      CUT, {share: 8_000 / 12_000, ...fourFifths});
    expect(part.awards.map((a) => a.section)).toEqual([SECTIONS.s1995]);
    expect(part.pension.real).toBeCloseTo(8_000, 6);
    expect(part.cash.real).toBeCloseTo(24_000, 6);
  });
});

describe('how one share falls (SI 2015/95 reg 31(2), SA-137)', () => {
  it('reaches the 2015 Section once the legacy pension is used up', () => {
    const part = held12000().retirePartially(
      CUT, {share: 0.9, ...fourFifths});
    expect(from(part, SECTIONS.s1995)).toBeCloseTo(10_000, 6);
    expect(from(part, SECTIONS.s2015)).toBeCloseTo(800, 6);
    expect(part.benefits.sections).toEqual([SECTIONS.s2015]);
  });

  it('stops exactly where the legacy pension does', () => {
    const part = held12000().retirePartially(
      CUT, {share: 10_000 / 12_000, ...fourFifths});
    expect(part.awards.map((a) => a.section)).toEqual([SECTIONS.s1995]);
    expect(part.benefits.sections).toEqual([SECTIONS.s2015]);
  });

  it.each([0.2, 0.5, 0.8, 0.9, 1])(
    'of %s, with what is left, is the whole before factors', (share) => {
      const part = held12000().retirePartially(CUT, {share, ...fourFifths});
      expect(inAll(part)).toBeCloseTo(12_000 * share, 6);
      // The day after: no month's pay is in it, and final pay is the best
      // of three years, still £40,000.
      const day = isoDate('2026-04-02');
      const [first, ...others] = part.benefits.sections;
      const left = share === 1 ? 0 : inAll(part.benefits.leave(day).draw(
        day, {sections: [first, ...others], cash: automaticOnly}));
      expect(inAll(part) + left).toBeCloseTo(12_000, 6);
    });

  it('is split in cash, and leaves the rest of the pot on both rulers, with '
    + 'inflation', () => {
    const member = held12000({assumedCpi: 0.02});
    const on = isoDate('2026-10-01');
    const day = isoDate('2026-10-02');
    const own = {sections: [SECTIONS.s2015], cash: automaticOnly} as const;
    const pot = ({awards}: Drawn) => awards.at(-1)?.pension.beforeFactor;
    const whole = member.retirePartially(on, {share: 1, ...fourFifths});
    const part = member.retirePartially(on, {share: 0.9, ...fourFifths});
    const rest = part.benefits.leave(day).draw(day, own);
    const cash = (drawn: Drawn) => drawn.awards
      .reduce((sum, award) => sum + award.pension.beforeFactor.nominal, 0);
    expect(cash(part)).toBeCloseTo(0.9 * cash(whole), 6);
    for (const ruler of ['nominal', 'real'] as const) {
      expect((pot(part)?.[ruler] ?? 0) + (pot(rest)?.[ruler] ?? 0))
        .toBeCloseTo(pot(whole)?.[ruler] ?? 0, 6);
    }
  });

  it('counts a 1995 pension with no link to 2015 service for neither the '
    + 'share nor the 20% (NHSBSA, final salary linking V3, Examples 9 and '
    + '10, SA-146)', () => {
    const part = flatPayMember([
      s1995('2000-04-01', '2010-03-31'), s2015('2015-04-02', null),
    ], {stated: 2_000 / RISE}).retirePartially(
      CUT, {share: 0.5, ...fourFifths});
    expect(part.awards.map((a) => a.section)).toEqual([SECTIONS.s2015]);
    expect(inAll(part)).toBeCloseTo(1_000, 6);
    const legacy = part.benefits.draw(isoDate('2026-05-01'), {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    });
    // Ten years of £40,000 over 80, whole.
    expect(inAll(legacy)).toBeCloseTo(5_000, 6);
  });

  it('refuses two 2015 Section pots', () => {
    const twoPots = flatPayMember([
      s2015('2015-04-01', '2017-03-31'), s2015('2022-04-02', null),
    ]);
    expect(() => twoPots.retirePartially(CUT, {share: 1, ...fourFifths}))
      .toThrow(expect.objectContaining({code: NOT_MODELLED.two2015Pots}));
  });
});

describe('what each section\'s part is worth', () => {
  it('brings three times the 1995 part, each on its own early reduction '
    + '(SI 1995/300 reg E6(2) and (7), SA-134)', () => {
    // 56 on the day.
    const part = held12000({born: '1970-01-01'}).retirePartially(
      CUT, {share: 0.5, ...fourFifths});
    const [{pension, automaticLumpSum}] = part.awards;
    expect(automaticLumpSum.beforeFactor.real)
      .toBeCloseTo(3 * pension.beforeFactor.real, 6);
    expect(pension.factor.factor).toBeLessThan(1);
    expect(automaticLumpSum.factor?.factor)
      .toBeGreaterThan(pension.factor.factor);
    expect(part.pension.real).toBeCloseTo(
      pension.beforeFactor.real * pension.factor.factor, 6);
  });

  it('measures the 1995 part on the year before the cut, not the best of '
    + 'three (SI 1995/300 reg C1(6B), SA-134)', () => {
    const paid = {2025: 48_000};
    const part = held12000({paid}).retirePartially(
      CUT, {share: 0.5, ...fourFifths});
    expect(measureOf(part)).toMatchObject({
      payMeasure: 'year-before-pay-cut', finalPay: PAY,
      measuredOn: '2026-03-31',
    });
    // Leaving that day takes the best of the three, £48,000.
    const day = isoDate('2026-03-31');
    const left = held12000({paid}).leave(day).draw(day, {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    });
    expect(measureOf(left)).toMatchObject({
      payMeasure: 'best-single-of-3', finalPay: 48_000,
    });
  });

  it('keeps the 2008 Section on its ordinary measure, to the day before '
    + '(SI 2008/653 reg 2.A.10(1)(b)(i) and (5)(a)(ii), SA-135)', () => {
    // The three years to 2020 are inside the last ten.
    const part = flatPayMember([
      s2008('2012-04-01', '2022-03-31'), s2015('2022-04-01', null),
    ], {paid: {2018: 52_000, 2019: 52_000, 2020: 52_000}})
      .retirePartially(CUT, {share: 0.5, ...fourFifths});
    expect(measureOf(part)).toMatchObject({
      payMeasure: 'mean-of-3-consecutive-in-10',
      finalPay: 52_000,
      measuredOn: '2026-03-31',
    });
    expect(part.awards[0].automaticLumpSum.beforeFactor.real).toBe(0);
  });

  it('prices service before a long gap on its own final pay, where that is '
    + 'worth more (our reading of reg C1(6B) beside reg L4(8), SA-134)',
  () => {
    // Nine years on £60,000 and one on £50,000, two away, ten on £40,000.
    // The first run is on its best of three and not on its last year.
    const paid = {...Object.fromEntries(
      Array.from({length: 10}, (_, i) => [2000 + i, 60_000])), 2010: 50_000};
    const part = flatPayMember([
      s1995('2000-04-01', '2010-03-31'), s1995('2012-03-01', '2022-03-31'),
      s2015('2022-04-01', null),
    ], {paid, stated: 2_000 / RISE}).chooseMcCloud('legacy-basis')
      .retirePartially(CUT, {share: 1, ...fourFifths});
    expect(part.awards[0].provenance).toMatchObject({runs: [
      {
        membership: 10, finalPay: 60_000, measuredOn: '2010-03-31',
        payMeasure: 'best-single-of-3',
      },
      {
        finalPay: PAY, measuredOn: '2026-03-31',
        payMeasure: 'year-before-pay-cut',
      },
    ]});
  });

  /** £10,000 raised in April, with six months' pay. */
  const pot = 10_000 * RISE + PAY / 54 / 2;
  /** Two fifths of it taken. */
  const partOfPot = () =>
    flatPayMember([s2015('2022-04-01', null)], {stated: 10_000})
      .retirePartially(isoDate('2026-10-01'), {share: 0.4, ...fourFifths});

  it('pays the 2015 part with the leaver index adjustment for it, on pay '
    + 'to the day before (SI 2015/94 Sch 9 paras 7 and 29, SA-136)', () => {
    const part = partOfPot();
    // Six twelfths of 1.5%.
    expect(from(part, SECTIONS.s2015))
      .toBeCloseTo(0.4 * pot * (1 + 0.015 / 2), 6);
    expect(part.section2015).toBeNull();
  });

  it('leaves the rest of the 2015 pot building (SI 2015/94 Sch 9 para 21, '
    + 'SA-136)', () => {
    // Three fifths of it, and six months on £32,000.
    const part = partOfPot();
    const walk = part.benefits.section2015;
    const row = walk?.ledgers.todaysMoney.years.at(0);
    expect(row?.withdrawn.map(({amount}) => amount))
      .toEqual([expect.closeTo(0.4 * pot, 6)]);
    expect(row?.pensionableEarnings).toBeCloseTo(PAY / 2 + 32_000 / 2, 6);
    expect(row?.closing).toBeCloseTo(0.6 * pot + 32_000 / 54 / 2, 6);
    expect(row?.accrued).toBeCloseTo(pot + 32_000 / 54 / 2, 6);
    // Mid-year, what is left of the raised balance with no slice in it.
    expect(walk?.ledgers.todaysMoney.accruedAt(new Date(2026, 9, 1)))
      .toBeCloseTo(0.6 * 10_000 * RISE, 6);
    // The curve draws what is undrawn.
    expect(walk?.curve.find(({age}) => Math.floor(age) === 67)?.real)
      .toBeCloseTo(0.6 * pot + 32_000 / 54 / 2, 6);
  });
});

describe('what is left', () => {
  const day = isoDate('2030-03-31');
  const both = {
    sections: [SECTIONS.s1995, SECTIONS.s2015], cash: automaticOnly,
  } as const;

  it('is drawn in full later, on whole-time pay then (SI 1995/300 regs '
    + 'E5A(11)(b), C2(7) and R5(4), SA-134)', () => {
    const part = held12000().retirePartially(
      CUT, {share: 0.5, ...fourFifths});
    const rest = part.benefits.leave(day).draw(day, both);
    // Two fifths of twenty years, after four years paid £32,000 for four
    // fifths of a £40,000 job.
    expect(measureOf(rest)).toMatchObject({
      payMeasure: 'best-single-of-3', measuredOn: '2030-03-31',
      membership: expect.closeTo(8, 6) as number,
      finalPay: expect.closeTo(PAY, 6) as number,
    });
    expect(from(rest, SECTIONS.s1995)).toBeCloseTo(8 * 500, 6);
    // None of the pot was taken: four more slices.
    const slices = Array.from({length: 4}, (_, i) =>
      32_000 / 54 * RISE ** i).reduce((a, b) => a + b, 0);
    expect(from(rest, SECTIONS.s2015))
      .toBeCloseTo((2_000 / RISE * RISE ** 4 + slices) * RISE, 6);
  });

  it('is what a second share is of, with what was built since', () => {
    const first = held12000().retirePartially(
      CUT, {share: 0.5, ...fourFifths});
    const second = first.benefits.retirePartially(
      isoDate('2028-04-01'), {share: 0.4, ...fourFifths});
    const legacy = 8 * 500;
    const pot = (2_000 * RISE + 32_000 / 54 * (1 + RISE)) * RISE;
    expect(inAll(second)).toBeCloseTo(0.4 * (legacy + pot), 6);

    // On 0.64 of the hours for two years, after 0.8 of them.
    const rest = second.benefits.leave(day).draw(day, both);
    expect(measureOf(rest)?.finalPay).toBeCloseTo(PAY, 6);
    expect(from(second, SECTIONS.s1995) + from(rest, SECTIONS.s1995))
      .toBeCloseTo(legacy, 6);
  });

  it('takes two shares of the pot in one scheme year, each of what it finds',
    () => {
      const first = flatPayMember([s2015('2022-04-01', null)],
        {stated: 10_000}).retirePartially(
        isoDate('2026-07-01'), {share: 0.5, ...fourFifths});
      const {benefits} = first.benefits.retirePartially(
        isoDate('2027-01-01'), {share: 0.5, hoursKept: 0.5, cash: automaticOnly});
      const row = benefits.section2015?.ledgers.todaysMoney.years.at(0);
      const slice = (months: number, level: number) =>
        PAY * level / 54 * months / 12;
      const opened = (10_000 * RISE + slice(3, 1)) / 2;
      const then = (opened + slice(6, 0.8)) / 2;
      // Half of four fifths.
      expect(row?.closing).toBeCloseTo(then + slice(3, 0.4), 6);
    });

  it('is only what is built since, after a share of 1', () => {
    const {benefits} = held12000().retirePartially(
      CUT, {share: 1, ...fourFifths});
    expect(benefits.sections).toEqual([SECTIONS.s2015]);
    const own = {sections: [SECTIONS.s2015], cash: automaticOnly} as const;
    const leaving = isoDate('2027-03-31');
    expect(inAll(benefits.leave(leaving).draw(leaving, own)))
      .toBeCloseTo(32_000 / 54 * RISE, 6);
    // Nothing is built in a day.
    const nextDay = isoDate('2026-04-02');
    expect(() => benefits.leave(nextDay).draw(nextDay, own))
      .toThrow(/nothing built since/);
    expect(() => benefits.draw(leaving, {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    })).toThrow(/already drawn/);
  });

  it('is tested for cash against the allowance left (ITEPA 2003 s.637Q, '
    + 'SA-133)', () => {
    const part = held12000().retirePartially(
      CUT, {share: 0.8, hoursKept: 0.8, cash: maximum});
    // (60P + 5A)/14 on £9,600 and £28,800.
    expect(part.cash.real).toBeCloseTo((60 * 9_600 + 5 * 28_800) / 14, 6);
    expect(part.benefits.allowanceLeft.amount)
      .toBeCloseTo(LUMP_SUM_ALLOWANCE - part.cash.real, 6);
  });

  it('is what the member holds today, where the cut is past', () => {
    // £32,000 now, after a month of it.
    const past = held12000({stated: undefined, current: 32_000})
      .retirePartially(isoDate('2026-03-01'), {share: 0.5, ...fourFifths});
    const [legacy, own] = past.benefits.now().bySection;
    expect(legacy.pension.real + from(past, SECTIONS.s1995))
      .toBeCloseTo(10_000, 6);
    expect(legacy.automaticLumpSum.real)
      .toBeCloseTo(3 * legacy.pension.real, 6);
    expect(own.section).toBe(SECTIONS.s2015);
  });
});

describe('what the scheme allows', () => {
  const part = (
    taking: {share?: number; hoursKept?: number}, on = CUT,
    benefits: MemberBenefits = held12000(),
  ) => () => benefits.retirePartially(
    on, {share: 0.5, ...fourFifths, ...taking});

  it('a share from 20% to 100% (SI 2015/95 reg 31(3)(a), SA-137)', () => {
    expect(part({share: 0.2})).not.toThrow();
    expect(part({share: 0.1999})).toThrow(/a share of/);
    expect(part({share: 1})).not.toThrow();
    expect(part({share: 1.0001})).toThrow(/a share of/);
    expect(part({share: NaN})).toThrow(/a share of/);
  });

  it('hours at 90% or less (SI 1995/300 reg E5A(1)(c), SA-134; SI 2008/653 '
    + 'reg 2.D.5(1)(d), SA-135; SI 2015/94 reg 84(2)(a), SA-136)', () => {
    expect(part({hoursKept: 0.9})).not.toThrow();
    expect(part({hoursKept: 0.9001})).toThrow(/90% of the average/);
    expect(part({hoursKept: 0})).toThrow(/not between 0 and 1/);
    expect(part({hoursKept: 1})).toThrow(/not between 0 and 1/);
    expect(part({hoursKept: NaN})).toThrow(/not between 0 and 1/);
  });

  it('two and no more (SI 1995/300 reg E5A(10), SA-134; SI 2008/653 reg '
    + '2.D.5(7), SA-135; SI 2015/94 reg 84(7), SA-136)', () => {
    const once = part({share: 0.2})().benefits;
    const twice = part({share: 0.2}, isoDate('2028-04-01'), once)().benefits;
    expect(part({share: 0.2}, isoDate('2030-04-01'), twice))
      .toThrow(/more than 2 times/);
  });

  it('a pension of 0.05% of the lump sum and death benefit allowance or '
    + 'more (SI 2015/95 reg 31(3)(b), SA-137, amended by SI 2024/281 reg '
    + '33, SA-141; ITEPA 2003 s.637R, SA-133)', () => {
    const least = LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE * 0.0005;
    expect(least).toBeCloseTo(536.55, 6);
    const holding = (pension: number) => flatPayMember(
      [s2015('2022-04-01', null)], {stated: pension / RISE});
    // All they hold, not the share of it taken.
    expect(part({share: 0.2}, CUT, holding(least + 0.01))).not.toThrow();
    expect(part({share: 1}, CUT, holding(least - 0.01)))
      .toThrow(/under the least/);
  });

  it('a member building up to the day before (SI 2015/94 reg 84(1)(b), '
    + 'SA-136)', () => {
    const on = isoDate('2027-01-01');
    expect(part({}, on, held12000().leave(on))).toThrow(/not building/);
    expect(part({}, on, held12000().optOut(isoDate('2026-12-31'))))
      .toThrow(/not building/);
    const back = held12000().optOut(isoDate('2026-06-30')).rejoin(on);
    expect(part({}, on, back)).toThrow(/the day they began/);
    expect(part({}, isoDate('2027-01-02'), back)).not.toThrow();
    // Leaving on the first day of the lower pay is a day's service after it.
    expect(() => part({}, on)().benefits.leave(on)).not.toThrow();
  });

  it('no other draw on the same day', () => {
    const {benefits} = part({})();
    expect(part({}, CUT, benefits)).toThrow(/a second draw/);
    expect(() => benefits.draw(CUT, {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    })).toThrow(/a second draw/);
  });

  it('none after drawing the 2015 Section at work, at 75', () => {
    const {benefits} = held12000({born: '1955-01-01'}).draw(
      isoDate('2030-01-01'),
      {sections: [SECTIONS.s2015], cash: automaticOnly},
    );
    expect(part({}, isoDate('2030-02-01'), benefits))
      .toThrow(/the 2015 Section is drawn/);
  });

  it('none before 1 October 2023, when its rules came in (SI 2023/952 reg '
    + '1(2), SA-139)', () => {
    const unstated = held12000({stated: undefined});
    expect(part({}, isoDate('2023-10-01'), unstated)).not.toThrow();
    expect(part({}, isoDate('2023-09-30'), unstated))
      .toThrow(/before its rules were in force/);
  });

  it('nobody under the minimum pension age (SI 2015/94 reg 84(1)(a), '
    + 'SA-136)', () => {
    // Joined after 3 November 2021, so it is 57 from 6 April 2028. They are
    // 57 on 1 January 2029.
    const joined2022 = flatPayMember(
      [s2015('2022-04-01', null)], {stated: 10_000, born: '1972-01-01'});
    expect(part({}, isoDate('2028-12-31'), joined2022))
      .toThrow(/minimum pension age, 57/);
    expect(part({}, isoDate('2029-01-01'), joined2022)).not.toThrow();
  });

  it('the 1995 Section only whole, on a protected pension age (SI 1995/300 '
    + 'reg E5A(8), SA-134)', () => {
    // 55 from January 2028 by their protected age. The age for everyone
    // else is 57 from 6 April 2028, which they reach in January 2030.
    const at55 = held12000({born: '1973-01-01'});
    expect(part({}, isoDate('2028-04-05'), at55)).not.toThrow();
    expect(part({}, isoDate('2028-04-06'), at55)).toThrow(/takes all of it/);
    expect(part({share: 0.95}, isoDate('2028-04-06'), at55)).not.toThrow();
    expect(part({}, isoDate('2029-12-31'), at55)).toThrow(/takes all of it/);
    expect(part({}, isoDate('2030-01-01'), at55)).not.toThrow();
  });

  it('a member whose McCloud choice is made', () => {
    expect(part({}, CUT, flatPayMember(TWENTY_YEARS)))
      .toThrow(/chooseMcCloud/);
  });
});
