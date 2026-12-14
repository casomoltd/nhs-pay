/**
 * The balance-forward ledger.
 *
 * Synthetic pay throughout; no figure from any member's
 * statement appears here. No published rate either: a
 * projection revalues at the caller's assumption on every row,
 * so the rates below are that assumption and nothing else.
 */

import {describe, expect, it} from 'vitest';
import {unbrokenLedger} from './helpers.js';
import {flatPay} from '../src/pension/earnings.js';
import {buildLedger} from '../src/pension/ledger.js';
import type {LedgerYear} from '../src/pension/ledger.js';
import {createPrices} from '../src/pension/prices.js';
import {yearlyAccrual} from '../src/pension-projection.js';
import {
  schemeYearEnd, schemeYearEndDate, schemeYearEndFor,
} from '../src/pension/scheme-year.js';
import {seedFromJoinDate, seedFromStatement} from '../src/pension/seed.js';
import {servedThroughout} from '../src/pension/served.js';
import type {AppliedWithdrawal} from '../src/pension/withdrawals.js';

const TODAY = new Date(2026, 7, 19);
const prices = createPrices(0.02, TODAY);
const SALARY = 54_000;

/** Active throughout, retiring far enough out to stay clear.
 * The CPI assumption is a parameter because "flat" is a claim
 * only today's money can make: at 2% a deferred balance still
 * climbs in cash. Left out, the walk uses the shared `prices`. */
const walk = (
  through: number, exitDate: Date, assumedCpi?: number,
) => unbrokenLedger({
  seed: seedFromStatement(1000, schemeYearEnd(2025)),
  payIn: flatPay(SALARY),
  exitDate,
  drawnInFull: new Date(2045, 0, 1),
  prices: assumedCpi === undefined
    ? prices
    : createPrices(assumedCpi, TODAY),
  through: schemeYearEnd(through),
});

const payIn = (year: number) =>
  prices.payAt(SALARY, schemeYearEndDate(schemeYearEnd(year)));

/**
 * The share of the first April increase after leaving, for each exit
 * the sweep uses, counted by hand (HM Treasury's Pensions Increase
 * tables: the months the pension has run by 6 April, a part month of
 * 16 days or more counting as one). A 31 March leaver's pension
 * begins 1 April, five days before: nothing. One leaving 31 October
 * 2030 begins 1 November, 5 months 5 days before: five twelfths. One
 * leaving 1 January 2040 begins 2 January, 3 months 4 days before:
 * three twelfths.
 */
const FIRST_INCREASE_SHARE: ReadonlyMap<string, number> = new Map([
  ['03-31', 0], ['2030-10-31', 5 / 12], ['2040-01-01', 3 / 12],
]);

/** The rate a sweep row carries: the in-service 3.5 while active, and
 *  2.0 once left, the first April after leaving taking its share. */
const sweepRate = (row: LedgerYear, exitDate: Date): number => {
  if (row.phase === 'active') return 3.5;
  const firstAfterLeaving =
    row.schemeYearEnd === schemeYearEndFor(exitDate) + 1;
  if (!firstAfterLeaving) return 2;
  const y = exitDate.getFullYear();
  const md = `${String(exitDate.getMonth() + 1).padStart(2, '0')}-`
    + String(exitDate.getDate()).padStart(2, '0');
  const share = FIRST_INCREASE_SHARE.get(md)
    ?? FIRST_INCREASE_SHARE.get(`${y}-${md}`);
  if (share === undefined) throw new Error(`no share for ${md} ${y}`);
  return 2 * share;
};

/** The row for a scheme year the test needs to exist. */
const rowEnding = (rows: readonly LedgerYear[], year: number): LedgerYear => {
  const row = rows.find((r) => r.schemeYearEnd === year);
  if (!row) throw new Error(`no row for the year to March ${year}`);
  return row;
};

