/**
 * The cut in hours that comes with a partial retirement: what it does to the
 * pay received and to whole-time pay, how a second one is tested, and the
 * rule that pay must not climb back for 12 months. What the
 * pension pays is `partial-retirement.test.ts`'s.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {isoDate, isoMonth} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {MemberBenefits} from '../src/member/index.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {
  flatPayMember, PAY, s2008, s2015, TWENTY_YEARS,
} from './flat-pay-member.js';
import type {FlatPayGiven} from './flat-pay-member.js';
import {spanOf} from './helpers.js';

const taking = {
  share: 0.5, hoursKept: 0.8, cash: {kind: 'automatic-only'},
} as const;
const OCTOBER = isoDate('2026-10-01');

const member = (given: FlatPayGiven = {}) =>
  flatPayMember(TWENTY_YEARS, given).chooseMcCloud('legacy-basis');
const payIn = ({payPath}: MemberBenefits, year: number) =>
  payPath.payFor(schemeYearEnd(year)).pay;
/** The yearly rate paid over some months of 2026-27. */
const rateOver = (
  {payPath}: MemberBenefits, from: string, count: number,
) => payPath.payForMonths(
  schemeYearEnd(2027), {from: isoMonth(from), count}).beforeSacrifice;
/** What a final-salary section reads for the whole of a scheme year. */
const wholeTimeIn = ({payPath}: MemberBenefits, year: number) => {
  const {beforeSacrifice, sacrificed} = payPath.wholeTimePay(
    schemeYearEnd(year), spanOf(`${year - 1}-04-01`, `${year}-03-31`));
  return beforeSacrifice - sacrificed;
};
/** A year's pay the caller sets, as a scenario does. */
const stating = (todaysMoney: number, year: number) => member({pay: {
  statedBeforeSacrifice: [{schemeYearEnd: schemeYearEnd(year), todaysMoney}],
}});

describe('a pay cut', () => {
  it('changes pay from its day, in both halves of the year', () => {
    const {benefits} = member().retirePartially(OCTOBER, taking);
    expect(payIn(benefits, 2026)).toBe(PAY);
    expect(payIn(benefits, 2027)).toBeCloseTo(36_000, 6);
    expect(payIn(benefits, 2028)).toBeCloseTo(32_000, 6);
  });

  it('starts with the month most of which is on the lower pay', () => {
    // Sixteen days of October on the old pay keep the month on it.
    const octoberPay = (day: string) => {
      const {benefits} = member().retirePartially(isoDate(day), taking);
      return payIn(benefits, 2027);
    };
    expect(octoberPay('2026-10-16')).toBeCloseTo(36_000, 6);
    expect(octoberPay('2026-10-17')).toBeCloseTo(36_000 + 8_000 / 12, 6);
  });

  it('is read by the month over part of a year', () => {
    const {benefits} = member().retirePartially(OCTOBER, taking);
    expect(rateOver(benefits, '2026-04', 6)).toBe(PAY);
    expect(rateOver(benefits, '2026-07', 6)).toBeCloseTo(36_000, 6);
    expect(rateOver(benefits, '2026-10', 6)).toBeCloseTo(32_000, 6);
  });

  it('is still there for someone who leaves and comes back', () => {
    const {benefits} = member().retirePartially(OCTOBER, taking);
    const back = benefits.leave(isoDate('2027-03-31'))
      .rejoin(isoDate('2028-04-01'));
    expect(payIn(back, 2029)).toBeCloseTo(32_000, 6);
  });
});

describe('a tax year\'s pension input after the cut', () => {
  it('is worked as if nothing were drawn, on the pay they then have', () => {
    const undrawn = member({stated: 10_000});
    const closing = (benefits: MemberBenefits) =>
      benefits.pensionInputPeriod(taxYearEnd(2028), 0)
        .arrangements[1].pensionClosing;
    const {benefits} = undrawn.retirePartially(isoDate('2027-04-01'), taking);
    // One year's slice, on £8,000 of pay less. The year ends on 5 April, the
    // day before that slice's first rise.
    expect(closing(undrawn) - closing(benefits)).toBeCloseTo(8_000 / 54, 6);
  });
});

