/**
 * The member's pension as a balance-forward periodic ledger.
 *
 *   closing(N) = [closing(N−1) × (1 + uplift(N)) + earned(N)
 *                − withdrawn(N)] × (1 + leaver(N))
 *
 * One uniform row per scheme year. `earned` is 0 in a gap in
 * service, `withdrawn` in a year with no partial retirement, and
 * `leaver` on every row but the one the member leaves in for good,
 * so there is no branch in the recurrence — only terms that are
 * usually the identity, the same trick as an uplift of zero.
 *
 * **No early or late factor is in it.** A factor is a drawing's, so
 * whoever prices the drawing applies it to what the walk holds that
 * day, and one pot can be priced at any drawing.
 *
 * **The order is load-bearing.** The pot is revalued FIRST and
 * the year's slice added after, so a slice earns no revaluation
 * in the scheme year it is earned. The other order overstates a
 * real statement by 3.2% while every internal test still passes.
 *
 * This is a READ MODEL, not a book of record: it is rebuilt from
 * source on every call, never stored, and every row is frozen at
 * construction.
 */

import {uplift} from '@casomoltd/paye-calc';
import {
  BeforeStatement, invariant, isBeforeStatement, STATEMENT_READS,
} from '../errors.js';
import type {StatementRead} from '../errors.js';
import {isoDateOf} from '../iso-date.js';
import {gapsIn} from '../span.js';
import type {Span} from '../span.js';
import {addedUp, basisOf, earningsByPart} from './earnings.js';
import type {EarningsBasis, PayIn, YearEarnings} from './earnings.js';
import {leaverAdjustmentOn} from './leaver.js';
import type {AppliedLeaverAdjustment} from './leaver.js';
import type {Prices} from './prices.js';
import {pointsToDecimal} from './prices.js';
import type {AppliedUplift, MemberPhase} from './uplift.js';
import {openingUpliftFor, phaseAt} from './uplift.js';
import {closesThePot} from './served.js';
import type {SchemeYearEnd} from './scheme-year.js';
import type {LedgerSeed} from './seed.js';
import {
  schemeYearAfter, schemeYearBefore, schemeYearEndDate, schemeYearEndFor,
} from './scheme-year.js';
import {answersFrom, firstWalkedYear} from './seed.js';
import {appliedTo, lessShares, withdrawnAtClose} from './withdrawals.js';
import type {AppliedWithdrawal, Withdrawal} from './withdrawals.js';

/** One scheme year, accounted for the way the scheme accounts
 * for it. Every field is nominal £/yr unless said otherwise. */
export interface LedgerYear {
  /** Scheme year END — 2026 for 2025/26. The same key the
   * revaluation table uses, so a row joins by value. */
  readonly schemeYearEnd: SchemeYearEnd;
  readonly phase: MemberPhase;
  /** Nominal pensionable pay for this year, or null when not
   * accruing, after any salary sacrifice. In a partial year this is
   * the PAY scaled by months worked, less the deductions of those
   * months — the 1/54 divisor is never pro-rated. */
  readonly pensionableEarnings: number | null;
  /** pensionableEarnings × `ACCRUAL_RATE`, or 0. */
  readonly earned: number;
  /**
   * Whether this year's earnings are the scheme's own figure or
   * ours. Sits BESIDE the uplift's provenance rather than
   * folded into it, because the two answer different questions:
   * this one is about the PAY, `uplift.from.si` about the RATE.
   *
   * It is the only knownness a projected row carries. Every
   * uplift after the seed is the caller's assumption, so
   * `uplift.from.si` is null on every row and no row is the
   * scheme's own record — the seed is the last figure that was.
   *
   * `assumed` where the caller gave one pay held flat in real terms,
   * which is `projectPension`'s case; a ledger reading a member's pay
   * path carries that year's basis instead — declared, contractual,
   * projected or reconstructed. `none` where nothing was earned,
   * which is the only case with nothing to be wrong about.
   */
  readonly earningsBasis: EarningsBasis;
  /** Brought INTO this year — last year's closing balance,
   * untouched. The whole banked pot, not a slice. */
  readonly opening: number;
  /** Applied at the START of this year, to the WHOLE opening
   * balance. Null for the first year of membership. */
  readonly uplift: AppliedUplift | null;
  /** opening × (1 + uplift), before this year's slice. */
  readonly revalued: number;
  /** On the row the member leaves in, the in-service rate for the
   *  months they served in it; null on every other row. */
  readonly leaverAdjustment: AppliedLeaverAdjustment | null;
  /** What partial retirements took out of the pot in the year, in date
   *  order; empty in a year with none. */
  readonly withdrawn: readonly AppliedWithdrawal[];
  /** The entitlement before any retirement factor, with what was
   *  withdrawn in the year still in it: (revalued + earned) × (1 + leaver
   *  adjustment) in a year with no withdrawal. */
  readonly accrued: number;
  /** What the next year opens on: `accrued` less what was withdrawn, a
   * partial retirement on the 1 April after it included. `closingAt` and
   * `atDate` still hold that part on 31 March. On the rows `projectPension`
   * reports, from its drawing on, it is the pension in payment, after the
   * factor. */
  readonly closing: number;
}

