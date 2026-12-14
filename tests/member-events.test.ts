/**
 * What a member does next, and what each event allows: leaving, opting out,
 * coming back and drawing in stages. The member is invented, on £40,000 in
 * every year with no inflation, so a pension is worked by hand from years,
 * £40,000 and the in-service rise of 1.5%. Early and late factors are
 * `section-factors.test.ts`'s; where one applies here it is read off the
 * award and the pension before it is the figure checked.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {LUMP_SUM_ALLOWANCE} from '../src/commutation.js';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {
  firstYearOver, memberBenefits, SECTIONS,
} from '../src/member/index.js';
import type {
  Award, MemberBenefits, Membership,
} from '../src/member/index.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {
  banked, eachYear, flatPayMember, PAY, s1995, s2008, s2015, SLICE,
  TWENTY_YEARS,
} from './flat-pay-member.js';

const TODAY = new Date(2026, 8, 23);

/** Born on 1 January 1979 unless said: 60 in 2039, 68 in 2047. */
const benefitsOf = (
  service: readonly Membership[], born = '1979-01-01',
): MemberBenefits => memberBenefits({
  dateOfBirth: isoDate(born),
  service,
  pay: {
    // Every year but 2026-27, which is `current`.
    declared: Array.from({length: 60}, (_, i) => 1999 + i)
      .filter((year) => year !== 2027)
      .map((year) => ({schemeYearEnd: schemeYearEnd(year), todaysMoney: PAY})),
    current: {todaysMoney: PAY, asAt: isoDate('2026-09-23')},
    ladder: null, partTime: false,
    sacrifices: [], statedBeforeSacrifice: [],
  },
  statement: null,
}, {assumedCpi: 0, pastYears: 'assumed'}, TODAY);

const real = (award: Award | undefined) => award?.pension.beforeFactor.real;
const ALL = [SECTIONS.s1995, SECTIONS.s2015] as const;
const automaticOnly = {kind: 'automatic-only'} as const;
const maximum = {kind: 'maximum'} as const;

/** The 1995 Section from 2004, its remedy window, then the 2015 Section, on
 *  legacy rules: 18 years of 1995 membership, £9,000 a year and £27,000. */
const remedyMember = () => benefitsOf([
  s1995('2004-04-01', '2022-03-31'), s2015('2022-04-01', null),
]).chooseMcCloud('legacy-basis');

describe('retiring and returning: the 1995 Section drawn while working on '
  + '(NHSBSA, Retire and return V3, SA-149)', () => {
  const first = remedyMember().draw(isoDate('2039-10-01'), {
    sections: [SECTIONS.s1995], cash: automaticOnly,
  });

  it('pays the 1995 pension and its automatic lump sum', () => {
    // 18/80 of £40,000, and three times that. Past 60, so no reduction.
    expect(first.pension.real).toBeCloseTo(9_000, 6);
    expect(first.cash.real).toBeCloseTo(27_000, 6);
    expect(first.awards).toHaveLength(1);
    expect(first.section2015).toBeNull();
  });

  it('leaves the 2015 pot building as if nothing had been drawn', () => {
    const second = first.benefits.leave(isoDate('2044-03-31'))
      .draw(isoDate('2046-03-01'), {
        sections: [SECTIONS.s2015], cash: maximum,
      });
    // Twenty-two years to 2043-44, a whole year's leaver adjustment, and
    // two years deferred with no inflation.
    expect(real(second.awards.at(0)))
      .toBeCloseTo(banked(eachYear(2023, 2044), 2045), 6);
    expect(second.benefits.sections).toEqual([]);
    expect(second.benefits.now().bySection.map((row) => row.section))
      .toEqual([SECTIONS.s1995, SECTIONS.s2015]);
  });

  it('fixes the 1995 pension at the draw, whatever pay does after', () => {
    // SI 2015/95 reg 16 (SA-137). The same member leaving that day and
    // drawing it is paid the same.
    const left = remedyMember().leave(isoDate('2039-10-01'))
      .draw(isoDate('2039-10-01'), {
        sections: [SECTIONS.s1995], cash: automaticOnly,
      });
    expect(first.awards).toEqual(left.awards);
  });
});

