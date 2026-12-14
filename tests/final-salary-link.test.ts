/**
 * Final pay across a gap in service, held to NHSBSA's own worked examples:
 * "Final salary linking", V3 (SA-146), Examples 1 to 10. Each row below is
 * one example: the service, the pay and the results the guide prints.
 *
 * The guide gives lengths of service and not dates, so the dates are chosen
 * here to fit them. It also takes two things as given that it does not work
 * out, and so do these rows:
 *
 * - the 2015 Section pension, added only to check the printed total;
 * - the price rises on a pension kept apart. Pay here is in today's money,
 *   where a price rise does not show, so the earlier run's pay is the
 *   guide's figure raised by the guide's own ratio.
 */
import {describe, expect, it} from 'vitest';
import {isoDate, isoMonth, isoToDate} from '../src/iso-date.js';
import {memberBenefits, SECTIONS} from '../src/member/index.js';
import {linkedTo} from '../src/member/service.js';
import {buildPayPath, PAY_BASES} from '../src/pay-path.js';
import type {PayPath} from '../src/pay-path.js';
import {createPrices} from '../src/pension/prices.js';
import {
  schemeYearEnd, schemeYearEndFor,
} from '../src/pension/scheme-year.js';
import {
  bestSingleOf3, bestSingleServed, lastYearServed, meanOf3ConsecutiveIn10,
  meanServed,
} from '../src/sections/final-pay.js';
import {unreducedPension, WHOLE_PENSION} from '../src/sections/final-salary.js';
import type {FinalSalaryRules} from '../src/sections/final-salary.js';
import {RULES_1995} from '../src/sections/section-1995.js';
import {RULES_2008} from '../src/sections/section-2008.js';
import type {ClosedSpan} from '../src/span.js';
import {spanOf} from './helpers.js';

/** Service on one rate of pay. */
interface Paid {
  readonly span: ClosedSpan;
  readonly pay: number;
}

/** One legacy section in an example, and what the guide prints for it. */
interface Printed {
  readonly rules: FinalSalaryRules;
  readonly legacy: readonly Paid[];
  readonly service2015: readonly Paid[];
  readonly pension: number;
  readonly lumpSum: number;
  /** The pension of each run worked out apart, where the guide prints
   *  them. */
  readonly apart?: readonly number[];
}

interface Example {
  readonly example: number;
  readonly sections: readonly Printed[];
  /** The 2015 Section pension, as the guide gives it. */
  readonly given2015: number;
  readonly total: number;
}

/** The guide prints to the penny. */
const PENNY = 2;

/** Whole scheme years from the 1 April of `from`. */
const years = (from: number, count: number, pay: number): Paid => ({
  span: spanOf(`${from}-04-01`, `${from + count}-03-31`), pay,
});

/** The guide's pay, raised by the price rises it prints on a pension. */
const raised = (pay: number, before: number, after: number) =>
  pay * after / before;

