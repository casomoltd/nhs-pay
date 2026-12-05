/**
 * Post: an immutable salaried NHS post, a person on a
 * salary, in a nation and tax year, contributing to the
 * NHS pension. Take-home, pension rate and contribution
 * are all *derived* from it.
 *
 * Tax, NI and the contribution come from {@link nhsTakeHome},
 * and the tier from {@link PensionTiers}. What a Post works out
 * itself is its pay: each element's line (`elementLines`, priced
 * in pay-elements.ts) summed into `grossPay` and, where its scheme
 * counts it, `pensionablePay`. A Post never mutates; change
 * a value by building a new one (see {@link Post.withSalary},
 * {@link Post.withAdjustments}).
 */

import {nationToTaxRegion} from '@casomoltd/paye-calc';
import type {
  Nation,
  PayYear,
  TaxYear,
  StudentLoanPlan,
  TaxCode,
} from '@casomoltd/paye-calc';
import {getPensionTiersVO} from './pension.js';
import {nhsTakeHome} from './take-home.js';
import type {NhsTakeHomePay} from './take-home.js';
import type {Role} from './role.js';
import {awardsFor} from './award.js';
import type {DocumentSource} from './document-source.js';
import {afcScaleSource} from './scales.js';
import {MEDICAL_FAMILY} from './medical-scales.js';
import {DENTAL_FAMILY} from './dental-scales.js';
import type {PayAward, PayScaleId} from './award.js';
import {PER_CENT} from './values.js';
import {afcRegionToNation} from './regions.js';
import {invariant} from './errors.js';
import {elementLine} from './pay-elements.js';
import type {PayElement, PayElementLine} from './pay-elements.js';

/** The tax/NI/pension context that fixes a Post. */
export interface PostIdentity {
  readonly nation: Nation;
  /**
   * The year whose tax, NI and pension-tier thresholds apply.
   *
   * The year the money is PAID IN, which is not always the year the
   * salary was published in: see {@link PostIdentity.payYear}.
   *
   * REQUIRED everywhere a Post is built, and never defaulted to the pay
   * year (the house rule: no silent default for a domain-selecting
   * input). A nation whose round runs late pays last year's salary under
   * this year's deductions, so a default would price a Northern Irish
   * reader's 2025-26 pay at 2025-26 deductions in the 2026-27 tax year.
   */
  readonly taxYear: TaxYear;
  /**
   * The year the SALARY was published in, where that differs from
   * {@link PostIdentity.taxYear}.
   *
   * The two are the same whenever a nation's pay round lands inside
   * its own year. They separate the moment a round runs late: Northern
   * Ireland's staff are paid 2025-26 salaries during the 2026-27 tax
   * year, and they contribute at the 2026-27 tier because contribution
   * tiers are set by the SCHEME year, not by which round their salary
   * came from. Read as one, the deduction would be overstated on four of
   * Northern Ireland's pay points, the largest by 1.8 points of salary.
   *
   * REQUIRED: a fallback to `taxYear` would let `post.payYear` quietly
   * answer with the tax year, joining the two bases inside the accessor
   * that exists to keep them apart. Every construction path knows both.
   */
  readonly payYear: PayYear;
}

/**
 * Personal circumstances layered on a scale post that a bare
 * salary doesn't carry: part-time hours, salary sacrifice,
 * student loans, a tax-code override, pension opt-out, and pay
 * above the scale salary.
 * Every field defaults to "none" ({@link NO_ADJUSTMENTS}), so
 * an unadjusted Post behaves exactly as a plain scale salary.
 *
 * `studentLoans` and `taxCode` are paye-calc's own concerns:
 * a Post carries them so it can build a complete take-home, but
 * forwards them to the engine rather than re-implementing them.
 * `fte`, `salarySacrifice` and `elements` shape
 * {@link Post.pensionablePay}, and `fte` and `elements` shape
 * {@link Post.grossPay}.
 */