describe('the recurrence', () => {
  it('revalues the pot, THEN adds the year\'s slice', () => {
    // The pot is revalued before the year's slice is added: the
    // other order credits each slice with a year of revaluation it
    // has not earned, and overstates a statement by that year's
    // rate.
    const [y2026] = walk(2026, new Date(2040, 0, 1)).years;
    // The assumption, at the active rate: 2.0 + 1.5 = 3.5%. The
    // 2025 Order legislated 3.2% for this very year and does not
    // appear, which is the rule the sweep below states.
    const revalueThenAdd = 1000 * 1.035 + payIn(2026) / 54;
    expect(y2026.closing).toBeCloseTo(revalueThenAdd, 9);

    // Name the rejected order explicitly, so a regression has
    // to disagree with a number that is written down.
    const addThenRevalue = (1000 + payIn(2026) / 54) * 1.035;
    expect(y2026.closing).not.toBeCloseTo(addThenRevalue, 6);
  });

  it('carries each closing balance into the next opening', () => {
    const rows = walk(2027, new Date(2040, 0, 1)).years;
    expect(rows).toHaveLength(2);
    expect(rows[1].opening).toBe(rows[0].closing);
    expect(rows[1].revalued).toBeCloseTo(
      rows[0].closing * (1 + (rows[1].uplift?.percent ?? Number.NaN) / 100), 9,
    );
  });

  it('reads no published rate, on any row of any walk', () => {
    /* THE rule, held as a property rather than a fixture. Every
       uplift after the seed is the caller's assumption: for a
       year the table plainly covers as readily as one it does
       not, for the row acting on a member's own stated figure as
       readily as one built on a guessed slice, and for a leaver
       as readily as someone still paying in.

       An Order is a NOMINAL rate, and today's money is this same
       model at an assumption of zero. One applied inside that
       run puts a whole year of CPI into a reading defined to
       hold none, sized by whichever September CPI attached to
       the statement the member happened to type in.

       Swept, not sampled. The exception a reader is tempted to
       carve out is a SINGLE row — the one acting on the stated
       figure, which looks checkable and is not — so a fixture
       aimed at any other row would never see it come back.

       The application DATE is the table's: 1 April through 2022,
       6 April after. When the pot moves is a different question
       from what it moves by. */
    const THROUGH = schemeYearEnd(2040);
    /** Every year a statement might close on, from the scheme's
     * first uplift to the last one published. */
    const STATED_YEARS = Array.from(
      {length: 2026 - 2016 + 1}, (_, i) => 2016 + i,
    );
    /** Three exits per seed: leaving the moment the statement
     * closes, leaving mid-year later on, and still paying in at
     * the end of the walk. */
    const exitsFor = (stated: number) => [
      new Date(stated, 2, 31),
      new Date(2030, 9, 31),
      new Date(2040, 0, 1),
    ];

    const phases = new Set<string>();
    let rows = 0;
    for (const stated of STATED_YEARS) {
      for (const exitDate of exitsFor(stated)) {
        const ledger = unbrokenLedger({
          seed: seedFromStatement(1000, schemeYearEnd(stated)),
          payIn: flatPay(SALARY),
          exitDate,
          drawnInFull: new Date(2035, 0, 1),
          prices,
          through: THROUGH,
        });
        for (const row of ledger.years) {
          const where = `stated ${stated}, exit `
            + `${exitDate.getFullYear()}, year ${row.schemeYearEnd}`;
          expect(row.uplift, where).not.toBeNull();
          expect(row.uplift?.from.si, where).toBeNull();
          /* The RATE as well as the label, because either can be
             right while the other is the Order's. A reader
             handing back the table's September CPI for a
             published year while still calling the figure
             unsourced leaves `si` null on every row here and
             passes — and gives a member with a 2024 statement
             8.2% on their first step, which is the whole defect
             this sweep exists to stop.

             2.0% is the caller's assumption, with the scheme's
             1.5 points added while they are paying in. */
          expect(row.uplift?.percent, where)
            .toBeCloseTo(sweepRate(row, exitDate), 9);
          expect(row.leaverAdjustment?.from.si ?? null, where)
            .toBeNull();
          phases.add(row.phase);
          rows += 1;
        }
      }
    }
    // The sweep covered the ground it claims to: a silently
    // short loop would otherwise pass for the wrong reason.
    expect(phases).toEqual(
      new Set(['active', 'deferred', 'inPayment']),
    );
    /* The sweep's size, counted from its own shape rather than
       typed as a floor: a walk seeded at 31 March `stated` opens
       at `stated + 1` and runs to THROUGH, so it holds
       `THROUGH - stated` rows, and every seed is walked against
       every exit. Σ(2040 − stated) × 3 = 627, pinned both ways
       so neither a short walk nor a trimmed sweep can pass. */
    const expectedRows = STATED_YEARS.reduce(
      (total, stated) =>
        total + (THROUGH - stated) * exitsFor(stated).length,
      0,
    );
    expect(expectedRows).toBe(627);
    expect(rows).toBe(expectedRows);

    // And the estimation route, which has no stated figure for
    // an Order to act on at all. Its first row carries no
    // uplift; every row after is the assumption like the rest.
    const fromJoin = unbrokenLedger({
      seed: seedFromJoinDate(new Date(2016, 3, 1)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2030, 9, 31),
      drawnInFull: new Date(2035, 0, 1),
      prices,
      through: schemeYearEnd(2040),
    }).years;
    expect(fromJoin[0].uplift).toBeNull();
    for (const row of fromJoin.slice(1)) {
      expect(row.uplift?.from.si, `join, year ${row.schemeYearEnd}`)
        .toBeNull();
    }
  });

  it('opens year N with the rate labelled N−1', () => {
    // SI 2016/438, applied 1 April 2016, opens the year ending
    // 31 March 2017. The off-by-one is the scheme's, and it is
    // independent of where the rate comes from: an entry is
    // labelled by the year that just closed, and the pot moves
    // on that year's own April — the 6th from 2023, read off the
    // table rather than assumed.
    const rows = walk(2026, new Date(2040, 0, 1)).years;
    expect(rows[0].uplift?.from.schemeYearEnd).toBe(2025);
    expect(rows[0].uplift?.appliedOn).toEqual(new Date(2025, 3, 6));
  });
});

