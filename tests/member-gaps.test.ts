/**
 * What a gap in service does to a member: whether they could go back to a
 * legacy section, whether the McCloud remedy covers what followed, and which
 * section the remedy window is paid from. Both sides of each line are
 * tested, and the dates are counted by hand. The members are invented.
 *
 * Which pay a pension is worked out on across a gap is
 * `final-salary-link.test.ts`'s.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {memberBenefits, SECTIONS} from '../src/member/index.js';
import type {
  McCloudBasis, Member, MemberBenefits, Membership,
} from '../src/member/index.js';
import {disqualifies, movedByGap} from '../src/member/remedy.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {
  banked, eachYear, PAY, s1995 as in1995, s2008 as in2008, s2015 as in2015,
} from './flat-pay-member.js';
import {drawTogether, spanOf} from './helpers.js';

const TODAY = new Date(2026, 8, 23);

/** An invented member on £30,000 to 31 March 2012 and £40,000 since, in
 *  today's money, with the service given. */
const memberOf = (service: readonly Membership[]): Member => ({
  dateOfBirth: isoDate('1970-06-15'),
  service,
  pay: {
    declared: Array.from({length: 26}, (_, i) => schemeYearEnd(2001 + i))
      .map((year) => ({
        schemeYearEnd: year, todaysMoney: year <= 2012 ? 30_000 : PAY,
      })),
    current: {todaysMoney: PAY, asAt: isoDate('2026-09-23')},
    ladder: null,
    partTime: false,
    sacrifices: [],
    statedBeforeSacrifice: [],
  },
  statement: null,
});

const withService = (...service: Membership[]) => memberBenefits(
  memberOf(service), {assumedCpi: 0, pastYears: 'assumed'}, TODAY);

const refusedAs = (code: string): unknown => expect.objectContaining({code});

describe('going back to the 1995 Section after five years or more '
  + '(SI 1995/300 reg B2(1)(k), (m) and (n), SA-134)', () => {
  const back = (left: string, returned: string) => () => withService(
    in1995('2000-04-01', left), in1995(returned, '2015-03-31'),
    in2015('2015-04-01', null),
  );

  it('is refused from 1 April 2010, after exactly five years', () => {
    expect(back('2005-03-31', '2010-04-01')).toThrow(RangeError);
  });

  it('is taken as declared the day before that', () => {
    expect(back('2005-03-30', '2010-03-31')).not.toThrow();
  });

  it('is allowed a day short of five years', () => {
    expect(back('2005-04-01', '2010-04-01')).not.toThrow();
  });
});

describe('2008 Section service after five years or more '
  + '(SI 2008/653 reg 2.B.2(1B), SA-135)', () => {
  const back = (left: string, returned: string, to2015: string) => {
    const [ends2008, starts2015] = to2015 === '2015'
      ? ['2015-03-31', '2015-04-01']
      : ['2015-04-01', '2015-04-02'];
    return () => withService(
      in1995('2000-04-01', left), in2008(returned, ends2008),
      in2015(starts2015, null),
    );
  };

  it('is refused on 1 April 2015, the break having ended on 2 April 2012',
    () => {
      expect(back('2007-04-01', '2012-04-02', 'later')).toThrow(RangeError);
    });

  it('is allowed to 31 March 2015 after the same break', () => {
    expect(back('2007-04-01', '2012-04-02', '2015')).not.toThrow();
  });

  it('is allowed past it where the break ended on 1 April 2012', () => {
    expect(back('2007-03-31', '2012-04-01', 'later')).not.toThrow();
  });
});

describe('the two five-year tests of the remedy', () => {
  // PSPJOA 2022 s.1(7) (SA-130) is "longer than 5 years"; SI 1995/300 reg
  // B2 (SA-134) and SI 2008/653 reg 2.B.2 (SA-135) are "five years or more".
  it.each([
    ['a day short', '2015-06-29', false, false],
    ['exactly five years', '2015-06-30', false, true],
    ['a day over', '2015-07-01', true, true],
  ])('%s', (_, to, gapTooLong, moved) => {
    const gap = spanOf('2010-07-01', to);
    expect(disqualifies(gap)).toBe(gapTooLong);
    expect(movedByGap(gap)).toBe(moved);
  });
});

