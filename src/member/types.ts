/**
 * The vocabulary of a member's benefits: what a caller tells the library
 * about a member and their choices, and the shapes it answers with. Types
 * and the ids they are keyed by only, so the service check, the valuation
 * and the owner in `benefits.ts` all read one definition.
 */
import type {PensionInputPeriod, TaxYearEnd} from '@casomoltd/paye-calc';
import type {
  CashChoice, CommutationResult, Crystallised, DatedAmount,
} from '../commutation.js';
import type {Factored, FactorOutcome} from '../factor-basis.js';
import type {IsoDate} from '../iso-date.js';
import type {MemberPay, PayPath} from '../pay-path.js';
import type {ProjectionPoint} from '../pension/curve.js';
import type {EstimatedHistory} from '../pension/history.js';
import type {MemberLedger} from '../pension/ledger.js';
import type {ProjectionMoney} from '../pension/money.js';
import type {Prices} from '../pension/prices.js';
import type {SchemeYearEnd} from '../pension/scheme-year.js';
import type {
  FinalSalaryRules, FinalSalaryRun,
} from '../sections/final-salary.js';
import type {Span} from '../span.js';

// ── Vocabulary ──────────────────────────────────────

/**
 * One scheme, the NHS Pension Scheme, in three sections. "Scheme" only
 * ever means the whole; each part is a section, as a member's own
 * Annual Benefit Statement prints it.
 */
export const SECTIONS = {
  s1995: 'section-1995',
  s2008: 'section-2008',
  s2015: 'section-2015',
} as const;

export type SectionId = (typeof SECTIONS)[keyof typeof SECTIONS];

/** The two final-salary sections, which McCloud calls the legacy
 *  scheme. */
export type LegacySectionId = Exclude<SectionId, typeof SECTIONS.s2015>;

// ── What the member told us ─────────────────────────

/** Time in one section, as the member declared it: the first and last days
 *  of it. */
export interface Membership {
  readonly section: SectionId;
  readonly span: Span;
}

export interface Member {
  readonly dateOfBirth: IsoDate;
  /** In any order. A gap between two is a break or an opt-out, which the
   *  scheme's rules treat alike, so the record does not say which
   *  (docs/how-it-works.md#gaps-in-service). */
  readonly service: readonly Membership[];
  readonly pay: MemberPay;
  /** The 2015 Section balance off the member's Annual Benefit Statement;
   *  null where they gave none. */
  readonly statement: StatementBalance | null;
}

/**
 * A 2015 Section balance read off an Annual Benefit Statement, which seeds
 * its ledger at the close of `yearEnd`.
 *
 * A scheme year rather than a date, because an Annual Benefit Statement is
 * always as at 31 March, so a mid-year date cannot be stated. NHSBSA says
 * so in the two pages `sources.ts` exports as `NHSBSA_STATEMENT_GUIDE` and
 * `NHSBSA_ESTIMATE_GUIDE` (SA-63 and SA-64 in docs/source-archive.md). The
 * Scottish and Northern Irish administrators say the same of theirs: SPPA's
 * statement "estimates your pension benefits accrued up to the end of the
 * most recent financial year" (SA-65), its practitioners' running "12 months
 * in arrears", so to the end of the financial year before (SA-66); HSC's
 * is "a snapshot of your pension benefits up to 31st March that year"
 * (SA-67).
 *
 * Out of scope: a deferred member's statement valued at the date of
 * leaving, which NHSBSA's estimate request also offers; a retirement
 * estimate on any other date; and the projection to normal pension age an
 * active member's statement shows from 2026, which is not the accrued
 * balance and is never passed here. NHSBSA: "From 2026, if you're an
 * active member in the 2015 Scheme" the figure "is a projection" (SA-68).
 *
 * Nothing is read before the statement: a read on an earlier date throws
 * `BeforeStatement`. A member who left before it is fine: the balance is
 * what they left with, as a leaver's is raised since. That a leaver's is as
 * at 31 March and before that April's rise, as an active member's is, is our
 * assumption: none has been seen.
 */
