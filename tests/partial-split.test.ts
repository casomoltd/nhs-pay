/**
 * How one share of everything falls across a member's pensions, and what it
 * takes of the McCloud years on 2015 rules.
 *
 * The rule is SI 2015/95 reg 31(2) (SA-137). GAD's calculator says it to
 * members: the share "will be taken from your 1995/2008 Section benefits
 * first. Then they'll be taken from your 2015 Scheme benefits" (its help
 * text "Percentage of benefits taken", SA-175).
 *
 * **SA-166 is our own record of an official tool's output, and no rule's
 * source.** It holds five runs of GAD's NHS Partial Retirement Calculator for
 * a member we made up, on 12 December 2026, each on both McCloud choices.
 * The two pensions the calculator started from go in as given, so the runs
 * test the order a share falls in and not what either pension is worth.
 */
import {describe, expect, it} from 'vitest';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {Drawn, MemberBenefits} from '../src/member/index.js';
import {shareOfEach} from '../src/member/partial.js';
import {
  banked, eachYear, flatPayMember, RISE, s1995, s2015, TWENTY_YEARS,
} from './flat-pay-member.js';

const automaticOnly = {kind: 'automatic-only'} as const;
const fourFifths = {hoursKept: 0.8, cash: automaticOnly} as const;
const CUT = isoDate('2026-04-01');
const NEXT_DAY = isoDate('2026-04-02');

/** The legacy pension and the 2015 pension each choice starts from, before
 *  any early reduction: the McCloud years are in the one or in the other. */
const CHOOSE_2015 = [12_238.73, 12_236.58];
const CHOOSE_1995 = [16_614.73, 4_845.31];
/** All the 1995 pension on the 1995 choice, the calculator's "All 1995". */
const ALL_1995 = 16_614.73 / 21_460.04;

/** A row per run: the pensions it starts from, the share of everything, and
 *  the shares of the legacy and the 2015 pension as printed. */
const RUNS = [
  [CHOOSE_2015, 0.2, ['0.4000', '0']],
  [CHOOSE_2015, 0.5, ['0.99991', '0']],
  [CHOOSE_2015, 0.8, ['1', '0.600']],
  [CHOOSE_2015, ALL_1995, ['1', '0.5484']],
  [CHOOSE_2015, 1, ['1', '1']],
  [CHOOSE_1995, 0.2, ['0.258', '0']],
  [CHOOSE_1995, 0.5, ['0.646', '0']],
  [CHOOSE_1995, 0.8, ['1', '0.114']],
  [CHOOSE_1995, ALL_1995, ['1', '0']],
  [CHOOSE_1995, 1, ['1', '1']],
] as const;

/** A share to as many decimals as `printed` has. */
const asPrinted = (share: number, printed: string) =>
  share.toFixed(printed.split('.').at(1)?.length ?? 0);

describe('the calculator\'s five runs on each choice (our record, SA-166)',
  () => {
    it.each(RUNS)('from %j, %d of everything takes %j', (
      yearly, share, [legacy, own]) => {
      const [ofLegacy, ofOwn] = shareOfEach(yearly, share);
      expect(asPrinted(ofLegacy, legacy)).toBe(legacy);
      expect(asPrinted(ofOwn, own)).toBe(own);
      // A whole one is exactly whole, and nothing is exactly nothing.
      if (legacy === '1') expect(ofLegacy).toBe(1);
      if (own === '0') expect(ofOwn).toBe(0);
    });
  });

describe('a share that just uses up a pension', () => {
  it.each([[3_100, 2_000], [2_700, 2_000]])(
    'takes all £%d and none of the £%d, whatever floating point makes of it',
    (legacy, own) => {
      expect(shareOfEach([legacy, own], legacy / (legacy + own)))
        .toEqual([1, 0]);
    });
});

