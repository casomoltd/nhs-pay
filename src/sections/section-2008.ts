/**
 * The 2008 Section: final salary on reckonable pay, a pension age of 65,
 * no automatic lump sum. Internal: reached only through the member's
 * benefits.
 */
import {bestMeanOver} from './final-pay.js';
import {PAY_MEASURES} from './final-salary.js';
import type {FinalSalaryRules} from './final-salary.js';
import {readLegacyFactor} from '../factor-basis.js';
import {LEGACY_PENSION_AGES} from '../pension/ages.js';
import type {FactorOutcome, LegacyBasis} from '../factor-basis.js';

/** The pension age the 2008 Section's factors are measured from. */
const PENSION_AGE = LEGACY_PENSION_AGES.section2008;

/** The 2008 Section's basis: 1-402 before 65, 2-416 after. Drawing early is
 *  for a member who "has reached the age of 55", whenever they left (SI
 *  2008/653 reg 2.D.4(1)(a), SA-135). */
const BASIS_2008 = {
  against: PENSION_AGE, early: 'earlyAge65', late: 'late2008',
} as const satisfies LegacyBasis;

const RECKONABLE_PAY = {
  measure: PAY_MEASURES.meanOf3ConsecutiveIn10, over: bestMeanOver,
} as const;

/** The 2008 Section's statute (SI 2008/653): 1/60 of reckonable pay,
 *  the best average of three consecutive years in the last ten, and
 *  no automatic lump sum. */
export const RULES_2008: FinalSalaryRules = {
  denominator: 60,
  pensionAge: PENSION_AGE,
  lateUplift: true,
  finalPay: RECKONABLE_PAY,
  // Its ordinary measure, to "the day before that on which the member
  // becomes entitled to the pension" (reg 2.A.10(1)(b)(i) and (5)(a)(ii)).
  partialFinalPay: RECKONABLE_PAY,
  comparesSeveralGaps: false,
  pensionFactor: factor2008,
  automaticLumpSum: null,
};

/**
 * The factor for a 2008 Section pension drawn on `drawn`: 1-402 early,
 * 2-416 late. A member who left first reads 1-402 too.
 */
export function factor2008(
  dateOfBirth: Date,
  leaving: Date,
  drawn: Date,
): FactorOutcome {
  return readLegacyFactor(BASIS_2008, {dateOfBirth, leaving, drawn});
}
