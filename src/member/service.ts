/**
 * A member's service, checked: the accounts their record makes, one for each
 * legacy section they were in and one for the 2015 Section, with the McCloud
 * remedy window and any linked service placed. Which service the remedy
 * covers is `remedy.ts`'s.
 */
import {dayAfter, dayBefore} from '../dates.js';
import {BenefitNotModelled, invariant, NOT_MODELLED} from '../errors.js';
import {isoDate, isoToDate} from '../iso-date.js';
import {potClosesBetween} from '../pension/served.js';
import {
  between, FIVE_YEARS, gapBetween, groupsSplitBy, lastsLongerThan, since,
  stretchesOf, upTo,
} from '../span.js';
import type {ClosedSpan, Span} from '../span.js';
import {movedByGap, REMEDY, remediableService} from './remedy.js';
import {PERIOD_KINDS, SECTIONS} from './types.js';
import type {
  LegacySectionId, Membership, SectionId, ServicePeriod,
} from './types.js';

/** What one legacy section owes a member, whatever gaps are in it. */
export interface LegacyAccount {
  readonly section: LegacySectionId;
  /** The section's own service, in date order: to the day before the 2015
   *  Section opened where a remedy window follows. */
  readonly spans: readonly ClosedSpan[];
  /** The McCloud remedy window, on the account of the remedy section, in
   *  more than one span where a gap falls inside it; empty on any other,
   *  and where the member has none. */
  readonly window: readonly ClosedSpan[];
  /** The 2015 Section service this section's final pay follows, in date
   *  order: see `linkedTo`. It earns no membership here. */
  readonly linkedTo: readonly Span[];
}

/** One 2015 Section pot: its spells of service in date order, with no gap
 *  of more than five years between two. */
export type PotService = readonly [Span, ...Span[]];

/** What a member holds: an account for each legacy section they were in, in
 *  date order, and the 2015 Section's own pots after them. One or the other
 *  can be empty, and never both. */
export interface Accounts {
  readonly legacy: readonly LegacyAccount[];
  /** In date order: one, or another for each return after more than five
   *  years. The last is the one still building, where any is. Empty where
   *  the member had no 2015 Section service of their own: they left before
   *  it opened, or while the remedy window held all of it. */
  readonly pots2015: readonly PotService[];
}

/**
 * The day each later section opened: the 2008 Section to new joiners
 * under SI 2008/653, and the 2015 Section, which every member moved to
 * for service from that day, under SI 2015/94. The 1995 Section is
 * absent: no answer a member gives turns on its opening.
 */
export const SECTION_OPENED = {
  [SECTIONS.s2008]: isoDate('2008-04-01'),
  [SECTIONS.s2015]: REMEDY.from,
} as const;

/** The first return to the 1995 Section refused after "a break in
 *  pensionable employment for any one period of five years or more". SI
 *  1995/300 reg B2(1) (SA-134) bars a leaver who returns "on or after 1st
 *  October 2008" in (k), and, from 1 April 2010, one who "remains opted-out
 *  ... for any one period of five years or more" in (m), or the two added up
 *  in (n). A record does not say which a gap was, so only the later date is
 *  certain. Our reading is to take an earlier return as the record gives
 *  it. */
const RETURN_TO_1995_BARRED_FROM = isoDate('2010-04-01');
/** SI 2008/653 reg 2.B.2(1B) (SA-135), in force from 1 April 2015: nobody
 *  whose "break in service ending on or after 2nd April 2012" ran "five
 *  years or more" can be an active member of the 2008 Section. That a break
 *  ends on the day the member came back is our reading. */
const RETURN_TO_2008_BARRED_FROM = isoDate('2012-04-02');
const SERVICE_IN_2008_BARRED_FROM = SECTION_OPENED[SECTIONS.s2015];

const LAST_BEFORE_2015 = dayBefore(isoToDate(REMEDY.from));
const AFTER_REMEDY = dayAfter(isoToDate(REMEDY.to));