describe('everything on one day', () => {
  it('takes cash across the one total', () => {
    const day = isoDate('2039-09-30');
    const {awards, crystallised, pension, cash} = remedyMember()
      .leave(day).draw(day, {sections: ALL, cash: maximum});
    expect(awards.map((a) => a.section)).toEqual([...ALL]);
    expect(real(awards[0])).toBeCloseTo(9_000, 6);
    // (60P + 5A)/14: see commutation.ts.
    const [p, a] = [
      crystallised.pension.real, crystallised.automaticLumpSum.real];
    expect(cash.real).toBeCloseTo((60 * p + 5 * a) / 14, 6);
    expect(pension.real).toBeCloseTo(p - (cash.real - a) / 12, 6);
  });
});

describe('each section at its own age (NHSBSA, KA-04574, SA-152)', () => {
  const early = remedyMember().leave(isoDate('2039-09-30'))
    .draw(isoDate('2039-10-01'), {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    });
  const later = early.benefits.draw(isoDate('2046-03-01'), {
    sections: [SECTIONS.s2015], cash: maximum,
  });

  it('prices each on its own day', () => {
    expect(early.pension.real).toBeCloseTo(9_000, 6);
    // Seventeen whole years to 2038-39, then six months of 2039-40 with the
    // leaver adjustment for them.
    const half = 1 + 0.015 * 6 / 12;
    expect(real(later.awards.at(0))).toBeCloseTo(
      (banked(eachYear(2023, 2039), 2040) + SLICE * 6 / 12) * half, 6);
  });

  it('tests the second against the allowance the first left', () => {
    // ITEPA 2003 s.637Q (SA-133).
    expect(early.benefits.allowanceLeft.amount)
      .toBeCloseTo(LUMP_SUM_ALLOWANCE - 27_000, 6);
    expect(later.commutation.limit.real.allowance)
      .toBeCloseTo(LUMP_SUM_ALLOWANCE - 27_000, 6);
    expect(later.benefits.allowanceLeft.amount)
      .toBeCloseTo(LUMP_SUM_ALLOWANCE - 27_000 - later.cash.real, 6);
  });
});

describe('opting out and coming back', () => {
  const away = benefitsOf([s2015('2016-04-01', null)])
    .optOut(isoDate('2030-03-31'));
  const back = away.rejoin(isoDate('2032-04-01'));
  const closing = (benefits: MemberBenefits, year: number) =>
    benefits.section2015?.ledgers.todaysMoney.closingAt(schemeYearEnd(year));

  it('stops the pot, on the lower rise, until they do', () => {
    // Fourteen years, and the leaver adjustment for the last.
    expect(closing(away, 2033))
      .toBeCloseTo(banked(eachYear(2017, 2030), 2031), 6);
  });

  it('restores the higher rises and the pot builds on', () => {
    expect(closing(back, 2033))
      .toBeCloseTo(banked(eachYear(2017, 2030), 2033) + SLICE, 6);
  });

  it('leaves them in NHS work, so the 2015 Section waits', () => {
    // SI 2015/94 reg 73(1)(c) (SA-136): "left all NHS employment or reached
    // age 75".
    const drawing = {sections: [SECTIONS.s2015], cash: maximum} as const;
    const day = isoDate('2047-01-01');
    expect(() => away.draw(day, drawing)).toThrow(/before leaving the NHS/);
    expect(away.leave(day).draw(day, drawing).awards).toHaveLength(1);
  });
});

describe('a past break that left three sections', () => {
  it('is read off the record, with no event to say it', () => {
    const benefits = benefitsOf([
      s1995('1998-04-01', '2004-03-31'), s2008('2010-04-01', '2015-03-31'),
      s2015('2015-04-01', null),
    ]);
    expect(benefits.sections)
      .toEqual([SECTIONS.s1995, SECTIONS.s2008, SECTIONS.s2015]);
    expect(benefits.elections).toEqual(['legacy-basis', 'section-2015-basis']);
  });
});

describe('benefits', () => {
  it('never change: each event gives new ones', () => {
    const benefits = remedyMember();
    const before = benefits.now();
    benefits.leave(isoDate('2030-03-31'));
    benefits.optOut(isoDate('2030-03-31'));
    benefits.draw(isoDate('2040-01-01'), {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    });
    expect(benefits.sections).toEqual([...ALL]);
    expect(benefits.periods.at(-1)?.span.to).toBeNull();
    expect(benefits.now()).toEqual(before);
    expect(() => {
      (benefits as {sections: unknown}).sections = [];
    }).toThrow(TypeError);
  });

  it('made by hand, or copied without what they remember, throw', () => {
    const benefits = benefitsOf([s2015('2016-04-01', '2026-03-31')]);
    const read = (b: MemberBenefits) => firstYearOver({
      benefits: [b], today: TODAY, contributions: 0,
    });
    // `Object.entries` reads no symbol, so the copy has lost the member.
    const copy = Object.fromEntries(Object.entries(benefits));
    expect(() => read(copy as unknown as MemberBenefits)).toThrow(TypeError);
    expect(() => read(benefits)).not.toThrow();
  });
});