/** Named indices into the ledger, not stored copies of it. */
export interface MemberLedger {
  readonly years: readonly LedgerYear[];
  /** Closing balance in force at `date`, in this walk's own
   * money. Flat between steps, which is the whole point.
   *
   * ONE ruler per ledger: a walk is either the cash projection
   * or the today's-money one, and it reports in the money it
   * was built in. Pairing the two is the orchestrator's job —
   * see `pension-projection.ts` — because neither walk can see
   * the other.
   *
   * Before a statement's 31 March this and `accruedAt` throw
   * `BeforeStatement`: the statement gives no balance there. */
  atDate(date: Date): number;
  /** Closing balance at the end of a scheme year. The seed's own
   * year returns the seed balance: the walk starts after it, so
   * there is no row, but there is still an answer. A year before
   * it does the same for a walk that opens the membership, and
   * for a statement's walk throws `BeforeStatement`, as every
   * read before a statement does. */
  closingAt(schemeYearEnd: SchemeYearEnd): number;
  /** The ACCRUED entitlement at `date`, before any retirement
   * factor. The same as `atDate` on a walk, which applies none. On a
   * ledger `projectPension` reports, the two differ by the ERF or
   * LRF on the row of its drawing, and asking "what had they built
   * up" must not be answered with the reduced figure. */
  accruedAt(date: Date): number;
  /** What `accruedAt` gives at `date`, as the scheme has applied it by
   * then: the leaver index adjustment counts from the uplift that opens
   * the scheme year after the leaving, on that Order's date, where
   * `accruedAt` counts it from the last day of service. A tax year's
   * pension input reads this one, on a ledger with no drawing
   * (`member/input-period.ts`). */
  appliedAt(date: Date): number;
  /** The statement-shaped view: the years a member can lay
   * beside the paper. */
  earningsRows(): readonly LedgerYear[];
}

export interface LedgerRequest {
  readonly seed: LedgerSeed;
  /**
   * Pensionable pay in TODAY'S MONEY, per scheme year: `flatPay` holds
   * one figure every year, or a member's pay path gives each its own.
   *
   * Either way a year's slice is that year's pay / 54 in today's
   * money; what varies is only its expression in each year's own cash,
   * because a nominal model that froze pay in CASH while revaluing the
   * pot above CPI would count inflation twice.
   *
   * **Flat pay** is `projectPension`'s case: no
   * promotion, no progression. Anything that makes a year's slice
   * differ from the flat figure / 54 there is pay growth
   * arriving by accident — quote the figure at the statement date and
   * hold it flat in real terms FROM there, and the member collects a
   * 5.6% real pay rise. `earnings in today's money are pay / 54, every
   * year` is the invariant that catches it.
   *
   * **A pay path** is `memberBenefits`'s: each year's figure is the
   * path's, with its basis on the row.
   */
  readonly payIn: PayIn;
  /**
   * The last day of pensionable service, for good: null while the member
   * is still building. The year it falls in earns pay for the months
   * served to it and takes the leaver index adjustment; the first
   * increase after it is proportionate to the months since. A 31 March
   * date is a whole final year — see `rowFor`. One before the seed's close
   * is already in its balance, the leaver index adjustment included, so
   * the walk earns nothing and raises it as a leaver's from the start.
   */
  readonly exitDate: Date | null;
  /**
   * The spells of service the pot builds over, in date order, ending on
   * `exitDate` or still going where that is null. A gap between two earns
   * nothing and is revalued at the in-service rate, as service is: SI
   * 2015/94 Sch 9 para 18(2)(b) adjusts the account "as if the member had
   * continued as an active member during the break in service but had
   * received no pensionable earnings". Para 19 starts a new account after
   * a break of more than five years, which is a walk of its own, so no gap
   * here may be longer. Service before the walk opens is paid nothing, so
   * a member who left before it may give those spells or none.
   */
  readonly served: readonly Span[];
  /** The day the whole pot is drawn, or null where it is not. It names
   *  the phase of the years from it and changes no figure: a deferred
   *  pension and one in payment rise alike, and the factor is applied to
   *  what the walk holds that day, never inside it. */
  readonly drawnInFull: Date | null;
  /** What partial retirements take, in date order; empty for a member with
   *  none. One counted to a day before the seed's own close is already out
   *  of the balance the walk starts from. */
  readonly withdrawals: readonly Withdrawal[];
  readonly prices: Prices;
  /** Last scheme year to walk. */
  readonly through: SchemeYearEnd;
}