const EXAMPLES: readonly Example[] = [
  {
    example: 1, given2015: 13_000, total: 20_500,
    sections: [{
      rules: RULES_1995, legacy: [years(2005, 10, 30_000)],
      service2015: [years(2015, 20, 60_000)], pension: 7_500, lumpSum: 22_500,
    }],
  },
  {
    example: 2, given2015: 13_000, total: 19_666.67,
    sections: [{
      rules: RULES_2008, legacy: [years(2008, 10, 25_000)],
      service2015: [years(2018, 20, 40_000)], pension: 6_666.67, lumpSum: 0,
    }],
  },
  {
    // A break of more than 12 months and up to five years inside 2015
    // Section service. The guide prints no price rise on the £40,000.
    example: 3, given2015: 10_000, total: 17_500,
    sections: [{
      rules: RULES_1995, legacy: [years(2005, 10, 30_000)],
      service2015: [years(2015, 5, 40_000), years(2022, 5, 60_000)],
      pension: 7_500, lumpSum: 22_500,
    }],
  },
  {
    example: 4, given2015: 10_000, total: 20_000,
    sections: [{
      rules: RULES_2008, legacy: [years(2008, 10, 30_000)],
      service2015: [years(2018, 5, 40_000), years(2025, 5, 60_000)],
      pension: 10_000, lumpSum: 0,
    }],
  },
  {
    // A break of more than 12 months and up to five years inside the 1995
    // Section: £2,500 raised to £3,200, then £5,000; or £10,000 joined.
    example: 5, given2015: 9_200, total: 19_200,
    sections: [{
      rules: RULES_1995,
      legacy: [
        years(1996, 8, raised(25_000, 2_500, 3_200)), years(2007, 8, 40_000),
      ],
      service2015: [years(2015, 10, 50_000)],
      pension: 10_000, lumpSum: 30_000, apart: [3_200, 5_000],
    }],
  },
  {
    // £1,250 raised to £1,450, then £1,666.67; or £4,166.67 joined.
    example: 6, given2015: 9_200, total: 13_366.67,
    sections: [{
      rules: RULES_2008,
      legacy: [
        years(2008, 3, raised(25_000, 1_250, 1_450)), years(2013, 2, 40_000),
      ],
      service2015: [years(2015, 10, 50_000)],
      pension: 4_166.67, lumpSum: 0, apart: [1_450, 1_666.67],
    }],
  },
  {
    // A break of more than five years inside 2015 Section service: the link
    // stops at it, and £5,000 is raised to £5,200. The two 2015 Section
    // pensions given are £3,200 and £4,500.
    example: 7, given2015: 3_200 + 4_500, total: 12_900,
    sections: [{
      rules: RULES_1995, legacy: [years(2005, 10, 30_000)],
      service2015: [
        years(2015, 5, raised(40_000, 5_000, 5_200)), years(2026, 5, 50_000),
      ],
      pension: 5_200, lumpSum: 15_600,
    }],
  },
  {
    // Example 5 with a break of more than five years: the link is the same.
    example: 8, given2015: 9_200, total: 19_200,
    sections: [{
      rules: RULES_1995,
      legacy: [
        years(1993, 8, raised(25_000, 2_500, 3_200)), years(2007, 8, 40_000),
      ],
      service2015: [years(2015, 10, 50_000)],
      pension: 10_000, lumpSum: 30_000, apart: [3_200, 5_000],
    }],
  },
  {
    // More than five years between the 2008 and 2015 Sections: no link.
    example: 9, given2015: 9_200, total: 10_450,
    sections: [{
      rules: RULES_2008, legacy: [years(2009, 3, 25_000)],
      service2015: [years(2018, 10, 50_000)], pension: 1_250, lumpSum: 0,
    }],
  },
  {
    // All three sections. The 1995 Section is not the one the member was
    // last in, so no 2015 Section service follows it: £2,500 raised to
    // £3,500.
    example: 10, given2015: 7_500, total: 13_000,
    sections: [
      {
        rules: RULES_1995,
        legacy: [years(1995, 10, raised(20_000, 2_500, 3_500))],
        service2015: [], pension: 3_500, lumpSum: 10_500,
      },
      {
        rules: RULES_2008, legacy: [years(2012, 3, 30_000)],
        service2015: [years(2015, 10, 40_000)], pension: 2_000, lumpSum: 0,
      },
    ],
  },
];

/** A pay path over the service given. Pay for a scheme year with no service
 *  throws: final pay must not read one. */
function pathOver(service: readonly Paid[]): PayPath {
  const payIn = (year: number) => {
    const during = service.find(({span}) =>
      schemeYearEndFor(isoToDate(span.from)) <= year
      && year <= schemeYearEndFor(isoToDate(span.to)));
    if (during) return during.pay;
    throw new RangeError(`pay read outside service, for ${year}`);
  };
  return {
    payFor: (year) => ({
      pay: payIn(year), basis: PAY_BASES.declared, sacrificed: 0,
    }),
    payForMonths: () => {
      throw new RangeError('a final-salary measure reads whole years');
    },
    payBeforeSacrifice: payIn,
    sacrificedOver: () => 0,
    wholeTimePay: (year) => ({beforeSacrifice: payIn(year), sacrificed: 0}),
  };
}

/** A legacy pension over the service given, its final pay following the
 *  linked spells. */
function pensionOver(
  rules: FinalSalaryRules, legacy: readonly Paid[], linked: readonly Paid[],
) {
  return unreducedPension(rules, [
    ...legacy.map(({span}) => ({span, counts: true})),
    ...linked.map(({span}) => ({span, counts: false})),
  ], pathOver([...legacy, ...linked]), WHOLE_PENSION);
}