describe('service the remedy covers (PSPJOA 2022 s.1, SA-130)', () => {
  it('runs from a return inside five years', () => {
    const member = withService(
      in1995('2000-04-01', '2010-06-30'), in2015('2015-06-30', null));
    expect(member.periods).toEqual([
      {section: SECTIONS.s1995, span: {from: '2000-04-01', to: '2010-06-30'},
        kind: 'ordinary'},
      {section: SECTIONS.s1995, span: {from: '2015-06-30', to: '2022-03-31'},
        kind: 'remedy-window'},
      {section: SECTIONS.s2015, span: {from: '2022-04-01', to: null},
        kind: 'ordinary'},
    ]);
  });

  it('is none after exactly five years, on our reading of s.1(4)(b)', () => {
    const member = withService(
      in1995('2000-04-01', '2010-06-30'), in2015('2015-07-01', null));
    expect(member.remedy).toBe(false);
    expect(member.periods.map((p) => p.kind)).toEqual(['ordinary', 'ordinary']);
  });

  it('needs legacy service on or before 31 March 2012', () => {
    const joining = (from: string) => withService(
      in2008(from, '2015-03-31'), in2015('2015-04-01', null)).remedy;
    expect(joining('2012-03-31')).toBe(true);
    expect(joining('2012-04-01')).toBe(false);
  });

  it('ignores a long gap before the last legacy service by that day', () => {
    // Six years away to 31 March 2009, then continuous: s.1(6) looks only
    // after "the last day" of legacy service on or before 31 March 2012.
    expect(withService(
      in1995('2000-04-01', '2003-03-31'), in1995('2009-04-01', '2015-03-31'),
      in2015('2015-04-01', null),
    ).remedy).toBe(true);
  });
});

describe('a member of all three sections', () => {
  // Four years in the 1995 Section, six away, then the 2008 Section, where
  // the remedy years are, and the 2015 Section.
  const member = withService(
    in1995('2001-04-01', '2005-03-31'), in2008('2011-04-01', '2022-03-31'),
    in2015('2022-04-01', null),
  );
  const drawnOn = (basis: McCloudBasis) => drawTogether(member, {
    leaving: isoDate('2026-03-31'), drawing: isoDate('2037-06-15'),
    basis, cash: {kind: 'automatic-only'},
  });
  const legacy = drawnOn('legacy-basis').awards;
  const section2015 = drawnOn('section-2015-basis').awards;

  it('holds a legacy section each way, the last one holding the window '
    + '(PSPJOA 2022 s.4(9)(a), SA-130, by SI 2023/985 Sch 1 para 2(c), '
    + 'SA-140)', () => {
    expect(member.legacy.map((rules) => rules.section))
      .toEqual([SECTIONS.s1995, SECTIONS.s2008]);
    expect(member.periods.filter((p) => p.kind === 'remedy-window'))
      .toEqual([{
        section: SECTIONS.s2008, span: {from: '2015-04-01', to: '2022-03-31'},
        kind: 'remedy-window',
      }]);
  });

  it('prices the 1995 pension on pay at the end of 1995 service', () => {
    // Four years at 1/80 of £30,000, preserved at leaving, and three times
    // that as a lump sum: SI 1995/300 regs E1(2), L1(2)(b) and E6(2)
    // (SA-134).
    expect(legacy[0].pension.beforeFactor.real).toBeCloseTo(1_500, 9);
    expect(legacy[0].automaticLumpSum.beforeFactor.real)
      .toBeCloseTo(4_500, 9);
    expect(legacy[0].provenance).toMatchObject({
      runs: [{membership: 4, finalPay: 30_000, measuredOn: '2005-03-31'}],
    });
  });

  it('prices the 2008 pension on linked 2015 Section pay', () => {
    // Eleven years at 1/60 of £40,000 with the window in it, four without.
    expect(legacy[1].pension.beforeFactor.real)
      .toBeCloseTo(11 * 40_000 / 60, 9);
    expect(section2015[1].pension.beforeFactor.real)
      .toBeCloseTo(4 * 40_000 / 60, 9);
  });

  it('changes only the 2008 Section\'s service with the election', () => {
    expect(legacy.map((a) => a.section))
      .toEqual([SECTIONS.s1995, SECTIONS.s2008, SECTIONS.s2015]);
    expect(section2015.map((a) => a.section)).toEqual([
      SECTIONS.s1995, SECTIONS.s2008, SECTIONS.s2015, SECTIONS.s2015,
    ]);
    expect(section2015[2].periods[0].section).toBe(SECTIONS.s2008);
    expect(section2015[0]).toEqual(legacy[0]);
    expect(section2015.at(-1)?.pension).toEqual(legacy.at(-1)?.pension);
    expect(section2015[2].provenance.accrual).toBe('career-average');
  });

  it('reads an arrangement for each section, the election moving one', () => {
    const inputOn = (basis: McCloudBasis) => member.chooseMcCloud(basis)
      .pensionInputPeriod(taxYearEnd(2027), 0).arrangements;
    const onLegacy = inputOn('legacy-basis');
    const on2015 = inputOn('section-2015-basis');
    expect(onLegacy).toHaveLength(3);
    expect(on2015[0]).toEqual(onLegacy[0]);
    expect(on2015[1]).not.toEqual(onLegacy[1]);
    expect(on2015[2]).toEqual(onLegacy[2]);
  });
});

