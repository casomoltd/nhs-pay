/**
 * Fail-loud machinery. Three kinds, kept together:
 *   - Errors a caller catches by type, part of the API contract: data
 *     the library does not publish ({@link ScaleUnavailable} and
 *     siblings — never silently substitute another year's or nation's
 *     figures), a member it cannot build pay for
 *     ({@link PayPathUnavailable}), service it does not model
 *     ({@link BenefitNotModelled}, keyed by a {@link NOT_MODELLED}
 *     code), a rule it has not read ({@link RuleUnsourced}), and a read
 *     before a member's statement, where no balance
 *     exists ({@link BeforeStatement}, its boundary
 *     {@link isBeforeStatement}, which a caller can check first).
 *   - RangeError, thrown where a caller's input cannot be true.
 *   - {@link invariant} — an internal consistency guard. Its failure
 *     is a library bug, not an input problem, so no caller catches it;
 *     it throws a bare Error to fail loud in tests and pages.
 */

import type {
  Nation, PayYear, TaxYear,
} from '@casomoltd/paye-calc';
import type {
  FactorProvenance, FactorTableIndex, FactorTableKind,
} from './gad/factor-table.js';

/** A span, or an age, to the month: how a GAD table is keyed. It is
 *  `Period` (`dates.ts`) without its days on purpose: a table's rows
 *  and columns stop at the month, so the position a lookup fell at and
 *  the last one printed have no days to carry. */
interface YearsMonths {
  readonly years: number;
  readonly months: number;
}

/**
 * Thrown when no pay scale is published for a
 * (nation, year), optionally narrowed to a grade and a
 * scale point. The UI enumerates valid combinations first,
 * so this signals genuine data-absence, not control flow.
 */
export class ScaleUnavailable extends Error {
  constructor(
    readonly nation: Nation,
    /** The PAY year — which scale was asked for, not which tax
     *  rules apply. A nation whose award is not yet in payment is
     *  short a pay year, never a tax year. */
    readonly year: PayYear,
    readonly gradeId?: string,
    /** Set when the scale exists but the point label doesn't. */
    readonly pointLabel?: string,
  ) {
    super(scaleMessage(nation, year, gradeId, pointLabel));
    this.name = 'ScaleUnavailable';
  }
}

/**
 * Thrown where the library hasn't read the rule a question needs: whether
 * a payment is pensionable in a scheme it has no source for, or a rate it
 * has no figure for.
 * Never answered from another nation's rule, which is the plausible
 * figure a reader could not tell from a checked one.
 */
export class RuleUnsourced extends Error {
  constructor(
    /** What was asked, as a sentence a caller can show. */
    readonly question: string,
  ) {
    super(`Not sourced: ${question}`);
    this.name = 'RuleUnsourced';
  }
}

/**
 * Thrown when NHS pension contribution tiers are not
 * published for a (nation, year). Sibling of {@link ScaleUnavailable}
 * so both absent-pay-data paths can be caught by type. Carries the
 * nation because the three schemes (NHSBSA E&W, SPPA Scotland, HSC
 * NI) publish independently — a year present for one may be absent
 * for another.
 */
export class PensionTiersUnavailable extends Error {
  constructor(
    readonly year: TaxYear,
    readonly nation: Nation,
  ) {
    super(
      `No NHS pension tiers published for ${nation} ${year}`,
    );
    this.name = 'PensionTiersUnavailable';
  }
}

/**
 * Thrown when a drawing falls outside the printed GAD factor table —
 * e.g. more than 13y0m early under 0-420, or an age below 50 on 1-401.
 * Sibling of {@link ScaleUnavailable}: the factor genuinely isn't
 * published, so callers with free date inputs catch it by type rather
 * than matching message text.
 *
 * `provenance` and `kind` are the table's own: a consumer cites the
 * table the drawing ran off from them, and says from `kind` which side
 * of the pension age it fell. `tableRef` and `guidanceRef` are the
 * provenance's, kept for the message text; `tableRef` names the table
 * and `guidanceRef` alone does not, because the guidance numbers each
 * scheme's tables from 1 and so `ERF1` is both 0-420 and 1-401.
 * `years`, `months` and the bounds are a PERIOD from the pension age on
 * a period table and the member's AGE on an age table, which `keyedBy`
 * says.
 */
export class RetirementFactorOutOfRange extends Error {
  /** The citation of the table the drawing ran off: the same object
   *  every factor read from that table carries. */
  readonly provenance: FactorProvenance;
  /** The table's kind: `erf` early, `lrf` late. */
  readonly kind: FactorTableKind;
  /** The provenance's name in the governing guidance, e.g. 'ERF1' */
  readonly guidanceRef: string;
  /** The provenance's GAD table reference, e.g. '0-420': unique, where
   *  `guidanceRef` is not. */
  readonly tableRef: string;
  readonly keyedBy: FactorTableIndex;
  readonly years: number;
  readonly months: number;
  readonly maxYears: number;
  readonly maxMonths: number;

