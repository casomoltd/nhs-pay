/**
 * The 1995 Section: final salary, a pension age of 60, and an automatic
 * lump sum. Internal: reached only through the member's benefits.
 */
import {bestSingleOver, yearBeforePayCut} from './final-pay.js';
import {PAY_MEASURES} from './final-salary.js';
import type {FinalSalaryRules} from './final-salary.js';
import {
  FACTOR_APPLIES, FACTOR_SOURCES, readLegacyFactor,
} from '../factor-basis.js';
import {isoDate} from '../iso-date.js';
import {LEGACY_PENSION_AGES} from '../pension/ages.js';
import type {
  Applies1995, FactorOutcome, LegacyBasis,
} from '../factor-basis.js';

/** The pension age the 1995 Section's reductions are measured from. */
const PENSION_AGE = LEGACY_PENSION_AGES.section1995;

/** Drawing a preserved 1995 Section pension before 60 is for a member who
 *  "left pensionable employment after 30th March 2000" (SI 1995/300 reg
 *  L1(3)(d)(i), SA-134). */
const NO_EARLY_RIGHT_IF_LEFT_BY = isoDate('2000-03-30');

/** The 1995 Section's basis for each benefit: 1-401 or 1-407 before 60,
 *  and no late uplift after it, declared rather than read. */
const BASES_1995 = {
  [FACTOR_APPLIES.pension]: {
    against: PENSION_AGE,
    early: 'early1995Pension',
    late: FACTOR_SOURCES.noLateUplift,
    noEarlyRightIfLeftBy: NO_EARLY_RIGHT_IF_LEFT_BY,
  },
  [FACTOR_APPLIES.lumpSum]: {
    against: PENSION_AGE,
    early: 'early1995LumpSum',
    late: FACTOR_SOURCES.noLateUplift,
    noEarlyRightIfLeftBy: NO_EARLY_RIGHT_IF_LEFT_BY,
  },
} as const satisfies Record<Applies1995, LegacyBasis>;

/** The 1995 Section's statute (SI 1995/300): 1/80 of the best single
 *  year's pay of the last three, and three times the pension as an
 *  automatic lump sum. */
export const RULES_1995: FinalSalaryRules = {
  denominator: 80,
  pensionAge: PENSION_AGE,
  lateUplift: false,
  finalPay: {measure: PAY_MEASURES.bestSingleOf3, over: bestSingleOver},
  partialFinalPay: {
    measure: PAY_MEASURES.yearBeforePayCut, over: yearBeforePayCut,
  },
  comparesSeveralGaps: true,
  pensionFactor: (dateOfBirth, leaving, drawn) =>
    factor1995(dateOfBirth, leaving, drawn, FACTOR_APPLIES.pension),
  automaticLumpSum: {
    multiple: 3,
    factor: (dateOfBirth, leaving, drawn) =>
      factor1995(dateOfBirth, leaving, drawn, FACTOR_APPLIES.lumpSum),
  },
};

/**
 * The factor for a 1995 Section benefit drawn on `drawn`, for the
 * pension or for the automatic lump sum.
 *
 * **No late uplift, ever.** Drawing after 60 does not raise a 1995
 * pension, so its basis's late arm is 1.000 for a reason of its own
 * rather than a factor read from a table.
 *
 * **A member who left first** reads 1-401 and 1-407 too, and when they are
 * refused is in `NO_EARLY_RIGHT_IF_LEFT_BY`.
 */
export function factor1995(
  dateOfBirth: Date,
  leaving: Date,
  drawn: Date,
  applies: Applies1995,
): FactorOutcome {
  return readLegacyFactor(
    BASES_1995[applies], {dateOfBirth, leaving, drawn});
}