describe('more than five years between a legacy section and the 2015', () => {
  it('prices the legacy pension on pay at leaving it, with no remedy '
    + '(PSPA 2013 Sch 7, SA-131; PSPJOA 2022 s.1(7), SA-130)', () => {
    const member = withService(
      in1995('2004-04-01', '2010-03-31'), in2015('2016-04-01', null));
    expect(member.elections).toEqual([]);
    // Six years at 1/80 of £30,000, not of the £40,000 paid since.
    expect(member.now().bySection[0].pension.real).toBeCloseTo(2_250, 9);
  });
});

describe('service split where nothing happened', () => {
  it('is one period in the 2015 Section', () => {
    const whole = withService(in2015('2016-04-01', null));
    const split = withService(
      in2015('2020-04-01', null), in2015('2016-04-01', '2020-03-31'));
    expect(split.periods).toEqual(whole.periods);
    expect(split.now()).toEqual(whole.now());
  });
});

describe('a gap in 2015 Section service '
  + '(SI 2015/94 Sch 9 paras 18 and 19, SA-136)', () => {
  const held2015 = (...service: Membership[]) =>
    withService(...service).now().bySection.at(-1)?.pension.real;

  it('keeps one pot where it lasts exactly five years', () => {
    // Two years, five away, then three to 31 March 2026, and the April
    // 2026 rise.
    expect(held2015(
      in2015('2016-04-01', '2018-03-31'), in2015('2023-04-01', null),
    )).toBeCloseTo(banked([2017, 2018, 2024, 2025, 2026], 2027), 9);
  });

  it('starts a second a day longer, the first on the lower rise', () => {
    // The first takes a whole year's leaver adjustment on 31 March 2018 and
    // nothing since, prices being flat.
    expect(held2015(
      in2015('2016-04-01', '2018-03-31'), in2015('2023-04-02', null),
    )).toBeCloseTo(
      banked([2017, 2018], 2019) + banked([2024, 2025, 2026], 2027), 9);
  });

  it('gives no higher rise to a member who hasn\'t come back', () => {
    expect(held2015(in2015('2016-04-01', '2018-03-31')))
      .toBeCloseTo(banked([2017, 2018], 2019), 9);
  });
});

describe('a member with two 2015 Section pots', () => {
  const member = withService(
    in2015('2015-04-01', '2017-03-31'), in2015('2022-04-02', null));

  it('draws each as an award, the walk shown being the current one', () => {
    const {awards, section2015} = drawTogether(member, {
      leaving: isoDate('2026-03-31'), drawing: isoDate('2037-06-15'),
      basis: 'none', cash: {kind: 'automatic-only'},
    });
    expect(awards.map((award) => award.periods.map((p) => p.span))).toEqual([
      [{from: '2015-04-01', to: '2017-03-31'}],
      [{from: '2022-04-02', to: '2026-03-31'}],
    ]);
    expect(awards[0].pension.beforeFactor.real)
      .toBeCloseTo(banked([2016, 2017], 2018), 9);
    expect(awards[1].pension.beforeFactor.real)
      .toBeCloseTo(banked([2023, 2024, 2025, 2026], 2027), 9);
    expect(section2015?.ledgers.cash).toBe(awards[1].ledgers?.cash);
  });

  it('is one arrangement, the two added up', () => {
    const {arrangements} = member.pensionInputPeriod(taxYearEnd(2026), 0);
    expect(arrangements).toHaveLength(1);
    // 5 April 2026 is before that year's rise, on 6 April.
    expect(arrangements[0].pensionClosing).toBeCloseTo(
      banked([2016, 2017], 2018) + banked([2023, 2024, 2025, 2026], 2026), 9);
  });
});

