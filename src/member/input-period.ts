/**
 * A member's pension input period: one tax year's defined benefits per
 * arrangement, at its start and its end, in cash, in the shape paye-calc's
 * `definedBenefitInput` reads (HMRC PTM053301,
 * https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm053301).
 * What counts as one arrangement, and what each holds on a date, are the
 * scheme's facts, so they are decided here and not by a caller.
 */
import {
  refuseBeforePensionInputPeriods, taxYearEndDate, taxYearEndFor,
  taxYearStartDate,
} from '@casomoltd/paye-calc';
import type {
  ArrangementValues, PensionInputPeriod, TaxYearEnd,
} from '@casomoltd/paye-calc';
import {dayAfter, dayBefore, earliest} from '../dates.js';
import {invariant} from '../errors.js';
import {isoToDate} from '../iso-date.js';
import type {MemberLedger} from '../pension/ledger.js';
import {pointsToDecimal} from '../pension/prices.js';
import {
  schemeYearClosedBy, schemeYearEnd, schemeYearEndFor,
} from '../pension/scheme-year.js';
import {appliedOnFor} from '../revaluation.js';
import {gapsIn, since} from '../span.js';
import type {ClosedSpan, Span} from '../span.js';
import type {Built, CashRun} from './built.js';
import {accruedLedger} from './career-average.js';
import {ownPots, windowPot} from './pots.js';
import type {Pot} from './pots.js';
import {windowIs2015} from './remedy.js';
import {periodsOf} from './service.js';
import type {LegacyAccount} from './service.js';
import type {MemberBenefits, RemedyBasis} from './types.js';
import {finalSalaryHeldOn, finalSalaryValued} from './valuation.js';

/** What one arrangement holds on a date, before any early or late
 *  factor, in that date's cash. */
interface HeldInCash {
  readonly pension: number;
  readonly lumpSum: number;
}

/** A pot's walk, and the day the pot began. */
interface WalkedPot {
  readonly ledger: MemberLedger;
  readonly began: Date;
}

/** The career average walks every period in one price series reads: the
 *  2015 Section's own, and the remedy window's on the 2015 basis. */
interface Walks {
  /** The run the walks are in. A tax year's CPI need not be the one the
   *  member was built at, so it is this run's pay and prices every read
   *  takes, never `Built.run`. */
  readonly run: CashRun;
  /** The last tax year end the walks reach. */
  readonly reaches: Date;
  /** In date order, for a member with two pots; empty for one with none. */
  readonly own: readonly WalkedPot[];
  /** The remedy window's walk; null where the member has no window. */
  readonly window: WalkedPot | null;
}

/** The dates one period is read at, and the walks that read them. */
interface Reading {
  readonly taxYearEnd: TaxYearEnd;
  readonly opens: Date;
  readonly closes: Date;
  readonly walks: Walks;
}

/** The call a refusal names. */
const ASKED = 'pensionInputPeriod' satisfies keyof MemberBenefits;

