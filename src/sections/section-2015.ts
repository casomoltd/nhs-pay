/**
 * The 2015 Section: career average at 1/54, a pension age that is the
 * member's State Pension age with a floor of 65. Its walk is
 * `pension/ledger.ts`'s; this is the factor a drawing from it takes.
 * Internal: reached only through the member's benefits.
 */
import {MEMBERS_NPA, readFactor, TABLES_2015} from '../factor-basis.js';
import type {
  Applies2015, FactorBasis, FactorOutcome,
} from '../factor-basis.js';
import {normalPensionAge} from '../pension/ages.js';

/**
 * The factor for a benefit determined under the 2015 Section's rules,
 * drawn on `drawn`, by the period to or after the member's own pension
 * age: 0-420 early, and late 0-421 for the main pension or 0-422 for
 * additional pension. A remedy window valued on the 2015 basis reads this
 * too, since it is then 2015 Section pension. Throws RangeError for a drawing
 * before 55.
 */
export function factor2015(
  dateOfBirth: Date,
  drawn: Date,
  applies: Applies2015,
): FactorOutcome {
  const basis: FactorBasis = {
    against: MEMBERS_NPA,
    npa: normalPensionAge(dateOfBirth),
    ...TABLES_2015[applies],
  };
  return readFactor(basis, dateOfBirth, drawn);
}
