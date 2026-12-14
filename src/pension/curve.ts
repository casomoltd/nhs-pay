/**
 * The 2015 Section's balance drawn as a curve: one point per scheme year, on
 * both rulers, from where the ledger starts to five years of age past the
 * pension age, or past the last thing to happen where that is later.
 *
 * Shared by `projectPension` and `memberBenefits`, which each walk
 * the same ledger and plot it the same way, so it belongs to neither.
 */
import {yearsBetween} from '../dates.js';
import type {EstimatedHistory} from './history.js';
import type {MemberLedger} from './ledger.js';
import {schemeYearEnd, schemeYearEndDate, schemeYearEndFor} from './scheme-year.js';
import type {SchemeYearEnd} from './scheme-year.js';
import {phaseAt} from './uplift.js';
import type {MemberPhase} from './uplift.js';

/** A point on the projection curve */
export interface ProjectionPoint {
  /** Age in years (can be fractional) */
  age: number;
  /** Annual pension in actual £ of that year. Below today's
   * age this is SMALLER than `real`: past pounds bought more. */
  nominal: number;
  /** Annual pension in today's £ — what the projection
   * computes; `nominal` is this scaled by CPI. */
  real: number;
  /** Whether this is accrued (known) or projected — i.e.
   * whether the point falls on or before today. Deliberately
   * NOT `phase === 'active'`: a consumer uses this to separate
   * history from forecast, and a future working year is
   * forecast. */
  accrued: boolean;
  /** Which lifecycle phase the point falls in. */
  phase: MemberPhase;
}

/** A drawing of a whole pot, and the factor it takes. */
export interface FactoredDrawing {
  readonly on: Date;
  readonly factor: number;
}

/** What drawing the curve needs of one walk: its ledger, its dates,
 *  and where it starts. */
interface CurveRun {
  readonly today: Date;
  readonly dateOfBirth: Date;
  /** Null while the member is still building. */
  readonly exitDate: Date | null;
  /** The factor is the one still to apply to what `ledger` holds: 1 over
   *  rows that already have it. Null where the pot is not drawn. */
  readonly drawn: FactoredDrawing | null;
  /** The last day the curve has to show: the drawing or, where nothing is
   *  drawn, the last thing to happen to the pot, or today. The walk in
   *  `ledger` goes on from the same day (`walkThrough`). */
  readonly lastEvent: Date;
  readonly npa: number;
  readonly ledger: MemberLedger;
  readonly history: EstimatedHistory | null;
  readonly curveFrom: Date;
}

/** The years of age the curve draws beyond the pension age, or the last thing
 *  to happen where that is later. */
const CURVE_AGES_BEYOND = 5;
/** The scheme years a walk reaches beyond that point: one more than the
 *  ages, since a birthday can fall in the scheme year after the one the
 *  age is counted from. */
const WALK_YEARS_BEYOND = CURVE_AGES_BEYOND + 1;

/**
 * The last scheme year a walk reaches, so that the curve always has a row
 * to read: `WALK_YEARS_BEYOND` past the pension age, or past `lastEvent`
 * where that is later.
 */
export function walkThrough(
  lastEvent: Date, pensionAge: Date,
): SchemeYearEnd {
  return schemeYearEnd(Math.max(
    schemeYearEndFor(lastEvent), schemeYearEndFor(pensionAge),
  ) + WALK_YEARS_BEYOND);
}

/** The last age drawn: five years past the pension age, or past the last
 *  thing to happen where that is later. */
function lastAgeOf({npa, dateOfBirth, lastEvent}: CurveRun): number {
  return CURVE_AGES_BEYOND
    + Math.max(npa, yearsBetween(dateOfBirth, lastEvent));
}

/** The factor on a year's point: the drawing's from the year it falls in,
 *  and none before it or on the estimated years behind a statement. */
function factorIn({drawn, history}: CurveRun, year: SchemeYearEnd): number {
  if (drawn === null || year < schemeYearEndFor(drawn.on)) return 1;
  return history !== null && year <= history.to ? 1 : drawn.factor;
}

function yearOf(date: Date | null): SchemeYearEnd | null {
  return date === null ? null : schemeYearEndFor(date);
}

/**
 * A member's age on a date, as WHOLE YEARS plus the fraction of
 * the year since their birthday.
 *
 * The whole part is calendar arithmetic, so it is the age they
 * would give if asked. The fraction only orders points within a
 * year, which is all the chart needs it for.
 */
function ageAtYearEnd(dateOfBirth: Date, on: Date): number {
  const birthdayIn = (year: number) => new Date(
    year, dateOfBirth.getMonth(), dateOfBirth.getDate(),
  );
  const thisYear = birthdayIn(on.getFullYear());
  const reached = thisYear <= on;
  const whole = on.getFullYear() - dateOfBirth.getFullYear()
    - (reached ? 0 : 1);
  const last = reached ? thisYear : birthdayIn(on.getFullYear() - 1);
  const next = reached ? birthdayIn(on.getFullYear() + 1) : thisYear;
  return whole
    + (on.getTime() - last.getTime())
      / (next.getTime() - last.getTime());
}