describe('now', () => {
  it('counts what happens up to today and nothing after', () => {
    // Born in 1960, so 60 is past.
    const benefits = benefitsOf([
      s1995('2004-04-01', '2022-03-31'), s2015('2022-04-01', null),
    ], '1960-01-01').chooseMcCloud('legacy-basis');
    const drawing = {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    } as const;
    const heldAfter = (day: string) => benefits
      .draw(isoDate(day), drawing).benefits.now();
    expect(heldAfter('2026-09-24')).toEqual(benefits.now());
    expect(heldAfter('2026-09-23').bySection.map((row) => row.section))
      .toEqual([SECTIONS.s2015]);
    expect(benefits.leave(isoDate('2026-09-24')).now())
      .toEqual(benefits.now());
  });
});

describe('what can\'t happen next', () => {
  const serving = benefitsOf([s2015('2016-04-01', null)]);
  const left = serving.leave(isoDate('2030-03-31'));
  const taking2015 = {
    sections: [SECTIONS.s2015], cash: automaticOnly,
  } as const;

  it.each([
    ['leaving twice', /already left/, () => left.leave(isoDate('2031-01-01'))],
    ['leaving a record that ends', /already left/, () =>
      benefitsOf([s2015('2016-04-01', '2020-03-31')])
        .leave(isoDate('2021-01-01'))],
    ['leaving before the first day of service', /before the last day recorded/,
      () => serving.leave(isoDate('2016-03-31'))],
    ['opting out when not building', /optOut: .*not building/, () =>
      left.optOut(isoDate('2031-01-01'))],
    ['coming back when building', /rejoin: .*already building/, () =>
      serving.rejoin(isoDate('2031-01-01'))],
    ['coming back on the last day', /rejoin: .*in service to 2030-03-31/, () =>
      left.rejoin(isoDate('2030-03-31'))],
    // At 68, so no age refuses it first.
    ['an event dated before the last one', /before the last day recorded/, () =>
      serving.leave(isoDate('2047-06-30'))
        .draw(isoDate('2047-06-29'), taking2015)],
    ['a section never held', /never held section-1995/, () =>
      left.draw(isoDate('2047-01-01'), {
        sections: [SECTIONS.s1995], cash: automaticOnly,
      })],
    ['a section named twice', /named twice/, () =>
      left.draw(isoDate('2047-01-01'), {
        sections: [SECTIONS.s2015, SECTIONS.s2015], cash: automaticOnly,
      })],
    ['a section already drawn', /already drawn/, () => left
      .draw(isoDate('2047-01-01'), taking2015).benefits
      .draw(isoDate('2048-01-01'), taking2015)],
    ['a second draw on one day', /a second draw on 2047-01-01/, () =>
      remedyMember()
        .leave(isoDate('2047-01-01'))
        .draw(isoDate('2047-01-01'), taking2015).benefits
        .draw(isoDate('2047-01-01'), {
          sections: [SECTIONS.s1995], cash: automaticOnly,
        })],
    ['the 2015 Section while still working', /before leaving the NHS/, () =>
      serving.draw(isoDate('2047-01-01'), taking2015)],
  ])('%s', (_, why, next) => {
    expect(next).toThrow(RangeError);
    expect(next).toThrow(why);
  });

  it('a return after drawing the 2015 Section, which isn\'t modelled', () => {
    expect(() => left.draw(isoDate('2047-01-01'), taking2015).benefits
      .rejoin(isoDate('2048-01-01'))).toThrow(
      expect.objectContaining({code: NOT_MODELLED.rejoinedAfter2015Draw}));
  });
});