describe('phases and their rules', () => {
  it('switches to the floored rule once deferred', () => {
    // Exit in 2026; 2028 is squarely deferred, so its uplift is
    // CPI itself with no 1.5 added.
    const deferred = rowEnding(walk(2028, new Date(2026, 2, 31)).years, 2028);
    expect(deferred.phase).toBe('deferred');
    // Beyond the published table, so the assumption: 2.0%.
    expect(deferred.uplift?.percent).toBeCloseTo(2, 9);
    expect(deferred.uplift?.from.si).toBeNull();
    expect(deferred.pensionableEarnings).toBeNull();
    expect(deferred.earned).toBe(0);
  });

  it('splits a mid-year leaver\'s year between the two rates', () => {
    // Leaves 31 October 2026: 1 April to the end of 31 October is
    // seven months, so Sch 9 para 3 gives seven twelfths of the
    // in-service rate on the last day, (2.0 + 1.5) × 7/12. The
    // pension begins 1 November, which is 5 months 5 days before
    // 6 April 2027, so that April's increase is five twelfths of
    // the deferred rate, 2.0 × 5/12. The April after is whole.
    const rows = walk(2029, new Date(2026, 9, 31)).years;
    const left = rowEnding(rows, 2027);
    expect(left.leaverAdjustment?.months).toBe(7);
    expect(left.leaverAdjustment?.percent).toBeCloseTo(3.5 * 7 / 12, 9);
    expect(left.leaverAdjustment?.on)
      .toEqual(new Date(2026, 9, 31));
    expect(rowEnding(rows, 2028).uplift?.percent).toBeCloseTo(2 * 5 / 12, 9);
    expect(rowEnding(rows, 2029).uplift?.percent).toBeCloseTo(2, 9);
  });

  it('matches HM Treasury\'s 2026 multipliers for a first increase',
    () => {
      // Annex B of the 2026 Pensions Increase tables, at the year's
      // 3.8%: a preserved pension begun 22 April to 21 May 2025 is
      // multiplied by 1.0348 on 6 April 2026, and one begun 22
      // February to 21 March 2026 by 1.0032. Leaving 28 April 2025
      // and 28 February 2026 begins a pension in each band.
      for (const [left, multiplier] of [
        [new Date(2025, 3, 28), 1.0348], [new Date(2026, 1, 28), 1.0032],
      ] as const) {
        const first = rowEnding(walk(2027, left, 0.038).years, 2027);
        expect(1 + (first.uplift?.percent ?? 0) / 100, `${left}`)
          .toBeCloseTo(multiplier, 4);
      }
    });

  it('pays for exactly the months the adjustment counts', () => {
    // One count serves both, at every exit, so the two cannot drift.
    for (const day of [
      new Date(2026, 3, 10), new Date(2026, 6, 20),
      new Date(2026, 11, 31), new Date(2027, 2, 31),
    ]) {
      const left = rowEnding(walk(2027, day).years, 2027);
      const months = left.leaverAdjustment?.months ?? Number.NaN;
      expect(left.pensionableEarnings, `${day}`)
        .toBeCloseTo(payIn(2027) * months / 12, 9);
    }
  });

  it('reads a leaver of 1 to 5 April after that April\'s Order', () => {
    // Leaving 3 April 2025, the row already carries the 6 April 2025
    // uplift, so the balance it settles to is read from the 6th.
    const ledger = unbrokenLedger({
      seed: seedFromStatement(1000, schemeYearEnd(2024)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2025, 3, 3),
      drawnInFull: new Date(2045, 0, 1),
      prices,
      through: schemeYearEnd(2026),
    });
    const left = rowEnding(ledger.years, 2026);
    expect(left.uplift?.appliedOn).toEqual(new Date(2025, 3, 6));
    expect(ledger.accruedAt(new Date(2025, 3, 3)))
      .toBeCloseTo(ledger.closingAt(schemeYearEnd(2025)), 9);
    expect(ledger.accruedAt(new Date(2025, 3, 6)))
      .toBeCloseTo(left.accrued, 9);
  });

  it('floors a leaver adjustment at zero', () => {
    // Sch 9 para 3(2A): a negative adjustment is taken as zero.
    // At −3% CPI the in-service rate is −1.5%.
    const rows = walk(2027, new Date(2027, 2, 31), -0.03).years;
    const left = rowEnding(rows, 2027);
    expect(left.leaverAdjustment?.percent).toBe(0);
    expect(left.accrued).toBeCloseTo(left.revalued + left.earned, 9);
  });

  it('holds a full-year leaver flat in today\'s money', () => {
    // Leaving on a 31 March must not lift the balance above the
    // closing figure that year end reports.
    const rows = walk(2030, new Date(2027, 2, 31), 0).years;
    const {closing} = rowEnding(rows, 2027);
    for (const year of rows.filter((r) => r.schemeYearEnd > 2027)) {
      expect(year.uplift?.percent).toBe(0);
      expect(year.closing).toBeCloseTo(closing, 9);
    }
  });

  it('pays for the months served in the year you leave in',
    () => {
      // The standard earned pension for the last active year is
      // 1/54 of the pay earned in it (Sch 9 para 28(2)(b)). Pay held
      // as a yearly figure is scaled by the months served, counted
      // as para 3(3) counts them for the leaver adjustment (the
      // library's reading): from 1 April to the end of the last day,
      // a part month of 16 days or more as one. 15 April is fifteen
      // days, so nothing; 16 April is sixteen, so a month; 31
      // October is seven months; 31 March is the whole year.
      for (const [day, months] of [
        [new Date(2026, 3, 15), 0], [new Date(2026, 3, 16), 1],
        [new Date(2026, 9, 31), 7], [new Date(2027, 2, 31), 12],
      ] as const) {
        const exitYear = rowEnding(walk(2027, day).years, 2027);
        expect(exitYear.pensionableEarnings, `${day}`)
          .toBeCloseTo(payIn(2027) * months / 12, 9);
        expect(exitYear.leaverAdjustment?.months, `${day}`)
          .toBe(months);
      }
    });

  it('counts a year joined and left in by the months between',
    () => {
      // Joins 10 July 2026, leaves 31 December 2026: 5 months 22
      // days, so six months of pay and a six-month adjustment.
      const ledger = unbrokenLedger({
        seed: seedFromJoinDate(new Date(2026, 6, 10)),
        payIn: flatPay(SALARY),
        exitDate: new Date(2026, 11, 31),
        drawnInFull: new Date(2045, 0, 1),
        prices,
        through: schemeYearEnd(2027),
      });
      const [year] = ledger.years;
      expect(year.pensionableEarnings)
        .toBeCloseTo(payIn(2027) * 6 / 12, 9);
      expect(year.leaverAdjustment?.months).toBe(6);
    });

  it('still scales the year you JOIN in, and only the pay',
    () => {
      // The only other partial year, and it is not the same
      // shape: there is one join and it is handled one way. A
      // member joining on 1 October 2024 works six complete
      // months of the year ending 31 March 2025, and their own
      // statement says so. The 1/54 divisor is untouched.
      const ledger = unbrokenLedger({
        seed: seedFromJoinDate(new Date(2024, 9, 1)),
        payIn: flatPay(SALARY),
        exitDate: new Date(2040, 0, 1),
        drawnInFull: new Date(2045, 0, 1),
        prices,
        through: schemeYearEnd(2025),
      });
      const [joinYear] = ledger.years;
      expect(joinYear.schemeYearEnd).toBe(2025);
      expect(joinYear.pensionableEarnings)
        .toBeCloseTo((payIn(2025) * 6) / 12, 9);
      expect(joinYear.earned)
        .toBeCloseTo((payIn(2025) * 6) / 12 / 54, 9);
    });
});