describe('current pay given as at a day after the cut', () => {
  const declaredNothing = (todaysMoney: number) => member({pay: {
    declared: [],
    current: {todaysMoney, asAt: isoDate('2026-03-31')},
  }});
  const march = isoDate('2026-03-01');

  it('is pay after it, so pay before is worked back up', () => {
    const {benefits} = declaredNothing(32_000).retirePartially(march, taking);
    expect(payIn(benefits, 2025)).toBeCloseTo(PAY, 6);
    expect(payIn(benefits, 2027)).toBeCloseTo(32_000, 6);
  });

  it('is worked back up for final pay after it too', () => {
    const {benefits} = declaredNothing(32_000).retirePartially(march, taking);
    expect(wholeTimeIn(benefits, 2027)).toBeCloseTo(PAY, 6);
  });
});

describe('whole-time pay, which a legacy pension\'s final pay reads (SI '
  + '1995/300 reg R5(4), SA-134; SI 2008/653 reg 2.A.13(2) and (3), SA-135)',
() => {
  /** £600 a year given up, on £40,000. */
  const givingUp = () => member({pay: {
    declared: [],
    sacrifices: [{
      monthlyCash: 50, from: isoMonth('2022-04'), to: isoMonth('2032-03'),
    }],
  }});

  it('doesn\'t fall with the hours (NHSBSA, partial retirement factsheet V8, '
    + 'SA-147: "would remain the same")', () => {
    const {benefits} = member().retirePartially(OCTOBER, taking);
    for (const year of [2026, 2027, 2028, 2031]) {
      expect(wholeTimeIn(benefits, year)).toBeCloseTo(PAY, 6);
    }
  });

  it('is £39,400 with £600 a year given up, and £39,250 on four fifths of '
    + 'the hours (our reading of SA-168 beside KA-04372, SA-71)', () => {
    const {benefits} = givingUp().retirePartially(OCTOBER, taking);
    expect(wholeTimeIn(benefits, 2026)).toBeCloseTo(39_400, 6);
    expect(wholeTimeIn(benefits, 2028)).toBeCloseTo(39_250, 6);
    // Six months of each in the year of the cut.
    expect(wholeTimeIn(benefits, 2027)).toBeCloseTo(39_325, 6);
    // The 2015 pot loses the £600 whichever it is.
    expect(payIn(benefits, 2028)).toBeCloseTo(31_400, 6);
  });

  it.each([
    ['1995', TWENTY_YEARS, SECTIONS.s1995],
    ['2008', [
      s2008('2010-04-01', '2022-03-31'), s2015('2022-04-01', null),
    ], SECTIONS.s2008],
  ] as const)('is what final pay reads for the %s pension left behind', (
    _, service, section) => {
    const day = isoDate('2037-03-31');
    // Ten years after the cut, so no year before it is looked back to.
    const {benefits} = flatPayMember(service, {born: '1965-01-01', pay: {
      declared: [],
      sacrifices: [{
        monthlyCash: 50, from: isoMonth('2012-04'), to: isoMonth('2037-03'),
      }],
    }}).chooseMcCloud('legacy-basis').retirePartially(OCTOBER, taking);
    const {awards: [legacy]} = benefits.leave(day).draw(day, {
      sections: [section], cash: taking.cash,
    });
    expect(legacy.provenance).toMatchObject({
      runs: [{finalPay: expect.closeTo(39_250, 6) as number}],
    });
  });

  it('is worked up from what a stated year after the cut was paid', () => {
    const {benefits} = stating(32_000, 2028).retirePartially(OCTOBER, taking);
    expect(payIn(benefits, 2028)).toBe(32_000);
    expect(wholeTimeIn(benefits, 2028)).toBeCloseTo(PAY, 6);
  });

  it('is worked up from a declared year too, already after its deductions',
    () => {
      const {benefits} = member({pay: {
        declared: [{schemeYearEnd: schemeYearEnd(2028), todaysMoney: 31_400}],
        sacrifices: [{
          monthlyCash: 50, from: isoMonth('2022-04'), to: isoMonth('2032-03'),
        }],
      }}).retirePartially(OCTOBER, taking);
      expect(wholeTimeIn(benefits, 2028)).toBeCloseTo(39_250, 6);
    });
});

