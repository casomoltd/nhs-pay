/**
 * The McCloud remedy: the dates it turns on, which service it covers, and
 * the elections a member may be valued on. Which accounts a member holds is
 * `service.ts`'s; this says what the remedy makes of their service.
 *
 * PSPJOA 2022 is the Public Service Pensions and Judicial Offices Act 2022
 * (SA-130).
 */
import {isoDate, isoToDate} from '../iso-date.js';
import type {IsoDate} from '../iso-date.js';
import {
  FIVE_YEARS, gapsIn, lastsAtLeast, lastsLongerThan, since, stretchesOf, upTo,
} from '../span.js';
import type {ClosedSpan} from '../span.js';
import {ACCRUALS, REMEDY_BASES, SECTIONS} from './types.js';
import type {
  Accrual, McCloudBasis, MemberBenefits, Membership, RemedyBasis,
} from './types.js';

/** The remedy period, 1 April 2015 to 31 March 2022, as PSPJOA 2022
 *  s.1 defines it. The days either side are derived from it. */
const REMEDY_FROM = isoDate('2015-04-01');
const REMEDY_TO = isoDate('2022-03-31');
/** PSPJOA 2022 s.1: in pensionable service "on 31 March 2012 or any
 *  earlier day". */
const ELIGIBLE_BY = isoDate('2012-03-31');
/** Rollback put remedy service back in the legacy section on this
 *  date (SI 2023/985), so a statement before it counts the remedy
 *  years in the 2015 Section. */
const ROLLBACK = isoDate('2023-10-01');

/** How each basis values the remedy window. No basis means no window.
 *  Total over `RemedyBasis`, so a new basis fails the build until it says
 *  which. */
const WINDOW_ACCRUAL: Record<RemedyBasis, Accrual> = {
  [REMEDY_BASES.none]: ACCRUALS.finalSalary,
  [REMEDY_BASES.legacy]: ACCRUALS.finalSalary,
  [REMEDY_BASES.section2015]: ACCRUALS.careerAverage,
};

/**
 * The dates the McCloud remedy turns on, for a caller that has to read
 * a member's answers against them before it can declare their service.
 */
export const REMEDY = {
  eligibleBy: ELIGIBLE_BY,
  from: REMEDY_FROM,
  to: REMEDY_TO,
  rollback: ROLLBACK,
} as const;

/**
 * The service the remedy covers: each continuous stretch of service in the
 * remedy period that qualifies, for a member with legacy service by the
 * eligibility date. Empty for anyone else. `service` is in date order.
 *
 * The Act's gap is a period "at no time during which is the person in
 * service in an employment or office" pensionable in any public service
 * scheme (PSPJOA 2022 s.1(7)). NHS service alone is declared here, so our
 * assumption is that a member who filled a gap in another scheme has one.
 */
export function remediableService(
  service: readonly Membership[],
): ClosedSpan[] {
  const legacyBy = service.filter(({section, span}) =>
    section !== SECTIONS.s2015
    && isoToDate(span.from) <= isoToDate(ELIGIBLE_BY));
  const last = legacyBy.at(-1);
  if (last === undefined) return [];
  // PSPJOA 2022 s.1(6) looks for a gap from "the day after the most recent
  // day in relation to which that condition is met", the last legacy day on
  // or before the eligibility date, so service before that day's own period
  // is left out.
  const onwards = stretchesOf(
    service.slice(service.indexOf(last)).map((m) => m.span));
  return onwards.flatMap((stretch, i) => {
    const gaps = gapsIn(onwards.slice(0, i + 1));
    const qualifies = !gaps.some((gap) =>
      disqualifies(gap) || movedByGap(gap));
    const inPeriod = qualifies ? since(stretch, isoToDate(REMEDY_FROM)) : null;
    const window = inPeriod && upTo(inPeriod, isoToDate(REMEDY_TO));
    return window ? [window] : [];
  });
}

