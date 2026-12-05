/**
 * Post / afcResolver equivalence + behaviour.
 *
 * A Post built by afcResolver equals the figures the three steps
 * give by hand,
 *   grossSalary -> pensionTierRate -> nhsTakeHome
 * to the penny, so a Post and a caller doing the steps agree.
 */

import {describe, it, expect} from 'vitest';
import {StudentLoanPlan, TaxCode} from '@casomoltd/paye-calc';
import type {
  AfcBandId,
  AfcRegionId,
  YearLabel,
} from '../src/index.js';
import {
  Post,
  NO_ADJUSTMENTS,
  afcAward,
  afcResolver,
  awardsFor,
  getMedicalScales,
  medicalResolver,
  ScaleUnavailable,
  PensionTiersUnavailable,
  PensionTiers,
  getPensionScheme,
  getPensionTiers,
  getPensionTiersVO,
  pensionTierRate,
  lookupPensionTier,
  nhsTakeHome,
  getAfcScales,
  grossSalary,
  afcRegionToNation,
  nationToTaxRegion,
  AFC_REGIONS,
} from '../src/index.js';

// A valid TaxYear that AfC does not publish scales for.
const UNPUBLISHED_YEAR = '2024-25';

// ─── Legacy triad ↔ Post equivalence ─────────────

interface ScaleCase {
  label: string;
  band: AfcBandId;
  point: string;
  region: AfcRegionId;
  /** A year in which this nation's pay round and tax year agree,
   *  so the one value stands as both bases. */
  year: YearLabel;
}

const scaleCases: ScaleCase[] = [
  {
    label: 'England Band 5 (Year 1)',
    band: '5', point: 'Year 1',
    region: AFC_REGIONS.ENG, year: '2026-27',
  },
  {
    label: 'England Inner London HCAS Band 5',
    band: '5', point: 'Year 1',
    region: AFC_REGIONS.ENG_IL, year: '2026-27',
  },
  {
    label: 'Wales Band 2 (own ladder)',
    band: '2', point: 'Year 1',
    region: AFC_REGIONS.WAL, year: '2026-27',
  },
  {
    label: 'Scotland Band 5 (Year 1)',
    band: '5', point: 'Year 1',
    region: AFC_REGIONS.SCO, year: '2026-27',
  },
  {
    label: 'England Band 8d (taper region)',
    band: '8d', point: 'Year 6+',
    region: AFC_REGIONS.ENG, year: '2026-27',
  },
];

describe('afcResolver.fromScalePoint equals the three steps', () => {
  it.each(scaleCases)('$label', (tc) => {
    const nation = afcRegionToNation(tc.region);
    const scales = getAfcScales(tc.year, nation);
    const meta = scales.find(
      (b) => b.band === tc.band,
    );
    const pt = meta?.points.find(
      (p) => p.label === tc.point,
    );
    if (!pt) {
      throw new Error(`${tc.label}: point missing`);
    }

    const gross = grossSalary(
      pt.salary, tc.region, tc.year,
    );
    const rate = pensionTierRate(
      gross, getPensionTiers(tc.year, nation),
    );
    const legacy = nhsTakeHome(
      {taxable: gross, pensionable: gross, pensionRate: rate / 100}, tc.year,
      nationToTaxRegion(nation),
    );

    const post = afcResolver.fromScalePoint({
      band: tc.band, pointLabel: tc.point, region: tc.region, payYear: tc.year,
      taxYear: tc.year,
    });

    expect(post.salary).toBe(gross);
    expect(post.pensionRate).toBe(rate);
    expect(post.takeHome.net).toBe(legacy.net);
    expect(post.takeHome.incomeTax).toBe(
      legacy.incomeTax,
    );
    expect(post.takeHome.nationalInsurance).toBe(
      legacy.nationalInsurance,
    );
    expect(post.takeHome.pensionDeduction).toBe(
      legacy.pensionDeduction,
    );

    // Identity round-trips: the Post knows its scale position.
    expect(post.role).toEqual({
      kind: 'afc',
      band: tc.band,
      point: pt,
      region: tc.region,
    });
  });
});

// ─── Fail loud on absent data ────────────────────

