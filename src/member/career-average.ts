/**
 * What a career average pot is worth to a member: the 2015 Section's own,
 * or a remedy window's on its rules. Drawn whole or in part, an award;
 * undrawn, its walk, and the curve over it. All of it reads the member as
 * `built.ts` derived them, and the pot as `pots.ts` did.
 */
import {uplift} from '@casomoltd/paye-calc';
import {dayBefore, earliest, latest} from '../dates.js';
import {FACTOR_APPLIES, factored} from '../factor-basis.js';
import {isoToDate} from '../iso-date.js';
import type {PayPath} from '../pay-path.js';
import {normalPensionAge} from '../pension/ages.js';
import {buildCurve, walkThrough} from '../pension/curve.js';
import type {FactoredDrawing} from '../pension/curve.js';
import type {PayIn} from '../pension/earnings.js';
import {estimateHistory} from '../pension/history.js';
import type {EstimatedHistory} from '../pension/history.js';
import {atDrawing, buildLedger, wholePotOn} from '../pension/ledger.js';
import type {LedgerRequest, MemberLedger} from '../pension/ledger.js';
import {moneyAt} from '../pension/money.js';
import type {ProjectionMoney} from '../pension/money.js';
import {pointsToDecimal} from '../pension/prices.js';
import type {Prices} from '../pension/prices.js';
import {
  schemeYearAfter, schemeYearBefore, schemeYearEndDate, schemeYearEndFor,
} from '../pension/scheme-year.js';
import type {SchemeYearEnd} from '../pension/scheme-year.js';
import {factor2015} from '../sections/section-2015.js';
import type {Built, CashRun} from './built.js';
import type {Pot} from './pots.js';
import {ACCRUALS, PERIOD_KINDS, SECTIONS} from './types.js';
import type {Award, RulerLedgers, Section2015Walk} from './types.js';

/** One walk: a pot, its seed the same in both price series, and the run
 *  whose pay it banks. The series it walks in is not held here, and no
 *  caller passes one: `accruedLedger` reads the run's own, and
 *  `todaysLedger` the member's today's-money series. */
interface Walk {
  readonly pot: Pot;
  readonly run: CashRun;
}

/** How far a pot is walked, and the day it is drawn in full, or null. */
interface Reach {
  readonly drawnInFull: Date | null;
  readonly through: SchemeYearEnd;
}

/** Part of a pot, taken in a partial retirement on `on`. */
interface PartTaken {
  readonly on: Date;
  readonly share: number;
}

/** A career average award, which always carries its walk. */
type CareerAward = Award & {readonly ledgers: RulerLedgers};

/** A career average award over one whole pot drawn on `on`, walked in both
 *  rulers. */
export function careerAward(
  b: Built, pot: Pot, on: Date,
): CareerAward {
  const ledgers = ledgersOf(b, pot, on);
  return awardOver(b, pot, ledgers, moneyAt({
    nominal: atDrawing(ledgers.cash, on),
    real: atDrawing(ledgers.todaysMoney, on),
  }, on));
}

/**
 * The yearly pension a share of a pot pays from `on`, before any factor: the
 * share of the pot on the day before and the leaver index adjustment for it,
 * as a leaving that day would carry (SI 2015/94 reg 85(2) and Sch 9 para 7,
 * SA-136).
 */
export function careerPartPension(
  b: Built, pot: Pot, {on, share}: PartTaken,
): ProjectionMoney {
  const walk: Walk = {pot, run: b.run};
  const paidIn = (ruler: Prices) => {
    const {amount, leaverAdjustment} = wholePotOn(
      requestIn(ruler, walk, null), dayBefore(on));
    return uplift(amount * share, pointsToDecimal(leaverAdjustment.percent));
  };
  return moneyAt({
    nominal: paidIn(b.run.prices), real: paidIn(b.todaysPrices),
  }, on);
}

/** A career average award over the share of a pot a partial retirement on
 *  `on` takes, with the pot walked on without it. */
export function careerPartAward(
  b: Built, pot: Pot, {on, share}: PartTaken,
): CareerAward {
  const without: Pot = {
    ...pot,
    withdrawals: [...pot.withdrawals, {countedTo: dayBefore(on), share}],
  };
  return awardOver(b, pot, ledgersOf(b, without, null),
    careerPartPension(b, pot, {on, share}));
}

/** What some undrawn pots hold today between them, a year, in today's
 *  money. */
export function accruedToday(b: Built, pots: readonly Pot[]): number {
  const {today} = b;
  const reach = {
    drawnInFull: null, through: schemeYearAfter(schemeYearEndFor(today)),
  };
  return pots.reduce((sum, pot) => sum
    + todaysLedger(b, {pot, run: b.run}, reach).accruedAt(today), 0);
}

/** A pot's walk in cash and in today's money, drawn in full on
 *  `drawnInFull` or not at all, as far as the curve reads it. */
export function ledgersOf(
  b: Built, pot: Pot, drawnInFull: Date | null,
): RulerLedgers {
  const w: Walk = {pot, run: b.run};
  const reach = {
    drawnInFull,
    through: walkThrough(lastEventOf(b, pot, drawnInFull), b.npaOn),
  };
  return {
    cash: accruedLedger(w, reach), todaysMoney: todaysLedger(b, w, reach),
  };
}

/** A pot's balance, with its estimated run-up before a statement and the
 *  curve over both, drawn in full or still held. */