/**
 * The accounts a member holds, derived from what they declared and refused
 * where it describes something the library does not model.
 *
 * A gap between two memberships is a break or an opt-out. Our reading is
 * that every rule counts the two alike, and only the day the 1995 Section's
 * bar began differs (`RETURN_TO_1995_BARRED_FROM`), so the record does not
 * say which it was. Each rule's own words are beside it.
 *
 * The remedy section is the legacy section the member was last in: PSPJOA
 * 2022 s.4(9)(a) (SA-130), "the section or provision of the scheme under
 * which the person most recently accrued pensionable service", which SI
 * 2023/985 Sch 1 para 2(c) (SA-140) applies to the NHS scheme. Its account
 * alone holds the window, whichever section the remedy years were declared
 * in.
 *
 * A declaration that cannot be true (nothing declared, an end before a
 * start, memberships that overlap, a return the regulations bar, 2015
 * Section service from before it opened, or legacy service nobody has had) is
 * a caller's mistake and throws RangeError.
 */
export function accountsOf(declared: readonly Membership[]): Accounts {
  const service = inDateOrder(declared);
  refuse2015BeforeItOpened(service);
  refuseLegacyServiceAfterItClosed(service);
  refuseBarredReturns(service);
  refuseMoveTo1995(service);
  refuseEarlyMoveTo2008(service);
  const window = remediableService(service);
  const ordinary = window.length > 0
    ? outsideWindow(stretchesOf(since2015(service)), window)
    : stretchesOf(spansIn(service, SECTIONS.s2015));
  return {
    legacy: legacyAccounts(service, window, ordinary),
    pots2015: potsOf(ordinary),
  };
}

/** Whether a member has a McCloud remedy window, and so a choice to make. */
export function hasRemedy({legacy}: Pick<Accounts, 'legacy'>): boolean {
  return legacy.some((account) => account.window.length > 0);
}

/** The last stretch of a legacy section's own service, any remedy window
 *  included. */
export function lastLegacySpan(
  {section, spans, window}: Pick<LegacyAccount, 'section' | 'spans' | 'window'>,
): ClosedSpan {
  const last = window.at(-1) ?? spans.at(-1);
  invariant(last !== undefined, `${section} with no service`);
  return last;
}

/** Every period a member holds, in date order. */
export function periodsOf({legacy, pots2015}: Accounts): ServicePeriod[] {
  return [...legacy.flatMap(legacyPeriodsOf), ...pots2015.flatMap(potPeriodsOf)];
}

/** A 2015 Section pot's spells, as periods. */
export function potPeriodsOf(pot: readonly Span[]): ServicePeriod[] {
  return pot.map((span) => ({
    section: SECTIONS.s2015, span, kind: PERIOD_KINDS.ordinary,
  }));
}

/** A legacy account's periods in date order: its own service, then any
 *  remedy window. */
export function legacyPeriodsOf(account: LegacyAccount): ServicePeriod[] {
  return [...ownPeriodsOf(account), ...windowPeriodsOf(account)];
}

/** A remedy window, as periods of the legacy section that holds it. */
export function windowPeriodsOf(
  {section, window}: Pick<LegacyAccount, 'section' | 'window'>,
): ServicePeriod[] {
  return window.map((span) =>
    ({section, span, kind: PERIOD_KINDS.remedyWindow}));
}

/** A legacy account's own service, as periods. */
export function ownPeriodsOf(
  {section, spans}: Pick<LegacyAccount, 'section' | 'spans'>,
): ServicePeriod[] {
  return spans.map((span) => ({section, span, kind: PERIOD_KINDS.ordinary}));
}

/** Every spell a legacy account's final pay follows, in date order. */
export function finalPayFollows(
  {spans, window, linkedTo}: LegacyAccount,
): Span[] {
  return [...spans, ...window, ...linkedTo];
}

/**
 * The 2015 Section service a legacy section's final pay follows: the final
 * salary link. Every spell counts up to the first gap of more than five
 * years, opted-out time included, looking from the section's last day. A
 * longer gap stops the link there and does not undo it.
 *
 * Public Service Pensions Act 2013 Sch 7 (SA-131): where the two services
 * are continuous, "the old scheme service is to be regarded as having ended
 * when the new scheme service ended" (para 1(2)(i)), disregarding a gap that
 * "does not exceed five years" (para 3(1)). SI 2015/95 regs 2, 7 and 14
 * (SA-137) apply it. NHSBSA's "Final salary linking" V3 (SA-146) works each
 * side: a long gap during 2015 Section service ends the link at the gap
 * (Example 7), and one inside the legacy section leaves it (Example 8).
 */
export function linkedTo(
  lastLegacy: Span, service2015: readonly Span[],
): Span[] {
  const linked: Span[] = [];
  let previous = lastLegacy;
  for (const spell of service2015) {
    const gap = gapBetween(previous, spell);
    if (gap !== null && lastsLongerThan(gap, FIVE_YEARS)) break;
    linked.push(spell);
    previous = spell;
  }
  return linked;
}

