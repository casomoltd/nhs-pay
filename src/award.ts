/**
 * NHS headline pay awards by nation, year and staff family, for both
 * pay frameworks: Agenda for Change, and medical & dental.
 *
 * A negotiated award is published data, NOT derivable from the scale
 * points. Per-point rounding diverges from the headline, and a staged
 * award has no single scale ratio. For doctors the case is starker: a
 * medical & dental circular prints salary scales and no percentage at
 * all. Replaying an award onto the prior year's points reproduces the
 * published figures only to within £1, and the error changes direction
 * between publishers — so awards are recorded here as cited constants
 * and the scales stay transcribed, never derived.
 *
 * Each record is **self-describing**: it carries its nation, year and
 * family as fields rather than relying on where it was found, so an
 * award handed to a caller can say what it applies to. That is why the
 * table is a flat list — a keyed cube would duplicate every coordinate
 * in a field, and the two could disagree.
 *
 * Across both frameworks the figure is what a nation ACCEPTED, never
 * what its review body recommended: a recommendation can be modified,
 * staged or refused on the way in, and when it is, the acceptance is
 * right and the report is not. A nation that has accepted nothing has
 * no row — absence is the honest record of "not announced", which is
 * why Northern Ireland has no 2026-27 medical entry.
 *
 * What this does NOT record is whether our own scale tables carry an
 * award yet. That is already answered by the published scales: compare
 * the year a scale resolved to against the year of the award. A stored
 * flag would be a second source of truth, free to drift from the
 * circulars the moment one publishes.
 *
 * Sources are pinned per row in tests/fixtures/, and every row carries
 * its own {@link DocumentSource} so a consumer cites the instrument rather
 * than hand-typing it. Employer-body summaries are deliberately not
 * cited: accurate as they are, they restate an instrument rather than
 * being one.
 */

import type {Nation, PayYear} from '@casomoltd/paye-calc';
import {payYear} from '@casomoltd/paye-calc';
import type {IsoDate, IsoMonth} from './iso-date.js';
import {isoDate, isoMonth, monthOf} from './iso-date.js';
import {NATION_KEYS, YEAR_LABELS} from '@casomoltd/paye-calc';
import {AwardUnavailable} from './errors.js';
import {DocumentSource} from './document-source.js';
import {
  AFC_ENGLAND_2025,
  AFC_ENGLAND_2026,
  AFC_NI_2025,
  AFC_NI_2026,
  AFC_SCOTLAND,
  AFC_WALES_2025,
  AFC_WALES_2026,
  DDRB_54_ENGLAND,
  DDRB_54_SCOTLAND,
  PCS_DD_2026_01,
  DDRB_54_WALES,
} from './sources.js';
import {AFC_BANDS, AFC_BAND_IDS} from './afc-band.js';
import type {AfcBandId} from './afc-band.js';
import {MEDICAL_GRADES, MEDICAL_GRADE_IDS} from './medical-grades.js';
import type {MedicalGradeId} from './medical-grades.js';
import {DENTAL_GRADES, DENTAL_GRADE_IDS} from './dental-grades.js';
import type {DentalGradeId} from './dental-grades.js';
import {monthsBetween} from './dates.js';

/**
 * Every identifier that names a pay scale, across both frameworks —
 * 11 AfC bands, 22 medical grades, 13 dental. The three sets are
 * disjoint, so the union is safe to key a total Record by.
 */
export type PayScaleId =
  | AfcBandId
  | MedicalGradeId
  | DentalGradeId;

/**
 * The staff groups an award is announced for. These are the AWARD's
 * own groupings, coarser than a reader-facing role: one figure covers
 * consultants, SAS and salaried GPs alike.
 *
 * The VALUES are prefixed because the bare words collide with three
 * other identifier unions — `resident` and `salaried-dental` are grade
 * ids, and `medical` is a `RoleKind`. Without the prefix a grade id
 * would compile where a family is required and return a plausible but
 * wrong answer. The keys are unprefixed, so call sites read normally.
 */