export function section2015(
  b: Built, pot: Pot, ledgers: RulerLedgers, drawn: FactoredDrawing | null,
): Section2015Walk {
  const {periods: [{kind}], seed, lastDay} = pot;
  // A statement is refused where there are two pots, so the one pot is the
  // one it covers. It leaves a remedy window out.
  const [statedPot] = b.pots2015;
  const stated = b.member.statement !== null && kind === PERIOD_KINDS.ordinary;
  const historyIn = (prices: Prices) =>
    !stated
      ? null
      : estimateHistory({
        served: statedPot,
        statedBalance: seed.opening,
        statementSchemeYearEnd: seed.atSchemeYearEnd,
        prices,
      });
  const cashHistory = historyIn(b.run.prices);
  const todaysHistory = historyIn(b.todaysPrices);
  const run = (ledger: MemberLedger, history: EstimatedHistory | null) => ({
    today: b.today, dateOfBirth: b.born, exitDate: lastDay, drawn,
    lastEvent: lastEventOf(b, pot, drawn?.on ?? null),
    npa: normalPensionAge(b.born), ledger, history,
    curveFrom: earliest(
      b.today,
      schemeYearEndDate(history === null
        ? seed.atSchemeYearEnd
        : schemeYearBefore(history.from)),
    ),
  });
  return {
    ledgers,
    estimatedHistory: todaysHistory,
    curve: buildCurve(
      run(ledgers.cash, cashHistory), run(ledgers.todaysMoney, todaysHistory),
    ),
  };
}

/** A career average walk in cash: the series the walk's own run was built
 *  on. */
export function accruedLedger(w: Walk, reach: Reach): MemberLedger {
  return walkIn(w.run.prices, w, reach);
}

/** The same walk in today's money, the one ruler a run's path is read
 *  against besides its own. */
function todaysLedger(b: Built, w: Walk, reach: Reach): MemberLedger {
  return walkIn(b.todaysPrices, w, reach);
}

/** A career average walk over a pot, accruing only in its periods, in
 *  `ruler`. Private to the two named walks above, which are the only
 *  series a walk is read in. */
function walkIn(
  ruler: Prices, walk: Walk, {drawnInFull, through}: Reach,
): MemberLedger {
  const ledger = buildLedger({
    ...requestIn(ruler, walk, drawnInFull), through,
  });
  refusePotBelowNothing(ledger);
  return ledger;
}

/**
 * Refuse a pot that a salary sacrifice took below nothing after a partial
 * retirement. A year's sacrifice is set against the whole year's pay, so
 * that can cover it where the pay after the cut doesn't, and a partial
 * retirement can have taken the rest. `buildLedger` doesn't refuse it, since
 * `wholePotOn` reads a walk with all of a pot taken that the member still
 * has some of.
 */
function refusePotBelowNothing({years}: MemberLedger): void {
  const row = years.find(({closing}) => closing < 0);
  if (row !== undefined) {
    throw new RangeError(`${row.schemeYearEnd} closes a 2015 Section pot on `
      + `${row.closing}: its salary sacrifice is more than the pay after a `
      + 'partial retirement');
  }
}

/** What a walk over a pot is told, but for how far it goes. */
function requestIn(
  ruler: Prices, {pot, run}: Walk, drawnInFull: Date | null,
): Omit<LedgerRequest, 'through'> {
  return {
    seed: pot.seed,
    payIn: payInside(run.payPath, pot),
    exitDate: pot.lastDay,
    served: pot.served,
    drawnInFull,
    withdrawals: pot.withdrawals,
    prices: ruler,
  };
}

/** Pay for the scheme years from the first of a pot's periods to the last;
 *  none outside them. Which months of those years are paid is the walk's,
 *  off the service. */
function payInside(payPath: PayPath, {periods}: Pot): PayIn {
  const first = schemeYearEndFor(isoToDate(periods[0].span.from));
  const to = periods.at(-1)?.span.to ?? null;
  const last = to === null ? null : schemeYearEndFor(isoToDate(to));
  return (year, paid) => (year >= first && (last === null || year <= last)
    ? payPath.payForMonths(year, paid)
    : null);
}

/**
 * The last thing to happen to a pot, which its walk and its curve run on
 * from: the drawing or, where it isn't drawn, the latest of the last partial
 * retirement, the last return, the last day served and today. So someone
 * years past their pension age still sees what they hold, and what is still
 * to come.
 */
function lastEventOf(
  {today}: Built, {served, lastDay, withdrawals}: Pot,
  drawnInFull: Date | null,
): Date {
  return drawnInFull ?? latest(
    today,
    ...(lastDay === null ? [] : [lastDay]),
    ...served.map(({from}) => isoToDate(from)),
    ...withdrawals.map(({countedTo}) => countedTo),
  );
}

/** A career average award of `pension` a year before its factor. It pays
 *  no automatic lump sum. It is the 2015 Section's whichever section holds
 *  its periods, as a remedy window's are a legacy section's: the 2015 rules
 *  say when and how it is drawn (`windowIs2015`). */
function awardOver(
  b: Built, {periods}: Pot, ledgers: RulerLedgers, pension: ProjectionMoney,
): CareerAward {
  const on = pension.asAt;
  return {
    section: SECTIONS.s2015,
    periods,
    pension: factored(
      pension, factor2015(b.born, on, FACTOR_APPLIES.pension)),
    automaticLumpSum: factored(moneyAt({nominal: 0, real: 0}, on), null),
    ledgers,
    provenance: {accrual: ACCRUALS.careerAverage},
  };
}
