/**
 * What has happened to a member since their record, and what may happen
 * next: each event leaves them somewhere, and refuses the ones that can't
 * follow it. What a draw pays is `draw.ts`'s.
 */
import {dayBefore, daysBetween, npaDate} from '../dates.js';
import {BenefitNotModelled, invariant, NOT_MODELLED} from '../errors.js';
import {isoDateOf, isoToDate} from '../iso-date.js';
import type {IsoDate} from '../iso-date.js';
import {levelOn, levelOverDays} from '../pay-cuts.js';
import type {PayCut} from '../pay-cuts.js';
import {drawingTest, refuseDrawnBefore55} from '../pension/ages.js';
import type {JoiningHistory} from '../pension/ages.js';
import type {Withdrawal} from '../pension/withdrawals.js';
import {between, endingOn, since, upTo} from '../span.js';
import type {Duration} from '../span.js';
import {REMEDY} from './remedy.js';
import {SECTION_OPENED} from './service.js';
import {SECTIONS} from './types.js';
import type {
  McCloudBasis, Member, MemberBenefits, Membership, SectionId, Taking,
} from './types.js';

export const EVENT_KINDS = {
  leave: 'leave',
  optOut: 'opt-out',
  rejoin: 'rejoin',
  draw: 'draw',
  retirePartially: 'retire-partially',
} as const;

/** A share of what one section held, taken in a partial retirement. */
export interface SectionWithdrawal extends Withdrawal {
  readonly section: SectionId;
}

/** One thing a member did, on a day. */
export type MemberEvent =
  | {
    readonly kind:
      | typeof EVENT_KINDS.leave
      | typeof EVENT_KINDS.optOut
      | typeof EVENT_KINDS.rejoin;
    readonly on: IsoDate;
  }
  | {
    readonly kind: typeof EVENT_KINDS.draw;
    readonly on: IsoDate;
    readonly sections: readonly SectionId[];
    /** All the cash it paid, in today's money, which uses up allowance. */
    readonly lumpSum: number;
  }
  | {
    readonly kind: typeof EVENT_KINDS.retirePartially;
    /** The first day on the lower hours, and of the pension. */
    readonly on: IsoDate;
    readonly hoursKept: number;
    readonly taken: readonly SectionWithdrawal[];
    readonly lumpSum: number;
  };

/** Where a member's record and events leave them. */
export interface Standing {
  /** Their service, the record's and what followed it. */
  readonly service: readonly Membership[];
  /** Whether they work for the NHS. A record that ends means they left. */
  readonly employed: boolean;
  /** The last day anything is recorded on; nothing happens before it. */
  readonly lastDay: Date;
  /** The day each section was drawn on, for those that were: a legacy one
   *  whose last share a partial retirement took among them, since it builds
   *  nothing more. */
  readonly drawnOn: ReadonlyMap<SectionId, Date>;
  /** What partial retirements took of each section, in date order. */
  readonly withdrawals: readonly SectionWithdrawal[];
  /** The cut in hours, and so in pay, that came with each partial
   *  retirement, in date order. */
  readonly cuts: readonly PayCut[];
  /** The cash every draw paid, in today's money. */
  readonly lumpSums: number;
}

/** The age after which nobody can join: SI 2015/94 reg 19(1)(a) (SA-136). */
const LAST_JOINING_AGE = 75;

/** The age from which the 2015 Section can be drawn by someone still
 *  working: SI 2015/94 reg 73(1)(c) (SA-136). */
const DRAWN_AT_WORK_AGE = 75;

/** The pay a partial retirement's cut is measured against: "the period of
 *  12 months ending with the option day" (SI 1995/300 reg E5A(1)(c),
 *  SA-134; SI 2008/653 reg 2.D.5(1)(d), SA-135; SI 2015/94 reg 84(2)(a),
 *  SA-136). */
const PAY_MEASURED_OVER: Duration = {months: 12};

/** Where a member stands after `events`, in the order they happened. */
export function standingOf(
  member: Member, events: readonly MemberEvent[],
): Standing {
  return events.reduce(after, onRecord(member));
}

/** Refuse anything dated before what has already happened, or before
 *  1 April 2022 once the McCloud choice has fixed the remedy window. */
export function refuseOutOfOrder(
  asked: keyof MemberBenefits, on: IsoDate, standing: Standing,
  chosen: McCloudBasis | null,
): void {
  if (isoToDate(on) < standing.lastDay) {
    throw new RangeError(`${asked}: on ${on}, before the last day `
      + `recorded, ${isoDateOf(standing.lastDay)}`);
  }
  if (chosen !== null && isoToDate(on) <= isoToDate(REMEDY.to)) {
    throw new RangeError(`${asked}: on ${on}, in or before the remedy `
      + 'period, which chooseMcCloud has fixed');
  }
}

/** Refuse a leaving by someone who has already left. */
export function refuseLeaving({employed}: Standing): void {
  if (!employed) throw new RangeError('leave: the member has already left');
}