export const AWARD_FAMILIES = {
  /** Every AfC band. One award covers all of them, which is a family
   *  of one group — not the absence of a family. */
  afc: 'award-afc',
  /** Consultants, SAS doctors & dentists, and salaried GPs. */
  medical: 'award-medical',
  /** Doctors & dentists in training. */
  resident: 'award-resident',
  /** Salaried dentists in community & public dental services. */
  salariedDental: 'award-salaried-dental',
} as const;

export type AwardFamily =
  (typeof AWARD_FAMILIES)[keyof typeof AWARD_FAMILIES];

/** One nation's settled award, for one family in one year. */
export interface PayAward {
  readonly kind: 'settled';
  readonly nation: Nation;
  readonly year: PayYear;
  readonly family: AwardFamily;
  /**
   * Headline consolidated uplift — `3.5` means 3.5%.
   *
   * The AWARD, which is not always the whole movement in the scales. A
   * round can carry a restructure alongside its percentage: England's
   * 2026-27 resident scale moved by more than this figure, because
   * PC(M&D) 1/2026 R2 applied the award and re-cut the nodal points in
   * the same circular. Rendering this as "the pay rise" understates
   * such a round; compare the published scales where that matters.
   */
  readonly pct: number;
  /**
   * The date the award takes effect, which pay is backdated to. Held
   * per row rather than derived from the tax year: an award need not
   * start on 6 April, and a new contract within a round can start
   * mid-year.
   */
  readonly effectiveFrom: IsoDate;
  /**
   * The month (`YYYY-MM`) the announcement expected the money to reach
   * salaries, where it said so. An expectation the source published,
   * not a guarantee and not a payroll date.
   *
   * MONTH precision, and typed as such: a consumer that needs a Date
   * from it must go through `firstOfMonth`, not splice a day on.
   */
  readonly expectedInPay?: IsoMonth;
  /**
   * The announcement's OWN words for when the money arrives, where it
   * said more than a month — 'begin appearing in salaries at the end
   * of September'.
   *
   * The same fact as {@link expectedInPay} at the precision the SOURCE
   * stated it, which is finer than a month and cannot be derived from
   * one. Kept here rather than in a consumer for the reason the whole
   * table exists: source text copied into page code is a second copy
   * nobody updates when the source moves.
   *
   * The two must not disagree — a month here and a different month in
   * the words is a page quoting September beneath an October date —
   * so the fixture asserts the words name `expectedInPay`'s month.
   *
   * Deliberately not on {@link DocumentSource}, whose `reference` is
   * identity rather than a phrase.
   */
  readonly expectedInPayWords?: string;
  /**
   * The date WE observed the award in salaries. Absent until somebody
   * checks.
   *
   * A DATE, where {@link expectedInPay} is a month, and the
   * difference is the point: one is an expectation a publisher stated
   * and the other is evidence we gathered, so the types refuse to
   * stand in for one another. Nothing sets this on a timer — an
   * expected month passing is not an observation, and a round whose
   * money never lands must stay visibly unresolved rather than
   * quietly resolve itself.
   */
  readonly confirmedInPay?: IsoDate;
  /**
   * The date we last looked for a published government document saying
   * the award had reached salaries, and found none.
   *
   * Not a confirmation, and it never moves the round's status: a search
   * that found nothing is not evidence of payment or of its absence. It
   * exists so a consumer can tell "we looked on this day and nothing
   * official says so" from "nobody has looked", which
   * {@link confirmedInPay} being absent cannot. Only a government
   * publication counts; a press report, a union update or a payslip is
   * a pointer to one. Absent on a row nobody has checked, and of no
   * interest once `confirmedInPay` is set.
   */
  readonly paymentCheckedOn?: IsoDate;
  readonly source: DocumentSource;
  /** The scales this award reaches. Derived from {@link AWARD_COVERAGE}
   *  at load, never authored, so the two cannot disagree. */
  readonly covers: readonly PayScaleId[];
}

