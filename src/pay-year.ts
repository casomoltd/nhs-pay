/**
 * A pay year's place on the scheme calendar. Every pay round, for every
 * staff group, runs from 1 April to 31 March, the scheme year's own cycle,
 * so each pay year is exactly one scheme year: '2025-26' is the scheme year
 * ending 31 March 2026. The award table holds to it: every award takes
 * effect on 1 April (`award.ts`), and `tests/pay-year.test.ts` fails the
 * day one does not. The same calendar says whether a document left
 * arrears: one issued after its pay year opened is paid back to 1 April
 * (`paidInArrears`).
 *
 * It names no staff group, so a staff group's own module builds on it
 * rather than the other way round, and the scales, the pay rounds and the
 * working week can each date a pay year without a cycle between them.
 * It is kept out of `pension/scheme-year.ts`, which imports nothing,
 * because a pay year is paye-calc's type.
 */

import type {PayYear} from '@casomoltd/paye-calc';
import {closingYearOf} from '@casomoltd/paye-calc';
import {isoDateOf} from './iso-date.js';
import type {IsoDate} from './iso-date.js';
import {schemeYearEnd, schemeYearStartDate} from './pension/scheme-year.js';
import type {SchemeYearEnd} from './pension/scheme-year.js';

/** The scheme year a pay year's round runs over: 2026 for '2025-26'. */
export function schemeYearOfPayYear(year: PayYear): SchemeYearEnd {
  return schemeYearEnd(closingYearOf(year));
}

/**
 * The day a pay year starts: 1 April of the year it opens in, the day its
 * scheme year opens. Not 6 April: a pay year is not a tax year, and every
 * award's `effectiveFrom` says so. A local date, so a reader's calendar
 * day is the day this names.
 */
export function payYearStartDate(year: PayYear): Date {
  return schemeYearStartDate(schemeYearOfPayYear(year));
}

/**
 * Whether a document issued on `issued` landed after the pay year it
 * applies to had started, so the year's first months were paid at the old
 * rates and the difference is owed as arrears. One issued on or before
 * 1 April leaves nothing to backdate, so each month tracks the annual
 * figure.
 *
 * Asked of the pay year, not of an award's `effectiveFrom`: a scale
 * circular serves AfC and medical and dental tables alike and has no award
 * in scope, and both families run their year from 1 April.
 */
export function paidInArrears(issued: IsoDate, year: PayYear): boolean {
  return issued > isoDateOf(payYearStartDate(year));
}