describe('a share with no legacy pension to fall on first', () => {
  it('falls on the 2015 Section alone after the legacy one is drawn', () => {
    const {awards} = flatPayMember(TWENTY_YEARS, {stated: 2_000 / RISE})
      .chooseMcCloud('legacy-basis')
      .draw(CUT, {sections: [SECTIONS.s1995], cash: automaticOnly})
      .benefits.retirePartially(
        isoDate('2026-05-01'), {share: 0.5, ...fourFifths});
    expect(awards.map(({section}) => section)).toEqual([SECTIONS.s2015]);
  });

  it('falls on it alone beside an unlinked one too short to earn a pension',
    () => {
      // A year of 1995, more than five away, and eleven of the 2015.
      const {awards} = flatPayMember([
        s1995('2009-04-01', '2010-03-31'), s2015('2015-04-02', null),
      ]).retirePartially(CUT, {share: 0.5, ...fourFifths});
      expect(awards.map(({section}) => section)).toEqual([SECTIONS.s2015]);
    });
});

describe('the McCloud years on 2015 rules', () => {
  /** Thirteen years of the 1995 Section at £500 each. */
  const LEGACY = 6_500;
  /** Seven slices to 2022, then four rises and the adjustment. */
  const WINDOW = banked(eachYear(2016, 2022), 2027);
  const OWN = 2_000;
  const ALL = LEGACY + WINDOW + OWN;

  const on2015Rules = () => flatPayMember(
    TWENTY_YEARS, {stated: OWN / RISE}).chooseMcCloud('section-2015-basis');
  const part = (share: number, benefits = on2015Rules()) =>
    benefits.retirePartially(CUT, {share, ...fourFifths});
  /** Each award's section, whether it is the window's, and its pension. */
  const taken = ({awards}: Drawn) => awards.map((award) => ({
    section: award.section,
    kind: award.periods[0].kind,
    pension: award.pension.beforeFactor.real,
  }));
  const rowsToday = (benefits: MemberBenefits) => benefits.now().bySection;

  it('give up none until the legacy pension is used up', () => {
    const justEnough = part(LEGACY / ALL);
    expect(taken(justEnough)).toEqual([{
      section: SECTIONS.s1995, kind: 'ordinary',
      pension: expect.closeTo(LEGACY, 6) as number,
    }]);
    expect(justEnough.benefits.sections).toEqual([SECTIONS.s2015]);
  });

  it('then give up the same share as the rest of the 2015 pension (SI '
    + '2023/985 reg 12(5), SA-140; SI 2015/94 Sch 9 para 18, SA-136)', () => {
    const share = 0.9;
    const of2015 = (share * ALL - LEGACY) / (WINDOW + OWN);
    expect(taken(part(share))).toEqual([
      {
        section: SECTIONS.s1995, kind: 'ordinary',
        pension: expect.closeTo(LEGACY, 6) as number,
      },
      {
        section: SECTIONS.s2015, kind: 'remedy-window',
        pension: expect.closeTo(WINDOW * of2015, 6) as number,
      },
      {
        section: SECTIONS.s2015, kind: 'ordinary',
        pension: expect.closeTo(OWN * of2015, 6) as number,
      },
    ]);
    const left = part(share).benefits.leave(NEXT_DAY).draw(
      NEXT_DAY, {sections: [SECTIONS.s2015], cash: automaticOnly});
    expect(taken(left).map(({pension}) => pension)).toEqual([
      expect.closeTo(WINDOW * (1 - of2015), 6),
      expect.closeTo(OWN * (1 - of2015), 6),
    ]);
  });

  it('are gone after a share of 1, and the pot goes on', () => {
    const {benefits} = part(1);
    expect(benefits.remedyWindow).toBeNull();
    expect(benefits.sections).toEqual([SECTIONS.s2015]);
    const day = isoDate('2027-03-31');
    const later = benefits.leave(day).draw(
      day, {sections: [SECTIONS.s2015], cash: automaticOnly});
    expect(taken(later).map(({kind}) => kind)).toEqual(['ordinary']);
    expect(later.remedyWindow).toBeNull();
  });

  it('aren\'t paid by the legacy section drawn at work, and are with the '
    + '2015 Section once they leave (PSPJOA 2022 s.34(3), SA-130)', () => {
    const own = {sections: [SECTIONS.s2015], cash: automaticOnly} as const;
    const first = on2015Rules().draw(
      CUT, {sections: [SECTIONS.s1995], cash: automaticOnly});
    expect(taken(first)).toEqual([{
      section: SECTIONS.s1995, kind: 'ordinary',
      pension: expect.closeTo(LEGACY, 6) as number,
    }]);
    expect(first.cash.real).toBeCloseTo(3 * LEGACY, 6);
    expect(() => first.benefits.draw(NEXT_DAY, own))
      .toThrow(/before leaving the NHS/);
    expect(taken(first.benefits.leave(NEXT_DAY).draw(NEXT_DAY, own))
      .map(({pension}) => pension)).toEqual([
      expect.closeTo(WINDOW, 6), expect.closeTo(OWN, 6),
    ]);
  });

  it('are a walk of their own beside the pot a statement covers', () => {
    const before = flatPayMember(TWENTY_YEARS, {stated: OWN / RISE});
    expect(before.remedyWindow).toBeNull();
    expect(before.chooseMcCloud('legacy-basis').remedyWindow).toBeNull();
    const {remedyWindow, section2015} = on2015Rules();
    expect(section2015?.estimatedHistory).not.toBeNull();
    expect(remedyWindow?.ledgers.todaysMoney.years
      .filter(({earned}) => earned > 0).map(({schemeYearEnd}) => schemeYearEnd))
      .toEqual(eachYear(2016, 2022));
  });

  it('move to the 2015 Section\'s row today at the first draw, and not at '
    + 'the choice (SI 2023/985 reg 12(4)(a)(i), SA-140; our reading)', () => {
    const today = {sections: [SECTIONS.s1995], cash: automaticOnly} as const;
    const serving = flatPayMember(TWENTY_YEARS);
    const chosen = serving.chooseMcCloud('section-2015-basis');
    expect(chosen.now()).toEqual(serving.now());
    expect(rowsToday(chosen)[0].pension.real).toBeCloseTo(10_000, 6);
    // Drawn today, 31 March 2026: the window is the 2015 row's, with four
    // rises on its last slice.
    const drawn = chosen.draw(isoDate('2026-03-31'), today).benefits;
    const own = rowsToday(chosen)[1].pension.real;
    expect(rowsToday(drawn)).toMatchObject([{
      section: SECTIONS.s2015,
      pension: {real: expect.closeTo(WINDOW / RISE + own, 6) as number},
    }]);
    // Drawn tomorrow, nothing has changed today.
    expect(chosen.draw(isoDate('2026-04-01'), today).benefits.now())
      .toEqual(serving.now());
    // A partial retirement moves them too. On £32,000 a year from that day, so
    // on £40,000 before it: eleven slices, and the share is all 1995.
    const partly = flatPayMember(TWENTY_YEARS, {current: 32_000})
      .chooseMcCloud('section-2015-basis').retirePartially(
        isoDate('2026-03-31'), {share: 0.2, ...fourFifths});
    expect(rowsToday(partly.benefits)[1].pension.real)
      .toBeCloseTo(banked(eachYear(2016, 2026), 2026), 6);
  });

  it('are a pot of their own after a gap of more than five years, so a draw '
    + 'takes both and a partial retirement is refused', () => {
    const away = (back: string, basis: 'legacy-basis' | 'section-2015-basis') =>
      flatPayMember([
        s1995('2002-04-01', '2015-03-31'), s2015('2015-04-01', '2019-03-31'),
        s2015(back, null),
      ]).chooseMcCloud(basis);
    const apart = away('2024-04-02', 'section-2015-basis');
    expect(() => part(0.5, apart)).toThrow(
      expect.objectContaining({code: NOT_MODELLED.two2015Pots}));
    expect(() => part(0.5, away('2024-04-01', 'section-2015-basis')))
      .not.toThrow();
    expect(() => part(0.5, away('2024-04-02', 'legacy-basis'))).not.toThrow();
    expect(taken(apart.leave(NEXT_DAY).draw(NEXT_DAY, {
      sections: [SECTIONS.s2015], cash: automaticOnly,
    })).map(({kind}) => kind)).toEqual(['remedy-window', 'ordinary']);
  });
});