describe('the age of 75 (SI 2015/94 regs 19(1)(a) and 73(1)(c), SA-136)',
  () => {
    // Born on 1 January 1979, so 75 on 1 January 2054.
    it('bars a return the day after it, and not on it', () => {
      const left = benefitsOf([s2015('2016-04-01', null)])
        .leave(isoDate('2050-03-31'));
      expect(() => left.rejoin(isoDate('2054-01-01'))).not.toThrow();
      expect(() => left.rejoin(isoDate('2054-01-02')))
        .toThrow(/over the age of 75/);
    });

    it('lets the 2015 Section be drawn at work from it', () => {
      const serving = benefitsOf([s2015('2016-04-01', null)]);
      const taking = {sections: [SECTIONS.s2015], cash: automaticOnly} as const;
      expect(() => serving.draw(isoDate('2053-12-31'), taking))
        .toThrow(RangeError);
      expect(() => serving.draw(isoDate('2054-01-01'), taking)).not.toThrow();
    });
  });

describe('the McCloud choice', () => {
  const unchosen = benefitsOf([
    s1995('2004-04-01', '2022-03-31'), s2015('2022-04-01', null),
  ]);

  it('is needed before a draw or a pension input', () => {
    const day = isoDate('2040-01-01');
    expect(() => unchosen.draw(day, {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    })).toThrow(/chooseMcCloud/);
    expect(() => unchosen.pensionInputPeriod(taxYearEnd(2030), 0))
      .toThrow(/chooseMcCloud/);
  });

  it('is made once, and leaves nothing to choose', () => {
    const chosen = unchosen.chooseMcCloud('section-2015-basis');
    expect(chosen.elections).toEqual([]);
    expect(chosen.remedy).toBe(true);
    expect(() => chosen.chooseMcCloud('legacy-basis'))
      .toThrow(/already chosen/);
  });

  it('fixes the window, so nothing after it is dated inside it', () => {
    // A record still open in the remedy period: opting out on 31 March 2022
    // would shorten the window, and on 1 April doesn't touch it.
    const open = benefitsOf([
      s1995('2004-04-01', '2015-03-31'), s2015('2015-04-01', null),
    ]).chooseMcCloud('legacy-basis');
    expect(() => open.optOut(isoDate('2022-03-31')))
      .toThrow(/remedy period/);
    expect(() => open.optOut(isoDate('2022-04-01'))).not.toThrow();
  });
});

describe('1995 service that ended before 1 April 2008, drawn for maximum '
  + 'cash (SI 1995/300 reg E7(1), SA-134)', () => {
  // Eight years to the day given, then the 2015 Section years later.
  const drawn = (to: string) => benefitsOf([
    s1995('2000-04-01', to), s2015('2016-04-01', null),
  ]).draw(isoDate('2039-10-01'), {
    sections: [SECTIONS.s1995], cash: maximum,
  });

  it('pays its automatic lump sum and swaps nothing', () => {
    // 8/80 of £40,000, and three times that.
    const {pension, cash} = drawn('2008-03-31');
    expect(pension.real).toBeCloseTo(4_000, 6);
    expect(cash.real).toBeCloseTo(12_000, 6);
  });

  it('swaps as usual a day later', () => {
    const {crystallised, cash} = drawn('2008-04-01');
    expect(cash.real).toBeGreaterThan(crystallised.automaticLumpSum.real);
    expect(cash.real).toBeCloseTo((60 * crystallised.pension.real
      + 5 * crystallised.automaticLumpSum.real) / 14, 6);
  });
});