/** The memberships in date order, each ending before the next begins. */
function inDateOrder(declared: readonly Membership[]): Membership[] {
  if (declared.length === 0) {
    throw new RangeError('member: no service declared');
  }
  const sorted = [...declared].sort((a, b) =>
    isoToDate(a.span.from).getTime() - isoToDate(b.span.from).getTime());
  sorted.forEach((m, i) => {
    checkFollowedBy(m, sorted.at(i + 1));
  });
  return sorted;
}

/** Refuse a membership that cannot be true, or that runs into the next.
 *  That nobody goes back from the 2015 Section to a legacy one is our
 *  reading: no rule read here gives a way back. */
function checkFollowedBy(
  {section, span}: Membership, next: Membership | undefined,
): void {
  if (span.to !== null && isoToDate(span.to) < isoToDate(span.from)) {
    throw new RangeError(`member: ${section} left before it was joined`);
  }
  if (next === undefined) return;
  if (span.to === null || isoToDate(next.span.from) <= isoToDate(span.to)) {
    throw new RangeError(`member: ${section} overlaps the next period`);
  }
  if (section === SECTIONS.s2015 && isLegacy(next.section)) {
    throw new RangeError(
      `member: ${next.section} after the 2015 Section, which nobody `
        + 'goes back from');
  }
}

/** Refuse 2015 Section service from before the section opened. */
function refuse2015BeforeItOpened(service: readonly Membership[]): void {
  const opened = SECTION_OPENED[SECTIONS.s2015];
  const early = spansIn(service, SECTIONS.s2015)
    .find(({from}) => isoToDate(from) < isoToDate(opened));
  if (early !== undefined) {
    throw new RangeError(`member: ${SECTIONS.s2015} from ${early.from}, `
      + `before it opened on ${opened}`);
  }
}

/**
 * Refuse legacy service that runs past 31 March 2022, or is still going,
 * whatever follows it. Nobody may "accrue further pensionable service under this
 * Section of the scheme in relation to the person's service after 31st March
 * 2022" (SI 1995/300 reg B3(A1), SA-134), or is "eligible to be an active
 * member of this Section of the Scheme in respect of service in NHS
 * employment after 31st March 2022" (SI 2008/653 reg 2.B.2(A1), SA-135). So
 * the service from 1 April 2022 belongs in the 2015 Section.
 */
function refuseLegacyServiceAfterItClosed(
  service: readonly Membership[],
): void {
  const late = service.find(({section, span: {to}}) =>
    isLegacy(section)
    && (to === null || isoToDate(to) > isoToDate(REMEDY.to)));
  if (late !== undefined) {
    throw new RangeError(
      `member: ${late.section} after ${REMEDY.to}, when it closed; service `
        + 'since is in the 2015 Section');
  }
}

/** Refuse service in a legacy section after a gap that bars it. */
function refuseBarredReturns(service: readonly Membership[]): void {
  const barredFrom1995 = returnsIn(spansIn(service, SECTIONS.s1995))
    .some((back) => isoToDate(back) >= isoToDate(RETURN_TO_1995_BARRED_FROM));
  const cameBack = returnsIn(service.map((m) => m.span))
    .find((back) => isoToDate(back) >= isoToDate(RETURN_TO_2008_BARRED_FROM));
  const barredFrom2008 = cameBack !== undefined
    && spansIn(service, SECTIONS.s2008).some((span) =>
      isoToDate(span.from) >= isoToDate(cameBack)
      && (span.to === null
        || isoToDate(span.to) >= isoToDate(SERVICE_IN_2008_BARRED_FROM)));
  if (barredFrom1995 || barredFrom2008) {
    const section = barredFrom1995 ? SECTIONS.s1995 : SECTIONS.s2008;
    throw new RangeError(
      `member: ${section} after a gap of five years or more, which bars it`);
  }
}

/**
 * Refuse a move from the 1995 Section to the 2008 after less than five
 * years away. SI 2008/653 reg 2.B.1A(2)(c) (SA-135) is the one route to it
 * found, for someone who "became a pensioner member of the 1995 Section on,
 * or before, 1st October 2009". So the record can be true, and the pension
 * it leaves can't be priced as one still to come.
 */