  constructor({provenance, kind, index, at, max}: {
    readonly provenance: FactorProvenance;
    readonly kind: FactorTableKind;
    readonly index: FactorTableIndex;
    /** Where the drawing fell, and the furthest the table prints. */
    readonly at: YearsMonths;
    readonly max: YearsMonths;
  }) {
    const {tableRef, guidanceRef} = provenance;
    super(index.by === 'period'
      ? `${tableRef} (${guidanceRef}) out of range: ${at.years}yr `
        + `${at.months}mo (max ${max.years}yr ${max.months}mo)`
      : `${tableRef} (${guidanceRef}): age ${at.years}yr ${at.months}mo `
        + `is outside ${index.firstAge}yr 0mo to `
        + `${max.years}yr ${max.months}mo`);
    this.name = 'RetirementFactorOutOfRange';
    this.provenance = provenance;
    this.kind = kind;
    this.guidanceRef = guidanceRef;
    this.tableRef = tableRef;
    this.keyedBy = index;
    this.years = at.years;
    this.months = at.months;
    this.maxYears = max.years;
    this.maxMonths = max.months;
  }
}

/**
 * Thrown when no AfC pay award (consolidated % uplift) is recorded
 * for a (nation, year). Sibling of {@link ScaleUnavailable} — the
 * award is negotiated data, absent until published.
 */
export class AwardUnavailable extends Error {
  constructor(
    /** The PAY year the award would apply to. */
    readonly year: PayYear,
    readonly nation: Nation,
  ) {
    super(`No AfC pay award recorded for ${nation} ${year}`);
    this.name = 'AwardUnavailable';
  }
}

/**
 * A pay-point label matched more than one point on a scale.
 *
 * Thrown rather than returning the first match. England's consultant
 * scale is 20 points carrying 5 labels — `Threshold 3` names six of
 * them, differing in years of service — so a label is not an
 * identifier there, and picking the first is an arbitrary answer
 * dressed as a lookup. A caller that already holds the point should
 * use the resolver's `fromPoint` instead.
 */
export class AmbiguousScalePoint extends Error {
  constructor(
    readonly grade: string,
    readonly pointLabel: string,
    readonly matches: number,
  ) {
    super(
      `Pay point "${pointLabel}" matches ${matches} points on `
      + `${grade} — it does not identify one; pass the point itself `
      + 'where the caller holds it.',
    );
    this.name = 'AmbiguousScalePoint';
  }
}

/**
 * There is nothing to build a member's pay from: no usable current
 * pay. Every year the pay path reconstructs or projects is scaled from
 * that one figure, so without it there is no figure to scale, and any
 * substitute would be a guess presented as the member's pay.
 */
export class PayPathUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`No pay path can be built: ${reason}`);
    this.name = 'PayPathUnavailable';
  }
}

/**
 * A benefit the library can name but has not modelled, refused rather
 * than priced on an assumption nobody would see. `code` says which, so
 * a consumer can tell a member what cannot yet be answered instead of
 * showing a figure that answers something else.
 */
export class BenefitNotModelled extends Error {
  constructor(readonly code: NotModelled, detail: string) {
    super(`Not modelled: ${detail}`);
    this.name = 'BenefitNotModelled';
  }
}

/**
 * A read of a member's 2015 Section balance on a date before their
 * statement's 31 March. Not a build to come: a statement gives a balance at
 * its 31 March and nothing of the dates before it, so there is no figure to
 * give, and answering with the statement's own balance would state one
 * nobody holds. Data absence, like {@link ScaleUnavailable}. Having left
 * before it is no such read: the balance says what they left with.
 */
export class BeforeStatement extends Error {
  constructor(
    /** What was refused. */
    readonly read: StatementRead,
    /** The date it was asked on. */
    readonly on: Date,
    /** The statement's 31 March. */
    readonly statementDate: Date,
  ) {
    super(`A ${read} on ${on.toDateString()}, before the statement's `
      + `balance at ${statementDate.toDateString()}`);
    // A read on or after the statement has a balance to answer with, so
    // refusing one would be the library's own bug, not the caller's.
    invariant(
      isBeforeStatement(on, statementDate),
      `BeforeStatement for ${on.toDateString()}, not before the `
        + `statement's ${statementDate.toDateString()}`,
    );
    this.name = 'BeforeStatement';
  }
}

/**
 * An additional pension purchase the published tables do not price, or
 * the scheme's rules do not allow. Refused rather than extrapolated,
 * because an extrapolated factor is a price nobody has published; `code`
 * says which, so a consumer can tell a member what to change.
 */
export class AdditionalPensionUnavailable extends Error {
  constructor(readonly code: AdditionalPensionRefusal, detail: string) {
    super(`No additional pension price: ${detail}`);
    this.name = 'AdditionalPensionUnavailable';
  }
}