/**
 * Each tax year's pension input period, on the basis their remedy window is
 * valued on, in the cash of the run at an assumed CPI. It reads the
 * member's service and pay and never a draw, so a year after one is worked
 * as if nothing had been drawn (`roughFrom`), on the pay they then have.
 * Refuses a year before 2016-17, the first tax year that is a pension input
 * period.
 *
 * Under Finance Act 2004 s.238ZB an arrangement begun after 8 July 2015 has
 * a first period from its start to the next 5 April
 * (https://www.legislation.gov.uk/ukpga/2004/12/section/238ZB). It holds
 * nothing at its start, so it reads as its tax year opening at nil, which
 * `potAt` gives where the walk starts on the day the member joined. A
 * member's statement is as at 31 March, and a year opening before it throws
 * `BeforeStatement`: the statement gives no balance there
 * (docs/how-it-works.md#where-the-2015-sections-ledger-starts).
 *
 * - **An arrangement per scheme that pays:** each legacy section, the
 *   remedy section with its window on either basis; and the 2015 Section,
 *   its pots added up where there are two. Our reading: Finance Act 2004
 *   s.152 defines an arrangement only as "an arrangement relating to the
 *   member under the pension scheme", and no source read here splits the
 *   NHS scheme. A window on the 2015 rules is drawn with the 2015 Section
 *   (`windowIs2015`) and still paid by the legacy scheme: its benefits are
 *   "payable under the Chapter 1 legacy scheme" (PSPJOA 2022 s.34(3),
 *   SA-130), and DHSC says they "will be payable from the legacy scheme"
 *   (consultation response, SA-161).
 * - **A remedy window is on the rules the caller picked,** before the first
 *   draw too, so the two can be compared. The scheme's own figure for those
 *   years is the legacy one, since the choice only takes effect at the
 *   first draw (SI 2023/985 reg 12(4)(a)(i), SA-140). That and the rest of
 *   what this leaves out: https://github.com/casomoltd/nhs-pay/issues/28.
 * - **Each value is held "as if" at the pension age** (PTM053301 step 1):
 *   before any early or late factor.
 * - **The opening value** is what is held at the close of the day before
 *   the year, 5 April, and the closing value at the close of the 5 April
 *   ending it; a revaluation falls in the year its date does.
 * - **Every year closes on its 5 April**, the year the member leaves in
 *   included: Finance Act 2004 s.234(5) values the pension as payable "if
 *   the individual became entitled to payment of it at the end of the
 *   pension input period"
 *   (https://www.legislation.gov.uk/ukpga/2004/12/section/234). A leaver's
 *   year holds the pay to the last day of service and nothing after it.
 * - **The leaver index adjustment counts from the April it is applied
 *   in**, the uplift that opens the scheme year after the leaving, as
 *   every other revaluation falls in the year its date does. NHSBSA
 *   revalues the final year "from 6 April the following scheme year"
 *   (https://faq.nhsbsa.nhs.uk/knowledgebase/article/KA-29075/en-us) and
 *   DHSC's 2023 consultation response has retiring members receive it "on
 *   6 April". Our reading: both date when it is applied, and no source
 *   read here says whether a retirement year's closing value, which adds
 *   back "the annual rate of the pension to which the individual became
 *   entitled" (s.236(8B)), carries it sooner. `draw` is not this reading:
 *   it prices a drawing with the adjustment, as Sch 9 para 5 defines the
 *   retirement pension.
 * - **A gap the member came back from inside five years** grows at the
 *   in-service rate in every year it covers, as the pot does now. The
 *   higher rises were put back only on the return, so a year inside the gap
 *   reads higher than it did at the time.
 * - **The period's `cpi`** is the September CPI before the year, from the
 *   same series: the Order's figure where the series reads published ones.
 *
 * A caller reads year after year, so the walks are kept per CPI: a walk
 * reads the same balance on a date whatever happens after it, so one
 * walked to its last year's end values every year before it.
 */
export function inputPeriods(held: Built): (
  end: TaxYearEnd, basis: RemedyBasis, assumedCpi: number,
) => PensionInputPeriod {
  const b: Built = {...held, withdrawals: []};
  const kept = new Map<number, Walks>();
  return (end, basis, assumedCpi) => {
    refuseBeforePensionInputPeriods(ASKED, end);
    const closes = taxYearEndDate(end);
    const sofar = kept.get(assumedCpi);
    const walkedFarEnough = sofar !== undefined && closes <= sofar.reaches;
    const walks = walkedFarEnough
      ? sofar
      : walksTo(b, b.cashRunAt(assumedCpi), closes);
    kept.set(assumedCpi, walks);
    return periodRead(b, basis, {
      taxYearEnd: end,
      // The close of the day before the year opens, 5 April.
      opens: dayBefore(taxYearStartDate(end)),
      closes,
      walks,
    });
  };
}

/**
 * The first tax year whose pension input is rough, or null. Two things make
 * one so, and neither is refused. Both are our simplifications
 * (https://github.com/casomoltd/nhs-pay/issues/28):
 *
 * - **Building after a draw.** The year is worked as if nothing had been
 *   drawn, so it's rough from the first year they build in after the first
 *   draw, a partial retirement included. Drawing on or after the last day
 *   marks nothing. `lastDays` is the last day of service each draw counted.
 * - **A gap they came back from inside five years.** Its higher rises were
 *   put back only on the return, so from the first year of a gap with a rise
 *   in it: 1 April to 2022, and 6 April since (`appliedOnFor`).
 */
export function roughFrom(
  b: Built, lastDays: readonly Date[],
): TaxYearEnd | null {
  const gapYears = potServicesOf(b).flatMap(gapsIn)
    .filter(missedARise)
    .map((gap) => taxYearEndFor(isoToDate(gap.from)));
  return [...gapYears, ...buildingYearAfter(b, lastDays)]
    .sort((x, y) => x - y).at(0) ?? null;
}