/**
 * An agreed change to pay that CANNOT yet be stated as a percentage
 * against a published scale — a sibling of {@link PayAward}, not a
 * state of one. Everything in the award table is already accepted;
 * what differs here is that no headline figure applies.
 *
 * It carries NO `pct`, and that absence is the design: a consumer
 * cannot render a figure that does not exist, because there is nowhere
 * to read one from. Anything quantitative stays prose beside the cited
 * instrument until a circular makes it an award.
 */
export interface ForthcomingChange {
  readonly kind: 'forthcoming';
  readonly nation: Nation;
  readonly family: AwardFamily;
  /** When the change starts. Where it is staged, this is the earliest
   *  phase NOT yet reflected in the published scales — England's row
   *  moved to April 2027 once R2 put the April 2026 phase in the
   *  circular, because a forthcoming record describes what has not
   *  landed. */
  readonly effectiveFrom: IsoDate;
  readonly source: DocumentSource;
  readonly covers: readonly PayScaleId[];
}

/**
 * What the library knows about a scale's pay movement. A caller must
 * narrow on `kind` before rendering, which is the point: quoting a
 * percentage that only a settled award carries becomes a compile error
 * rather than a review catch.
 */
export type PayChange = PayAward | ForthcomingChange;

/** A row as authored — the record minus what is derived from it. */
type AwardRow = Omit<PayAward, 'covers'>;
type ForthcomingRow = Omit<ForthcomingChange, 'covers'>;

// ── Coverage: which family covers each scale ─────
//
// Total over PayScaleId, so a new grade fails the build until someone
// says which award covers it — the compiler asks the question rather
// than a reviewer noticing. It states coverage at the granularity the
// ANNOUNCEMENTS state it: it claims a grade belongs to a staff group,
// never that a nation awarded that grade a percentage. Whether the
// group has an award in a given nation and year is the table below's
// answer, and is frequently "no".
//
// The eleven identical AfC rows are the point, not noise: the NHSPRB
// settles ONE award covering every band, and saying so here makes it a
// checkable claim rather than something implied by a lookup that takes
// no band.

const AWARD_COVERAGE: Record<PayScaleId, AwardFamily> = {
  [AFC_BANDS.B2]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B3]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B4]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B5]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B6]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B7]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B8a]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B8b]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B8c]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B8d]: AWARD_FAMILIES.afc,
  [AFC_BANDS.B9]: AWARD_FAMILIES.afc,

  // Consultants, SAS and salaried GPs — DDRB recommendation 1's
  // "consultants, SAS doctors and dentists, salaried GPs".
  [MEDICAL_GRADES.consultant]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.specialtyDoctor]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.specialist]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.salariedGp]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.gpEducator]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.staffGrade]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.associateSpecialist]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.specialtyDoctor2008]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.associateSpecialist2008]: AWARD_FAMILIES.medical,
  [MEDICAL_GRADES.hospitalPractitioner]: AWARD_FAMILIES.medical,
  // The least certain entry: a locally-employed doctor holds a
  // non-training post, so it sits with the other non-training grades —
  // but no announcement names the group explicitly. Revisit if a round
  // ever treats LEDs separately.
  [MEDICAL_GRADES.locallyEmployedDoctor]: AWARD_FAMILIES.medical,

  // Doctors in training — DDRB recommendation 1's "resident doctors".
  [MEDICAL_GRADES.resident]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.fho1]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.fho2]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.sho]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.spr]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.str]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.specialtyRegistrarCore]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.specialtyRegistrarFixed]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.gpRegistrarSho]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.gpRegistrarSpr]: AWARD_FAMILIES.resident,
  [MEDICAL_GRADES.gpRegistrarStr]: AWARD_FAMILIES.resident,

  // Dentists in TRAINING take the resident award, not the salaried
  // dental one — the split a reader-facing "dental" grouping loses.
  [DENTAL_GRADES.dentalCoreTraining]: AWARD_FAMILIES.resident,
  [DENTAL_GRADES.dentalSpecialtyTraining]: AWARD_FAMILIES.resident,
  // A dental educator is an SAS dentist, so it takes the medical award.
  [DENTAL_GRADES.dentalEducator]: AWARD_FAMILIES.medical,

  // Salaried dentists in community & public dental services — DDRB
  // recommendation 2, a separate and higher figure.
  [DENTAL_GRADES.salariedDental]: AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.salariedDentist]: AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.seniorSalariedDentist]: AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.assistantClinicalDirectorDentist]:
    AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.clinicalDirectorDentist]: AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.communityDentalOfficer]: AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.seniorCommunityDentalOfficer]:
    AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.assistantCommunityDentalClinicalDirector]:
    AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.specialistCommunityDentist]:
    AWARD_FAMILIES.salariedDental,
  [DENTAL_GRADES.communityDentalClinicalDirector]:
    AWARD_FAMILIES.salariedDental,
};

