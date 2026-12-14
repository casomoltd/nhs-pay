/**
 * Final pay for a member who gives up pay each month and has a gap in
 * service. A year served then takes days from both sides of the gap, so
 * deductions are set against the whole of it and never against one side: a
 * few days at one end can hold a month's deduction. The members are invented.
 */
import {describe, expect, it} from 'vitest';
import {isoDate, isoMonth} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {Membership} from '../src/member/index.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {flatPayMember, s1995, s2015} from './flat-pay-member.js';

/** The 1995 Section's final pay on `on`, the last day and the draw, with
 *  `monthly` given up every month from a yearly pay of `todaysMoney`. */
const finalPayOn = (on: string, {service, todaysMoney, monthly}: {
  readonly service: readonly Membership[];
  readonly todaysMoney: number;
  readonly monthly: number;
}) => {
  const member = flatPayMember(service, {pay: {
    declared: [],
    statedBeforeSacrifice: Array.from({length: 32}, (_, i) =>
      ({schemeYearEnd: schemeYearEnd(1998 + i), todaysMoney})),
    sacrifices: [{
      monthlyCash: monthly, from: isoMonth('1999-04'), to: isoMonth('2028-03'),
    }],
  }}).chooseMcCloud('legacy-basis');
  const day = isoDate(on);
  const left = member.periods.at(-1)?.span.to === null
    ? member.leave(day) : member;
  const {awards: [legacy]} = left.draw(day, {
    sections: [SECTIONS.s1995], cash: {kind: 'automatic-only'},
  });
  if (legacy.provenance.accrual !== 'final-salary') {
    throw new Error('not a final salary award');
  }
  return legacy.provenance.runs[0].finalPay;
};

describe('a salary sacrifice either side of a gap', () => {
  it('is set against a year served that takes days from both', () => {
    // The last 365 days served are 360 since June 2021 and five before it,
    // the 16th of December among them: thirteen deductions. The year before
    // them, 17 December 2019 to 15 December 2020, has eleven and is the best.
    const service = [
      s1995('2000-04-01', '2015-03-31'), s2015('2015-04-01', '2020-12-20'),
      s2015('2021-06-01', '2022-05-26'),
    ];
    expect(finalPayOn('2022-05-26', {
      service, todaysMoney: 36_500, monthly: 600,
    })).toBeCloseTo(36_500 - 11 * 600, 6);
  });

  it.each(['2026-10-28', '2027-10-29'])(
    'is set against each year served to %s', (day) => {
      // A fortnight off in October 2024, after that month's deduction.
      const service = [
        s1995('2002-04-01', '2022-03-31'), s2015('2022-04-01', '2024-10-17'),
        s2015('2024-11-01', null),
      ];
      expect(finalPayOn(day, {service, todaysMoney: 40_000, monthly: 400}))
        .toBeCloseTo(40_000 - 12 * 400, 6);
    });
});