/** Refuse an opt-out by someone who is building nothing. */
export function refuseOptingOut(standing: Standing): void {
  if (!isBuilding(standing)) {
    throw new RangeError('optOut: the member is not building a pension');
  }
}

/** Refuse a return by someone still building, one before the 2015 Section
 *  opened (a return to a legacy section goes in the record), one by anyone
 *  "over the age of 75" (SI 2015/94 reg 19(1)(a), SA-136), and one by
 *  someone who has taken the 2015 Section's pension in full. */
export function refuseRejoining(
  {dateOfBirth}: Member, on: IsoDate, standing: Standing,
): void {
  if (isBuilding(standing)) {
    throw new RangeError('rejoin: the member is already building a pension');
  }
  const opened = SECTION_OPENED[SECTIONS.s2015];
  if (isoToDate(on) < isoToDate(opened)) {
    throw new RangeError(`rejoin: on ${on}, before the 2015 Section opened on `
      + `${opened}; a return to a legacy section goes in the record`);
  }
  const lastServed = lastSpell(standing.service).span.to;
  if (lastServed !== null && isoToDate(on) <= isoToDate(lastServed)) {
    throw new RangeError(
      `rejoin: on ${on}, when they were in service to ${lastServed}`);
  }
  if (isoToDate(on) > npaDate(isoToDate(dateOfBirth), LAST_JOINING_AGE)) {
    throw new RangeError(`rejoin: over the age of ${LAST_JOINING_AGE}`);
  }
  if (standing.drawnOn.has(SECTIONS.s2015)) {
    throw new BenefitNotModelled(
      NOT_MODELLED.rejoinedAfter2015Draw,
      'building again after drawing the 2015 Section',
    );
  }
}

/**
 * Refuse a draw of a section the member never held or has drawn, a second
 * draw on one day, and the 2015 Section while they still work for the NHS
 * before 75: SI 2015/94 reg 73(1)(c) (SA-136) pays it to someone who has
 * "left all NHS employment or reached age 75". Opting out is not leaving.
 *
 * A legacy section can be drawn while they work on, on another day than the
 * 2015: "You do not have to claim your 1995 or 2008 Section benefits at the
 * same time as your 2015 Scheme benefits" (NHSBSA, KA-04574, SA-152). With
 * the final salary link the regulations have them leave first: the pension
 * "will not become payable until the member leaves NHS employment" (SI
 * 1995/300 reg L1(4)(a), SA-134), and the member has "ceased to be employed
 * in NHS employment" (SI 2008/653 reg 2.D.1(1)(b)(i), SA-135). NHSBSA's
 * retire and return guide (SA-149) has them do it for "at least 24 hours".
 * It is priced as if they had, our simplification, since coming back so soon
 * leaves the 2015 Section's pot as it was.
 *
 * Without the link they can draw at work: the 1995 Section from the minimum
 * pension age (reg L1(14)), and the 2008 from 65, where its service "has
 * ceased to be" linked (reg 2.D.13(2A)), or from 55 by NHSBSA's guides, where
 * a decoupled member "can take their 2008 Section pension without the
 * required 24-hour break" (SA-146, Example 9; SA-149). That last is guidance
 * and not the regulation.
 */
export function refuseDrawing(
  {dateOfBirth}: Member, on: IsoDate, {sections}: Taking,
  {held, standing}: {
    readonly held: readonly SectionId[]; readonly standing: Standing;
  },
): void {
  const day = isoToDate(on);
  const {drawnOn, employed} = standing;
  if (new Set(sections).size !== sections.length) {
    throw new RangeError('draw: a section named twice');
  }
  for (const section of sections) {
    if (!held.includes(section)) {
      throw new RangeError(`draw: the member never held ${section}`);
    }
    if (drawnOn.has(section)) {
      throw new RangeError(`draw: ${section} is already drawn`);
    }
  }
  refuseSecondDraw('draw', on, standing);
  const stillWorking = employed
    && day < npaDate(isoToDate(dateOfBirth), DRAWN_AT_WORK_AGE);
  if (stillWorking && sections.includes(SECTIONS.s2015)) {
    throw new RangeError('draw: the 2015 Section, before leaving the NHS or '
      + `reaching ${DRAWN_AT_WORK_AGE}`);
  }
}

/** Refuse a day before 55, our limit, since the law lets some members with
 *  a protected pension age draw earlier (`refuseDrawnBefore55`); and one
 *  before the member's own minimum pension age, before which the scheme
 *  pays them nothing outside ill health. */
export function refuseUnderAge(
  asked: keyof MemberBenefits, on: IsoDate, history: JoiningHistory,
): void {
  refuseDrawnBefore55(isoToDate(history.born), isoToDate(on));
  const {mayDraw, minimumAge} = drawingTest(history, on);
  if (!mayDraw) {
    throw new RangeError(
      `${asked}: before the minimum pension age, ${minimumAge}`);
  }
}

/** Refuse a second draw of any kind on one day. Our own limit: one draw can
 *  name every section, and two on a day would have no order to take the
 *  allowance in. */
