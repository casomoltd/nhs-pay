/**
 * The member as every question reads them: `Built`, made again after each
 * event from what they declared (`Subject`, which no event changes) and
 * where the events leave them. Their pay path and cash series are held
 * together as one `CashRun`. State alone: what a section is worth is
 * `valuation.ts`'s and `career-average.ts`'s.
 */
import type {PayCut} from '../pay-cuts.js';
import {payPathWithCuts} from '../pay-path.js';
import type {PayPath} from '../pay-path.js';
import type {JoiningHistory} from '../pension/ages.js';
import type {Prices} from '../pension/prices.js';
import type {SectionWithdrawal, Standing} from './events.js';
import {hasRemedy} from './service.js';
import type {Accounts} from './service.js';
import type {Member} from './types.js';

/**
 * A member's pay path and the cash series it was built on, as one value.
 * A salary sacrifice is fixed in cash, so its value in today's money
 * depends on the series: a path read beside another cash series would
 * take off the wrong amount.
 */
export interface CashRun {
  readonly prices: Prices;
  /** The member's pay on these prices. */
  readonly payPath: PayPath;
}

/** What is true of the member whatever happens to them next, built once. */
export interface Subject {
  readonly member: Member;
  /** The dates the member's minimum pension age turns on. */
  readonly history: JoiningHistory;
  readonly today: Date;
  readonly born: Date;
  readonly npaOn: Date;
  /** Cash at the member's own assumed CPI. */
  readonly prices: Prices;
  /** Cash at another CPI, on the same reading of the past. */
  readonly pricesAt: (assumedCpi: number) => Prices;
  readonly todaysPrices: Prices;
  /** Each year's published Order where one covers it, whichever reading of
   *  the past the member's own run takes: the rates behind a balance a
   *  statement prints. */
  readonly orders: Prices;
}

/** The member with the accounts their service makes, as everything asked
 *  of them reads it. */
export interface Built extends Subject, Accounts {
  /** Whether the member has a remedy window, and so must choose a basis
   *  for it before it is priced. */
  readonly remedy: boolean;
  /** The run on the member's own prices. A pension input read takes the one
   *  for its own CPI. */
  readonly run: CashRun;
  readonly cashRunAt: (assumedCpi: number) => CashRun;
  /** What partial retirements have taken of each section. */
  readonly withdrawals: readonly SectionWithdrawal[];
}

/** The member as they stand, with the accounts their service makes. Throws
 *  as a pay path does, for pay no path can be built from. */
export function builtAs(
  subject: Subject, accounts: Accounts,
  {withdrawals, cuts}: Pick<Standing, 'withdrawals' | 'cuts'>,
): Built {
  return {
    ...subject, ...accounts,
    remedy: hasRemedy(accounts),
    run: cashRunOn(subject.member, subject.prices, cuts),
    cashRunAt: (cpi) =>
      cashRunOn(subject.member, subject.pricesAt(cpi), cuts),
    withdrawals,
  };
}

/** The member's run on `prices`, with the pay cuts they took to retire
 *  partially: the one place a pay path is built, so a run's path is always
 *  the one built on its own series. */
function cashRunOn(
  member: Member, prices: Prices, cuts: readonly PayCut[],
): CashRun {
  return {
    prices,
    payPath: payPathWithCuts(member.dateOfBirth, member.pay, prices, cuts),
  };
}