describe('the seed is the only input-shaped difference', () => {
  it('starts a join-date walk at zero with no uplift', () => {
    const ledger = unbrokenLedger({
      seed: seedFromJoinDate(new Date(2024, 9, 1)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2040, 0, 1),
      drawnInFull: new Date(2045, 0, 1),
      prices,
      through: schemeYearEnd(2025),
    });
    const [firstYear] = ledger.years;
    expect(firstYear.schemeYearEnd).toBe(2025);
    expect(firstYear.opening).toBe(0);
    expect(firstYear.uplift).toBeNull();
    // Joined 1 October: six months of that scheme year.
    expect(firstYear.pensionableEarnings)
      .toBeCloseTo((payIn(2025) * 6) / 12, 9);
  });

  it('takes a statement as a scheme year, so a date does not compile', () => {
    // @ts-expect-error a statement is as at 31 March: a scheme year, not a date
    expect(seedFromStatement(1000, new Date(2025, 5, 30))).toBeDefined();
  });
});

describe('the ledger is a read model', () => {
  /* Every level, not just the row.
   *
   * The contract is "rebuilt from source on every call, never
   * stored, every row frozen" — and a freeze one level short is
   * the shape that reads as kept and is not. `row.uplift.from`
   * is the case: a `CpiEntry` is the provenance a rate is READ
   * from, so a caller holding a row holds the source figure
   * itself, and `row.uplift.from.cpi = 99` must throw like any
   * other write.
   *
   * Enumerated rather than sampled: one assertion on one field
   * cannot see a freeze that stops a level short. */
  it('freezes every row against rewriting history', () => {
    // Half of it taken in the second year, as a partial retirement does.
    const seed = seedFromStatement(1000, schemeYearEnd(2025));
    const ledger = buildLedger({
      seed, payIn: flatPay(SALARY), exitDate: null,
      served: servedThroughout(seed, null), drawnInFull: null, prices,
      withdrawals: [{countedTo: new Date(2026, 8, 30), share: 0.5}],
      through: schemeYearEnd(2027),
    });
    const row = ledger.years[1];
    expect(row.uplift).not.toBeNull();
    expect(row.withdrawn).toHaveLength(1);
    const [taken] = row.withdrawn;
    const writes: ReadonlyArray<[string, () => void]> = [
      ['the reader', () => {
        (ledger as {years: unknown}).years = [];
      }],
      ['the row list', () => {
        (ledger.years as LedgerYear[]).push(row);
      }],
      ['a row', () => {
        (row as {closing: number}).closing = 99;
      }],
      ['its uplift', () => {
        (row.uplift as {percent: number}).percent = 99;
      }],
      ['the CPI entry the rate was read from', () => {
        (row.uplift as {from: {cpi: number}}).from.cpi = 99;
      }],
      ['the list of what was withdrawn', () => {
        (row.withdrawn as AppliedWithdrawal[]).push(taken);
      }],
      ['a withdrawal', () => {
        (taken as {amount: number}).amount = 99;
      }],
      ['the leaver adjustment it was paid with', () => {
        (taken.leaverAdjustment as {percent: number}).percent = 99;
      }],
    ];
    for (const [what, write] of writes) {
      expect(write, what).toThrow();
    }
  });

  it('names the years in payment, and moves no figure for them', () => {
    // A deferred pension and one in payment take the same increase, and
    // the factor is the drawing's, so the rows differ by their phase.
    const drawnOn = (drawnInFull: Date | null) => unbrokenLedger({
      seed: seedFromStatement(1000, schemeYearEnd(2025)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2030, 0, 1),
      drawnInFull,
      prices,
      through: schemeYearEnd(2034),
    }).years;
    const drawn = drawnOn(new Date(2032, 0, 1));
    expect(drawn.slice(-4).map((row) => row.phase))
      .toEqual(['deferred', 'inPayment', 'inPayment', 'inPayment']);
    expect(drawn.map((row) => row.closing))
      .toEqual(drawnOn(null).map((row) => row.closing));
  });

  it('holds the balance flat between steps', () => {
    const ledger = walk(2027, new Date(2040, 0, 1));
    const june = ledger.atDate(new Date(2026, 5, 1));
    const july = ledger.atDate(new Date(2026, 6, 1));
    expect(june).toBe(july);
  });
});

