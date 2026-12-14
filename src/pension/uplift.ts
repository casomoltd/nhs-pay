/**
 * The uplift rule: a function of PHASE alone.
 *
 * Both published rate columns are pure functions of the CPI
 * figure, verified against every year the library holds:
 *
 *   active          CPI + 1.5, a negative CPI carried through
 *   deferred/paid   max(0, CPI), floored
 *
 * `rate = CPI + 1.5` holds on every applied rate held, 2016–2025,
 * in `tests/fixtures/revaluation-applied.csv`. The
 * Pensions Increase column of the 2020 Valuation Report App. E
 * equals `max(0, CPI)` on 8 of 8 published years, 2016–2023 —
 * including 2016, where −0.1 CPI gives 1.4 active and 0.0
 * deferred, and 2023's 10.1 spike.
 *
 * So there is no second rate table. The published applied rates
 * and Pensions Increase figures are GOLDEN TESTS, not production
 * data.
 *
 * Note the direction: CPI is sourced independently from each
 * Order's operative words and the rates derive forward from it.
 * Never the reverse — back-computing CPI as `rate − 1.5` would
 * make the test of the +1.5 rule agree with itself.
 */

import {activeRatePct, appliedOnFor} from '../revaluation.js';
import {invariant} from '../errors.js';
import {dayAfter, monthsCountingPart, MONTHS_PER_YEAR} from '../dates.js';
import {leaverIndexPercent} from './leaver.js';
import {pointsToDecimal} from './prices.js';
import type {CpiEntry, CpiSource, Prices} from './prices.js';
import {schemeYearAfter, schemeYearEndFor} from './scheme-year.js';
import type {SchemeYearEnd} from './scheme-year.js';

/** One of {@link MEMBER_PHASES}. */
export type MemberPhase = (typeof MEMBER_PHASES)[keyof typeof MEMBER_PHASES];

/** One uplift, as applied to a member's record. */
export interface AppliedUplift {
  /** The date the POT moves — 1 April through 2022, 6 April from
   * 2023. Not the order's commencement, and not the Pensions
   * Increase date, which is a third date again. */
  readonly appliedOn: Date;
  /** Percentage points applied to the whole balance. Negative
   * is legal. One rate for the year, never a blend: the phase
   * on the day it lands settles it (see `openingUpliftFor`). */
  readonly percent: number;
  /** The CPI row this rate derives from. Provenance is READ from
   * here and stored nowhere else, so a figure and its source
   * cannot drift apart. */
  readonly from: CpiEntry;
}

/** Where one year's uplift comes from. A single operation, so a
 * phase fixes its rule once and the walker never branches.
 *
 * TOTAL: every scheme year asked for has an uplift. The rate is
 * a `CpiSource` reading and a series has no gaps, so there is no
 * year to answer "none" about. A ROW that carries no uplift —
 * the first of a walk, which opens nothing — says so in its own
 * field, `LedgerYear.uplift`; nullability there is about the
 * walk's first step, not about this rule, and putting it here
 * would make every caller narrow a value it always gets. */
export type UpliftSource = (
  schemeYearEnd: SchemeYearEnd,
) => AppliedUplift;

/** The leaving that opened a break the member came back from. */
export interface LeavingForABreak {
  readonly lastDay: Date;
  /** The months its leaver adjustment counted. */
  readonly months: number;
}

/**
 * The three phases. Ordered by date and DERIVED from the member's
 * own dates: a phase is never "entered", so there are no
 * transitions to guard and no machine to run.
 *
 * The phases are TOTALLY ORDERED and each occurs at most once, because
 * a walk has one exit date: the last day its pot builds to. A gap the
 * member came back from inside five years is not an exit. They stay
 * active through it and are paid nothing, since SI 2015/94 Sch 9 para 2
 * takes them "to be in pensionable service during the break". After a
 * longer gap the first pot stays closed, and the return opens a second,
 * walked on its own with its own exit date.
 */
export const MEMBER_PHASES = {
  active: 'active',
  deferred: 'deferred',
  inPayment: 'inPayment',
} as const;