export interface StatementBalance {
  readonly accruedPension: number;
  /** The scheme year the statement runs to; its balance is at that
   *  year's 31 March. */
  readonly yearEnd: SchemeYearEnd;
}

/** How the cash ruler reads the years behind the run date. */
export const PAST_YEARS = {
  /** The assumption throughout, as for the years ahead. */
  assumed: 'assumed',
  /** The published record: each year's Revaluation Order, and pay
   *  carried into each year's cash by the same Orders' CPI, an
   *  approximation to the pay awards — the ledger an Annual Benefit
   *  Statement prints. See `createPublishedPrices`. */
  published: 'published',
} as const;

export type PastYears = (typeof PAST_YEARS)[keyof typeof PAST_YEARS];

/** Fixed for one valuation, and worth disclosing beside it. Pay growth is
 *  not here: it is GAD's published curve, the same for everybody. */
export interface Assumptions {
  readonly assumedCpi: number;
  /** Which cash ledger comes back, so the caller names it. The
   *  today's-money ruler is the assumption at zero either way. */
  readonly pastYears: PastYears;
}

/**
 * How the remedy window is valued, for a member who has one: as more
 * service in their legacy section, or as 2015 Section pension, drawn with
 * that section and under its rules. There is no default and no
 * preferred answer: which pays more depends on the choices a caller
 * compares, and the library cannot see them.
 */
export const REMEDY_BASES = {
  none: 'none',
  legacy: 'legacy-basis',
  section2015: 'section-2015-basis',
} as const;

export type RemedyBasis = (typeof REMEDY_BASES)[keyof typeof REMEDY_BASES];

/** The two a remedy member chooses between. */
export type McCloudBasis = Exclude<RemedyBasis, typeof REMEDY_BASES.none>;

/** What a draw takes: the whole of each section named, on one day. That two
 *  spells in one section are drawn together is our assumption: no rule read
 *  here lets a member split them. */
export interface Taking {
  readonly sections: readonly [SectionId, ...SectionId[]];
  readonly cash: CashChoice;
}

/** What a partial retirement takes, and the hours worked on. */
export interface PartialTaking {
  /** How much of all they hold, 0.2 to 1: their linked legacy pension
   *  first, then the 2015 Section's. */
  readonly share: number;
  /** Hours from this day over hours the day before, in the same job at the
   *  same rate of pay. Above 0 and up to 0.9; a second cut inside a year of
   *  the first can be higher. Not a pay ratio: a lower band or less
   *  responsibility isn't modelled. Taken to last until they retire
   *  partially again, for someone who leaves and comes back too: hours
   *  going back up aren't modelled (docs/how-it-works.md#fewer-hours). */
  readonly hoursKept: number;
  readonly cash: CashChoice;
}

// ── What the library answers with ───────────────────

/** What a period is: service in its own right, or the McCloud remedy
 *  window, held in the legacy section and valued on either basis. */
export const PERIOD_KINDS = {
  ordinary: 'ordinary',
  remedyWindow: 'remedy-window',
} as const;

/** Service as the library reads it, held in one section, with the remedy
 *  window split out. */
export interface ServicePeriod extends Membership {
  readonly kind: (typeof PERIOD_KINDS)[keyof typeof PERIOD_KINDS];
}

/** How a section accrues: on final salary, or on a career average. */
export const ACCRUALS = {
  finalSalary: 'final-salary',
  careerAverage: 'career-average',
} as const;

export type Accrual = (typeof ACCRUALS)[keyof typeof ACCRUALS];

/**
 * One section's benefit. The 2015 Section returns more than one where a
 * remedy window is valued on its rules, or a long gap left two pots.
 * `provenance` says which rules produced the figure, so a reviewer can
 * check it; nothing computes with it.
 */