/** The context one row is walked in. */
interface RowContext {
  readonly year: SchemeYearEnd;
  readonly opening: number;
  readonly opensMembership: boolean;
  readonly req: LedgerRequest;
  /** Null while the member is still building. */
  readonly exitYear: SchemeYearEnd | null;
  /** Null where the pot is not drawn. */
  readonly drawnYear: SchemeYearEnd | null;
}

/**
 * Walk a pot year by year from its seed. A year whose sacrifice is larger
 * than its pay throws RangeError, and one that a partial retirement and then
 * a sacrifice leave below nothing is returned as it stands: whoever asked for
 * the withdrawals refuses that, as a member's benefits do.
 */
export function buildLedger(req: LedgerRequest): MemberLedger {
  const {exitDate, drawnInFull, through} = req;
  const seed = withdrawnAtClose(req.seed, req.withdrawals);
  refuseServiceOfAnotherWalk(exitDate, req.served);
  const exitYear = exitDate === null ? null : schemeYearEndFor(exitDate);
  const drawnYear = drawnInFull === null
    ? null
    : schemeYearEndFor(drawnInFull);

  const years: LedgerYear[] = [];
  let opening = seed.opening;
  for (let year = firstWalkedYear(seed); year <= through;
    year = schemeYearAfter(year)) {
    const row = rowFor({
      year,
      opening,
      /* No uplift opens a walk that opens the MEMBERSHIP: there
         is no banked balance to revalue. Read off the seed's
         own content — `accruingFrom` is a date only when service
         begins inside the first walked year — never off which
         route produced it, which the seed's own doc forbids
         anything downstream from asking. */
      opensMembership: years.length === 0 && seed.accruingFrom !== null,
      req, exitYear, drawnYear,
    });
    years.push(row);
    opening = row.closing;
  }

  return readerOver(Object.freeze(years), req.seed, seed.opening);
}

/**
 * The pension at a drawing in full, before its factor, read off the row
 * the drawing falls in: what that row closes on, after any part taken
 * earlier in the year.
 *
 * There is no such row when the drawing falls at or before the seed's
 * own year end — a member handing over a balance and drawing it the
 * same day — and there is still an answer: the balance they handed
 * over.
 */
export function atDrawing(ledger: MemberLedger, drawing: Date): number {
  const row = ledger.years.find(
    (r) => r.schemeYearEnd === schemeYearEndFor(drawing),
  );
  return row === undefined ? ledger.accruedAt(drawing) : leftIn(row);
}

/**
 * The whole pot as a partial retirement counted to `countedTo` finds it: a
 * withdrawal of all of it. What was banked by then, "the opening balance
 * ... and the index adjustment for that opening balance" with the year's
 * pension to that day (SI 2015/94 Sch 9 para 29(2), SA-136). Throws
 * `BeforeStatement` for a day before the statement the walk starts from.
 */
export function wholePotOn(
  req: Omit<LedgerRequest, 'through'>, countedTo: Date,
): AppliedWithdrawal {
  const whole: Withdrawal = {countedTo, share: 1};
  const through = schemeYearEndFor(countedTo);
  const row = buildLedger({
    ...req, withdrawals: [...req.withdrawals, whole], through,
  }).years.at(-1);
  if (row !== undefined) {
    const taken = row.withdrawn.at(-1);
    invariant(taken !== undefined, 'a withdrawal its own year does not hold');
    return taken;
  }
  // No row: the day is the seed's own close, and the pot what it states.
  const held = buildLedger({...req, through}).accruedAt(countedTo);
  return appliedTo(held, whole, req);
}

/** What a row holds once the year's withdrawals are out of it, before any
 *  retirement factor. Not `closing`, which carries the factor on the rows
 *  `projectPension` reports. */
function leftIn(row: LedgerYear): number {
  return row.accrued - takenIn(row);
}

/** What partial retirements took in a row's year. */
function takenIn({withdrawn}: Pick<LedgerYear, 'withdrawn'>): number {
  return withdrawn.reduce((sum, {amount}) => sum + amount, 0);
}