describe('a gap in the remedy window', () => {
  // A year away from 1 April 2017, and back to the end of the period and on.
  const member = withService(
    in1995('2004-04-01', '2017-03-31'), in2015('2018-04-01', null));
  const drawnOn = (basis: McCloudBasis) => drawTogether(member, {
    leaving: isoDate('2026-03-31'), drawing: isoDate('2037-06-15'),
    basis, cash: {kind: 'automatic-only'},
  }).awards;

  it('leaves it in two spans', () => {
    expect(member.periods.filter((p) => p.kind === 'remedy-window')
      .map((p) => p.span)).toEqual([
      {from: '2015-04-01', to: '2017-03-31'},
      {from: '2018-04-01', to: '2022-03-31'},
    ]);
  });

  it('counts both as membership on the legacy basis', () => {
    // Eleven years to 31 March 2015, two, and four: 17/80 of £40,000.
    expect(drawnOn('legacy-basis')[0].pension.beforeFactor.real)
      .toBeCloseTo(17 * 40_000 / 80, 9);
  });

  it('banks nothing in the gap on the 2015 basis, and rises through it',
    () => {
      const [, window, own] = drawnOn('section-2015-basis');
      expect(window.periods[0].kind).toBe('remedy-window');
      expect(window.pension.beforeFactor.real).toBeCloseTo(
        banked([2016, 2017, 2019, 2020, 2021, 2022], 2027), 9);
      expect(own.pension.beforeFactor.real)
        .toBeCloseTo(banked([2023, 2024, 2025, 2026], 2027), 9);
    });

  it('ends the window at a gap of five years, and what follows is 2015', () => {
    // Exactly five years away from 1 July 2015: movedByGap.
    const back = withService(
      in1995('2004-04-01', '2015-06-30'), in2015('2020-07-01', null));
    expect(back.periods).toEqual([
      {section: SECTIONS.s1995, span: {from: '2004-04-01', to: '2015-03-31'},
        kind: 'ordinary'},
      {section: SECTIONS.s1995, span: {from: '2015-04-01', to: '2015-06-30'},
        kind: 'remedy-window'},
      {section: SECTIONS.s2015, span: {from: '2020-07-01', to: null},
        kind: 'ordinary'},
    ]);
  });
});

describe('a statement and a gap', () => {
  const statement = (accruedPension: number, year: number) =>
    ({accruedPension, yearEnd: schemeYearEnd(year)});
  const published = (
    stated: Member['statement'], ...service: Membership[]
  ) => memberBenefits(
    {...memberOf(service), statement: stated},
    {assumedCpi: 0.02, pastYears: 'published'}, TODAY,
  );
  const closingIn = (member: MemberBenefits, year: number) =>
    member.section2015?.ledgers.cash.closingAt(schemeYearEnd(year))
      ?? Number.NaN;
  const before = in2015('2016-04-01', '2020-09-30');
  const after = in2015('2023-04-01', null);

  it('is restated where it was taken in a gap they came back from', () => {
    // What the scheme holds at 31 March 2022 for someone who has left, read
    // off a walk that never comes back, is the statement. The return then
    // has to land where a walk with no statement at all does.
    const asLeaver = closingIn(published(null, before), 2022);
    const stated = published(statement(asLeaver, 2022), before, after);
    const unstated = published(null, before, after);
    expect(closingIn(stated, 2026))
      .toBeCloseTo(closingIn(unstated, 2026), 6);
  });

  it('is restated where it was taken on the last day before the gap', () => {
    const toMarch = in2015('2016-04-01', '2020-03-31');
    const asLeaver = closingIn(published(null, toMarch), 2020);
    const stated = published(statement(asLeaver, 2020), toMarch, after);
    expect(closingIn(stated, 2026))
      .toBeCloseTo(closingIn(published(null, toMarch, after), 2026), 6);
  });

  it('is restated the same way where they come back by rejoin', () => {
    const asLeaver = closingIn(published(null, before), 2022);
    const rejoined = published(statement(asLeaver, 2022), before)
      .rejoin(isoDate('2023-04-01'));
    const declared = published(statement(asLeaver, 2022), before, after);
    expect(closingIn(rejoined, 2026)).toBe(closingIn(declared, 2026));
  });

  it('is taken as printed once they are back', () => {
    const stated = published(statement(5_000, 2024), before, after);
    expect(closingIn(stated, 2024)).toBe(5_000);
  });

  it('is refused where a longer gap leaves two pots', () => {
    const withReturnOn = (day: string) => () => published(
      statement(5_000, 2026), in2015('2016-04-01', '2020-09-30'),
      in2015(day, null));
    expect(withReturnOn('2025-10-02'))
      .toThrow(refusedAs(NOT_MODELLED.two2015Pots));
    expect(withReturnOn('2025-10-01')).not.toThrow();
  });
});