/** What {@link BenefitNotModelled} refuses, as a closed set a
 *  consumer can branch on. Each is deferred, and each names the issue
 *  that carries what a build would take, or the condition that lifts it. */
export const NOT_MODELLED = {
  // Lifted once NHSBSA says which of two 2015 Section pots a statement
  // covers, which no source read here does, and which one a partial
  // retirement takes its share from: the regulations and NHSBSA's own form
  // differ.
  two2015Pots: 'two-2015-pots',
  // SI 2008/653 reg 2.B.1A (SA-135) lets someone whose 1995 Section pension
  // was in payment by 1 October 2009 come back to the 2008 Section with no
  // five-year break. Their 1995 pension is being paid, and a record does not
  // say so. Lifted once a member can say a pension is already in payment.
  movedTo2008Early: 'moved-to-2008-within-five-years',
  // Lifted once a member can hold a 2015 Section pension in payment beside a
  // second one still building, with the Order and the factors each takes.
  rejoinedAfter2015Draw: 'rejoined-after-2015-draw',
  // Someone who draws a legacy section, then comes back inside the remedy
  // period, builds remedy service in the section they have drawn. Lifted once
  // a drawn legacy section can be drawn again for service after the draw,
  // which needs a source for how that pension is worked out.
  remedyAfterLegacyDraw: 'remedy-after-legacy-draw',
  // Lifted once a source says which pair of periods is compared first: SI
  // 2008/653 reg 2.G.1(8) (SA-135) doesn't.
  finalPayBreaks: 'final-pay-breaks',
  // A pension that needs two years' qualifying service, for someone whose
  // record doesn't show them. They reach them only with a transfer in, or
  // with service before a break too long to join, if NHSBSA approved it
  // (SA-167). Lifted once a member can say either.
  underTwoYearsService: 'under-two-years-service',
  // https://github.com/casomoltd/nhs-pay/issues/20
  statementBeforeRollback: 'statement-before-rollback',
  // https://github.com/casomoltd/nhs-pay/issues/26
  partTimeLegacy: 'part-time-legacy-service',
} as const;

export type NotModelled = (typeof NOT_MODELLED)[keyof typeof NOT_MODELLED];

/** What a {@link BeforeStatement} refused, as a closed set a consumer can
 *  branch on. */
export const STATEMENT_READS = {
  /** The balance held on a date. */
  balance: 'balance',
  /** The close of a scheme year. */
  yearClose: 'year-close',
} as const;

export type StatementRead =
  (typeof STATEMENT_READS)[keyof typeof STATEMENT_READS];

/** Why an additional pension purchase is refused, as a closed set a
 *  consumer can branch on. */
export const ADDITIONAL_PENSION_REFUSALS = {
  /** Not a whole number of £250 units. */
  offUnit: 'off-unit',
  /** More than the limit a member may buy. */
  overLimit: 'over-limit',
  /** An age or payment period the table does not print. */
  outsideTable: 'outside-table',
  /** An election outside the dates the purchase limit holds for. */
  outsideDates: 'outside-dates',
  /** A member who leaves before drawing: deferred growth is not
   *  modelled. */
  leftBeforeDrawing: 'left-before-drawing',
} as const;

export type AdditionalPensionRefusal =
  (typeof ADDITIONAL_PENSION_REFUSALS)[
    keyof typeof ADDITIONAL_PENSION_REFUSALS];

/**
 * Whether a read on `on` falls before the first date a statement answers,
 * and so is one {@link BeforeStatement} refuses. `answersFrom` is that date,
 * the statement's 31 March (`MemberBenefits.statementAnswersFrom`), or null
 * where there is no statement and every date is answered. The one
 * definition of the boundary, so a caller checking its own dates first and
 * the library refusing them cannot disagree on the day itself, which is
 * answered.
 */
export function isBeforeStatement(
  on: Date, answersFrom: Date | null,
): boolean {
  return answersFrom !== null && on < answersFrom;
}

/**
 * Assert a domain invariant that must ALWAYS hold. Throws a bare
 * Error when `condition` is false. Unlike the absent-data errors
 * above — which callers catch by type — an invariant failure signals
 * an internal inconsistency (a regression), so it is deliberately a
 * plain, uncatchable-by-type throw: better a loud stop in a test or
 * page than a silently wrong figure.
 */
export function invariant(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

/** The message a missing scale, grade or point gives, most specific
 *  first. */
function scaleMessage(
  nation: Nation,
  year: PayYear,
  gradeId?: string,
  pointLabel?: string,
): string {
  if (pointLabel !== undefined) {
    return `No scale point "${pointLabel}" for `
      + `${gradeId} in ${nation} ${year}`;
  }
  if (gradeId !== undefined) {
    return `No published scale for ${gradeId} in `
      + `${nation} ${year}`;
  }
  return `No published pay scale for ${nation} ${year}`;
}