/** The 2015 Section service in an example that the link reaches. */
function linkedIn({legacy, service2015}: Printed): Paid[] {
  const last = legacy[legacy.length - 1].span;
  const linked = linkedTo(last, service2015.map((s) => s.span));
  return service2015.filter((s) => linked.includes(s.span));
}

describe('NHSBSA\'s worked examples of the final salary link (SA-146)', () => {
  it.each(EXAMPLES)('Example $example', ({sections, given2015, total}) => {
    const pensions = sections.map((section) => {
      const {pension, automaticLumpSum} = pensionOver(
        section.rules, section.legacy, linkedIn(section));
      expect(pension).toBeCloseTo(section.pension, PENNY);
      expect(automaticLumpSum).toBeCloseTo(section.lumpSum, PENNY);
      return pension;
    });
    const legacyTotal = pensions.reduce((sum, p) => sum + p, 0);
    expect(legacyTotal + given2015).toBeCloseTo(total, PENNY);
  });

  const printedApart = EXAMPLES.flatMap(({example, sections}) =>
    sections.flatMap((section) => section.apart === undefined
      ? []
      : [{example, section, apart: section.apart}]));

  it.each(printedApart)(
    'Example $example, each run apart', ({section, apart}) => {
      const {rules, legacy} = section;
      const each = legacy.map((paid, i) => pensionOver(
        rules, [paid], i === legacy.length - 1 ? linkedIn(section) : [],
      ).pension);
      each.forEach((pension, i) => {
        expect(pension).toBeCloseTo(apart[i], PENNY);
      });
      expect(each).toHaveLength(apart.length);
    },
  );

  it('Example 10 comes out the same for a member built from it', () => {
    // The service as a member declares it. Every year served is declared
    // in today's money, so nothing is estimated.
    const [in1995, in2008] = EXAMPLES[9].sections;
    const paid = [...in1995.legacy, ...in2008.legacy, ...in2008.service2015];
    const benefits = memberBenefits({
      dateOfBirth: isoDate('1965-06-15'),
      service: [
        {section: SECTIONS.s1995, span: in1995.legacy[0].span},
        {section: SECTIONS.s2008, span: in2008.legacy[0].span},
        {section: SECTIONS.s2015, span: in2008.service2015[0].span},
      ],
      pay: {
        declared: paid.flatMap(({span, pay}) => {
          const first = schemeYearEndFor(isoToDate(span.from));
          const last = schemeYearEndFor(isoToDate(span.to));
          return Array.from({length: last - first + 1}, (_, i) =>
            ({schemeYearEnd: schemeYearEnd(first + i), todaysMoney: pay}));
        }),
        current: {todaysMoney: 40_000, asAt: isoDate('2026-09-23')},
        ladder: null, partTime: false,
        sacrifices: [], statedBeforeSacrifice: [],
      },
      statement: null,
    }, {assumedCpi: 0, pastYears: 'assumed'}, new Date(2026, 8, 23));
    expect(benefits.remedy).toBe(false);
    const [held1995, held2008] = benefits.now().bySection;
    expect(held1995.pension.real).toBeCloseTo(in1995.pension, PENNY);
    expect(held1995.automaticLumpSum.real).toBeCloseTo(in1995.lumpSum, PENNY);
    expect(held2008.pension.real).toBeCloseTo(in2008.pension, PENNY);
  });
});