/** Whether the pot rose on a day of a gap. */
function missedARise(gap: ClosedSpan): boolean {
  const from = isoToDate(gap.from);
  const to = isoToDate(gap.to);
  const years = to.getFullYear() - from.getFullYear() + 1;
  return Array.from({length: years}, (_, i) =>
    appliedOnFor(schemeYearEnd(from.getFullYear() + i)))
    .some((rise) => from <= rise && rise <= to);
}

/** The first tax year the member builds in after the first of some draws,
 *  where they do. */
function buildingYearAfter(
  b: Built, lastDays: readonly Date[],
): TaxYearEnd[] {
  if (lastDays.length === 0) return [];
  const dayAfterDraw = dayAfter(earliest(...lastDays));
  const built = periodsOf(b)
    .flatMap(({span}) => since(span, dayAfterDraw) ?? [])
    .map((span) => isoToDate(span.from));
  return built.length === 0 ? [] : [taxYearEndFor(earliest(...built))];
}

/** The service behind each career average pot: the 2015 Section's own, and
 *  a remedy window's, which the member is still in service after. */
function potServicesOf({legacy, pots2015}: Built): (readonly Span[])[] {
  return [
    ...legacy.filter((account) => account.window.length > 0)
      .map(({window, linkedTo}) => [...window, ...linkedTo]),
    ...pots2015,
  ];
}

/** The walks in `run` that reach `closes`, and on to the pension age where
 *  that is later, so a caller reading year by year walks once. */
function walksTo(b: Built, run: CashRun, closes: Date): Walks {
  const reaches = closes < b.npaOn
    ? taxYearEndDate(taxYearEndFor(b.npaOn))
    : closes;
  // The scheme year `reaches` falls in, whose revaluation a 5 April reads
  // where the Order was applied on 1 April.
  const reach = {drawnInFull: null, through: schemeYearEndFor(reaches)};
  const walked = (pot: Pot): WalkedPot => ({
    ledger: accruedLedger({pot, run}, reach),
    began: isoToDate(pot.periods[0].span.from),
  });
  const window = windowPot(b, null);
  return {
    run,
    reaches,
    own: ownPots(b, null).map(walked),
    window: window === null ? null : walked(window),
  };
}

/** One tax year's period, read off the walks. */
function periodRead(
  b: Built, basis: RemedyBasis, r: Reading,
): PensionInputPeriod {
  const arrangements = b.legacy.map((account) =>
    legacyArrangement(account, basis, r));
  const {own} = r.walks;
  if (own.some(({began}) => began <= r.closes)) {
    arrangements.push(valuesOver((on) => ({
      pension: own.reduce((sum, pot) => sum + potAt(pot, on), 0), lumpSum: 0,
    }), r));
  }
  // An Order is labelled by the scheme year that has just closed when it
  // is applied, and its figure is the September CPI before the tax year.
  const order = r.walks.run.prices.cpiFor(schemeYearClosedBy(r.opens));
  return {
    taxYearEnd: r.taxYearEnd, arrangements, cpi: pointsToDecimal(order.cpi),
  };
}

/** A legacy section: its final-salary service, and on the 2015 basis the
 *  career average pot of a remedy window, which the legacy scheme pays. */
function legacyArrangement(
  legacy: LegacyAccount, basis: RemedyBasis, r: Reading,
): ArrangementValues {
  const walked = legacy.window.length > 0 && windowIs2015(basis);
  const pot = walked ? r.walks.window : null;
  invariant(!walked || pot !== null,
    'a 2015 basis with no remedy window walked');
  const valued = finalSalaryValued(legacy, basis);
  return valuesOver((on) => {
    const finalSalary = finalSalaryHeldOn(r.walks.run.payPath, valued, on);
    const career = pot === null ? 0 : potAt(pot, on);
    return {
      pension: r.walks.run.prices.payAt(finalSalary.pension, on) + career,
      lumpSum: r.walks.run.prices.payAt(finalSalary.automaticLumpSum, on),
    };
  }, r);
}

/** A career average pot on `on`, as the scheme has applied it by then:
 *  nothing before its service opens. */
function potAt({ledger, began}: WalkedPot, on: Date): number {
  return began > on ? 0 : ledger.appliedAt(on);
}

/** One arrangement's values at the period's two ends. */
function valuesOver(
  heldAt: (on: Date) => HeldInCash, {opens, closes}: Reading,
): ArrangementValues {
  const opening = heldAt(opens);
  const closing = heldAt(closes);
  return {
    pensionOpening: opening.pension,
    pensionClosing: closing.pension,
    lumpSumOpening: opening.lumpSum,
    lumpSumClosing: closing.lumpSum,
  };
}