function refuseEarlyMoveTo2008(service: readonly Membership[]): void {
  const movedEarly = service.some((m, i) => {
    const next = service.at(i + 1);
    if (m.section !== SECTIONS.s1995 || next?.section !== SECTIONS.s2008) {
      return false;
    }
    const gap = gapBetween(m.span, next.span);
    return gap === null || !movedByGap(gap);
  });
  if (movedEarly) {
    throw new BenefitNotModelled(
      NOT_MODELLED.movedTo2008Early,
      '2008 Section service less than five years after the 1995 Section, '
        + 'whose pension may already be in payment',
    );
  }
}

/**
 * Refuse 1995 Section service after the 2008: "A person may not join this
 * Section of the scheme if ... that person is a person who has been a member
 * of the 2008 Section" (SI 1995/300 reg B2(1)(i), SA-134).
 */
function refuseMoveTo1995(service: readonly Membership[]): void {
  const movedBack = service.some(({section}, i) =>
    section === SECTIONS.s1995
    && spansIn(service.slice(0, i), SECTIONS.s2008).length > 0);
  if (movedBack) {
    throw new RangeError(`member: ${SECTIONS.s1995} after ${SECTIONS.s2008}, `
      + 'whose members can\'t join it');
  }
}

/** The days a member came back after a gap of five years or more. */
function returnsIn(spans: readonly Span[]): Span['from'][] {
  return spans.slice(1).flatMap((span, i) => {
    const gap = gapBetween(spans[i], span);
    return gap !== null && movedByGap(gap) ? [span.from] : [];
  });
}

/** The pots a member's 2015 Section service builds, in date order: one, and
 *  another after each gap that `closesThePot`; none with no service. */
function potsOf(spells: readonly Span[]): Accounts['pots2015'] {
  return groupsSplitBy(spells, potClosesBetween);
}

/** The service since 1 April 2015 that a remedy window does not cover: what
 *  is left of each stretch after it, or the whole of one it never reached.
 *  Both are cut at that day, so a stretch the window covers starts with
 *  it. */
function outsideWindow(
  stretches: readonly Span[], window: readonly ClosedSpan[],
): Span[] {
  return stretches.flatMap((stretch) =>
    window.some((covered) => covered.from === stretch.from)
      ? since(stretch, AFTER_REMEDY) ?? []
      : [stretch]);
}

/**
 * An account for each legacy section, the one the member was last in at the
 * end. That one holds the window, and it alone is linked to 2015 Section
 * service.
 *
 * That an earlier section is never linked is the library's reading. It
 * takes a break of five years or more to go from the 1995 Section to the
 * 2008, and a gap of more than five years ends the link. A gap of exactly
 * five years falls between the two: PSPA 2013 Sch 7 para 3(1) (SA-131)
 * disregards it, so on its words alone the 1995 Section would follow 2015
 * Section pay there as well, and no source read here says whether it does.
 */
function legacyAccounts(
  service: readonly Membership[], window: readonly ClosedSpan[],
  ordinary: readonly Span[],
): LegacyAccount[] {
  const lastFirst = new Set(
    service.map((m) => m.section).filter(isLegacy).reverse());
  const sections = [...lastFirst].reverse();
  return sections.map((section, i) => {
    const declared = spansIn(service, section);
    const isLast = i === sections.length - 1;
    const held = isLast ? window : [];
    const spans = held.length > 0
      ? declared.flatMap((span) => upTo(span, LAST_BEFORE_2015) ?? [])
      : declared.map(closed);
    const own = {section, spans, window: held};
    return {
      ...own,
      linkedTo: isLast ? linkedTo(lastLegacySpan(own), ordinary) : [],
    };
  });
}

/** A legacy span, which has an end:
 *  `refuseLegacyServiceAfterItClosed` refused an open one. */
function closed({from, to}: Span): ClosedSpan {
  invariant(to !== null, 'a legacy membership with no end');
  return between(from, to);
}

/** The service in one section, in date order. */
function spansIn(service: readonly Membership[], section: SectionId): Span[] {
  return service.filter((m) => m.section === section).map((m) => m.span);
}

/** The service from the day the 2015 Section opened, in any section. */
function since2015(service: readonly Membership[]): Span[] {
  return service.flatMap(({span}) =>
    since(span, isoToDate(SECTION_OPENED[SECTIONS.s2015])) ?? []);
}

function isLegacy(section: SectionId): section is LegacySectionId {
  return section !== SECTIONS.s2015;
}
