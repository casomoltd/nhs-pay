/**
 * What a partial retirement takes out of a 2015 Section pot. The walk that
 * applies it is `ledger.ts`'s.
 */
import {leaverAdjustmentOn} from './leaver.js';
import type {AppliedLeaverAdjustment, WalkedService} from './leaver.js';
import {schemeYearEndDate} from './scheme-year.js';
import type {LedgerSeed} from './seed.js';

/** A share of the pot taken in a partial retirement. */
export interface Withdrawal {
  /** The day before the pension starts, the last whose pay the share
   *  counts: SI 2015/94 Sch 9 para 1's "relevant last day" (SA-136). */
  readonly countedTo: Date;
  /** Of all the pot held on that day, above 0 and up to 1. */
  readonly share: number;
}

/**
 * A partial retirement as a walk applies it. The pot loses `amount`,
 * "reducing the amount of accrued earned pension ... by the specified
 * percentage" (SI 2015/94 Sch 9 para 21(1)(b), SA-136).
 */
export interface AppliedWithdrawal extends Withdrawal {
  /** What it took out of the pot, £/yr. */
  readonly amount: number;
  /** The leaver index adjustment the part taken is paid with, as a leaving
   *  on that day would be: "the sum of" the accrued amount "and the leaver
   *  index adjustment for that amount" (para 7). It is paid and never
   *  banked, so it isn't in `amount`. */
  readonly leaverAdjustment: AppliedLeaverAdjustment;
}

/** A withdrawal from a pot holding `held` on its day. */
export function appliedTo(
  held: number, {countedTo, share}: Withdrawal, walk: WalkedService,
): AppliedWithdrawal {
  return Object.freeze({
    countedTo, share, amount: held * share,
    leaverAdjustment: Object.freeze(leaverAdjustmentOn(countedTo, walk)),
  });
}

/** A balance after some shares of it are taken, one after another. */
export function lessShares(
  balance: number, withdrawals: readonly Withdrawal[],
): number {
  return withdrawals.reduce((left, {share}) => left * (1 - share), balance);
}

/** The seed a walk opens from, less what was withdrawn at its own close:
 *  that share counts to the day the balance is as at, so no row of the walk
 *  holds it. */
export function withdrawnAtClose(
  seed: LedgerSeed, withdrawals: readonly Withdrawal[],
): LedgerSeed {
  const closes = schemeYearEndDate(seed.atSchemeYearEnd).getTime();
  const atClose = withdrawals
    .filter(({countedTo}) => countedTo.getTime() === closes);
  return atClose.length === 0
    ? seed
    : {...seed, opening: lessShares(seed.opening, atClose)};
}
