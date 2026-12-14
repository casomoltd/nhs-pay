/**
 * Two years' qualifying service: which section has it, and who is refused
 * for want of it. Someone without it has no pension to draw, unless one was
 * transferred in, which a record doesn't say. So they are refused as not
 * modelled, and never priced at nothing.
 *
 * - **1995 Section:** "leaves with at least 2 years' qualifying service"
 *   (SI 1995/300 reg L1(1)(a), SA-134), unless they retire "on or after
 *   attaining age 60" (reg E1(1)).
 * - **2008 Section:** "entitled to count at least 2 years of qualifying
 *   service" (SI 2008/653 reg 2.D.1(2)(a), SA-135), unless they have
 *   "reached the age of 65" (reg 2.D.1(2)(d)).
 * - **2015 Section:** "at least 2 years' qualifying service" (SI 2015/94
 *   reg 72(a), SA-136), unless they stop building "after reaching normal
 *   pension age" (reg 73(1)(b)).
 *
 * Two assumptions, since a record says neither. Nobody took a refund of
 * their contributions, which "removes all pension rights the member
 * accumulated in the NHS Pension Scheme during that period", and nobody had
 * a longer break approved (NHSBSA, "Refunds: a guide for employers" V1,
 * SA-167). Years are counted as membership is, with part-time service at its
 * full length (reg R5(10); reg 2.A.5(6)).
 */
import {dayBefore, npaDate} from '../dates.js';
import {BenefitNotModelled, NOT_MODELLED} from '../errors.js';
import {isoDate, isoToDate} from '../iso-date.js';
import {LEGACY_PENSION_AGES} from '../pension/ages.js';
import {potClosesBetween} from '../pension/served.js';
import {membershipYears} from '../sections/final-salary.js';
import {runEndsBetween} from '../sections/runs.js';
import {groupsSplitBy, upTo} from '../span.js';
import type {ClosedSpan, Span} from '../span.js';
import {ON_THE_LIMIT} from '../values.js';
import type {Built} from './built.js';
import type {Standing} from './events.js';
import {windowIs2015} from './remedy.js';
import {finalPayFollows} from './service.js';
import type {LegacyAccount} from './service.js';
import {SECTIONS} from './types.js';
import type {MemberBenefits, RemedyBasis, SectionId} from './types.js';

/** What a count is read on. */
interface Terms {
  readonly basis: RemedyBasis;
  /** The day of the draw, or the one it is asked as at: service after it
   *  doesn't count. */
  readonly day: Date;
}

/** Each section's qualifying years at the end of each of its runs, in date
 *  order. A run ends at a break too long to join. */
type Counts = ReadonlyMap<SectionId, readonly number[]>;

const YEARS_NEEDED = 2;

const TRANSFER_OR_BREAK =
  'It earns a pension with a transfer in or an approved break';
/** What an error says pays a section's service short of them. */
const WHAT_ELSE_EARNS: Record<SectionId, string> = {
  [SECTIONS.s1995]:
    `${TRANSFER_OR_BREAK}, or where its last spell ended at 60 or over`,
  [SECTIONS.s2008]: `${TRANSFER_OR_BREAK}, or drawn from 65`,
  [SECTIONS.s2015]: `${TRANSFER_OR_BREAK}, or where its last spell ended at `
    + 'pension age or over',
};

/** SI 2008/653 reg 2.A.5(1)(i) to (k) (SA-135): 1995 Section service counts
 *  towards the 2008 Section for someone who joined it "during the period
 *  beginning with 1st October 2008 and ending with 31st March 2015". */
const COUNTS_INTO_2008 = {
  from: isoDate('2008-10-01'), to: isoDate('2015-03-31'),
} as const;

/** Refuse a member without two years in one of `sections`, on the day
 *  given, who isn't of an age not to need them. */
export function refuseUnderTwoYears(
  asked: keyof MemberBenefits, b: Built,
  {sections, ...terms}: Terms & {readonly sections: readonly SectionId[]},
): void {
  const counts = countsOn(b, terms);
  const short = sections.find((section) => {
    const years = counts.get(section);
    return years !== undefined
      && !(earlierRunsEarn(section, years, b, terms.day)
        && (enough(years.at(-1) ?? 0) || exemptByAge(section, b, terms)));
  });
  if (short !== undefined) refuse(asked, short);
}