describe('a gap of 12 months (SI 1995/300 reg L4(2), SA-134; '
  + 'SI 2008/653 reg 2.A.4(4) and (5), SA-135)', () => {
  // Five years on £50,000, then back for five on £30,000. Apart is worth
  // more: 5/80 of £50,000 and 5/80 of £30,000, £5,000. Joined up, all ten
  // on £30,000, £3,750.
  const before = spanOf('2005-04-01', '2010-03-31');
  const over = (rules: FinalSalaryRules, back: string) =>
    unreducedPension(rules, [
      {span: before, counts: true},
      {span: spanOf(back, '2016-03-31'), counts: true},
    ], pathOver([
      {span: before, pay: 50_000}, {span: spanOf(back, '2016-03-31'), pay: 30_000},
    ]), WHOLE_PENSION);

  it('splits the service where it lasts 12 months', () => {
    const {runs, pension} = over(RULES_1995, '2011-04-01');
    expect(pension).toBeCloseTo(5_000, 9);
    expect(runs).toEqual([
      expect.objectContaining(
        {membership: 5, finalPay: 50_000, measuredOn: '2010-03-31'}),
      expect.objectContaining(
        {membership: 5, finalPay: 30_000, measuredOn: '2016-03-31'}),
    ]);
  });

  it('splits it at a gap in linked 2015 Section service too, for someone back '
    + 'on lower pay (our reading of SA-146, Examples 3 and 4)', () => {
    // Ten years to 2015, 2015 Section service on £60,000 to 2020, and back
    // two years later on £40,000: 10/80 of £60,000, not of £40,000.
    const {runs, pension} = pensionOver(
      RULES_1995, [years(2005, 10, 60_000)],
      [years(2015, 5, 60_000), years(2022, 5, 40_000)],
    );
    expect(pension).toBeCloseTo(7_500, 9);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      membership: 10, finalPay: 60_000, measuredOn: '2020-03-31',
    });
  });

  it('is worth more joined up in the 2008 Section, which looks back ten years',
    () => {
      // SI 2008/653 reg 2.G.3 (SA-135). Joined up, the best three years are
      // the £50,000 ones before the gap: 10/60 of £50,000.
      const {pension, runs} = over(RULES_2008, '2011-04-01');
      expect(pension).toBeCloseTo(10 * 50_000 / 60, 9);
      expect(runs).toHaveLength(1);
    });

  it('leaves it continuous a day short of that', () => {
    const {runs, pension} = over(RULES_1995, '2011-03-31');
    expect(runs).toHaveLength(1);
    // Ten years and the one day of 31 March 2011, all on £30,000.
    expect(pension).toBeCloseTo((10 + 1 / 365) / 80 * 30_000, 9);
  });
});

describe('several long gaps', () => {
  it('compares every run apart with every run joined, in the 1995 Section',
    () => {
      // Our reading of SI 1995/300 reg L4(3)(a) (SA-134). Four years each on
      // £50,000, £20,000 and £40,000. Apart: 4/80 of £110,000, £5,500.
      // Joined: 12/80 of £40,000, £6,000. Joining the last two alone would
      // give £6,500, which the reading does not offer.
      const service = [
        years(1995, 4, 50_000), years(2001, 4, 20_000), years(2007, 4, 40_000),
      ];
      const {pension, runs} = pensionOver(RULES_1995, service, []);
      expect(pension).toBeCloseTo(6_000, 9);
      expect(runs).toHaveLength(1);
    });
});

