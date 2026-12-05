/**
 * Pay above the scale salary, one variant per kind of payslip line, each
 * priced for a post and each with its pensionability in the post's
 * scheme. Amounts are annual pounds.
 *
 * Pensionability, by element and scheme (see docs/source-archive.md):
 * - Recruitment and retention premium: long-term pensionable, short-term
 *   not, whether a percentage or a fixed sum. "NHS Terms and Conditions of
 *   Service Handbook" (#sa-41) paragraphs 5.10 and 5.11, which apply UK-wide;
 *   Scotland states the same (#sa-122).
 * - On-call availability supplement: pensionable where it pays for a rota
 *   commitment, which is the case it's entered for. England and Wales
 *   "NHSBSA KA-04362" (#sa-119); Scotland (#sa-122); Northern Ireland's
 *   on-call allowance (#sa-123).
 * - Unsocial hours: pensionable, except on hours above whole-time, which a
 *   reader enters as overtime. England and Wales "NHSBSA payroll provider
 *   requirements v6.1" (#sa-120) paragraphs 2.1.9 to 2.1.11; Scotland
 *   (#sa-122); Northern Ireland's special duty payments (#sa-123).
 * - Additional hours, a part-timer's hours up to whole-time at the plain
 *   rate: pensionable. England and Wales SI 2015/94 reg 27 (#sa-124) with
 *   "overtime" as Sch 15 defines it (#sa-125); Scotland, whose overtime is
 *   only hours above whole-time (#sa-122); Northern Ireland, up to
 *   whole-time at the single time rate (#sa-123).
 * - Overtime: never pensionable, even at plain time above whole-time
 *   (#sa-125, #sa-122, #sa-123).
 * - Per-session allowances: Scotland's on-call availability allowance
 *   (#sa-122) and Northern Ireland's sleep-in and on-call allowances
 *   (#sa-123) are pensionable; Wales's on-call allowances are, on the
 *   rota-commitment rule (#sa-119). Wales's sleeping-in allowance is
 *   unsourced and throws {@link RuleUnsourced}.
 */

import type {Nation, PayYear} from '@casomoltd/paye-calc';
import {SESSION_ALLOWANCES, sessionAllowance} from './allowances.js';
import type {SessionAllowanceId} from './allowances.js';
import {RuleUnsourced} from './errors.js';
import {NATION_TO_SCHEME, PENSION_SCHEMES} from './pension.js';
import type {PensionScheme} from './pension.js';
import {PER_CENT} from './values.js';

// ── Kinds and types ──────────────────────────────

/** The kinds of pay above the scale salary, one per kind of payslip
 *  line. */
export const PAY_ELEMENT_KINDS = {
  rrp: 'rrp',
  onCallSupplement: 'on-call-supplement',
  sessionAllowance: 'session-allowance',
  /** A payslip's "… EN" lines, a year's worth. */
  unsocialHours: 'unsocial-hours',
  /** A part-timer's hours up to whole-time, at the plain rate. */
  additionalHours: 'additional-hours',
  /** A payslip's "… OT" lines: hours above whole-time. */
  overtime: 'overtime',
} as const;

export type PayElementKind =
  (typeof PAY_ELEMENT_KINDS)[keyof typeof PAY_ELEMENT_KINDS];

/** How a recruitment and retention premium is stated: a percentage of the
 *  pro-rated salary, or a fixed sum a year. */
export const RRP_BASES = {percent: 'percent', annual: 'annual'} as const;

export type RrpBasis = (typeof RRP_BASES)[keyof typeof RRP_BASES];

/** A recruitment and retention premium's term: only a long-term one is
 *  pensionable. */
export const RRP_TERMS = {long: 'long', short: 'short'} as const;

export type RrpTerm = (typeof RRP_TERMS)[keyof typeof RRP_TERMS];

/** One kind of pay above the scale salary. */
export type PayElement =
  | {
    readonly kind: typeof PAY_ELEMENT_KINDS.rrp;
    readonly amount:
      | {readonly basis: typeof RRP_BASES.percent; readonly pct: number}
      | {readonly basis: typeof RRP_BASES.annual; readonly pounds: number};
    readonly term: RrpTerm;
  }
  | {
    readonly kind: typeof PAY_ELEMENT_KINDS.onCallSupplement;
    readonly pct: number;
  }
  | {
    readonly kind: typeof PAY_ELEMENT_KINDS.sessionAllowance;
    readonly id: SessionAllowanceId;
    readonly sessionsPerYear: number;
  }
  | {
    readonly kind:
      | typeof PAY_ELEMENT_KINDS.unsocialHours
      | typeof PAY_ELEMENT_KINDS.additionalHours
      | typeof PAY_ELEMENT_KINDS.overtime;
    /** Pounds a year. */
    readonly pounds: number;
  };

/** One element as a post pays it: its pounds a year, and whether its
 *  scheme counts it. */
export interface PayElementLine {
  readonly element: PayElement;
  readonly pay: number;
  readonly pensionable: boolean;
}

/**
 * What pricing an element reads from a post. A `Post` fits it as it
 * stands; naming only these three keeps this module from importing
 * post.ts, which imports this one.
 */
interface PricedPost {
  readonly proRataSalary: number;
  readonly payYear: PayYear;
  readonly identity: {readonly nation: Nation};
}

/** The kinds whose rule is one yes or no per scheme: every kind but the
 *  two whose rule turns on the element's own fields. */
type FlatKind = Exclude<
  PayElementKind,
  typeof PAY_ELEMENT_KINDS.rrp | typeof PAY_ELEMENT_KINDS.sessionAllowance
>;

/** A rule no source the library holds settles. */
const UNSOURCED = 'unsourced';

/** Whether a per-session allowance counts, or that no source says. */
type SessionRule = boolean | typeof UNSOURCED;