export function refuseSecondDraw(
  asked: keyof MemberBenefits, on: IsoDate, {drawnOn, cuts}: Standing,
): void {
  const day = isoToDate(on).getTime();
  const draws = [...drawnOn.values(), ...cuts.map((cut) => cut.on)];
  if (draws.some((drawn) => drawn.getTime() === day)) {
    throw new RangeError(`${asked}: a second draw on ${on}`);
  }
}

/** Whether they are building a pension: their last spell is still going. */
export function isBuilding({service}: Standing): boolean {
  return lastSpell(service).span.to === null;
}

/** The spell that started last. */
export function lastSpell(service: readonly Membership[]): Membership {
  const [first, ...rest] = service;
  invariant(service.length > 0, 'a member with no service');
  return rest.reduce((last, m) =>
    isoToDate(m.span.from) > isoToDate(last.span.from) ? m : last, first);
}

/**
 * The cut that comes with a partial retirement on `on`. `hoursKept` is of
 * the hours worked the day before, so a second cut multiplies on.
 *
 * The 90% test reads the average over the 12 months before instead, by the
 * day, so a second cut inside a year of the first is measured on hours from
 * both sides of that one, as NHSBSA's example averages the pay of a year
 * with a change of hours in it (employer factsheet V17, SA-158, "Reduction
 * of pensionable pay"). Where the member was paid for only part of the 12
 * months the regulations raise it to a year's, "PP x (365 / N)" for N days
 * in pensionable employment (SI 1995/300 reg E5A(2), SA-134), which is what
 * an average over the days served is.
 */
export function cutOn(
  {service, cuts}: Pick<Standing, 'service' | 'cuts'>, on: IsoDate,
  hoursKept: number,
): PayCut {
  const day = isoToDate(on);
  const window = endingOn(dayBefore(day), PAY_MEASURED_OVER);
  const served = service
    .flatMap(({span}) => since(span, isoToDate(window.from)) ?? [])
    .flatMap((span) => upTo(span, isoToDate(window.to)) ?? []);
  let days = 0;
  let worked = 0;
  for (const spell of served) {
    const length = daysBetween(isoToDate(spell.from), isoToDate(spell.to)) + 1;
    days += length;
    worked += levelOverDays(cuts, spell) * length;
  }
  invariant(days > 0, 'a cut in hours with no service before it');
  return {
    on: day, before: worked / days,
    after: levelOn(cuts, dayBefore(day)) * hoursKept,
  };
}

/** Where the record alone leaves a member. One that ends is assumed to mean
 *  they left, not that they opted out, which a record doesn't say. */
function onRecord({service}: Member): Standing {
  if (service.length === 0) {
    throw new RangeError('member: no service declared');
  }
  const {span} = lastSpell(service);
  return {
    service,
    employed: span.to === null,
    lastDay: isoToDate(span.to ?? span.from),
    drawnOn: new Map(),
    withdrawals: [],
    cuts: [],
    lumpSums: 0,
  };
}

/** Where one more event leaves them. */
function after(standing: Standing, event: MemberEvent): Standing {
  const {service, drawnOn} = standing;
  const lastDay = isoToDate(event.on);
  switch (event.kind) {
    case EVENT_KINDS.leave:
      return {
        ...standing, lastDay, employed: false,
        service: stopped(service, event.on),
      };
    case EVENT_KINDS.optOut:
      return {...standing, lastDay, service: stopped(service, event.on)};
    case EVENT_KINDS.rejoin:
      // Nobody has built legacy service since 31 March 2022 (SI 1995/300
      // reg B3(A1), SA-134; SI 2008/653 reg 2.B.2(A1), SA-135).
      return {
        ...standing, lastDay, employed: true,
        service: [
          ...service,
          {section: SECTIONS.s2015, span: between(event.on, null)},
        ],
      };
    case EVENT_KINDS.draw:
      return {
        ...standing, lastDay,
        drawnOn: new Map([
          ...drawnOn,
          ...event.sections.map((s) => [s, lastDay] as const),
        ]),
        lumpSums: standing.lumpSums + event.lumpSum,
      };
    case EVENT_KINDS.retirePartially: {
      const takenWhole = event.taken.filter(({section, share}) =>
        section !== SECTIONS.s2015 && share === 1);
      return {
        ...standing, lastDay,
        drawnOn: new Map([
          ...drawnOn,
          ...takenWhole.map(({section}) => [section, lastDay] as const),
        ]),
        withdrawals: [...standing.withdrawals, ...event.taken],
        cuts: [...standing.cuts, cutOn(standing, event.on, event.hoursKept)],
        lumpSums: standing.lumpSums + event.lumpSum,
      };
    }
  }
}

/** Service with its last spell ended on `on`, where it was still going. */
function stopped(
  service: readonly Membership[], on: IsoDate,
): readonly Membership[] {
  const last = lastSpell(service);
  if (last.span.to !== null) return service;
  return service.map((m) =>
    m === last ? {...m, span: between(m.span.from, on)} : m);
}