describe('a row says whether its earnings are known', () => {
  it('marks an accruing year\'s earnings as assumed', () => {
    // `earningsBasis` is the only knownness a projected row
    // carries: the rate on every row is the caller's assumption,
    // so `uplift.from.si` says nothing about any of them. The
    // pay is the one term that could still have come from the
    // scheme, and it never does — the library has no route to a
    // member's year-by-year earnings, only the single figure
    // they gave.
    const [row] = walk(2026, new Date(2040, 0, 1)).years;
    expect(row.uplift?.from.si).toBeNull();
    expect(row.earningsBasis).toBe('assumed');
  });

  it('has nothing to guess once the member has left', () => {
    const deferred = rowEnding(walk(2028, new Date(2026, 2, 31)).years, 2028);
    expect(deferred.earned).toBe(0);
    expect(deferred.earningsBasis).toBe('none');
  });
});

describe('the base case: pay held flat in today\'s money', () => {
  // The assumption is "pay is held flat in today's money", and the
  // library must not quietly improve on it.
  // Pay progression is an unbuilt feature; anything that makes a
  // slice differ from pay/54 in today's money is that feature
  // arriving by accident.
  //
  // The way in is quoting pay at the statement date and holding
  // it flat in REAL terms from there, which hands the member a
  // 5.6% real pay rise. This is the assertion that catches it.
  it('gives every year the same slice, to the penny', () => {
    // Read off the TODAY'S-MONEY walk, where it is directly
    // visible rather than recovered through a deflator: at a
    // zero assumption the conversion is the identity, so a
    // year's slice either IS pay / 54 or the base case has
    // been lost.
    const todays = createPrices(0, TODAY);
    const rows = unbrokenLedger({
      seed: seedFromStatement(1000, schemeYearEnd(2025)),
      payIn: flatPay(SALARY),
      exitDate: new Date(2040, 0, 1),
      drawnInFull: new Date(2045, 0, 1),
      prices: todays,
      through: schemeYearEnd(2032),
    }).years.filter((row) => row.pensionableEarnings !== null);
    // Seeded at 31 March 2025, so the walk runs the 2026 to 2032
    // scheme years, every one in service.
    expect(rows).toHaveLength(2032 - 2026 + 1);
    for (const row of rows) {
      expect(row.earned).toBeCloseTo(SALARY / 54, 9);
    }
  });

  it('reads its slice off the exported accrual rate', () => {
    // ONE CONSTANT, TWO PUBLIC READERS. `yearlyAccrual` and a
    // row's own `earned` are the two ways a consumer reaches
    // 1/54, so both read the one exported rate. Exact, because
    // both are the same multiplication.
    const [row] = walk(2026, new Date(2040, 0, 1)).years;
    expect(row.pensionableEarnings).not.toBeNull();
    expect(row.earned)
      .toBe(yearlyAccrual(row.pensionableEarnings ?? 0));
  });

  it('tracks the assumption in cash, exactly and only', () => {
    // The cash walk expresses that same flat pay in each
    // year's own money, so its slice DOES move with the
    // assumption — by the conversion and by nothing else.
    // Anything left over is pay progression, an unbuilt
    // feature, arriving by accident.
    const sliceUnder = (assumedCpi: number) => {
      const p = createPrices(assumedCpi, TODAY);
      const row = unbrokenLedger({
        seed: seedFromStatement(1000, schemeYearEnd(2025)),
        payIn: flatPay(SALARY),
        exitDate: new Date(2040, 0, 1),
        drawnInFull: new Date(2045, 0, 1),
        prices: p,
        through: schemeYearEnd(2030),
      }).years[3];
      const end = schemeYearEndDate(row.schemeYearEnd);
      return {earned: row.earned, expected: p.payAt(SALARY, end) / 54};
    };
    for (const cpi of [0, 0.01, 0.05]) {
      const {earned, expected} = sliceUnder(cpi);
      expect(earned).toBeCloseTo(expected, 9);
    }
    expect(sliceUnder(0).earned).toBeCloseTo(SALARY / 54, 9);
  });
});