// ── The awards ───────────────────────────────────

/**
 * An exact substring of the Scottish Government's announcement
 * ({@link DDRB_54_SCOTLAND}), whose sentence reads in full:
 *
 * > The pay increases, which impact on over 10,000 NHS employees,
 * > will be backdated to 1 April 2026 and are expected to begin
 * > appearing in salaries at the end of September.
 *
 * The clause below is the part a page quotes, because the backdate is
 * already a field and repeating it inside the quotation would say it
 * twice. Held once because the same announcement covers two families,
 * and two transcriptions of one sentence are two things to keep in
 * step.
 */
const SCOTLAND_2026_IN_PAY_WORDS =
  'begin appearing in salaries at the end of September';

/**
 * The day the Scottish 2026-27 senior award was last checked for
 * payment. One search covered both families the announcement reaches:
 * gov.scot, the Scottish Parliament's Official Report and written
 * answers, and NHS Scotland's circulars. None says the award has been
 * paid, and none says it has not.
 */
const SCOTLAND_2026_PAYMENT_CHECKED_ON = isoDate('2026-12-09');

const AWARD_ROWS: readonly AwardRow[] = [
  {
    kind: 'settled',
    nation: NATION_KEYS.england, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.medical, pct: 3.5,
    effectiveFrom: isoDate('2026-04-01'), expectedInPay: isoMonth('2026-06'),
    source: DDRB_54_ENGLAND,
  },
  {
    // `pct` is the DDRB award and nothing more, which for this one
    // family is LESS than the scale actually moved: PC(M&D) 1/2026 R2
    // applied the 3.5% and then restructured the nodal points under
    // the BMA agreement, so a 2026-27 England resident point can be
    // several percent above its 2025-26 counterpart. The award and the
    // scale delta are different quantities here, and a consumer
    // presenting this figure as the whole rise would understate it.
    kind: 'settled',
    nation: NATION_KEYS.england, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.resident, pct: 3.5,
    effectiveFrom: isoDate('2026-04-01'), expectedInPay: isoMonth('2026-06'),
    source: DDRB_54_ENGLAND,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.england, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.salariedDental, pct: 3.75,
    effectiveFrom: isoDate('2026-04-01'), expectedInPay: isoMonth('2026-06'),
    source: DDRB_54_ENGLAND,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.wales, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.medical, pct: 3.5,
    effectiveFrom: isoDate('2026-04-01'), source: DDRB_54_WALES,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.wales, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.resident, pct: 3.5,
    effectiveFrom: isoDate('2026-04-01'), source: DDRB_54_WALES,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.wales, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.salariedDental, pct: 3.75,
    effectiveFrom: isoDate('2026-04-01'), source: DDRB_54_WALES,
  },
  // Scotland settles its training grades SEPARATELY from its senior
  // medics, in their own circular and at their own figure — 3.75%,
  // where consultants and SAS took 3.5%. So the two cannot be inferred
  // from one another, and a page quoting the headline over a training
  // scale would understate it.
  //
  // The circular is both the instrument and the scale document here.
  // PCS(DD)2026/01 announces the percentage in its own summary and
  // prints the points, which is one document playing two of the three
  // roles `DocumentSource` exists to keep apart, not a reason to merge
  // them.
  {
    kind: 'settled',
    nation: NATION_KEYS.scotland, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.resident, pct: 3.75,
    effectiveFrom: isoDate('2026-04-01'),
    // No `expectedInPay`: the circular is dated the day it takes
    // effect and names no future month for salaries, unlike the
    // August announcement covering the senior grades.
    source: PCS_DD_2026_01,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.scotland, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.medical, pct: 3.5,
    effectiveFrom: isoDate('2026-04-01'), expectedInPay: isoMonth('2026-09'),
    // The announcement's own words, quoted because they are finer
    // than the month field can hold. Full sentence at the constant.
    expectedInPayWords: SCOTLAND_2026_IN_PAY_WORDS,
    paymentCheckedOn: SCOTLAND_2026_PAYMENT_CHECKED_ON,
    source: DDRB_54_SCOTLAND,
  },
  {
    kind: 'settled',
    nation: NATION_KEYS.scotland, year: payYear(YEAR_LABELS.Y2026_27),
    family: AWARD_FAMILIES.salariedDental, pct: 3.75,
    effectiveFrom: isoDate('2026-04-01'), expectedInPay: isoMonth('2026-09'),
    // One announcement covers both families, so both quote it.
    expectedInPayWords: SCOTLAND_2026_IN_PAY_WORDS,
    paymentCheckedOn: SCOTLAND_2026_PAYMENT_CHECKED_ON,
    source: DDRB_54_SCOTLAND,
  },
  // Northern Ireland has accepted no 2026-27 medical & dental award.
  // Its absence from this list IS the record of that.

  // ── Agenda for Change ──
  {
    kind: 'settled', nation: NATION_KEYS.england,
    year: payYear(YEAR_LABELS.Y2025_26), family: AWARD_FAMILIES.afc,
    pct: 3.6, effectiveFrom: isoDate('2025-04-01'), source: AFC_ENGLAND_2025,
  },
  {
    kind: 'settled', nation: NATION_KEYS.england,
    year: payYear(YEAR_LABELS.Y2026_27), family: AWARD_FAMILIES.afc,
    pct: 3.3, effectiveFrom: isoDate('2026-04-01'), source: AFC_ENGLAND_2026,
  },
  {
    kind: 'settled', nation: NATION_KEYS.wales,
    year: payYear(YEAR_LABELS.Y2025_26), family: AWARD_FAMILIES.afc,
    pct: 3.6, effectiveFrom: isoDate('2025-04-01'), source: AFC_WALES_2025,
  },
  {
    kind: 'settled', nation: NATION_KEYS.wales,
    year: payYear(YEAR_LABELS.Y2026_27), family: AWARD_FAMILIES.afc,
    pct: 3.3, effectiveFrom: isoDate('2026-04-01'), source: AFC_WALES_2026,
  },
  {
    // 4.4, not the 4.25 the two-year deal originally set: its inflation
    // guarantee (each year at least a point above that calendar year's
    // average CPI) triggered when 2025 CPI confirmed at 3.4%, and
    // PCS(AFC)2026/1 adjusted the rate backdated to 1 April 2025 with
    // arrears. 4.4% is the headline in force, not an average.
    kind: 'settled', nation: NATION_KEYS.scotland,
    year: payYear(YEAR_LABELS.Y2025_26), family: AWARD_FAMILIES.afc,
    pct: 4.4, effectiveFrom: isoDate('2025-04-01'), source: AFC_SCOTLAND,
  },
  {
    kind: 'settled', nation: NATION_KEYS.scotland,
    year: payYear(YEAR_LABELS.Y2026_27), family: AWARD_FAMILIES.afc,
    pct: 3.75, effectiveFrom: isoDate('2026-04-01'), source: AFC_SCOTLAND,
  },
  {
    kind: 'settled', nation: NATION_KEYS.northernIreland,
    year: payYear(YEAR_LABELS.Y2025_26), family: AWARD_FAMILIES.afc,
    pct: 3.6, effectiveFrom: isoDate('2025-04-01'), source: AFC_NI_2025,
  },
  {
    // Weaker instrument than every other row — see AFC_NI_2026.
    kind: 'settled', nation: NATION_KEYS.northernIreland,
    year: payYear(YEAR_LABELS.Y2026_27), family: AWARD_FAMILIES.afc,
    pct: 3.3, effectiveFrom: isoDate('2026-04-01'), source: AFC_NI_2026,
  },
];

