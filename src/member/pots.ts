/**
 * A member's career average pots, as their service leaves them or as a
 * draw on a day finds them: what each builds up over, the last day it
 * builds to and the seed its walk starts from. Which spells make a pot is
 * `service.ts`'s, and what one is worth `career-average.ts`'s.
 */
import {invariant} from '../errors.js';
import {isoToDate} from '../iso-date.js';
import {schemeYearEndDate} from '../pension/scheme-year.js';
import {monthsToLeaving} from '../pension/leaver.js';
import {
  seedFromJoinDate, seedFromStatement, seedFromStatementInGap,
} from '../pension/seed.js';
import type {LedgerSeed} from '../pension/seed.js';
import {lessShares} from '../pension/withdrawals.js';
import type {Withdrawal} from '../pension/withdrawals.js';
import {upTo} from '../span.js';
import type {Span} from '../span.js';
import type {Built} from './built.js';
import {windowIs2015} from './remedy.js';
import {potPeriodsOf, windowPeriodsOf} from './service.js';
import type {PotService} from './service.js';
import {SECTIONS} from './types.js';
import type {
  RemedyBasis, SectionId, ServicePeriod, StatementBalance,
} from './types.js';

/** A career average pot: the 2015 Section's own, or a remedy window valued
 *  on its rules. */
export interface Pot {
  /** The service it banks a slice of pay for. */
  readonly periods: readonly [ServicePeriod, ...ServicePeriod[]];
  /** The service that keeps it building. A window's runs on past its
   *  periods: the member was still in service after it, and the two are one
   *  account (`windowPot`), so its pot goes on at the in-service rate and
   *  banks nothing. */
  readonly served: readonly Span[];
  /** Its last day: the last day served, or the day it was drawn where that
   *  is sooner. Null while it is still building. */
  readonly lastDay: Date | null;
  readonly seed: LedgerSeed;
  /** What partial retirements have taken of it. */
  readonly withdrawals: readonly Withdrawal[];
}

/** The 2015 Section's own pots in date order, stopped at a draw on `drawn`,
 *  or as their service leaves them where that is null. The last is the
 *  current one; none where the member has no 2015 Section service. */
export function ownPots(b: Built, drawn: Date | null): Pot[] {
  return b.pots2015.map((service) => {
    const [first, ...rest] = potPeriodsOf(service);
    return {
      periods: [first, ...rest],
      ...stoppedAt(service, drawn),
      seed: seed2015(b, service),
      // A member with two pots can't retire partially, so one taken before
      // a later pot began is the earlier pot's.
      withdrawals: withdrawalsFrom(b, SECTIONS.s2015).filter(
        ({countedTo}) => countedTo >= isoToDate(service[0].from)),
    };
  });
}

/**
 * The member's remedy window as a pot, stopped as `ownPots` stops one; null
 * for a member without one. It is seeded from its first day, since no
 * statement counts the remedy years in the 2015 Section.
 *
 * It is walked apart from the member's own pot so a caller can show what
 * the McCloud years are worth, though the two are one account: 2015 Section
 * service with no gap of more than five years in it has one (SI 2015/94 Sch
 * 9 para 18, SA-136), and the window is such service "for all purposes"
 * (`windowIs2015`). So the share a partial retirement takes of the 2015
 * Section is that share of both.
 */
export function windowPot(b: Built, drawn: Date | null): Pot | null {
  const account = b.legacy.find(({window}) => window.length > 0);
  if (account === undefined) return null;
  const [first, ...rest] = windowPeriodsOf(account);
  return {
    periods: [first, ...rest],
    ...stoppedAt([...account.window, ...account.linkedTo], drawn),
    seed: seedFromJoinDate(isoToDate(first.span.from)),
    withdrawals: withdrawalsFrom(b, SECTIONS.s2015),
  };
}

/** The remedy window as 2015 Section pension, on the rules chosen: null on
 *  any others, and once partial retirements have taken it all, since it
 *  builds nothing more. */
export function windowOn(
  b: Built, basis: RemedyBasis, drawn: Date | null,
): Pot | null {
  const pot = windowIs2015(basis) ? windowPot(b, drawn) : null;
  return pot === null || lessShares(1, pot.withdrawals) === 0 ? null : pot;
}

/** Every pot the 2015 Section pays, in date order: a remedy window on its
 *  rules, then the member's own. */
export function potsOn(
  b: Built, basis: RemedyBasis, drawn: Date | null,
): Pot[] {
  const window = windowOn(b, basis, drawn);
  return [...(window === null ? [] : [window]), ...ownPots(b, drawn)];
}

/** What partial retirements took of one section, in date order. */
export function withdrawalsFrom(
  {withdrawals}: Pick<Built, 'withdrawals'>, section: SectionId,
): readonly Withdrawal[] {
  return withdrawals.filter((taken) => taken.section === section);
}

/** Service stopped at a draw, and the last day of it. A draw falls on or
 *  after the first day of the last spell, since nothing can happen before
 *  what has already happened (`events.ts`). */
function stoppedAt(
  service: readonly Span[], drawn: Date | null,
): Pick<Pot, 'served' | 'lastDay'> {
  const served = drawn === null
    ? service
    : service.flatMap((span) => upTo(span, drawn) ?? []);
  const last = served.at(-1);
  invariant(last !== undefined, 'a pot drawn before it began');
  return {served, lastDay: last.to === null ? null : isoToDate(last.to)};
}

/** The 2015 Section's own seed: its statement, at the 31 March closing the
 *  year it runs to, or its first day. */
function seed2015(b: Built, service: PotService): LedgerSeed {
  const {statement} = b.member;
  if (statement === null) {
    return seedFromJoinDate(isoToDate(service[0].from));
  }
  invariant(b.pots2015.length === 1, 'a statement with two 2015 pots');
  return seedOfStatement(b, statement, service);
}

/** A statement's seed, restated where it was taken during a gap the member
 *  came back from: it was drawn up for someone who had left. */
function seedOfStatement(
  b: Built, statement: StatementBalance, service: readonly Span[],
): LedgerSeed {
  const {accruedPension, yearEnd} = statement;
  const closes = schemeYearEndDate(yearEnd);
  const begun = service.filter(({from}) => isoToDate(from) <= closes);
  const lastBefore = begun.at(-1)?.to ?? null;
  const cameBack = begun.length < service.length;
  const inGap = cameBack && lastBefore !== null
    && isoToDate(lastBefore) <= closes;
  if (!inGap) return seedFromStatement(accruedPension, yearEnd);
  const lastDay = isoToDate(lastBefore);
  return seedFromStatementInGap(
    statement, {lastDay, months: monthsToLeaving(begun, lastDay)}, b.orders);
}