describe('final pay for a member not in the scheme throughout', () => {
  const spansOf = (service: readonly Paid[]) => service.map((s) => s.span);

  it('reads the last years in the scheme, in the 1995 Section', () => {
    // Our reading of SI 1995/300 reg C1(6)(a) (SA-134): one year back on
    // £20,000, and the two before the gap on £40,000.
    const service = [years(2005, 5, 40_000), years(2013, 1, 20_000)];
    expect(RULES_1995.finalPay.over(pathOver(service), spansOf(service)))
      .toBeCloseTo(40_000, 9);
  });

  it('reads three years across a gap but ten on the calendar, in the 2008',
    () => {
      // SI 2008/653 reg 2.A.10(6) to (8) (SA-135). Leaving on 31 March 2023,
      // the ten years open on 1 April 2013. Two years back on £30,000, and
      // before the gap 2013-14 on £45,000: (30 + 30 + 45) / 3, £35,000. The
      // £90,000 years are further back than ten.
      const service = [
        years(2008, 5, 90_000), years(2013, 1, 45_000), years(2021, 2, 30_000),
      ];
      expect(RULES_2008.finalPay.over(pathOver(service), spansOf(service)))
        .toBeCloseTo(35_000, 9);
    });

  it('raises less than a year of 1995 service to a year', () => {
    // SI 1995/300 reg C1(6)(b) (SA-134): back for 73 days, 18 January to
    // 31 March 2013, on £36,500 a year. Nothing before the gap is read.
    const service = [{span: spanOf('2013-01-18', '2013-03-31'), pay: 36_500}];
    expect(RULES_1995.finalPay.over(pathOver(service), spansOf(service)))
      .toBeCloseTo(36_500, 9);
  });

  it('averages less than 1,095 days of 2008 service', () => {
    // SI 2008/653 reg 2.A.10(7) (SA-135): a year on £20,000, one on £40,000.
    const service = [years(2009, 1, 20_000), years(2010, 1, 40_000)];
    expect(RULES_2008.finalPay.over(pathOver(service), spansOf(service)))
      .toBeCloseTo(30_000, 9);
  });

  it('agrees with the measure for a member in throughout', () => {
    // Years of 365 days ending 31 March, so the two ways of counting meet.
    const service = [years(2020, 2, 30_000), years(2022, 1, 45_000)];
    const path = pathOver(service);
    expect(bestSingleServed(path, spansOf(service)))
      .toBeCloseTo(bestSingleOf3(path, new Date(2023, 2, 31)), 9);
  });

  it('agrees with it in the 2008 Section too, over the same years', () => {
    // Ten years in, the last three the best: (45 + 36 + 45) / 3, £42,000.
    // Those three have 365 days each, so the two ways of counting meet.
    const service = [
      years(2013, 7, 30_000), years(2020, 1, 45_000), years(2021, 1, 36_000),
      years(2022, 1, 45_000),
    ];
    const path = pathOver(service);
    const mean = meanOf3ConsecutiveIn10(path, new Date(2023, 2, 31));
    expect(mean).toBeCloseTo(42_000, 9);
    expect(meanServed(path, spansOf(service))).toBeCloseTo(mean, 9);
  });

  it('splits a year that a mid-year return leaves part served', () => {
    // Back for 73 days, 18 January to 31 March 2013, at £36,500 a year,
    // after service on £73,000 to 31 March 2010. The last year in the
    // scheme is 73 days at £100 and 292 at £200: £65,700. The ones before
    // it are whole years on £73,000.
    const service = [
      years(2005, 5, 73_000),
      {span: spanOf('2013-01-18', '2013-03-31'), pay: 36_500},
    ];
    const path = pathOver(service);
    expect(lastYearServed(path, spansOf(service))).toBeCloseTo(65_700, 9);
    expect(bestSingleServed(path, spansOf(service))).toBeCloseTo(73_000, 9);
  });

  it('takes off a salary sacrifice only in the months served', () => {
    // £510 a month from March to May 2010, of which March alone was served.
    // Past 60 throughout, where GAD's curve is flat.
    const path = buildPayPath(isoDate('1945-01-01'), {
      declared: [],
      current: {todaysMoney: 54_000, asAt: isoDate('2026-09-23')},
      ladder: null, partTime: false,
      sacrifices: [{
        monthlyCash: 510, from: isoMonth('2010-03'), to: isoMonth('2010-05'),
      }],
      statedBeforeSacrifice: [],
    }, createPrices(0, new Date(2026, 8, 23)));
    // Three years in all, so their mean has the one deduction in it.
    const service = [
      spanOf('2008-04-01', '2010-03-31'), spanOf('2013-04-01', '2014-03-31'),
    ];
    expect(lastYearServed(path, service)).toBeCloseTo(54_000, 9);
    expect(meanServed(path, service)).toBeCloseTo(54_000 - 510 / 3, 9);
  });
});

describe('the link, five years after the legacy section '
  + '(PSPA 2013 Sch 7 para 3(1), SA-131)', () => {
  const legacy = spanOf('2000-04-01', '2012-06-30');

  it.each([
    ['exactly five years keeps it', '2017-07-01', 1],
    ['a day over breaks it', '2017-07-02', 0],
  ])('%s', (_, back, linked) => {
    expect(linkedTo(legacy, [spanOf(back, null)])).toHaveLength(linked);
  });

  it('is not restored by service after a longer gap', () => {
    const first = spanOf('2012-07-01', '2016-03-31');
    expect(linkedTo(legacy, [
      first, spanOf('2021-04-02', '2023-03-31'), spanOf('2023-04-01', null),
    ])).toEqual([first]);
  });
});