export interface PostAdjustments {
  /**
   * Fraction of full-time hours worked; 1 = full-time. Since
   * 1 October 2022 the contribution tier and pension are based on
   * ACTUAL (pro-rated) pensionable pay, not whole-time-equivalent,
   * so FTE scales pensionable pay before the tier is chosen.
   * Source: "NHSBSA — employer pay & contributions"; see
   * docs/source-archive.md.
   */
  readonly fte: number;
  /**
   * Annual salary sacrificed (£). In the default NHS model
   * (England/Wales, and Scotland since December 2023) a sacrifice
   * reduces PENSIONABLE pay, dropping the contribution tier and the
   * base it applies to. NOT modelled: the Scotland carve-out where
   * cycle-to-work and childcare vouchers leave pensionable pay
   * untouched. Most staff on standard AfC contracts can't sacrifice
   * salary.
   * Sources: "NHSBSA 2015 Members' Guide V13" (#sa-38) and
   * "NHSBSA — cost of being in the Scheme" (#sa-20); the tier is
   * set on pay after the sacrifice per "NHSBSA, 1 October member
   * contribution changes, employer information" (#sa-72), p. 14;
   * see docs/source-archive.md. A sacrifice across a career's
   * pensionable pay is `MemberPay.sacrifices`, in pay-path.ts.
   *
   * The sacrifice comes off both bases here: pensionable pay, and
   * the gross handed to paye-calc as taxable pay. It doesn't go
   * through paye-calc's `PensionBasis.SalarySacrifice`, because the
   * contribution travels on the net-pay `Employer` basis, which
   * takes a fixed sum on the pensionable base. That a sacrifice
   * lowers the tax- and NI-assessable gross is generic PAYE, not
   * NHS practice, so this library doesn't cite it. OpRA (post-2017)
   * valuation of non-exempt benefits isn't modelled.
   */
  readonly salarySacrifice: number;
  /** Student-loan plans being repaid, forwarded to paye-calc. */
  readonly studentLoans: ReadonlySet<StudentLoanPlan>;
  /** Tax-code override (forwarded to paye-calc), or null to derive. */
  readonly taxCode: TaxCode | null;
  /** True when the member has opted out of the NHS pension. */
  readonly pensionOptedOut: boolean;
  /** Pay above the scale salary: premia, allowances, enhancements and
   *  overtime, each pensionable or not by its scheme's rule. */
  readonly elements: readonly PayElement[];
}

/** The identity adjustments: full-time, no sacrifice/loans/override, in-scheme. */
export const NO_ADJUSTMENTS: PostAdjustments = {
  fte: 1,
  salarySacrifice: 0,
  studentLoans: new Set(),
  taxCode: null,
  pensionOptedOut: false,
  elements: [],
};

export class Post {
  private constructor(
    readonly identity: PostIdentity,
    readonly salary: number,
    readonly role: Role,
    readonly adjustments: PostAdjustments = NO_ADJUSTMENTS,
  ) {}

  /**
   * Build a Post from a gross salary (whatever the member is actually
   * paid, already adjusted for HCAS by the resolver) and the scale
   * position it came from. `salary` is the fundamental input; everything
   * else is derived. Personal circumstances are added afterwards with
   * {@link Post.withAdjustments}.
   *
   * `role` is required: it decides which award and source the Post
   * reports, so leaving it out must not quietly make a post off-scale.
   * {@link Post.offScale} is the named way to build one.
   */
  static fromSalary(
    salary: number,
    identity: PostIdentity,
    role: Role,
  ): Post {
    const roleNation = nationOf(role);
    invariant(roleNation === undefined || roleNation === identity.nation,
      `Post.fromSalary: a ${roleNation} role for a post in ${identity.nation}`);
    return new Post(identity, salary, role);
  }

  /** An off-scale Post (a `vsm` role): a bare salary with no published
   *  scale, award or source. */
  static offScale(this: void, salary: number, identity: PostIdentity): Post {
    return new Post(identity, salary, {kind: 'vsm'});
  }