describe('pay climbing back', () => {
  it('above 90% in the 12 months is refused, on a stated year (SI 1995/300 '
    + 'reg E5B, SA-134; SI 2008/653 reg 2.D.6, SA-135; SI 2015/94 reg '
    + '86(3), SA-136)', () => {
    // 2027-28 starts six months into the twelve.
    expect(() => stating(36_000, 2028).retirePartially(OCTOBER, taking))
      .not.toThrow();
    expect(() => stating(36_001, 2028).retirePartially(OCTOBER, taking))
      .toThrow(/over the 36000 that keeps/);
  });

  it('is tested after a second cut on the hours before that one', () => {
    // Four fifths, two years on them, then four fifths of those: 90% of
    // £32,000.
    const twice = (todaysMoney: number) => () => stating(todaysMoney, 2029)
      .retirePartially(isoDate('2026-04-01'), {...taking, share: 0.2})
      .benefits.retirePartially(
        isoDate('2028-04-01'), {...taking, share: 0.2});
    expect(twice(28_800)).not.toThrow();
    expect(twice(28_801)).toThrow(/that keeps/);
  });

  it('is tested before any salary sacrifice (SI 1995/300 reg E5B, SA-134)',
    () => {
      // £600 a year given up, so £36,300 is £35,700 after it.
      const giving = (todaysMoney: number) => () => member({pay: {
        declared: [],
        statedBeforeSacrifice: [
          {schemeYearEnd: schemeYearEnd(2028), todaysMoney},
        ],
        sacrifices: [{
          monthlyCash: 50, from: isoMonth('2022-04'), to: isoMonth('2032-03'),
        }],
      }}).retirePartially(OCTOBER, taking);
      expect(giving(36_000)).not.toThrow();
      expect(giving(36_300)).toThrow(/that keeps/);
    });

  it('to exactly 90% is allowed, whatever floating point makes of it', () => {
    // On £29,509 since a cut to nine tenths, and stated on it next year too.
    // £29,509 over 0.9, times 0.9, is a hair under £29,509.
    const current = 29_509;
    const at = (stated: number) => () => member({pay: {
      declared: [],
      current: {todaysMoney: current, asAt: isoDate('2026-03-31')},
      statedBeforeSacrifice: [
        {schemeYearEnd: schemeYearEnd(2027), todaysMoney: stated},
      ],
    }}).retirePartially(isoDate('2026-03-01'), {...taking, hoursKept: 0.9});
    expect(at(current)).not.toThrow();
    expect(at(current + 0.01)).toThrow(/that keeps/);
  });

  it('after the 12 months is the member\'s to choose (NHSBSA, partial '
    + 'retirement factsheet V8, SA-147: "After 12 months you can increase '
    + 'your pensionable pay")', () => {
    const {benefits} = stating(PAY, 2029).retirePartially(OCTOBER, taking);
    expect(payIn(benefits, 2029)).toBe(PAY);
    expect(payIn(benefits, 2030)).toBeCloseTo(32_000, 6);
  });

  it('counts a year that shares a month with the 12, and no less', () => {
    // From 17 April the twelve months end on 16 April 2028, sixteen days of
    // the month; from the 16th they end a day short of that.
    const climbing = stating(PAY, 2029);
    expect(() => climbing.retirePartially(isoDate('2027-04-17'), taking))
      .toThrow(/that keeps/);
    expect(() => climbing.retirePartially(isoDate('2027-04-16'), taking))
      .not.toThrow();
  });

  it('by a move up the scale doesn\'t count (NHSBSA, SA-147)', () => {
    const entry = {label: 'Entry', salary: 30_000, yearsExperience: 0};
    const top = {label: 'Top', salary: 40_000, yearsExperience: 1};
    const climbing = member({pay: {
      ladder: {current: entry, points: [entry, top]},
    }});
    expect(() => climbing.retirePartially(OCTOBER, {...taking, hoursKept: 0.9}))
      .not.toThrow();
  });
});