// ── Constants ────────────────────────────────────

/**
 * Each scheme's rule for the flat kinds, one row per scheme so each is a
 * claim read from that scheme's own source (this module's header). They
 * agree today; a scheme that changes its rule changes its row.
 */
const FLAT_RULES: Readonly<Record<PensionScheme, Record<FlatKind, boolean>>> = {
  // England and Wales: #sa-119, #sa-120, #sa-124, #sa-125.
  [PENSION_SCHEMES.nhsbsa]: {
    [PAY_ELEMENT_KINDS.onCallSupplement]: true,
    [PAY_ELEMENT_KINDS.unsocialHours]: true,
    [PAY_ELEMENT_KINDS.additionalHours]: true,
    [PAY_ELEMENT_KINDS.overtime]: false,
  },
  // Scotland: #sa-122.
  [PENSION_SCHEMES.sppa]: {
    [PAY_ELEMENT_KINDS.onCallSupplement]: true,
    [PAY_ELEMENT_KINDS.unsocialHours]: true,
    [PAY_ELEMENT_KINDS.additionalHours]: true,
    [PAY_ELEMENT_KINDS.overtime]: false,
  },
  // Northern Ireland: #sa-123.
  [PENSION_SCHEMES.hsc]: {
    [PAY_ELEMENT_KINDS.onCallSupplement]: true,
    [PAY_ELEMENT_KINDS.unsocialHours]: true,
    [PAY_ELEMENT_KINDS.additionalHours]: true,
    [PAY_ELEMENT_KINDS.overtime]: false,
  },
};

/**
 * Each per-session allowance's rule, one row per allowance so each is a
 * claim read from its nation's source (this module's header). A total
 * record, so an allowance added without a rule doesn't compile.
 */
const SESSION_RULES: Readonly<Record<SessionAllowanceId, SessionRule>> = {
  // Scotland: #sa-122.
  [SESSION_ALLOWANCES.scotlandOnCallAvailability]: true,
  // Wales, on the rota-commitment rule: #sa-119.
  [SESSION_ALLOWANCES.walesOnCallWeekday]: true,
  [SESSION_ALLOWANCES.walesOnCallPublicHoliday]: true,
  // Wales: no source read says either way.
  [SESSION_ALLOWANCES.walesSleepingIn]: UNSOURCED,
  // Northern Ireland: #sa-123.
  [SESSION_ALLOWANCES.niSleepIn]: true,
  [SESSION_ALLOWANCES.niOnCall]: true,
};

// ── Public functions ─────────────────────────────

/** An element as the post pays it: priced for the post, and counted or
 *  not by the post's scheme. */
export function elementLine(element: PayElement, post: PricedPost): PayElementLine {
  return {
    element,
    pay: elementPay(element, post),
    pensionable: isPensionable(
      element, NATION_TO_SCHEME[post.identity.nation]),
  };
}

// ── Private helpers ──────────────────────────────

/** Pounds a year the element adds to the post. A percentage applies to the
 *  pro-rated scale salary; a session allowance prices from the published
 *  rate for the post's pay year. */
function elementPay(element: PayElement, post: PricedPost): number {
  switch (element.kind) {
    case PAY_ELEMENT_KINDS.rrp:
      return element.amount.basis === RRP_BASES.percent
        ? (post.proRataSalary * element.amount.pct) / PER_CENT
        : element.amount.pounds;
    case PAY_ELEMENT_KINDS.onCallSupplement:
      return (post.proRataSalary * element.pct) / PER_CENT;
    case PAY_ELEMENT_KINDS.sessionAllowance:
      return sessionPay(element.id, element.sessionsPerYear, post);
    case PAY_ELEMENT_KINDS.unsocialHours:
    case PAY_ELEMENT_KINDS.additionalHours:
    case PAY_ELEMENT_KINDS.overtime:
      return element.pounds;
  }
}

/**
 * Whether the element is pensionable in a scheme, from the rules in this
 * module's header. A recruitment and retention premium turns on its term
 * under the UK-wide handbook, and a per-session allowance belongs to one
 * nation's instrument, so neither needs the scheme.
 */
function isPensionable(element: PayElement, scheme: PensionScheme): boolean {
  switch (element.kind) {
    case PAY_ELEMENT_KINDS.rrp:
      return element.term === RRP_TERMS.long;
    case PAY_ELEMENT_KINDS.sessionAllowance:
      return sessionPensionable(element.id);
    case PAY_ELEMENT_KINDS.onCallSupplement:
    case PAY_ELEMENT_KINDS.unsocialHours:
    case PAY_ELEMENT_KINDS.additionalHours:
    case PAY_ELEMENT_KINDS.overtime:
      return FLAT_RULES[scheme][element.kind];
  }
}

/** A year of a per-session allowance, at the rate for the post's pay year.
 *  The allowance must be one the post's own nation pays. */
function sessionPay(
  id: SessionAllowanceId,
  sessionsPerYear: number,
  post: PricedPost,
): number {
  const rate = sessionAllowance(id, post.payYear);
  if (!rate) {
    throw new RuleUnsourced(`the ${id} rate for ${post.payYear}`);
  }
  if (rate.nation !== post.identity.nation) {
    throw new RangeError(
      `${id} is paid in ${rate.nation}, not ${post.identity.nation}`,
    );
  }
  return rate.perSession * sessionsPerYear;
}

/** Whether a per-session allowance counts in its scheme, refusing one no
 *  source settles rather than guess. */
function sessionPensionable(id: SessionAllowanceId): boolean {
  const rule = SESSION_RULES[id];
  if (rule === UNSOURCED) {
    throw new RuleUnsourced(`whether the ${id} allowance is pensionable`);
  }
  return rule;
}
