/**
 * End-to-end regression tests. Scales, tiers and regions are
 * checked against values read from the published artefacts; the
 * take-home rows (pension, tax, NI, net) are regression pins of
 * this library's own output, hand-checked against PAYE free pay
 * and the bands, so they catch a change, not a wrong rule. The
 * check on tax itself is paye-calc's, against HMRC's own figures.
 */

import {describe, it, expect} from 'vitest';
import type {
  YearLabel, TaxRegion, Nation,
} from '../src/index.js';
import {
  nhsTakeHome,
  getAfcScales,
  getTaxYearConfig,
  getPensionTiers,
  pensionTierRate,
  nationToTaxRegion,
  grossSalary,
  isHcasZoneId,
  NATION_KEYS,
  ZONE_TO_REGION,
  yearlyAccrual,
} from '../src/index.js';
import {
  payAt, PensionBasis, PensionPercent, taxYear as asTaxYear,
} from '@casomoltd/paye-calc';
import {parseCsv} from './helpers.js';

// ─── NHS pension (employer basis) ────────────────

const nhsCases = parseCsv('nhs-pension-calculations.csv');

describe(
  'regression: NHS pension (employer)',
  () => {
    it.each(nhsCases)('$label', (tc) => {
      const rate = Number(tc.pensionPercent);
      const gross = Number(tc.gross);
      const thp = nhsTakeHome(
        {taxable: gross, pensionable: gross, pensionRate: rate / 100},
        tc.taxYear as YearLabel,
        tc.region as TaxRegion,
      );

      const checks: [string, number, number][] = [
        [
          'pension',
          thp.pensionDeduction,
          Number(tc.expectedPension),
        ],
        [
          'taxableGross',
          thp.taxableGross,
          Number(tc.expectedTaxableGross),
        ],
        [
          'incomeTax',
          thp.incomeTax,
          Number(tc.expectedIncomeTax),
        ],
        [
          'NI',
          thp.nationalInsurance,
          Number(tc.expectedNI),
        ],
        [
          'net',
          thp.net,
          Number(tc.expectedNet),
        ],
      ];

      const failures = checks
        .filter(
          ([, actual, expected]) =>
            Math.abs(actual - expected) >= 0.005,
        )
        .map(
          ([field, actual, expected]) =>
            `${field}: expected ${expected}`
            + `, got ${actual}`,
        );

      if (failures.length > 0) {
        throw new Error(
          `${tc.label}:\n  `
          + `${failures.join('\n  ')}`,
        );
      }
    });

    // nhs-pay works the contribution as a fixed sum, copying paye-calc's
    // percentage rounding; this pins the two together where they must
    // agree, on a post whose pensionable pay is its taxable pay.
    it.each(nhsCases)('$label: matches paye-calc\'s percentage route',
      (tc) => {
        const rate = Number(tc.pensionPercent);
        const gross = Number(tc.gross);
        const year = asTaxYear(tc.taxYear as YearLabel);
        const region = tc.region as TaxRegion;
        const thp = nhsTakeHome(
          {taxable: gross, pensionable: gross, pensionRate: rate / 100},
          year, region,
        );
        const percent = payAt(gross, {
          config: getTaxYearConfig(year, region),
          pension: {
            basis: PensionBasis.Employer, contribution: PensionPercent(rate),
          },
          studentLoans: new Set(),
          taxCode: null,
        });
        expect(thp.pensionDeduction).toBe(percent.pensionContribution);
      });

    it('refuses pensionable pay above taxable pay', () => {
      expect(() => nhsTakeHome(
        {taxable: 30_000, pensionable: 30_001, pensionRate: 0.098},
        asTaxYear('2026-27'), nationToTaxRegion('england'),
      )).toThrow(/more than taxable pay/);
    });
  },
);

// ─── Annual-allowance taper (VSM golden values) ──

// One year's 2015 Section accrual as the DB pension input (the accrual
// times paye-calc's DB multiple), through the NHS take-home's allowance,
// so the taper bites for high-earning scheme members. Salaries are real VSM pay
// points from the SSRB report (see the `source` column); the
// member rate is derived from nhs-pay's own tier table, never
// hardcoded. The mid-taper case is cross-checked against
// HMRC's PAAC tool (paye-calc docs/verification.md).
const aaCases = parseCsv('aa-taper-vsm.csv');

/** The allowance an English member's year meets with this year's accrual
 *  as its only input; an opted-out member (rate 0) has none. */
const accrualAllowance = (
  salary: number, pensionRate: number, taxYear: YearLabel,
) => nhsTakeHome(
  {taxable: salary, pensionable: salary, pensionRate}, taxYear,
  nationToTaxRegion('england'),
).annualAllowance(
  pensionRate > 0 ? {dbAnnualAccrual: yearlyAccrual(salary)} : {},
);