describe('a stated year the cut falls in', () => {
  it('keeps its total, split between the two rates', () => {
    const {benefits} = stating(36_000, 2027).retirePartially(OCTOBER, taking);
    expect(payIn(benefits, 2027)).toBeCloseTo(36_000, 6);
    expect(rateOver(benefits, '2026-04', 6)).toBeCloseTo(PAY, 6);
  });

  it('isn\'t held to 90%, since part of it was paid before the cut', () => {
    // Half a year at £42,222 and half at four fifths of that.
    const {benefits} = stating(38_000, 2027).retirePartially(OCTOBER, taking);
    expect(rateOver(benefits, '2026-04', 6)).toBeCloseTo(38_000 / 0.9, 6);
  });
});

describe('a salary sacrifice in the year of a cut', () => {
  /** Built since 2016, giving up `monthlyCash` a month until `to`. */
  const giving = (monthlyCash: number, to = '2027-03') => flatPayMember(
    [s2015('2016-04-01', null)], {pay: {sacrifices: [
      {monthlyCash, from: isoMonth('2026-04'), to: isoMonth(to)},
    ]}});
  const halved = (benefits: MemberBenefits, share = 0.5) => benefits
    .retirePartially(OCTOBER, {...taking, share, hoursKept: 0.5}).benefits;
  const ledgerOf = ({section2015}: MemberBenefits) =>
    section2015?.ledgers.todaysMoney;

  it('is set against the whole year\'s pay', () => {
    // £1,667 a month after the cut, and £30,000 in the year.
    const row = ledgerOf(halved(giving(1_800)))?.years
      .find(({schemeYearEnd: year}) => year === 2027);
    expect(row?.pensionableEarnings).toBeCloseTo(30_000 - 12 * 1_800, 6);
    expect(() => halved(giving(2_501))).toThrow(RangeError);
  });

  it('is set against the months served and no more, for one who leaves', () => {
    // £5,000 for three months: the year's £40,000 covers it, and a leaver's
    // £10,000 to 30 June doesn't.
    const sacrificing = giving(5_000, '2026-06');
    expect(() => ledgerOf(sacrificing)).not.toThrow();
    expect(() => ledgerOf(sacrificing.leave(isoDate('2026-06-30'))))
      .toThrow(/sacrifices 15000 of 10000 paid/);
  });

  it('can\'t take back more than the pot has left', () => {
    // All of it taken, then six months that cost more than they pay.
    expect(() => halved(giving(1_800), 1)).toThrow(RangeError);
    expect(() => halved(giving(1_600), 1)).not.toThrow();
  });
});

describe('a second cut', () => {
  const {benefits} = member().retirePartially(isoDate('2026-04-01'), taking);
  const again = (hoursKept: number, on = OCTOBER) =>
    () => benefits.retirePartially(on, {...taking, hoursKept});

  it('multiplies on the hours worked the day before', () => {
    expect(payIn(again(0.5)().benefits, 2028)).toBeCloseTo(0.4 * PAY, 6);
  });

  it('inside a year of the first is tested on hours from both sides of it '
    + '(SI 1995/300 reg E5A(1)(c), SA-134; NHSBSA, partial retirement '
    + 'employer factsheet V17, SA-158, "Reduction of pensionable pay")',
  () => {
    // 0.76 of the hours before either cut. The average is 0.9 of them six
    // months after the first, and 0.8 two years after it.
    expect(again(0.95)).not.toThrow();
    expect(again(0.95, isoDate('2028-04-01'))).toThrow(/90% of the average/);
    expect(again(0.9, isoDate('2028-04-01'))).not.toThrow();
  });

  it('of exactly 90% is allowed, whatever floating point makes of it', () => {
    // 366 days at 0.74, added up and divided by 366, is a hair under 0.74.
    const first = member().retirePartially(
      isoDate('2026-04-01'), {...taking, share: 0.2, hoursKept: 0.74});
    expect(() => first.benefits.retirePartially(
      isoDate('2028-04-01'), {...taking, share: 0.2, hoursKept: 0.9}))
      .not.toThrow();
  });

  it('reads the average by the day', () => {
    // On 1 January 2027: 90 days on all the hours, 275 on four fifths.
    const day = isoDate('2027-01-01');
    const most = 0.9 * (90 + 275 * 0.8) / 365 / 0.8;
    expect(again(most, day)).not.toThrow();
    expect(again(most + 0.0001, day)).toThrow(/90% of the average/);
  });
});