describe('fail loud', () => {
  it('throws for an unknown scale point', () => {
    expect(() =>
      afcResolver.fromScalePoint({
        band: '5', pointLabel: 'No Such Point', region: AFC_REGIONS.ENG,
        payYear: '2026-27', taxYear: '2026-27',
      }),
    ).toThrow(ScaleUnavailable);
  });

  it('throws for an unpublished scale year', () => {
    expect(() =>
      getAfcScales(UNPUBLISHED_YEAR, 'england'),
    ).toThrow(ScaleUnavailable);
  });

  it('throws for unpublished pension tiers', () => {
    expect(() =>
      getPensionTiers(UNPUBLISHED_YEAR, 'england'),
    ).toThrow(PensionTiersUnavailable);
  });

  it('throws rather than cite an unpublished year', () => {
    expect(() =>
      getPensionScheme(UNPUBLISHED_YEAR, 'scotland'),
    ).toThrow(PensionTiersUnavailable);
  });
});

// ─── Scheme identity & citation ──────────────────

describe('getPensionScheme', () => {
  it('names each nation its own scheme', () => {
    expect(
      getPensionScheme('2026-27', 'england').administrator,
    ).toBe('NHSBSA');
    expect(
      getPensionScheme('2026-27', 'wales').administrator,
    ).toBe('NHSBSA');
    expect(
      getPensionScheme('2026-27', 'scotland').administrator,
    ).toBe('Scottish Public Pensions Agency');
    expect(
      getPensionScheme('2026-27', 'northern-ireland')
        .administrator,
    ).toBe('HSC Pension Service');
  });

  // Scotland's tiers are republished per year, so its citation
  // must move with the year; a fixed page would cite 2025/26
  // rates beside 2026/27 figures.
  it('cites the year SPPA actually published', () => {
    const y25 = getPensionScheme('2025-26', 'scotland').source;
    const y26 = getPensionScheme('2026-27', 'scotland').source;
    expect(y25).toContain('2025-26');
    expect(y26).toContain('1_April_2026');
    expect(y25).not.toBe(y26);
  });
});

// ─── PensionTiers value object ───────────────────

describe('PensionTiers', () => {
  const tiers = getPensionTiers('2026-27', 'england');
  const vo = new PensionTiers(tiers);

  // Expectations are the NHSBSA 2026/27 published rates, not
  // pensionTierRate's output: that free function is
  // `new PensionTiers(tiers).rateFor(salary)`, so comparing the
  // two comes back equal whatever either becomes.
  it.each([
    [0, 5.2], [13259, 5.2],
    [13260, 6.5], [28854, 6.5],
    [28855, 8.3], [35155, 8.3],
    [35156, 9.8], [52778, 9.8],
    [52779, 10.7], [67668, 10.7],
    [67669, 12.5], [250000, 12.5],
  ])('rateFor(%i) is %f%% at the tier boundary',
    (salary, expected) => {
      expect(vo.rateFor(salary)).toBe(expected);
    });

  it('tierFor returns the published tier and band', () => {
    expect(vo.tierFor(40000)).toEqual({
      tier: 4,
      band: {tier: 4, min: 35156, max: 52778, rate: 0.098},
    });
  });

  // The free functions are thin delegates to the VO; pin that
  // they stay delegates, separately from what the rates are.
  it('free functions delegate to the value object', () => {
    expect(pensionTierRate(40000, tiers))
      .toBe(vo.rateFor(40000));
    expect(lookupPensionTier(40000, tiers))
      .toEqual(vo.tierFor(40000));
  });

  it('empty tiers → rate 0, tier null', () => {
    const empty = new PensionTiers([]);
    expect(empty.rateFor(40000)).toBe(0);
    expect(empty.tierFor(40000)).toBeNull();
  });

  it('getPensionTiersVO wraps the year tiers', () => {
    expect(
      getPensionTiersVO('2026-27', 'england').rateFor(40000),
    ).toBeCloseTo(9.8, 9);
  });

  // Scotland is a different scheme (SPPA), not a re-based copy
  // of NHSBSA: nine tiers, different rates. A salary landing on
  // a different rate by nation is the property that matters.
  it('reads the nation scheme, not one UK table', () => {
    const scot = getPensionTiersVO('2026-27', 'scotland');
    expect(scot.rateFor(40000)).toBeCloseTo(8.7, 9);
    expect(scot.tierFor(40000)?.tier).toBe(4);
    expect(
      getPensionTiersVO('2026-27', 'northern-ireland')
        .rateFor(40000),
    ).toBe(10);
  });
});

/** A Post's identity for England, its 2026-27 scale priced in 2026-27. */
const ENGLAND_2026_27 = {
  nation: 'england', payYear: '2026-27', taxYear: '2026-27',
} as const;

// ─── Post behaviour ──────────────────────────────