/**
 * Changes agreed but not yet expressible as an award. One instance:
 * England's April 2027 phase of the offer accepted July 2026, which
 * moves pay by a RANGE across nodal points — a vector, not a headline,
 * which is why no `pct` is recorded.
 *
 * It cites the instrument that agreed it, not commentary about it: the
 * government's own offer document.
 */
const FORTHCOMING_ROWS: readonly ForthcomingRow[] = [
  {
    // The offer's April 2026 phase is in the scales already, via
    // PC(M&D) 1/2026 R2 (`england-md-1-2026-r2.ts`); April 2027 is the
    // phase still to come, and a forthcoming row dates itself to what
    // has NOT landed.
    kind: 'forthcoming',
    nation: NATION_KEYS.england,
    family: AWARD_FAMILIES.resident,
    effectiveFrom: isoDate('2027-04-01'),
    source: new DocumentSource({
      issuer: 'the UK government',
      reference: 'offer to resident doctors June 2026',
      url: 'https://www.gov.uk/government/publications'
        + '/government-offer-to-resident-doctors-june-2026'
        + '/offer-to-bma-uk-resident-doctors-committee-june-2026'
        + '-accessible-version',
      issued: isoDate('2026-06-17'),
    }),
  },
];

/** The scales a family reaches — the inverse of {@link AWARD_COVERAGE},
 *  computed once so the two directions cannot disagree. */