/**
 * Refuse a figure for what a member holds in `sections` on a day, where it
 * would count a pension they may not get. The rule is a draw's, but for a
 * run they are still building: that may yet reach two years, so it is priced
 * as it stands. One that a break too long to join has closed can't, so the
 * 2008 Section alone prices it, and from 65 (`earlierRunsEarn`).
 */
export function refuseHeldUnderTwoYears(
  asked: keyof MemberBenefits, b: Built,
  {sections, ...terms}: Terms & {readonly sections: readonly SectionId[]},
): void {
  const counts = countsOn(b, terms);
  const stillBuilding = sections.filter(
    (section) => isStillBuilding(section, b, terms, counts));
  const short = stillBuilding.find((section) =>
    !earlierRunsEarn(section, counts.get(section) ?? [], b, terms.day));
  if (short !== undefined) refuse(asked, short);
  refuseUnderTwoYears(asked, b, {
    ...terms,
    sections: sections.filter((section) => !stillBuilding.includes(section)),
  });
}

/**
 * Refuse a partial retirement by a member without two years the day before
 * it, at any age: "at least two years' qualifying service" (SI 1995/300 reg
 * E5A(1)(a)(ii), SA-134), "qualified for retirement benefits" (SI 2015/94
 * reg 84(1)(c), SA-136). The 2015 Section's count is the linked section's
 * too, and an unlinked one takes no part.
 *
 * It is refused too for an earlier spell of the linked section that never
 * qualified, which the share would be taken of: our reading, the rule a full
 * draw has (`earlierRunsEarn`).
 */
export function refusePartialUnderTwoYears(
  b: Built, basis: RemedyBasis, on: Date, drawnOn: Standing['drawnOn'],
): void {
  const counts = countsOn(b, {basis, day: dayBefore(on)});
  const linked = b.legacy
    .filter((account) => isLinked(account, basis)
      && !drawnOn.has(account.section))
    .map(({section}) => section);
  const short = [SECTIONS.s2015, ...linked].find((section) => {
    const years = counts.get(section) ?? [];
    return !(earlierRunsEarn(section, years, b, on)
      && enough(years.at(-1) ?? 0));
  });
  if (short !== undefined) refuse('retirePartially', short);
}

function refuse(asked: keyof MemberBenefits, section: SectionId): never {
  throw new BenefitNotModelled(
    NOT_MODELLED.underTwoYearsService,
    `${asked}: ${section}, with service short of ${YEARS_NEEDED} years' `
      + `qualifying service. ${WHAT_ELSE_EARNS[section]}`,
  );
}

/**
 * Whether every run of a section but the last earned a pension of its own.
 * One rule for a full draw and a partial one.
 *
 * A run before a break too long to join, that hadn't qualified by then, has
 * none even where the service after it does: "their only options for the
 * period before the break are either a refund of contributions or to
 * consider a transfer of pension rights" (NHSBSA, SA-167). In the 2015
 * Section its account "remains closed" (SI 2015/94 Sch 9 para 15C(2)(a),
 * SA-136).
 *
 * The 2008 Section alone pays "any period of pensionable service" from 65
 * (SI 2008/653 reg 2.D.1(1) and (2)(d), SA-135). A partial retirement there
 * is tested at any age as if "the member had ... reached the age of 65" (reg
 * 2.D.5(1)(b)), which would let someone younger take a share of such a run.
 * Refusing it under 65 is our reading, to match a full draw.
 */
function earlierRunsEarn(
  section: SectionId, years: readonly number[], b: Built, day: Date,
): boolean {
  return years.slice(0, -1).every(enough)
    || (section === SECTIONS.s2008 && isAt65(b, day));
}

/** Whether a member is of an age not to need two years for a section's last
 *  run, drawn in full. */