  /**
   * Pensionable pay: the pay the NHS pension contribution rate/tier
   * are worked out on. Here = the FTE-pro-rated scale salary (HCAS
   * included), plus the pay elements its scheme counts
   * ({@link Post.elementLines}), less any salary sacrifice
   * ({@link PostAdjustments.salarySacrifice}).
   *
   * Not modelled: one-off or non-consolidated awards and expenses.
   * Since 1 October 2022 tiers use ACTUAL (not whole-time-equivalent)
   * pensionable pay. Tax and NI are assessed on gross pay less the
   * sacrifice, which differs from this wherever an element is not
   * pensionable.
   * Sources: "NHSBSA 2015 Members' Guide V13" and "NHSBSA —
   * cost of being in the Scheme"; see docs/source-archive.md.
   */
  get pensionablePay(): number {
    const pensionable = this.elementLines
      .filter((line) => line.pensionable)
      .reduce((sum, line) => sum + line.pay, 0);
    return Math.max(
      0,
      this.proRataSalary + pensionable - this.adjustments.salarySacrifice,
    );
  }

  /** The salary for the member's hours (FTE-scaled), before any salary
   *  sacrifice. */
  get proRataSalary(): number {
    return Math.round(this.salary * this.adjustments.fte);
  }

  /**
   * Gross pay: the FTE-pro-rated scale salary and every pay element,
   * pensionable or not. What a payslip's "Total payments" sums to over a
   * year, before salary sacrifice.
   */
  get grossPay(): number {
    return this.elementLines.reduce(
      (sum, line) => sum + line.pay, this.proRataSalary,
    );
  }

  /**
   * Each pay element as this post pays it: its pounds a year, priced on
   * the pro-rated salary or its published rate, and whether the post's
   * scheme counts it as pensionable. The one place either is worked out,
   * so `grossPay`, `pensionablePay` and a consumer's breakdown agree.
   */
  get elementLines(): readonly PayElementLine[] {
    return this.adjustments.elements.map(
      (element) => elementLine(element, this));
  }

  /**
   * The award covering this post, or `undefined` where its nation has
   * announced none for the post's year. Takes no argument: a Post
   * already holds the nation and tax year in its identity and the band
   * or grade in its role, which is every coordinate the lookup needs.
   *
   * This is the award for THIS post's year. The full history (every
   * award that ever touched a scale) is `awardsFor`, which a Post
   * cannot answer because it is pinned to one year. A VSM post has no
   * published scale, so it has no award.
   */
  get award(): PayAward | undefined {
    const scale = scaleOf(this.role);
    if (scale === undefined) {
      return undefined;
    }
    return awardsFor(this.identity.nation, scale).find(
      // The award that produced THIS salary, so it follows the pay
      // year: a nation paid last year's rates was moved there by last
      // year's award, whatever tax year it is now.
      (a) => a.year === this.payYear,
    );
  }

  /**
   * The document that PUBLISHES this post's pay scale (the circular a
   * pay table should cite), or `undefined` for an off-scale post.
   *
   * Deliberately not {@link Post.award}'s source. The award instrument
   * and the scale circular are different documents in every nation:
   * England's 2026-27 medical award was enacted by a written
   * ministerial statement while its salaries are printed in PC(M&D)
   * 1/2026 R2, and Northern Ireland has no medical award record at all
   * while still publishing a table that needs a citation.
   *
   * Takes no argument for the same reason `award` doesn't: the Post
   * already holds every coordinate the lookup needs.
   *
   * `undefined` means ONE thing: an off-scale post, which has no
   * published scale and therefore no publishing circular. An
   * unpublished nation/year, or a grade missing from a table that IS
   * published, throws {@link ScaleUnavailable} like every other
   * accessor here. Two states behind one `undefined` would leave a
   * caller unable to tell "there is no scale" from "we have not
   * transcribed it".
   */
  get scaleSource(): DocumentSource | undefined {
    const role = this.role;
    switch (role.kind) {
      case 'afc':
        return afcScaleSource(this.payYear, this.identity.nation);
      case 'medical':
        return MEDICAL_FAMILY.sourceFor(
          role.grade, this.payYear, this.identity.nation);
      case 'dental':
        return DENTAL_FAMILY.sourceFor(
          role.grade, this.payYear, this.identity.nation);
      // Listed rather than defaulted: an off-scale post genuinely has
      // no publishing circular, and spelling it out means a new role
      // kind fails the build here instead of silently citing nothing.
      case 'vsm':
        return undefined;
    }
  }