/** What a row's close has lost and the pot still held on `date`: a partial
 *  retirement on 1 April counts to 31 March, so it is in that year's row, and
 *  the pot is whole until the day itself. */
function takenAfter({withdrawn}: LedgerYear, date: Date): number {
  return takenIn({
    withdrawn: withdrawn.filter(({countedTo}) => countedTo >= date),
  });
}

/** Refuse service that is not one pot's, or does not end on the exit date:
 *  the two state one fact, the last day, and a walk told two answers would
 *  pay for one and leave on the other. */
function refuseServiceOfAnotherWalk(
  exitDate: Date | null, served: readonly Span[],
): void {
  const last = served.at(-1);
  if (last === undefined) return;
  const exit = exitDate === null ? null : isoDateOf(exitDate);
  invariant(
    last.to === exit,
    `service to ${String(last.to)}, leaving on ${String(exit)}`,
  );
  invariant(
    !gapsIn(served).some(closesThePot),
    'a gap of more than five years, which starts a pot of its own',
  );
}

/** `amount` grown by a rate in percentage points. */
function grownBy(amount: number, points: number): number {
  return uplift(amount, pointsToDecimal(points));
}

/** One row: revalue the pot, add the year's slice, take out any partial
 * retirement's share, then the leaver adjustment if this is the year the
 * member leaves in. */
function rowFor(ctx: RowContext): LedgerYear {
  const {year, opening} = ctx;
  const phase = phaseAt(year, ctx.exitYear, ctx.drawnYear);
  const uplift = upliftOpening(ctx);
  const revalued = grownBy(opening, uplift?.percent ?? 0);

  const withdrawals = ctx.req.withdrawals
    .filter(({countedTo}) => schemeYearEndFor(countedTo) === year);
  const parts = earningsByPart(
    {year, phase}, ctx.req, withdrawals.map(({countedTo}) => countedTo));
  const earnings = addedUp(parts);
  const leaverAdjustment = leaverAdjustmentIn(ctx);
  const {left, withdrawn} = drawnDown(ctx.req, revalued, {withdrawals, parts});
  const closing = grownBy(left, leaverAdjustment?.percent ?? 0);

  return Object.freeze({
    schemeYearEnd: year,
    phase,
    pensionableEarnings: earnings.pensionableEarnings,
    earned: earnings.earned,
    earningsBasis: basisOf(earnings),
    opening,
    uplift: frozenOrNull(uplift),
    revalued,
    leaverAdjustment: frozenOrNull(leaverAdjustment),
    withdrawn: Object.freeze(withdrawn),
    accrued: closing + takenIn({withdrawn}),
    closing,
  });
}

/**
 * A year's balance with each partial retirement's share taken out of it, in
 * date order. A share is of the pot on its day: the raised opening and the
 * pay to then, less what an earlier one took. Pay after it is banked whole.
 * `parts` has what was earned by each, then what was earned after them all.
 */
function drawnDown(
  req: LedgerRequest, revalued: number,
  {withdrawals, parts}: {
    readonly withdrawals: readonly Withdrawal[];
    readonly parts: readonly YearEarnings[];
  },
): {left: number; withdrawn: AppliedWithdrawal[]} {
  const withdrawn: AppliedWithdrawal[] = [];
  let left = revalued;
  parts.forEach(({earned}, i) => {
    left += earned;
    const withdrawal = withdrawals.at(i);
    if (withdrawal === undefined) return;
    const applied = appliedTo(left, withdrawal, req);
    withdrawn.push(applied);
    left -= applied.amount;
  });
  return {left, withdrawn};
}

/** The uplift opening a row's year; null on the first row of a walk
 *  that opens the membership. */
function upliftOpening(
  {opensMembership, year, req}: RowContext,
): AppliedUplift | null {
  /* The rate is `openingUpliftFor`'s answer, never assembled
     here: the seed inverts this exact step, and the two must ask
     one function rather than each name the phase, the year and
     the series for themselves. */
  return opensMembership
    ? null
    : openingUpliftFor(schemeYearBefore(year), req.exitDate, req.prices);
}

/** The leaver index adjustment on the row the member leaves in for good;
 *  null on every other, the year of a break they came back from among
 *  them. It applies to the whole accrued balance, the final part-year's
 *  slice included (Sch 9 paras 5 and 28(2)). */
function leaverAdjustmentIn(
  {year, exitYear, req}: RowContext,
): AppliedLeaverAdjustment | null {
  return req.exitDate === null || year !== exitYear
    ? null
    : leaverAdjustmentOn(req.exitDate, req);
}