const ALL_SCALE_IDS: readonly PayScaleId[] = [
  ...AFC_BAND_IDS,
  ...MEDICAL_GRADE_IDS,
  ...DENTAL_GRADE_IDS,
];

/**
 * Iterated from the canonical id arrays, NOT `Object.keys` — a Record
 * lists integer-like keys first and in numeric order, which would put
 * band 9 ahead of 8a and hand a consumer an order the authored table
 * does not have.
 */
function scalesCoveredBy(family: AwardFamily): readonly PayScaleId[] {
  return ALL_SCALE_IDS.filter(
    (scale) => AWARD_COVERAGE[scale] === family,
  );
}

const AWARDS: readonly PayAward[] = AWARD_ROWS.map((row) => ({
  ...row,
  covers: scalesCoveredBy(row.family),
}));

const FORTHCOMING: readonly ForthcomingChange[] =
  FORTHCOMING_ROWS.map((row) => ({
    ...row,
    covers: scalesCoveredBy(row.family),
  }));

/** One producer for "this nation's awards in this family, newest
 *  first" — both public lookups read it. */
function awardsInFamily(
  nation: Nation,
  family: AwardFamily,
): readonly PayAward[] {
  return AWARDS
    .filter((a) => a.nation === nation && a.family === family)
    .sort((a, b) => b.year.localeCompare(a.year));
}

/**
 * Every award recorded for a pay scale in a nation, newest year first
 * — the "which awards affect this role?" direction, and the same
 * question whichever framework the scale belongs to. Empty where none
 * has been announced; absence is a normal state, not an error, because
 * a partly-settled round is the usual mid-year position.
 *
 * A list rather than a single award, because the question is about a
 * history, not just this year's figure.
 */
export function awardsFor(
  nation: Nation,
  scale: PayScaleId,
): readonly PayAward[] {
  return awardsInFamily(nation, AWARD_COVERAGE[scale]);
}

/**
 * Everything the library knows about a scale's pay movement in a
 * nation. Settled awards first, newest year first, then any
 * forthcoming changes — NOT one merged chronology, because the two
 * arms are not comparable: a settled award is dated by the year it
 * belongs to, a forthcoming change only by when it starts.
 *
 * Callers narrow on `kind`; those that only ever quote a percentage
 * should use {@link awardsFor} and never see the other arm.
 */