function exemptByAge(section: SectionId, b: Built, terms: Terms): boolean {
  return section === SECTIONS.s2008
    ? isAt65(b, terms.day)
    : leftAtPensionAge(section, b, terms);
}

/** Whether a member has reached the 2008 Section's pension age. */
function isAt65({born}: Built, day: Date): boolean {
  return day >= npaDate(born, LEGACY_PENSION_AGES.section2008);
}

/** Whether a member left the 1995 Section at 60 or over, or the 2015 at
 *  their normal pension age. The link ends 1995 service when the 2015
 *  Section's does (SI 2015/95 reg 7(1), SA-137). */
function leftAtPensionAge(
  section: SectionId, b: Built, {basis, day}: Terms,
): boolean {
  const last = servedTo(serviceCounted(section, b, basis), day).at(-1);
  const pensionAge = section === SECTIONS.s2015
    ? b.npaOn
    : npaDate(b.born, LEGACY_PENSION_AGES.section1995);
  return last !== undefined && isoToDate(last.to) >= pensionAge;
}

/** Whether a section's last run by `terms.day`, the one `counts` ends with,
 *  has more service to come: they are in it that day, or their next return
 *  comes soon enough to join it. One that comes later starts a run of its
 *  own and adds nothing to this one. */
function isStillBuilding(
  section: SectionId, b: Built, terms: Terms, counts: Counts,
): boolean {
  const next = serviceCounted(section, b, terms.basis)
    .find(({to}) => to === null || isoToDate(to) > terms.day);
  if (next === undefined) return false;
  const opens = isoToDate(next.from);
  if (opens <= terms.day) return true;
  const runs = counts.get(section)?.length ?? 0;
  const runsThen = countsOn(b, {...terms, day: opens}).get(section)?.length;
  return runs === 0 || runs === runsThen;
}

/** The service a section's last run rests on, in date order: its own, and
 *  for a legacy section the 2015 Section service as far as the link goes. */
function serviceCounted(
  section: SectionId, b: Built, basis: RemedyBasis,
): readonly Span[] {
  const account = b.legacy.find((legacy) => legacy.section === section);
  return account === undefined
    ? serviceIn2015(b, basis)
    : finalPayFollows(account);
}

/**
 * Every section's count.
 *
 * **A linked legacy section shares the 2015 Section's:** "the period of the
 * member's qualifying service under regulation 22 of the new scheme applies
 * in place of the period calculated pursuant to" the legacy rules (SI
 * 2015/95 reg 7(5), SA-137), for a member whose service the final salary
 * link applies to (reg 2).
 *
 * **The 2015 Section counts** its own service, and on top "relevant
 * qualifying service in a connected scheme" (SI 2015/94 reg 22(1)(e) and
 * (7), SA-136): the linked section's, or an unlinked one's that had itself
 * qualified. Read alone, reg 22(1)(e) would add an unlinked one's that
 * hadn't. NHSBSA's guide says not: "Once a disqualifying break has occurred,
 * the membership period(s) before the break cannot link to any future
 * membership periods" (SA-167).
 */
function countsOn(b: Built, {basis, day}: Terms): Counts {
  const counts = new Map<SectionId, readonly number[]>();
  let carried = 0;
  for (const account of b.legacy) {
    const {section} = account;
    const from1995 = counts.get(SECTIONS.s1995)?.at(-1) ?? 0;
    carried = section === SECTIONS.s2008
      ? carriedInto2008(from1995, account) : 0;
    counts.set(section, countsOf(
      legacyRuns(servedTo(serviceInLegacy(account, basis), day)), carried));
  }
  // A break ends a run here where it "exceeds 5 years" (SI 2015/94 reg 23,
  // SA-136), as it closes a pot.
  const runs = groupsSplitBy(
    servedTo(serviceIn2015(b, basis), day), potClosesBetween);
  if (runs.length === 0) return counts;

  // 1995 years the 2008 count carries are in it already.
  const apart = b.legacy.filter(({section}) =>
    carried === 0 || section !== SECTIONS.s1995);
  const connected = apart.reduce((sum, account) => {
    const years = counts.get(account.section)?.at(-1) ?? 0;
    return isLinked(account, basis) || enough(years) ? sum + years : sum;
  }, 0);
  const own = countsOf(runs, connected);
  counts.set(SECTIONS.s2015, own);
  for (const {section} of b.legacy.filter((a) => isLinked(a, basis))) {
    // The link reaches the first run alone: a longer gap ends it.
    counts.set(section, [...counts.get(section)?.slice(0, -1) ?? [], own[0]]);
  }
  return counts;
}