export interface Award {
  /** The section a draw names to be paid it: the 2015 Section, for a remedy
   *  window on that section's rules. */
  readonly section: SectionId;
  /** The service it is for. A remedy window's say the legacy section that
   *  holds it, and `remedy-window`, on either basis. */
  readonly periods: readonly ServicePeriod[];
  /** The PENSION at the drawing: before its factor, final salary as
   *  measured or the career average pot as revalued; and after it. A
   *  partial retirement's is the part it takes, on both sides. */
  readonly pension: Factored;
  /** The automatic lump sum at the drawing, on the same rulers: before its
   *  own factor it is the section's multiple of the pension before
   *  factor. Nil rather than absent where the rules pay none, as a career
   *  average award never does, so a caller cannot forget to ask; its
   *  factor is then null. */
  readonly automaticLumpSum: Factored<FactorOutcome | null>;
  /** A career average award's year-by-year walk; null for final salary,
   *  which keeps no balance to walk. */
  readonly ledgers: RulerLedgers | null;
  readonly provenance:
    | {
      readonly accrual: typeof ACCRUALS.finalSalary;
      readonly denominator: FinalSalaryRules['denominator'];
      /** The years valued and the pay they were measured on, in today's
       *  money: the figures a reviewer checks first. One entry, or one for
       *  each side of a gap of 12 months or more where the pension is
       *  worth more worked out apart
       *  (docs/how-it-works.md#final-pay-across-a-gap). */
      readonly runs: readonly FinalSalaryRun[];
    }
    /** The 2015 Section's rule, 1/54 of each year's pay revalued: the
     *  accrual names it, so no field restates the rate. */
    | {readonly accrual: typeof ACCRUALS.careerAverage};
}

/** One draw: what it pays, what is left, and the working behind both. */
export interface Drawn {
  /** Pension a year, after any reduction and the cash swap. */
  readonly pension: ProjectionMoney;
  /** All the cash, the automatic lump sum included. */
  readonly cash: ProjectionMoney;
  /** What is held after it. */
  readonly benefits: MemberBenefits;
  /** Each section's benefit, before and after its factor. */
  readonly awards: readonly Award[];
  /** The awards (what is crystallised) added up, after each one's own
   *  factor and before the cash swap. */
  readonly crystallised: Crystallised;
  /** The swap, and the limit that stopped it. */
  readonly commutation: CommutationResult;
  /** The 2015 Section's pot, in payment from this draw; null unless this
   *  draw took it in full, since a partial retirement leaves it building
   *  (`benefits.section2015`). The current pot's, where a gap of more than
   *  five years left two; the older one's walk is in its award's
   *  `ledgers`. */
  readonly section2015: Section2015Walk | null;
  /** The McCloud years on 2015 rules, the same way. */
  readonly remedyWindow: Section2015Walk | null;
}

/** A 2015 Section pot's balance year by year: the member's own, read
 *  against a statement, or a remedy window's, which no statement counts
 *  here until the choice takes effect. The two are one account, so the whole
 *  of it is both added up. A final-salary section keeps no such balance to
 *  walk. */
export interface Section2015Walk {
  /** The walk as the member reads it on a statement, in cash, and the
   *  same walk in today's money. No early or late factor is in either: on
   *  a `Drawn` they are the 2015 Section award's own `ledgers`. */
  readonly ledgers: RulerLedgers;
  /** The years before a stated balance, estimated in today's money; null
   *  where the member gave no statement, or joined in its own year.
   *  Calibrated to land exactly on the stated balance. */
  readonly estimatedHistory: EstimatedHistory | null;
  /** The balance at each scheme year end, both rulers; after a draw, the
   *  pension in payment, its factor applied. */
  readonly curve: readonly ProjectionPoint[];
}

/** One career average walk on both rulers: in cash, and in today's
 *  money. */
export interface RulerLedgers {
  readonly cash: MemberLedger;
  readonly todaysMoney: MemberLedger;
}

/** A legacy section's rules, read from its statute. */
export interface LegacyRules {
  readonly section: LegacySectionId;
  /** The age its pension is payable unreduced, which its factors are
   *  measured from. */
  readonly pensionAge: number;
  /** The 80 in "1/80 of final pay for each year". */
  readonly denominator: FinalSalaryRules['denominator'];
  /** The automatic lump sum as a multiple of the pension; null where
   *  the section pays none. */
  readonly automaticLumpSum: number | null;
  /** Whether drawing after the pension age raises the pension. */
  readonly lateUplift: boolean;
}

/** What the member holds today, per section, with the remedy window on the
 *  legacy basis, their position since rollback, until they first draw; and
 *  on the rules they chose from then, in the 2015 Section's row where those
 *  are its own. */