describe('Post', () => {
  it('derives pension / tax / NI from salary', () => {
    const post = Post.offScale(40000, ENGLAND_2026_27);
    const rate = pensionTierRate(
      40000, getPensionTiers('2026-27', 'england'),
    );
    expect(post.pensionRate).toBe(rate);
    expect(post.pensionContribution).toBe(
      post.takeHome.pensionDeduction,
    );
    expect(post.tax).toBe(post.takeHome.incomeTax);
    expect(post.nationalInsurance).toBe(
      post.takeHome.nationalInsurance,
    );
  });

  it('a bare salary is a vsm role', () => {
    expect(
      Post.offScale(40000, ENGLAND_2026_27).role,
    ).toEqual({kind: 'vsm'});
    expect(
      afcResolver
        .fromSalary(40000, ENGLAND_2026_27)
        .role,
    ).toEqual({kind: 'vsm'});
  });

  it('refuses a role priced in another nation than the post', () => {
    const point = {label: 'Point 1', salary: 40000};
    expect(() => Post.fromSalary(40000, ENGLAND_2026_27,
      {kind: 'medical', grade: 'consultant', point, nation: 'scotland'}))
      .toThrow(/a scotland role for a post in england/);
  });

  it('withSalary returns a new post, same identity', () => {
    const post = Post.offScale(40000, ENGLAND_2026_27);
    const raised = post.withSalary(50000);
    expect(raised.salary).toBe(50000);
    expect(post.salary).toBe(40000);
    expect(raised.identity).toEqual(post.identity);
    expect(raised.role).toEqual(post.role);
  });
});

// ─── Post adjustments ────────────────────────────

describe('Post adjustments', () => {
  const region = nationToTaxRegion('england');
  const tiers = getPensionTiers('2026-27', 'england');
  const base = Post.offScale(60000, ENGLAND_2026_27);

  const takeHomeAt = (
    gross: number,
    rate: number,
    opts = {},
  ) => nhsTakeHome(
    {taxable: gross, pensionable: gross, pensionRate: rate / 100},
    '2026-27', region, opts,
  );

  it('a plain post carries NO_ADJUSTMENTS, unchanged', () => {
    expect(base.adjustments).toEqual(NO_ADJUSTMENTS);
    const explicit = base.withAdjustments(NO_ADJUSTMENTS);
    expect(explicit.pensionablePay).toBe(base.pensionablePay);
    expect(explicit.takeHome.net).toBe(base.takeHome.net);
  });

  it('fte pro-rates the assessed gross and take-home', () => {
    const pt = base.withAdjustments({fte: 0.5});
    const gross = Math.round(60000 * 0.5);
    expect(pt.pensionablePay).toBe(gross);
    expect(pt.proRataSalary).toBe(gross);
    const rate = pensionTierRate(gross, tiers);
    expect(pt.pensionRate).toBe(rate);
    expect(pt.takeHome.net).toBe(takeHomeAt(gross, rate).net);
  });

  it('salary sacrifice reduces the assessed gross', () => {
    const s = base.withAdjustments({salarySacrifice: 10000});
    expect(s.pensionablePay).toBe(50000);
    // The gross before sacrifice is untouched by it.
    expect(s.proRataSalary).toBe(60000);
    const rate = pensionTierRate(50000, tiers);
    expect(s.pensionRate).toBe(rate);
    expect(s.takeHome.net).toBe(takeHomeAt(50000, rate).net);
  });

  it('opting out zeroes the pension and lifts net', () => {
    const out = base.withAdjustments({pensionOptedOut: true});
    expect(out.pensionRate).toBe(0);
    expect(out.pensionContribution).toBe(0);
    expect(out.takeHome.pensionDeduction).toBe(0);
    expect(out.takeHome.net).toBeGreaterThan(base.takeHome.net);
  });

  it('net-pay: the pension reduces tax but not NI', () => {
    // Same gross, in-scheme vs opted-out. Under the NET pay
    // arrangement the member contribution comes off taxable pay only,
    // so NI is identical while income tax (and net) differ. This is
    // the invariant nhsTakeHome asserts on every call.
    const out = base.withAdjustments({pensionOptedOut: true});
    expect(base.takeHome.nationalInsurance).toBe(
      out.takeHome.nationalInsurance,
    );
    expect(base.takeHome.incomeTax).toBeLessThan(
      out.takeHome.incomeTax,
    );
  });

  it('student loans add a repayment', () => {
    const loans = base.withAdjustments({
      studentLoans: new Set([StudentLoanPlan.Plan2]),
    });
    expect(loans.takeHome.studentLoanDeduction).toBeGreaterThan(0);
    expect(loans.takeHome.studentLoanDeduction).toBe(
      takeHomeAt(60000, base.pensionRate, {
        studentLoans: new Set([StudentLoanPlan.Plan2]),
      }).studentLoanDeduction,
    );
  });

  it('a tax-code override changes income tax', () => {
    const br = TaxCode.parse('BR');
    const coded = base.withAdjustments({taxCode: br});
    expect(coded.takeHome.incomeTax).not.toBe(
      base.takeHome.incomeTax,
    );
    expect(coded.takeHome.incomeTax).toBe(
      takeHomeAt(60000, base.pensionRate, {taxCode: br}).incomeTax,
    );
  });

  it('withAdjustments merges and leaves the original untouched', () => {
    const a = base.withAdjustments({fte: 0.8});
    const b = a.withAdjustments({salarySacrifice: 5000});
    expect(b.adjustments.fte).toBeCloseTo(0.8, 9);
    expect(b.adjustments.salarySacrifice).toBe(5000);
    expect(a.adjustments.salarySacrifice).toBe(0);
    expect(base.adjustments).toEqual(NO_ADJUSTMENTS);
  });
});

