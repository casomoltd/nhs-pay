/**
 * An NHS post's take-home pay: paye-calc's `TakeHomePay` set up for the
 * NHS pension. It takes an {@link NhsPay}, the taxable pay, the
 * pensionable pay and the member rate, and returns the read-only
 * {@link NhsTakeHomePay}.
 *
 * The NHS Pension Scheme uses a NET PAY ARRANGEMENT: the member
 * contribution is deducted from pay BEFORE income tax is calculated
 * (so tax relief is automatic at the member's marginal rate), but is
 * NOT deducted before National Insurance: NI is assessed on the full
 * gross, including the pension contribution. Getting this wrong (also
 * reducing NI by the pension) overstates take-home; the invariant in
 * {@link nhsTakeHome} guards against it.
 *
 * Sources, named as they appear in docs/source-archive.md,
 * which holds every publisher URL and archived copy:
 * - Net pay arrangement: "HMRC PTM044230 — net pay
 *   arrangements"
 *
 * That a contribution comes off before tax but NOT before NI is
 * generic PAYE rather than NHS practice, so it is paye-calc's
 * rule to state and to cite: casomoltd/paye-calc#29. This
 * library only selects the basis.
 */

import {
  TakeHomePay,
  GrossAnnual,
  NO_PENSION,
  PensionBasis,
  PensionFixed,
  getTaxYearConfig,
  payAt,
} from '@casomoltd/paye-calc';
import type {
  TaxYear,
  TaxRegion,
  StudentLoanPlan,
  TaxCode,
} from '@casomoltd/paye-calc';
import {invariant} from './errors.js';
import {PER_CENT} from './values.js';

/**
 * A post's pay as take-home reads it: what's taxed, what the contribution
 * is taken on, and the member's rate. Both pays are required, never one
 * defaulted to the other: pay above the scale salary that isn't
 * pensionable, such as overtime, is taxed but carries no contribution, so
 * a caller with no such pay passes the same figure twice on purpose.
 */
export interface NhsPay {
  /** Gross annual pay assessed for tax and NI, already FTE-adjusted and
   *  net of any salary sacrifice. */
  readonly taxable: number;
  /** The annual pay the contribution is taken on, never more than
   *  `taxable`. */
  readonly pensionable: number;
  /** The member rate as a decimal fraction (0.098); 0 is opted out. */
  readonly pensionRate: number;
}

/**
 * Generic PAYE deductions layered on the NHS pay: the paye-calc inputs a
 * bare scale salary doesn't carry. Each is optional and defaults to
 * "none". They're paye-calc's own concerns (nhs-pay forwards them, never
 * re-implements the maths).
 */
export interface NhsTakeHomeOptions {
  /** Student-loan plans being repaid (default: none). */
  readonly studentLoans?: ReadonlySet<StudentLoanPlan>;
  /** Tax-code override, or null/absent to derive from salary. */
  readonly taxCode?: TaxCode | null;
}

/**
 * paye-calc's `TakeHomePay` with its setters taken away. The contribution
 * is a fixed sum worked from the pay given, so a setter would leave it
 * stale; to price other pay, call {@link nhsTakeHome} again.
 */
export type NhsTakeHomePay = Omit<
  TakeHomePay,
  | 'setSalary'
  | 'setPension'
  | 'setStudentLoanPlans'
  | 'setTaxCode'
  | 'setTaxYear'
  | 'setRegion'
>;

/**
 * The take-home pay of an NHS post, read-only. Its `annualAllowance()`
 * has no scheme pension input: a year's input is a member's, read from
 * `memberBenefits`' `pensionInputPeriod` through paye-calc's
 * `definedBenefitInput`.
 *
 * @param pay       Taxable and pensionable pay, and the member rate
 * @param taxYear   Which pay/tax year: required, no silent default
 * @param taxRegion Which tax region: required; omitting it would
 *                  silently tax a Scottish member at rUK rates
 * @param options   Student loans / tax-code override
 */
export function nhsTakeHome(
  pay: NhsPay,
  taxYear: TaxYear,
  taxRegion: TaxRegion,
  options: NhsTakeHomeOptions = {},
): NhsTakeHomePay {
  // paye-calc caps a fixed contribution at the gross, so a pensionable pay
  // above the taxable one would come back as a believable, wrong figure.
  invariant(
    pay.pensionable <= pay.taxable,
    `nhsTakeHome: pensionable pay ${pay.pensionable} is more than `
      + `taxable pay ${pay.taxable}`,
  );
  const thp = new TakeHomePay(taxYear, taxRegion);
  thp.setSalary(GrossAnnual(pay.taxable));
  // A positive rate is scheme membership (NET arrangement); zero is an
  // opted-out member, who has no pension at all, so the NI check below
  // doesn't run.
  const isMember = pay.pensionRate > 0;
  thp.setPension(isMember
    ? {basis: PensionBasis.Employer, contribution: contributionOn(pay)}
    : NO_PENSION);
  if (options.studentLoans && options.studentLoans.size > 0) {
    thp.setStudentLoanPlans(options.studentLoans);
  }
  if (options.taxCode) {
    thp.setTaxCode(options.taxCode);
  }

  // Net-pay invariant: the member contribution reduces the tax base
  // but MUST NOT reduce NI-able pay (NI is on the full gross). If NI
  // ever changes when the pension is applied, the pension basis is
  // wrong or paye-calc's model changed. Fail loud here (this runs in
  // every test and page) rather than silently overstating take-home.
  if (isMember) {
    // The same inputs but the pension, so the pension alone is what
    // the two sides differ by.
    const inputs = {
      config: getTaxYearConfig(taxYear, taxRegion),
      pension: thp.pension,
      studentLoans: thp.studentLoanPlans,
      taxCode: options.taxCode ?? null,
    };
    invariant(
      payAt(pay.taxable, inputs).niBreakdown.total
        === payAt(pay.taxable, {...inputs, pension: NO_PENSION})
          .niBreakdown.total,
      'NHS pension is a net-pay arrangement: it must reduce income '
        + 'tax but not National Insurance (NI is assessed on full '
        + 'gross). NI changed when the pension was applied. '
        + 'See HMRC PTM044230.',
    );
  }
  return thp;
}

/**
 * The contribution on pensionable pay, as a fixed sum. paye-calc's
 * percentage route can only take a share of the gross it's handed, which
 * here is taxable pay, and the contribution is due on pensionable pay
 * instead; the fixed route takes the sum as given, so it's the one that
 * carries the right base for every post. The sum is worked and rounded to
 * the pound exactly as paye-calc works its percentage route, so a post
 * whose two pays are the same pays what that route would charge.
 */
function contributionOn(pay: NhsPay) {
  const percent = pay.pensionRate * PER_CENT;
  return PensionFixed(Math.round((pay.pensionable * percent) / PER_CENT));
}
