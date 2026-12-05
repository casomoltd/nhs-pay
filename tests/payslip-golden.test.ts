/**
 * The dummy ESR payslip (#sa-129) against the library. It reads only what
 * the fixture can be trusted for (its header says why): the basic monthly
 * hours a standard week gives. Its totals are never asserted.
 */

import {describe, expect, it} from 'vitest';
import {hoursPerYear} from '../src/index.js';
import {SA129} from './fixtures/payslip-sa129.js';

const MONTHS = 12;

describe('the SA-129 payslip', () => {
  it('prints the basic monthly hours a 37.5-hour week gives', () => {
    const monthly = hoursPerYear(SA129.standardHours) / MONTHS;
    expect(monthly.toFixed(2)).toBe(SA129.basicHoursWorked.toFixed(2));
  });
});