describe('now, for a member still building past their pension age', () => {
  it('goes on banking', () => {
    const {bySection} = memberBenefits(
      {...memberOf([in2015('2016-04-01', null)]),
        dateOfBirth: isoDate('1954-01-01')},
      {assumedCpi: 0, pastYears: 'assumed'}, TODAY,
    ).now();
    expect(bySection[0].pension.real)
      .toBeCloseTo(banked(eachYear(2017, 2026), 2027), 9);
  });
});

describe('the 1995 Section, then the 2008 after less than five years '
  + '(SI 2008/653 reg 2.B.1A, SA-135)', () => {
  // The route found is a 1995 pension already in payment by 1 October 2009.
  const moving = (to2008: string) => () => withService(
    in1995('1998-04-01', '2004-06-30'), in2008(to2008, '2015-03-31'),
    in2015('2015-04-01', null),
  );

  it('is refused a day short of five years, by a code of its own', () => {
    expect(moving('2009-06-30'))
      .toThrow(refusedAs(NOT_MODELLED.movedTo2008Early));
  });

  it('is priced after exactly five', () => {
    expect(moving('2009-07-01')).not.toThrow();
  });
});

describe('a gap the library refuses', () => {
  // SI 2008/653 reg 2.G.1(8) (SA-135) compares pairs of periods and does not
  // say which first.
  const twoGaps = (section: typeof in1995, back: string) => () => withService(
    section('2008-04-01', '2009-03-31'), section('2010-04-01', '2011-03-31'),
    section(back, '2015-03-31'), in2015('2015-04-01', null),
  );

  it('two of 12 months in the 2008 Section', () => {
    expect(twoGaps(in2008, '2012-04-01'))
      .toThrow(refusedAs(NOT_MODELLED.finalPayBreaks));
  });

  it('but not one of them a day shorter, nor two in the 1995', () => {
    expect(twoGaps(in2008, '2012-03-31')).not.toThrow();
    expect(twoGaps(in1995, '2012-04-01')).not.toThrow();
  });
});

describe('service that cannot be true', () => {
  it.each([
    ['nothing declared', []],
    ['memberships that overlap', [
      in1995('2004-04-01', '2015-04-01'), in2015('2015-04-01', null),
    ]],
    ['one still going before another', [
      in1995('2004-04-01', null), in2015('2015-04-01', null),
    ]],
    ['a legacy section after the 2015', [
      in2015('2015-04-01', '2018-03-31'), in2008('2018-04-01', null),
    ]],
    ['the 1995 Section after the 2008 (SI 1995/300 reg B2(1)(i), SA-134)', [
      in2008('2008-04-01', '2009-03-31'), in1995('2009-04-01', '2015-03-31'),
    ]],
    ['the same, once away from the 2008 a while', [
      in2008('2008-04-01', '2009-03-31'), in1995('2012-04-01', '2015-03-31'),
      in2015('2015-04-01', null),
    ]],
  ])('%s', (_, service) => {
    expect(() => withService(...service)).toThrow(RangeError);
  });
});