export interface Holdings {
  readonly bySection: readonly {
    readonly section: SectionId;
    readonly pension: ProjectionMoney;
    /** The automatic lump sum that comes with it, unreduced; nil where
     *  the section pays none. */
    readonly automaticLumpSum: ProjectionMoney;
  }[];
  readonly total: ProjectionMoney;
}

/**
 * What a member holds, and what can happen to it next. No method changes
 * the object it is called on: each gives new benefits, so one can be taken
 * several ways to compare them. Events go in date order, and none before
 * the last day already recorded (docs/how-it-works.md#what-happens-next).
 *
 * Each method throws RangeError for an event that can't follow the ones
 * before it. `rejoin`, `draw` and `retirePartially` also throw
 * `BenefitNotModelled`, whose code says which case it is, for one the
 * library doesn't value yet.
 */
export interface MemberBenefits {
  /** The sections there is something left to draw from, in the order they
   *  were held. Holds the 2015 Section for a McCloud window on 2015 rules,
   *  with or without a 2015 pot beside it. */
  readonly sections: readonly SectionId[];
  /** The service behind them, derived from the member's record and what has
   *  happened since, and checked. */
  readonly periods: readonly ServicePeriod[];
  /** Whether they have a McCloud remedy window. */
  readonly remedy: boolean;
  /** The McCloud options to choose between, in `REMEDY_BASES` order; empty
   *  where there is no choice, or it is made. */
  readonly elections: readonly McCloudBasis[];
  /** The rules of each legacy section they hold, the one they were last in
   *  at the end; empty where they hold the 2015 Section alone. */
  readonly legacy: readonly LegacyRules[];
  /** The pay path at the valuation's own CPI. A pension input read at
   *  another CPI builds its own. */
  readonly payPath: PayPath;
  /** The price series the cash readings walk with, for converting an
   *  outside figure, such as a cap or a target, into the same rulers. */
  readonly prices: Prices;
  /** The 2015 Section's own pot, year by year, undrawn: the service no
   *  McCloud window covers, which is what a statement covers. The current
   *  one where a gap of more than five years left two, and null once drawn,
   *  or for a member with no 2015 Section service of their own. */
  readonly section2015: Section2015Walk | null;
  /** The McCloud years on 2015 rules, year by year, undrawn. Null until
   *  those rules are chosen, and once the years are drawn or partial
   *  retirements have taken them all. */
  readonly remedyWindow: Section2015Walk | null;
  /** The Lump Sum Allowance no draw has used, in today's money. */
  readonly allowanceLeft: DatedAmount;
  /** The first tax year whose pension input is rough, or null: one in
   *  which the member builds after drawing, or the first of a gap whose
   *  higher rises were put back on their return
   *  (docs/how-it-works.md#the-annual-allowance-an-estimate). */
  readonly inputRoughFrom: TaxYearEnd | null;
  /** The statement's 31 March, the first date the 2015 Section balance is
   *  answered on: a read before it throws `BeforeStatement`, so a caller
   *  can check its own dates first. Leaving before it is allowed. Null where
   *  the member gave no statement and every date is answered. */
  readonly statementAnswersFrom: Date | null;
  /** The earliest age this member may draw every section they hold on
   *  `drawing`, other than through ill health: the law's minimum pension
   *  age on that day, or the protected age they keep. A 1995 Section age
   *  below it is that section's alone and is not modelled
   *  (docs/how-it-works.md#minimum-pension-age). `draw` refuses a day
   *  before they reach it. */
  minimumPensionAgeOn(drawing: IsoDate): number;
  /** Whether this member may draw on `drawing`, other than through ill
   *  health: on or after the birthday at which they reach
   *  `minimumPensionAgeOn(drawing)`. `draw` refuses a day this refuses. */
  mayDrawOn(drawing: IsoDate): boolean;
  /** Worth today, in the sections not drawn: unreduced, with the remedy
   *  window on the legacy basis until the first draw, and from then on the
   *  one chosen. What happens up to today counts, and nothing after it. A
   *  member who has left holds their deferred benefits, final pay measured
   *  at leaving. Throws `BenefitNotModelled` for one without two years'
   *  qualifying service in every section
   *  (docs/how-it-works.md#two-years-qualifying-service), but for what they
   *  are still building: that is priced, and isn't theirs to keep until
   *  then. A return still to come on their record (`Member.service`) counts
   *  as building where it joins what they have. One made with `rejoin` counts
   *  from its day. An earlier spell short of them, cut off by a break too
   *  long to join, can't qualify any more and is refused: the 2008 Section
   *  alone pays one, from 65. */
  now(): Holdings;
  /**
   * The pension input period for the tax year ending in `taxYearEnd` (2027
   * for 2026-27; paye-calc's `taxYearEndFor` names the one a date falls in,
   * and no scheme year passes for one), for paye-calc's
   * `definedBenefitInput`: each arrangement's pension and automatic lump
   * sum at the year's start and end, before any early or late factor, in
   * cash at `assumedCpi` (a decimal) on this member's reading of the past
   * years, whatever CPI they were built at. The period carries `taxYearEnd`
   * as its own, and its `cpi` is read from that series, so on published
   * past years it is the Order's figure. It is worked as if nothing had
   * been drawn, which is rough from `inputRoughFrom`, on the McCloud rules
   * chosen, though the scheme's own figure is on the legacy ones until the
   * first draw (https://github.com/casomoltd/nhs-pay/issues/28). Throws
   * RangeError for a year before 2016-17, and for a McCloud choice not yet
   * made (docs/how-it-works.md#a-years-pension-input). Throws
   * `BenefitNotModelled` for want of two years' qualifying service as `now`
   * does, but read on the day they stop building, or come back, where that
   * is still to come; and for a year that needs final pay across two or
   * more long gaps in the 2008 Section, though its pension is drawn.
   */
  pensionInputPeriod(
    taxYearEnd: TaxYearEnd, assumedCpi: number,
  ): PensionInputPeriod;