describe('a pension input that is rough', () => {
  const taking1995 = {
    sections: [SECTIONS.s1995], cash: automaticOnly,
  } as const;

  it('starts in the first year they build after drawing', () => {
    // Drawn on 5 April 2040, the last day of 2039-40, and building the day
    // after, in 2040-41.
    const drawnOn = (day: string) => remedyMember()
      .draw(isoDate(day), taking1995).benefits.inputRoughFrom;
    expect(drawnOn('2040-04-04')).toBe(2040);
    expect(drawnOn('2040-04-05')).toBe(2041);
  });

  it('starts in the first year they build after a partial retirement', () => {
    const serving = flatPayMember(TWENTY_YEARS).chooseMcCloud('legacy-basis');
    const roughAfter = (on: string) => serving.retirePartially(isoDate(on), {
      share: 0.5, hoursKept: 0.8, cash: automaticOnly,
    }).benefits.inputRoughFrom;
    expect(serving.inputRoughFrom).toBeNull();
    expect(roughAfter('2026-10-01')).toBe(2027);
    expect(roughAfter('2027-04-05')).toBe(2027);
    expect(roughAfter('2027-04-06')).toBe(2028);
  });

  it('is never marked by a draw on or after the last day', () => {
    const left = remedyMember().leave(isoDate('2039-10-01'));
    expect(left.draw(isoDate('2039-10-01'), taking1995)
      .benefits.inputRoughFrom).toBeNull();
  });

  it('starts on the return, for someone who drew and came back', () => {
    const back = remedyMember().leave(isoDate('2039-10-01'))
      .draw(isoDate('2039-10-01'), taking1995)
      .benefits.rejoin(isoDate('2039-10-02'));
    expect(back.inputRoughFrom).toBe(2040);
  });

  it('starts in the first year of a gap they came back from', () => {
    const away = benefitsOf([s2015('2016-04-01', null)])
      .optOut(isoDate('2030-03-31'));
    expect(away.inputRoughFrom).toBeNull();
    expect(away.rejoin(isoDate('2032-04-01')).inputRoughFrom).toBe(2030);
    // A longer gap starts another pot and puts nothing back.
    expect(away.rejoin(isoDate('2035-04-02')).inputRoughFrom).toBeNull();
    // A remedy window is a pot on 2015 rules, so a gap in one counts too.
    expect(benefitsOf([
      s1995('2004-04-01', '2017-03-31'), s2015('2018-04-01', null),
    ]).inputRoughFrom).toBe(2017);
  });

  it('is marked by a gap with a rise in it, and not by one without', () => {
    const roughAfter = (left: string, back: string) => benefitsOf([
      s2015('2016-04-01', left), s2015(back, null),
    ]).inputRoughFrom;
    expect(roughAfter('2025-06-30', '2025-10-01')).toBeNull();
    // Rises fell on 1 April until 2022, and on 6 April since.
    expect(roughAfter('2019-03-24', '2019-04-04')).toBe(2019);
    expect(roughAfter('2019-04-01', '2019-04-10')).toBeNull();
    expect(roughAfter('2025-03-24', '2025-04-04')).toBeNull();
    expect(roughAfter('2025-04-01', '2025-04-10')).toBe(2025);
  });

  it('is still worked out, as if nothing had been drawn', () => {
    const serving = remedyMember();
    const after = serving.draw(isoDate('2039-10-01'), taking1995).benefits;
    const year = after.inputRoughFrom;
    if (year === null) throw new Error('not marked');
    expect(after.pensionInputPeriod(year, 0))
      .toEqual(serving.pensionInputPeriod(year, 0));
  });
});

describe('firstYearOver after a draw', () => {
  it('returns the mark, over or not', () => {
    const drawn = remedyMember().draw(isoDate('2039-10-01'), {
      sections: [SECTIONS.s1995], cash: automaticOnly,
    }).benefits.leave(isoDate('2044-03-31'));
    expect(firstYearOver({
      benefits: [drawn], today: TODAY, contributions: 0,
    })).toEqual({firstOver: null, roughFrom: 2040});
  });

  it('needs a leaving', () => {
    expect(() => firstYearOver({
      benefits: [remedyMember()], today: TODAY, contributions: 0,
    })).toThrow(/call leave or optOut first/);
  });
});

describe('the 2015 pot\'s walk', () => {
  const left = benefitsOf([s2015('2016-04-01', null)])
    .leave(isoDate('2040-03-31'));

  it('is on the benefits until it is drawn, with no factor in it', () => {
    const drawn = left.draw(isoDate('2044-01-01'), {
      sections: [SECTIONS.s2015], cash: automaticOnly,
    });
    expect(drawn.benefits.section2015).toBeNull();
    const held = left.section2015?.ledgers.todaysMoney;
    const taken = drawn.section2015?.ledgers.todaysMoney;
    expect(taken?.closingAt(schemeYearEnd(2046)))
      .toBe(held?.closingAt(schemeYearEnd(2046)));
  });

  it('is plotted in payment from the draw: the pot times its factor', () => {
    const drawn = left.draw(isoDate('2044-01-01'), {
      sections: [SECTIONS.s2015], cash: automaticOnly,
    });
    const [award] = drawn.awards;
    const {factor} = award.pension.factor;
    expect(factor).toBeLessThan(1);
    const at = (year: number) => drawn.section2015?.curve.find((p) =>
      Math.floor(p.age) === year - 1979);
    const pot = banked(eachYear(2017, 2040), 2041);
    expect(at(2043)).toMatchObject({phase: 'deferred'});
    expect(at(2043)?.real).toBeCloseTo(pot, 6);
    expect(at(2044)).toMatchObject({phase: 'inPayment'});
    expect(at(2044)?.real).toBeCloseTo(pot * factor, 6);
  });
});