/**
 * The curve is the ledger's own steps, plotted ON THEM.
 *
 * **One point per scheme year, at its 31 March close** — the
 * date an Annual Benefit Statement is drawn to, so every
 * plotted value is a figure a member can lay beside paper.
 *
 * **Never at BIRTHDAYS**, which is the plotting the age axis
 * invites. A birthday falls somewhere inside a scheme year:
 * after the April uplift but before the year's slice lands, or
 * the other way about. So a member born in January reads their
 * 43rd-birthday point as "the 2026 figure" and gets a balance
 * with neither the year's accrual in it nor any relation to a
 * year end — values right for their dates and wrong for every
 * question anyone asks of them, which surfaces as "the chart
 * disagrees with my statement".
 *
 * The x-axis stays an AGE, because that is how people think
 * about retiring. Age N is plotted at the close of the scheme
 * year N's birthday falls in — the year that birthday belongs
 * to — so the axis is unchanged and only the dates behind it
 * move onto the scheme's own calendar.
 *
 * Nothing is drawn before the ledger's own start. For a
 * statement that is the statement's date, and the reason is
 * not tidiness: a member enters one figure, not their history,
 * so anything earlier would be that figure run BACKWARDS
 * through rates nobody checked. An inverse calculation drawn
 * as history is a claim the tool cannot support.
 *
 * From the year a pot is drawn in, each point is what the walk holds
 * times the drawing's factor: the pension in payment.
 */
export function buildCurve(
  cash: CurveRun,
  todays: CurveRun,
): ProjectionPoint[] {
  const {today, dateOfBirth} = cash;
  const endAge = lastAgeOf(cash);
  const exitYear = yearOf(cash.exitDate);
  const drawnYear = yearOf(cash.drawn?.on ?? null);

  /** The scheme year an age's birthday falls in. */
  const yearOfAge = (age: number) => schemeYearEndFor(
    new Date(
      dateOfBirth.getFullYear() + age,
      dateOfBirth.getMonth(),
      dateOfBirth.getDate(),
    ),
  );

  /** The age whose birthday falls in a scheme year — the
   * inverse, used once to find where the axis starts. */
  const ageInYear = (year: SchemeYearEnd) => {
    const end = schemeYearEndDate(year);
    const birthday = new Date(
      year, dateOfBirth.getMonth(), dateOfBirth.getDate(),
    );
    return year - dateOfBirth.getFullYear()
      - (birthday > end ? 1 : 0);
  };

  const startAge = ageInYear(schemeYearEndFor(cash.curveFrom));

  const points: ProjectionPoint[] = [];
  for (let label = startAge; label <= Math.ceil(endAge); label++) {
    const year = yearOfAge(label);
    const on = schemeYearEndDate(year);
    /* The age the member actually IS on that 31 March, not the
       whole age whose birthday the scheme year contains.

       Those differ by anything from nought to twelve months —
       the gap between a birthday and the following 31 March —
       so plotting at the whole age would put a value up to a
       year early on the x-axis, and a "today" point falling in
       that gap would sit out of order with its neighbours.

       Built as WHOLE AGE + fraction rather than as a span in
       365.25-day years, so that `Math.floor(age)` is the age
       the member actually is on that 31 March — by calendar
       arithmetic, not within a rounding of it. Someone born on
       1 April reads 42.997 at the year end before their 43rd
       birthday, which floors correctly today and sits three
       thousandths from flooring wrongly after enough leap
       days. The fraction orders the points; the whole part is
       exact. */
    const age = ageAtYearEnd(dateOfBirth, on);
    /* Two walks meet here, and the estimate owns everything up
       to and including the statement's own year — its last row
       IS the stated balance, so reading it there rather than
       the main ledger changes nothing and keeps the join
       seamless. */
    const from = (r: CurveRun) =>
      r.history !== null && year <= r.history.to
        ? r.history.ledger
        : r.ledger;
    const row = from(cash).years.find(
      (r) => r.schemeYearEnd === year,
    );
    const factor = factorIn(cash, year);
    points.push({
      age,
      nominal: from(cash).atDate(on) * factor,
      real: from(todays).atDate(on) * factor,
      accrued: on <= today,
      /* Off the row where there is one, and otherwise from the
         SAME rule the row was built by — never a second copy of
         it here. Compared by scheme YEAR, matching the ledger:
         a point sits at a 31 March close, so a member who left
         in January of that year would read as deferred on the
         very year they were still paying in. */
      phase: row?.phase ?? phaseAt(year, exitYear, drawnYear),
    });
  }
  return points;
}