  /** Say which rules the remedy window counts on, once. Anything that
   *  happens before 1 April 2022 comes first, since it changes the
   *  window. A draw or a pension input needs the choice made. Throws
   *  RangeError for a member with no window, and a second time. */
  chooseMcCloud(basis: McCloudBasis): MemberBenefits;
  /** Leave all NHS work. `on` is the last day. Throws RangeError for a
   *  member who has left. */
  leave(on: IsoDate): MemberBenefits;
  /** Stop building a pension, and keep working. `on` is the last day.
   *  Throws RangeError for a member building none. */
  optOut(on: IsoDate): MemberBenefits;
  /** Start building again, in the 2015 Section. `on` is the first day, no
   *  earlier than 1 April 2015, when the section opened: a return to a
   *  legacy section goes in `Member.service`. Throws `BenefitNotModelled`
   *  after the 2015 Section is drawn, and for a return inside the remedy
   *  period after the legacy section it would go on is drawn. */
  rejoin(on: IsoDate): MemberBenefits;
  /** Take everything held in the named sections. Throws RangeError before
   *  55 or the member's minimum pension age, before 1 April 2022 for a
   *  member with a remedy window, for a section drawn or never held, for a
   *  second draw on one day, and for the 2015 Section while they still work
   *  for the NHS before 75; and `BenefitNotModelled` for a section without
   *  two years' qualifying service
   *  (docs/how-it-works.md#two-years-qualifying-service). */
  draw(on: IsoDate, taking: Taking): Drawn;
  /** Take a share of everything, legacy first, and work on for fewer hours
   *  from `on`, the day the pension starts. Twice at most. Throws RangeError
   *  for a share or a cut in hours outside the scheme's limits, before 55 or
   *  the member's minimum pension age, for a member not building a pension
   *  the day before, and for a salary sacrifice that the pay after the cut
   *  and the 2015 Section pot left can't cover, which some members meet only
   *  when that section is next read;
   *  and `BenefitNotModelled` for one with two 2015 Section pots, or short of
   *  two years' qualifying service
   *  (docs/how-it-works.md#partial-retirement). */
  retirePartially(on: IsoDate, taking: PartialTaking): Drawn;
}