// ─── Resolver queries ────────────────────────────

describe('afcResolver queries', () => {
  it('availableGrades lists all 11 bands', () => {
    const grades = afcResolver.availableGrades(
      'england', '2026-27',
    );
    expect(grades).toHaveLength(11);
    expect(grades).toContain('8a');
  });

  it('latestYearFor returns the newest published year', () => {
    expect(
      afcResolver.latestYearFor('5', 'england'),
    ).toBe('2026-27');
  });
});

// ─── Post.award — identity + role joined to the award table ──

describe('Post.award', () => {
  // The only place a Post's nation, tax year and role meet the award
  // table. Three role branches and a year filter, none of which any
  // other test executes.

  it('an AfC post reaches the same award as afcAward', () => {
    // A cross-path equivalence check: the two public routes to an AfC
    // award must agree, or one of them is reading the table wrongly.
    const post = afcResolver.fromScalePoint({
      band: '5', pointLabel: 'Year 1', region: 'sco', payYear: '2026-27',
      taxYear: '2026-27',
    });
    expect(post.award).toBeDefined();
    expect(post.award).toEqual(afcAward('2026-27', 'scotland'));
  });

  it('a medical post reaches its own family, not AfC', () => {
    const consultant = getMedicalScales('2026-27', 'england')
      .find((m) => m.grade === 'consultant');
    if (consultant === undefined) throw new Error('an England consultant');
    // fromPoint, not fromScalePoint: the consultant scale carries six
    // points labelled "Threshold 3" and three labelled "Threshold 1",
    // so the label does not identify the point this test holds.
    const post = medicalResolver.fromPoint({
      grade: 'consultant', point: consultant.points[0], nation: 'england',
      payYear: '2026-27', taxYear: '2026-27',
    });
    expect(post.award?.family).toBe('award-medical');
    expect(post.award).toEqual(
      awardsFor('england', 'consultant').find(
        (a) => a.year === '2026-27',
      ),
    );
  });

  it('is undefined where the nation announced nothing that year', () => {
    // Northern Ireland has accepted no 2026-27 medical & dental award,
    // so a consultant post there has no award even though the 2025-26
    // scales resolve fine. The sharpest case is a nation whose SCALE
    // resolves, so only the award is absent.
    const consultant = getMedicalScales('2025-26', 'northern-ireland')
      .find((m) => m.grade === 'consultant');
    if (consultant === undefined) throw new Error('an NI consultant');
    const post = medicalResolver.fromScalePoint({
      grade: 'consultant', pointLabel: consultant.points[0].label,
      nation: 'northern-ireland', payYear: '2025-26', taxYear: '2025-26',
    });
    expect(post.salary).toBeGreaterThan(0);
    expect(post.award).toBeUndefined();
  });

  it('reads the post\'s OWN year, not the newest recorded', () => {
    // awardsFor returns every year newest-first; the getter must pick
    // the post's year rather than the head of that list.
    const post = afcResolver.fromScalePoint({
      band: '5', pointLabel: 'Year 1', region: 'sco', payYear: '2025-26',
      taxYear: '2025-26',
    });
    expect(post.award?.year).toBe('2025-26');
    expect(post.award?.pct).toBe(afcAward('2025-26', 'scotland').pct);
  });
});
