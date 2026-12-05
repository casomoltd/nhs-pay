/**
 * A dummy ESR payslip, tax period 2, May 2022, a frame of a public video
 * explaining an NHS payslip (#sa-129 in docs/source-archive.md).
 *
 * Illustrative, not an authority. It was assembled from parts that don't
 * agree: basic pay isn't its hours times its rate, the pay lines don't sum
 * to "Total payments", and net isn't total payments less total deductions.
 * So only its basic monthly hours are transcribed here, the one figure a
 * standard week fixes.
 */

export const SA129 = {
  /** The full-time week the basic hours are printed for. */
  standardHours: 37.5,
  /** The "Basic Pay" line's hours worked, as printed. */
  basicHoursWorked: 162.95,
} as const;