/**
 * PSPJOA 2022 s.1(7): a disqualifying gap in service is "a period longer
 * than 5 years" with no pensionable service in it, so a gap of exactly five
 * years is not one. Service after one is not remediable (s.1(6)).
 *
 * Time opted out counts towards the gap. This is the library's reading, and
 * no NHSBSA or DHSC text read here says it: s.110(1) defines pensionable
 * service as service which "qualifies a person to a pension or other
 * benefits", which opted-out service does not, and s.1(9) leaves out of this
 * test any service a later buy-back treats as pensionable.
 */
export function disqualifies(gap: ClosedSpan): boolean {
  return lastsLongerThan(gap, FIVE_YEARS);
}

/**
 * Whether a gap moved a returner to the 2015 Section whatever their age: a
 * break of "five years or more" bars the legacy sections (SI 1995/300 reg
 * B2(1)(k), SA-134; SI 2008/653 reg 2.B.2(1B), SA-135).
 *
 * The remedy needs 2015 Section service that would have been legacy service
 * but for an age condition (PSPJOA 2022 s.1(4)(b)), and theirs would not.
 * That this is why a gap of exactly five years, which `disqualifies` lets
 * through, still ends eligibility is the library's reading.
 */
export function movedByGap(gap: ClosedSpan): boolean {
  return lastsAtLeast(gap, FIVE_YEARS);
}

/**
 * Whether the rules chosen make the remedy window 2015 Section pension. It
 * is then worked out "treating that service as if for all purposes it were
 * pensionable service under the 2015 scheme" (SI 2023/985 reg 12(5),
 * SA-140): a career average walk, drawn with the 2015 Section and under its
 * conditions, since benefits that would need a condition met there are
 * payable "only on the meeting of that condition" (PSPJOA 2022 s.34(3),
 * SA-130). On any other basis it is more final salary service.
 */
export function windowIs2015(basis: RemedyBasis): boolean {
  return WINDOW_ACCRUAL[basis] === ACCRUALS.careerAverage;
}

/**
 * The rules the window counts on today. Until the member first draws, the
 * legacy ones, where rollback put it; from then the ones they chose, which
 * take effect "immediately before the deferred choice member becomes a
 * pensioner member in respect of their remediable service" (SI 2023/985 reg
 * 12(4)(a)(i), SA-140).
 *
 * That a first draw of any kind is that day is our reading. DHSC counts
 * someone as a pensioner member whether their benefits are "being drawn down
 * partially or in full" (consultation response, SA-161), and nothing read
 * here names someone who draws only the legacy years before 2015.
 */
export function basisToday(
  chosen: McCloudBasis | null, hasDrawn: boolean,
): McCloudBasis {
  return hasDrawn && chosen !== null ? chosen : REMEDY_BASES.legacy;
}

/** Refuse a draw on or before the last day of the remedy period by a member
 *  with a window, whichever way they choose: their remedy works another way,
 *  which isn't read here. Our limit. Asked before the choice is, since no
 *  choice would let it through. */
export function refuseDrawInRemedyPeriod(
  asked: keyof MemberBenefits, on: IsoDate, remedy: boolean,
): void {
  if (remedy && isoToDate(on) <= isoToDate(REMEDY_TO)) {
    throw new RangeError(`${asked}: on ${on}, before 1 April 2022, which isn't `
      + 'priced for a member with a McCloud remedy window');
  }
}

/** The options a member still has to choose between: both bases for a
 *  remedy member who has not chosen, and none for anyone else. */
export function electionsFor(
  remedy: boolean, chosen: McCloudBasis | null,
): readonly McCloudBasis[] {
  return remedy && chosen === null
    ? [REMEDY_BASES.legacy, REMEDY_BASES.section2015]
    : [];
}

/** The basis a member's remedy window is valued on, for `asked`, the call
 *  that needs one: `none` where they have no window. Refuses a member who
 *  has not chosen, since which basis applies is the caller's to say, never
 *  ours. */
export function basisFor(
  asked: keyof MemberBenefits, remedy: boolean, chosen: McCloudBasis | null,
): RemedyBasis {
  if (!remedy) return REMEDY_BASES.none;
  if (chosen === null) {
    throw new RangeError(
      `${asked}: the McCloud choice comes first, by chooseMcCloud`);
  }
  return chosen;
}