/** A row's part, frozen, so it cannot be rewritten through the row. */
function frozenOrNull<T extends object>(part: T | null): Readonly<T> | null {
  return part === null ? null : Object.freeze(part);
}

/** A year's revalued balance with its slice, less what was withdrawn: what
 * the scheme holds until it applies a leaver adjustment, and on every
 * other row the figure it closes on. */
function bankedIn(row: LedgerYear): number {
  return row.revalued + row.earned - takenIn(row);
}

/**
 * When a row's accrual is settled: the scheme year end, or for the
 * row a member leaves in, the last day of service. Never before that
 * row's own April uplift, which the accrued figure already carries:
 * a member leaving on 3 April 2025 is read after the 6 April Order.
 */
function settlementOf(row: LedgerYear): Date {
  const leftOn = row.leaverAdjustment?.on;
  if (leftOn === undefined) return schemeYearEndDate(row.schemeYearEnd);
  const upliftOn = row.uplift?.appliedOn;
  return upliftOn !== undefined && upliftOn > leftOn ? upliftOn : leftOn;
}

/** Refuse `read` on `date` where it falls before a statement's 31 March,
 * which gives no balance there: the one estimate of those years is
 * `estimateHistory`'s, never this walk's. A seed that answers before
 * itself refuses nothing. */
function refuseBeforeStatement(
  seed: LedgerSeed, date: Date, read: StatementRead,
): void {
  const from = answersFrom(seed);
  if (from === null) return;
  if (isBeforeStatement(date, from)) throw new BeforeStatement(read, date, from);
}

/**
 * The read side, over rows already walked.
 *
 * Separated from the walk because they are different jobs: one
 * produces the record, the other answers questions of it. Also
 * keeps each honest about its own complexity. `projectPension` reads
 * its own rows, the factor on them, through this too.
 *
 * `opened` is what the walk opened on: the seed's balance, less what a
 * partial retirement the day after it took.
 */
export function readerOver(
  frozen: readonly LedgerYear[],
  seed: LedgerSeed,
  opened = seed.opening,
): MemberLedger {

  /** The earliest date this ledger can answer for: the close of
   * the year its seed sits at. */
  const startsAt = schemeYearEndDate(seed.atSchemeYearEnd);

  /**
   * Asked about a date BEFORE the ledger begins, a walk that
   * opens the membership answers at its beginning, where it held
   * nothing; a statement's walk refuses, per the seed.
   */
  const answerableAt = (date: Date): Date => {
    refuseBeforeStatement(seed, date, STATEMENT_READS.balance);
    return date < startsAt ? startsAt : date;
  };

  /** Replay the steps up to `date`, each settled row read by `settled`.
   * A row the member leaves in settles on the last day of service, not
   * at its scheme year end. */
  const walkTo = (
    date: Date, settled: (row: LedgerYear) => number,
  ): number => {
    let value = date > startsAt ? opened : seed.opening;
    for (const row of frozen) {
      if (row.uplift !== null && row.uplift.appliedOn <= date) {
        value = row.revalued;
      }
      // A withdrawal comes out the day after the one it counts to. The
      // year's slice isn't in the balance read before the year closes, so
      // the share is taken off that balance and not as the row's amount.
      value = lessShares(
        value, row.withdrawn.filter(({countedTo}) => countedTo < date));
      if (settlementOf(row) <= date) {
        value = settled(row) + takenAfter(row, date);
      }
    }
    return value;
  };

  return Object.freeze({
    years: frozen,
    atDate: (date: Date) => walkTo(answerableAt(date), (row) => row.closing),
    // Before any factor: the row of `projectPension`'s drawing has one.
    accruedAt: (date: Date) => walkTo(answerableAt(date), leftIn),
    // The row the member leaves in, before its leaver adjustment: the next
    // row opens on the adjusted balance, so its uplift brings it in.
    appliedAt: (date: Date) =>
      walkTo(answerableAt(date), bankedIn),
    closingAt(schemeYearEnd: SchemeYearEnd): number {
      if (schemeYearEnd <= seed.atSchemeYearEnd) {
        refuseBeforeStatement(
          seed, schemeYearEndDate(schemeYearEnd), STATEMENT_READS.yearClose);
        return seed.opening;
      }
      const row = frozen.find((r) => r.schemeYearEnd === schemeYearEnd);
      invariant(
        row !== undefined,
        `scheme year ${schemeYearEnd} is beyond the walk`,
      );
      return row.closing + takenAfter(row, schemeYearEndDate(schemeYearEnd));
    },
    earningsRows: () =>
      frozen.filter((row) => row.pensionableEarnings !== null),
  });
}