/**
 * The qualifying years at the end of each run, the first starting from
 * `connected`. Service before the break that ended a run counts after it
 * only if it had qualified: SI 1995/300 reg C3(4) (SA-134), where the later
 * run then earns a pension "whether or not he has 2 years' qualifying
 * service in respect of that period" (reg L4(6)); SI 2008/653 reg 2.A.6(8)
 * (SA-135); SI 2015/94 reg 23 (SA-136).
 */
function countsOf(
  runs: readonly (readonly ClosedSpan[])[], connected: number,
): number[] {
  let carried = connected;
  return runs.map((run) => {
    const years = carried + membershipYears(run);
    carried = enough(years) ? years : 0;
    return years;
  });
}

/**
 * What 1995 Section service counts for in the 2008: all of it where it had
 * qualified, since only then had they become "a deferred member of that
 * Section" with a pension to come, and where they joined inside
 * `COUNTS_INTO_2008`. That they were away "five years or more" by then is
 * what lets a record hold both (`service.ts`).
 */
function carriedInto2008(
  years: number, {spans: [first]}: LegacyAccount,
): number {
  const joined = isoToDate(first.from);
  const inTime = joined >= isoToDate(COUNTS_INTO_2008.from)
    && joined <= isoToDate(COUNTS_INTO_2008.to);
  return inTime && enough(years) ? years : 0;
}

/**
 * A legacy section's service, split at each break too long to join.
 *
 * Less than 12 months joins, even for someone short of two years. SI
 * 1995/300 reg L4(4) (SA-134) says so outright: one who "leaves pensionable
 * employment without becoming entitled to a preserved pension and then
 * returns to pensionable employment within 12 months" has service that "will
 * be treated as continuous". SI 2008/653 regs 2.A.4(4) to (6) and 2.A.6(4)
 * and (5) (SA-135) join it for "a deferred member", which in the Pensions
 * Act 1995 s.124 (SA-176) is anyone "who has accrued rights under the
 * scheme", of any length of service.
 *
 * Exactly 12 months doesn't join, our reading where the sources differ:
 * "within 12 months" (L4(4)), "a period not exceeding 12 months" (2.A.6(4)),
 * and NHSBSA's "a disqualifying break is a break of 12 months or more"
 * (SA-167), which is followed.
 */
function legacyRuns(service: readonly ClosedSpan[]): ClosedSpan[][] {
  return groupsSplitBy(service, runEndsBetween);
}

/** Whether a legacy section's service is linked to the 2015 Section's: a
 *  remedy window on the 2015 rules is such service itself. */
function isLinked(
  {window, linkedTo}: LegacyAccount, basis: RemedyBasis,
): boolean {
  return linkedTo.length > 0 || (windowIs2015(basis) && window.length > 0);
}

/** The service a legacy section counts as its own. */
function serviceInLegacy(
  {spans, window}: LegacyAccount, basis: RemedyBasis,
): readonly Span[] {
  return windowIs2015(basis) ? spans : [...spans, ...window];
}

/** The service the 2015 Section counts as its own, in date order. */
function serviceIn2015(
  {legacy, pots2015}: Built, basis: RemedyBasis,
): readonly Span[] {
  const window = windowIs2015(basis)
    ? legacy.flatMap((account) => account.window)
    : [];
  return [...window, ...pots2015.flat()];
}

/** The part of some service on or before `day`. */
function servedTo(service: readonly Span[], day: Date): ClosedSpan[] {
  return service.flatMap((span) => upTo(span, day) ?? []);
}

/** Whether some years are two, or a rounding error under them. */
function enough(years: number): boolean {
  return years >= YEARS_NEEDED * (1 - ON_THE_LIMIT);
}