export function changesFor(
  nation: Nation,
  scale: PayScaleId,
): readonly PayChange[] {
  const family = AWARD_COVERAGE[scale];
  const forthcoming = FORTHCOMING.filter(
    (c) => c.nation === nation && c.family === family,
  );
  return [...awardsFor(nation, scale), ...forthcoming];
}

/**
 * The AfC award for a nation and year. Throws {@link AwardUnavailable}
 * rather than returning undefined — unlike the medical & dental
 * families, every nation settles an AfC award every year, so a missing
 * one is a real error and not the normal mid-year state.
 *
 * A convenience over the same table {@link awardsFor} reads: the AfC
 * headline needs no band, because one award covers every band, and
 * that fact is stated in AWARD_COVERAGE rather than implied by this
 * signature taking no band.
 */
export function afcAward(year: PayYear, nation: Nation): PayAward {
  const award = awardsInFamily(nation, AWARD_FAMILIES.afc).find(
    (a) => a.year === year,
  );
  if (award === undefined) {
    throw new AwardUnavailable(year, nation);
  }
  return award;
}

/**
 * Which family's award covers a pay scale.
 *
 * The one direction a consumer cannot derive for itself. `awardsFor`
 * answers it implicitly, but only where an award EXISTS — Northern
 * Ireland has settled no 2026-27 medical round, so asking through its
 * awards returns nothing and tells the caller neither the family nor
 * that the nation is the reason. Coverage is a property of the scale,
 * not of any nation's round, so it answers without one.
 *
 * Total over {@link PayScaleId}, so there is no miss to handle.
 */
export function awardFamilyFor(scale: PayScaleId): AwardFamily {
  return AWARD_COVERAGE[scale];
}

/**
 * The award a nation settled for one FAMILY in one year, or undefined
 * where it settled none.
 *
 * Asked by family rather than by scale, unlike {@link awardsFor},
 * because a round is announced per family and the round-level question
 * therefore has no grade in it. Making the caller nominate a
 * representative grade to ask through is how a question about
 * consultants gets answered for dentists.
 *
 * Absence is a normal state, not an error — a partly-settled round is
 * the usual mid-year position, and Northern Ireland has had no 2026-27
 * medical award at all.
 */
export function familyAward(
  nation: Nation,
  family: AwardFamily,
  year: PayYear,
): PayAward | undefined {
  return awardsInFamily(nation, family).find((a) => a.year === year);
}

/**
 * A change agreed for a family in a nation that cannot yet be stated
 * as a percentage.
 *
 * NOT year-scoped, unlike {@link familyAward}: a forthcoming row dates
 * itself by when the change starts, which is the only date it has.
 */
export function familyForthcomingChange(
  nation: Nation,
  family: AwardFamily,
): ForthcomingChange | undefined {
  return FORTHCOMING.find(
    (c) => c.nation === nation && c.family === family,
  );
}

/**
 * Whether ANY nation settled this family's round for this year.
 *
 * The discriminator between the two things an absent award can mean.
 * One nation missing a round every other nation settled is a real
 * state and worth reporting; a year the table simply does not reach —
 * no nation has a 2025-26 medical row — makes every nation look late
 * at once, which is a fact about our records rather than about pay.
 */
export function anyNationSettled(
  family: AwardFamily,
  year: PayYear,
): boolean {
  return AWARDS.some((a) => a.family === family && a.year === year);
}

/**
 * Whole months of back pay the first payslip on a late award carries: an
 * award effective in April and expected in pay in September carries five
 * (April to August). Undefined where the announcement named no month to
 * land in, because the count has no end without one. Throws where the
 * landing month is before the award took effect, which no count fits.
 *
 * Counted in months, not days: it says roughly how large one payslip will
 * be, and a day count would claim a precision neither date has.
 */
export function backdatedMonths(award: PayAward): number | undefined {
  if (!award.expectedInPay) {
    return undefined;
  }
  return monthsBetween(monthOf(award.effectiveFrom), award.expectedInPay);
}