  /** The year this post's SALARY was published in. */
  get payYear(): PayYear {
    return this.identity.payYear;
  }

  /**
   * Member contribution rate (%). The tier's single rate applies to
   * the WHOLE of {@link Post.pensionablePay} (a slab/cliff-edge rate,
   * not a marginal band); 0 when opted out.
   */
  get pensionRate(): number {
    if (this.adjustments.pensionOptedOut) {
      return 0;
    }
    return getPensionTiersVO(
      this.identity.taxYear,
      this.identity.nation,
    ).rateFor(this.pensionablePay);
  }

  /**
   * Annual member pension contribution (£), read from the
   * take-home breakdown rather than re-derived, so it can
   * never drift from what paye-calc actually deducts.
   */
  get pensionContribution(): number {
    return this.takeHome.pensionDeduction;
  }

  /** Full take-home breakdown (tax, NI, pension, net), read-only. */
  get takeHome(): NhsTakeHomePay {
    return nhsTakeHome(
      {
        taxable: this._taxablePay,
        pensionable: this.pensionablePay,
        pensionRate: this._pensionFraction,
      },
      this.identity.taxYear,
      nationToTaxRegion(this.identity.nation),
      {
        studentLoans: this.adjustments.studentLoans,
        taxCode: this.adjustments.taxCode,
      },
    );
  }

  /** Annual income tax (£). */
  get tax(): number {
    return this.takeHome.incomeTax;
  }

  /** Annual national insurance (£). */
  get nationalInsurance(): number {
    return this.takeHome.nationalInsurance;
  }

  /** The same post at a different salary (e.g. a raise). */
  withSalary(salary: number): Post {
    return new Post(
      this.identity, salary, this.role, this.adjustments,
    );
  }

  /**
   * The same post with some personal circumstances changed,
   * merged over the current adjustments, so a caller sets only
   * the fields it cares about (the rest stay at their defaults).
   */
  withAdjustments(patch: Partial<PostAdjustments>): Post {
    return new Post(this.identity, this.salary, this.role, {
      ...this.adjustments,
      ...patch,
    });
  }

  /** The pay tax and NI are assessed on: gross less salary sacrifice,
   *  which this model takes off both bases (see `salarySacrifice`). */
  private get _taxablePay(): number {
    return Math.max(0, this.grossPay - this.adjustments.salarySacrifice);
  }

  /** The contribution rate as a fraction, as the take-home reads it;
   *  `pensionRate` is per cent. */
  private get _pensionFraction(): number {
    return this.pensionRate / PER_CENT;
  }
}

/** The scale id a role names, or `undefined` for an off-scale post. */
function scaleOf(role: Role): PayScaleId | undefined {
  switch (role.kind) {
    case 'afc':
      return role.band;
    case 'medical':
    case 'dental':
      return role.grade;
    case 'vsm':
      return undefined;
  }
}

/** The nation a role is priced in, or `undefined` for an off-scale post,
 *  which carries none of its own. */
function nationOf(role: Role): Nation | undefined {
  switch (role.kind) {
    case 'afc':
      return afcRegionToNation(role.region);
    case 'medical':
    case 'dental':
      return role.nation;
    case 'vsm':
      return undefined;
  }
}