/** Active until the member leaves, deferred until they draw, in
 * payment after. Derived from dates; never entered. With no exit
 * year the member is still building, and every year is active; with
 * no drawn year, every year after leaving is deferred.
 *
 * Lives beside the rule it selects, because the rule is a
 * function of phase alone and this is the only way a phase is
 * ever obtained. */
export function phaseAt(
  year: SchemeYearEnd, exitYear: SchemeYearEnd | null,
  drawnYear: SchemeYearEnd | null,
): MemberPhase {
  if (exitYear === null || year <= exitYear) return MEMBER_PHASES.active;
  return drawnYear === null || year < drawnYear
    ? MEMBER_PHASES.deferred
    : MEMBER_PHASES.inPayment;
}

/** Pensions Increase: CPI, floored at zero. Prices falling does
 * not claw a pension back.
 *
 * A DIFFERENT instrument from the in-service rate
 * (`activeRatePct`, in `revaluation.ts`), which comes from the
 * Public Service Pensions Revaluation Order, made under s.9(2)
 * Public Service Pensions Act 2013; this one is
 * Pensions Increase, made by the annual Pensions Increase
 * (Review) Order under s.59 Social Security Pensions Act 1975,
 * and it is what lifts a preserved pension and one in payment.
 * Two orders, two section powers, the same September CPI.
 *
 * Sources: "HM Treasury — 2026 pensions increase multiplier
 * tables, covering note" and "HM Treasury — 2026 pensions
 * increase multiplier tables, Annexes B and C" — see
 * docs/source-archive.md. */
export function deferredRatePct(cpi: number): number {
  return Math.max(0, cpi);
}

/**
 * The whole rule, in one factory.
 *
 * Takes a CPI READER rather than the whole table: the rule is a
 * function of phase and a series, and WHICH series is the
 * caller's question, not this one's. Whatever entry it is handed
 * goes through unbranched — an Order's figure and an assumption
 * are the same arithmetic here, and differ only in the
 * provenance carried out beside the rate.
 *
 * The walk's opening rates and the seed both go through
 * `openingUpliftFor`, which fixes the series once so they cannot
 * choose differently. `leaverAdjustmentOn` (`leaver.ts`) reads the
 * leaving year's rate from the same series.
 *
 * That the published rates ARE `CPI + 1.5` is not asserted here,
 * because nothing here reads them: the rule is checked against
 * every applied rate at once, by `tests/prices.test.ts` —
 * "reproduces every applied rate". That check owns it, and it
 * fires whether or not any caller ever asks for a published
 * year.
 */
export function upliftsFor(
  phase: MemberPhase,
  cpiFor: CpiSource,
): UpliftSource {
  const ratePct = phase === MEMBER_PHASES.active
    ? activeRatePct
    : deferredRatePct;

  return (schemeYearEnd) => {
    const from = cpiFor(schemeYearEnd);
    return {
      appliedOn: appliedOnFor(schemeYearEnd),
      percent: ratePct(from.cpi),
      from,
    };
  };
}