describe(
  'regression: annual-allowance taper',
  () => {
    it.each(aaCases)('$label', (tc) => {
      const salary = Number(tc.salary);
      const taxYear = tc.taxYear as YearLabel;
      const expectedAvailable =
        Number(tc.expectedAvailableAa);

      const rate = pensionTierRate(
        salary,
        getPensionTiers(taxYear, 'england'),
      );
      const allowance = accrualAllowance(salary, rate / 100, taxYear);

      const checks: [string, number, number][] = [
        [
          'tierRate',
          rate,
          Number(tc.expectedTierRate),
        ],
        [
          'availableAnnualAllowance',
          allowance.available,
          expectedAvailable,
        ],
      ];

      const failures = checks
        .filter(
          ([, actual, expected]) =>
            Math.abs(actual - expected) >= 0.005,
        )
        .map(
          ([field, actual, expected]) =>
            `${field}: expected ${expected}`
            + `, got ${actual}`,
        );

      // A tapered allowance must leave an excess; a full
      // allowance must not — checks the wiring drives the
      // charge, not just the headline figure.
      const standard = getTaxYearConfig(asTaxYear(taxYear), 'rUK')
        .annualAllowance.standard;
      const tapered = expectedAvailable < standard;
      if (tapered && allowance.excess <= 0) {
        failures.push(
          'annualAllowanceExcess: expected > 0,'
          + ` got ${allowance.excess}`,
        );
      }
      if (!tapered && allowance.excess !== 0) {
        failures.push(
          'annualAllowanceExcess: expected 0,'
          + ` got ${allowance.excess}`,
        );
      }

      if (failures.length > 0) {
        throw new Error(
          `${tc.label}:\n  `
          + `${failures.join('\n  ')}`,
        );
      }
    });

    it('no DB input or charge when opted out', () => {
      // pensionRate 0 skips the DB accrual wiring, so there
      // is no pension saving and no AA charge — even though
      // the high salary still tapers the (unused) allowance.
      const allowance = accrualAllowance(279163, 0, '2025-26');
      expect(allowance.pensionInput).toBe(0);
      expect(allowance.excess).toBe(0);
    });
  },
);

// ─── Band take-home (artefact golden values) ─────
//
// The Northern Ireland rows sit at 2025-26 because that is the only
// year NI publishes: it has issued no 2026-27 AfC circular, so its
// staff are still paid on HSC (AfC) 06/2025. They also exercise the
// HSC pension regime, whose tiers differ from NHSBSA's — Band 5
// crosses a tier between Year 1 (8.5%) and Year 3 (10%), which is the
// case worth pinning.

const bandCases = parseCsv('band-take-home.csv');

describe(
  'regression: band take-home',
  () => {
    it.each(bandCases)('$label', (tc) => {
      const taxYear = tc.taxYear as YearLabel;
      const nation =
        (tc.nation || 'england') as Nation;
      const hcasZone = tc.hcasZone || '';
      const fte = Number(tc.fte);
      const expectedGross =
        Number(tc.expectedGross);
      const expectedRate =
        Number(tc.expectedPensionRate);

      // Look up salary from nation-aware scales
      const scales =
        getAfcScales(taxYear, nation);
      const band = scales.find(
        (b) => b.band === tc.band,
      );
      if (!band) {
        throw new Error(
          `${tc.label}: band ${tc.band}`
          + ' not found',
        );
      }
      const pt = band.points.find(
        (p) => p.label === tc.point,
      );
      if (!pt) {
        throw new Error(
          `${tc.label}: point ${tc.point}`
          + ' not found',
        );
      }

      // Derive gross: base × FTE, then the library's HCAS for the row's
      // zone, so the calculator-checked fixture reaches grossSalary itself.
      let gross = Math.round(pt.salary * fte);
      if (isHcasZoneId(hcasZone)) {
        if (nation !== NATION_KEYS.england) {
          throw new Error(`${tc.label}: an HCAS zone outside England`);
        }
        gross = grossSalary(gross, ZONE_TO_REGION[hcasZone], taxYear);
      }

      // Verify derived gross matches fixture
      if (gross !== expectedGross) {
        throw new Error(
          `${tc.label}: gross expected`
          + ` ${expectedGross}, got ${gross}`,
        );
      }

      // Verify pension tier lookup (nation-aware)
      const lookupRate = pensionTierRate(
        gross, getPensionTiers(taxYear, nation),
      );
      const rateDiff = Math.abs(
        lookupRate - expectedRate,
      );
      if (rateDiff >= 0.05) {
        throw new Error(
          `${tc.label}: pension rate expected`
          + ` ${expectedRate}%,`
          + ` got ${lookupRate}%`,
        );
      }

      // Verify take-home components
      const taxRegion =
        nationToTaxRegion(nation);
      const thp = nhsTakeHome(
        {taxable: gross, pensionable: gross, pensionRate: expectedRate / 100},
        taxYear,
        taxRegion,
      );

      const checks: [
        string, number, number,
      ][] = [
        [
          'pension',
          thp.pensionDeduction,
          Number(tc.expectedPension),
        ],
        [
          'incomeTax',
          thp.incomeTax,
          Number(tc.expectedTax),
        ],
        [
          'NI',
          thp.nationalInsurance,
          Number(tc.expectedNI),
        ],
        [
          'net',
          thp.net,
          Number(tc.expectedNet),
        ],
      ];

      const failures = checks
        .filter(
          ([, actual, expected]) =>
            Math.abs(actual - expected) >= 1,
        )
        .map(
          ([field, actual, expected]) =>
            `${field}: expected ${expected}`
            + `, got ${actual}`,
        );

      if (failures.length > 0) {
        throw new Error(
          `${tc.label}:\n  `
          + `${failures.join('\n  ')}`,
        );
      }
    });
  },
);