/**
 * The uplift that OPENS the scheme year after
 * `seedSchemeYearEnd` — the one question the seed and the walk
 * must never answer differently.
 *
 * A seed is a balance standing at a year end and the walk's
 * first step revalues it; `seedFromBalanceAt` divides that same
 * step back out of a figure read mid-year. Three coordinates
 * settle the answer — the phase the member is in for the year
 * being OPENED, the year the rate is labelled by, and the CPI
 * series it is read from — and a difference in any one of them
 * stops a member's own stated balance round-tripping, with
 * nothing in the output to show it. Hence one producer that both
 * call: a coordinate spelled out twice is a coordinate that can
 * drift.
 *
 * The rate is labelled by the year that just ENDED, which is why
 * the seed's own year is the argument: SI 2016/438, applied 1
 * April 2016, opens the year ending 31 March 2017. The
 * off-by-one is the scheme's, not ours.
 *
 * ── One rate after the seed ─────────────────────────
 *
 * `cpiFor` is read for every year, and the SERIES decides what
 * it holds. A today's-money series holds the assumption
 * throughout: an Order is a NOMINAL rate, and one applied inside
 * a run at zero puts a whole year of CPI into a reading defined
 * to hold none — 8.2 points for a member holding a 2024
 * statement, 3.2 for a 2025 one. A published-history series
 * (`createPublishedPrices`) holds the Order for every year one
 * covers, because its pay is carried into the same years' cash
 * and the Order meets a balance in the money it was made for.
 *
 * Why today's money never takes an Order:
 * https://github.com/casomoltd/nhs-pay/issues/13
 *
 * ── The first increase after leaving ────────────────
 *
 * The year the member leaves in has already taken the in-service
 * rate for the months served, as the ledger's leaver adjustment.
 * So the uplift that opens the year after is a share of the
 * deferred or in-payment rate: the months the pension has run by
 * that April, over twelve. See `firstIncreaseShare`.
 *
 * No drawing date is asked: a deferred pension and one in payment
 * take the same rate.
 */
export function openingUpliftFor(
  seedSchemeYearEnd: SchemeYearEnd,
  exitDate: Date | null,
  prices: Prices,
): AppliedUplift {
  const exitYear = exitDate === null ? null : schemeYearEndFor(exitDate);
  const phase = phaseAt(schemeYearAfter(seedSchemeYearEnd), exitYear, null);
  const uplift = upliftsFor(phase, prices.cpiFor)(seedSchemeYearEnd);
  const firstAfterLeaving = seedSchemeYearEnd === exitYear;
  if (exitDate === null || !firstAfterLeaving) return uplift;
  return {...uplift, percent: uplift.percent * firstIncreaseShare(
    exitDate, uplift.appliedOn,
  )};
}

/**
 * What a balance stated during a break has to be multiplied by once the
 * member comes back inside five years. Stated at the close of `at`, it
 * holds the leaver adjustment and each later April's deferred increase; the
 * account they come back to is "adjusted as if the member had continued as
 * an active member" from "the beginning of the break" (SI 2015/94 Sch 9
 * para 18(2)). So the adjustment comes out, and each increase is swapped
 * for that year's in-service one.
 *
 * That a statement taken during a break holds both is the library's
 * reading: none has been seen.
 */
export function restoredOnReturn(
  left: LeavingForABreak, at: SchemeYearEnd, prices: Prices,
): number {
  const leftIn = schemeYearEndFor(left.lastDay);
  const growth = (percent: number) => 1 + pointsToDecimal(percent);
  const riseAfter = (closed: SchemeYearEnd, exitDate: Date | null) =>
    growth(openingUpliftFor(closed, exitDate, prices).percent);
  let ratio =
    1 / growth(leaverIndexPercent(prices.cpiFor(leftIn).cpi, left.months));
  for (let closed = leftIn; closed < at; closed = schemeYearAfter(closed)) {
    ratio *= riseAfter(closed, null) / riseAfter(closed, left.lastDay);
  }
  return ratio;
}

/**
 * A pension's first increase after it begins is proportionate to the
 * months it has run: HM Treasury's 2026 Pensions Increase tables
 * give a preserved pension begun 22 February to 21 March 2026 one
 * twelfth of the year's 3.8%, and one begun after that nothing on 6
 * April 2026. Counted from the day after the last day of service to
 * the increase, a part month of 16 days or more counting as one. The
 * leaver index adjustment has already given the months served before
 * leaving, so this is what stops a 31 March leaver taking that
 * year's CPI twice.
 *
 * Source: "HM Treasury — 2026 pensions increase multiplier tables,
 * Annexes B and C" — see docs/source-archive.md.
 */
function firstIncreaseShare(exitDate: Date, appliedOn: Date): number {
  const months = monthsCountingPart(dayAfter(exitDate), appliedOn);
  invariant(
    months <= MONTHS_PER_YEAR,
    `a first increase ${months} months after leaving on `
      + exitDate.toDateString(),
  );
  return months / MONTHS_PER_YEAR;
}
