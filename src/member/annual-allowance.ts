/**
 * A member's pension input, tax year by tax year, set against the standard
 * Annual Allowance. Each year's arrangements are valued by
 * `MemberBenefits.pensionInputPeriod`, paye-calc works their defined
 * benefit input (`definedBenefitInput`, HMRC PTM053301), and money purchase
 * contributions are added as paid.
 *
 * An estimate, not a model of the allowance: carry forward, the taper, the
 * charge and Scheme Pays are out of scope, and what else it leaves out is
 * listed in https://github.com/casomoltd/nhs-pay/issues/28. It says only
 * whether a year's input runs over the allowance, reading each tax year from
 * today's to the one the member stops building in, less one opening before
 * their statement (`firstYearOver`). Both are in today's money: each year is
 * valued at no future inflation and set against the standard allowance for the tax year
 * today falls in. That is a stated simplifying assumption, not the law: the
 * allowance is a fixed sum of cash (Finance Act 2004 s.228), so as prices
 * rise its real value falls, and in later years the real limit is lower
 * than the one read here.
 *
 * The same assumption reads a 2015 Section leaving year low: with no
 * inflation the part-year leaver revaluation is the revaluation bonus
 * alone, where at a positive CPI it is CPI plus that bonus, and the input's
 * nil floor stops the next year making up for it. So a member over only in
 * the year they leave can pass here. Modelling the allowance in full
 * (carry forward, the taper and a nominal path) settles this.
 */
import {
  definedBenefitInput, getTaxYearConfig, TAX_REGIONS, taxYearEnd,
  taxYearEndFor, taxYearIn,
} from '@casomoltd/paye-calc';
import type {
  PensionInputPeriod, TaxYear, TaxYearEnd,
} from '@casomoltd/paye-calc';
import {BeforeStatement, STATEMENT_READS} from '../errors.js';
import {isoToDate} from '../iso-date.js';
import {TODAYS_MONEY_CPI} from '../pension/prices.js';
import {stateOf} from './benefits.js';
import type {Built} from './built.js';
import {basisFor} from './remedy.js';
import {periodsOf} from './service.js';
import type {MemberBenefits, RemedyBasis} from './types.js';

export interface AllowanceReading {
  readonly input: number;
  readonly allowance: number;
  readonly status: AllowanceStatus;
}

/** One tax year's reading, on one McCloud option. */
export interface AllowanceYear {
  /** The calendar year the tax year ends in: 2028 for 2027-28. */
  readonly taxYearEnd: TaxYearEnd;
  readonly basis: RemedyBasis;
  readonly reading: AllowanceReading;
}

/** What the years are read from: the member's benefits on each option
 *  compared, and what else is paid in. */
export interface AllowanceInput {
  /** One per McCloud option compared, each after the same events and a last
   *  day, by `leave` or `optOut`: the year they stop in can be the one that
   *  runs over, and is the last there is to read. Whatever CPI they were built
   *  at, each year is read at no future inflation: `pensionInputPeriod`
   *  takes its CPI per call. */
  readonly benefits: readonly [MemberBenefits, ...MemberBenefits[]];
  /** The first year read is the tax year this falls in, and its standard
   *  allowance is the one every year is read against. */
  readonly today: Date;
  /** Paid into money purchase pots each year, in today's money: the same
   *  sum every year, with no uplift. */
  readonly contributions: number;
}

/** What the years read say, and from when they are rough. */
export interface AllowanceOutlook {
  /** The first year over the allowance on any option, or null. */
  readonly firstOver: AllowanceYear | null;
  /** The earliest rough year across the options, over or not, or null: see
   *  `MemberBenefits.inputRoughFrom`. */
  readonly roughFrom: TaxYearEnd | null;
}

export const ALLOWANCE_STATUS = {
  over: 'over',
  clear: 'clear',
} as const;
export type AllowanceStatus =
  (typeof ALLOWANCE_STATUS)[keyof typeof ALLOWANCE_STATUS];

/**
 * A year's estimated pension input against `allowance`: the defined benefit
 * input of `period` plus `contributions`, paid into money purchase pots in
 * the year (a SIPP, an AVC). Only an input over the allowance is charged,
 * so one at the allowance itself is clear. Package-private:
 * `firstYearOver` is the public question.
 */
export function allowanceReading(
  period: PensionInputPeriod,
  contributions: number,
  allowance: number,
): AllowanceReading {
  const input = definedBenefitInput(period) + contributions;
  const status = input > allowance
    ? ALLOWANCE_STATUS.over : ALLOWANCE_STATUS.clear;
  return {input, allowance, status};
}

/**
 * The first tax year whose input runs over the allowance on any option
 * compared, or null where none does, and the first year the inputs are
 * rough. The years read are each tax year from the one `today` falls in to
 * the one the member stops building in, by leaving or opting out, that last
 * one a part year; the first is skipped where it opens before the member's
 * statement (`periodRead`).
 *
 * Throws RangeError for a member still building a pension, and for one with
 * a McCloud choice not made; and `BenefitNotModelled` where
 * `MemberBenefits.pensionInputPeriod` does, for one without two years'
 * qualifying service by their last day among others.
 */
export function firstYearOver(input: AllowanceInput): AllowanceOutlook {
  const rough = input.benefits.flatMap((b) => b.inputRoughFrom ?? []);
  return {
    firstOver: firstOver(input),
    roughFrom: [...rough].sort((a, b) => a - b).at(0) ?? null,
  };
}

/** The first year over on any option, in the order the options are given. */
function firstOver(
  {benefits, today, contributions}: AllowanceInput,
): AllowanceYear | null {
  // The estimate is in today's money, so every year is read against the
  // allowance of the tax year today falls in, the first year read.
  const allowance = standardAnnualAllowance(taxYearIn(today));
  const options = benefits.map((b) => {
    const {built, chosen} = stateOf(b);
    return {
      benefits: b,
      basis: basisFor('pensionInputPeriod', built.remedy, chosen),
      last: taxYearEndFor(lastDayOf(built)),
    };
  });
  const first = taxYearEndFor(today);
  const last = Math.max(...options.map((option) => option.last));
  for (
    let year = first;
    year <= last;
    year = taxYearEnd(year + 1)
  ) {
    for (const {benefits: option, basis} of options) {
      const period = periodRead(option, {year, first});
      if (period === null) continue;
      const reading = allowanceReading(period, contributions, allowance);
      if (reading.status === ALLOWANCE_STATUS.over) {
        return {taxYearEnd: year, basis, reading};
      }
    }
  }
  return null;
}

/** A tax year's pension input, or null for the first year read where it
 *  opens before the member's statement: a statement gives no balance before
 *  its 31 March, so the library refuses that year. Read from today on, that
 *  can only be the tax year today falls in, asked between the statement's
 *  31 March and 5 April; a refusal of any other year is thrown on. */
function periodRead(
  benefits: MemberBenefits,
  {year, first}: {readonly year: TaxYearEnd; readonly first: TaxYearEnd},
): PensionInputPeriod | null {
  try {
    return benefits.pensionInputPeriod(year, TODAYS_MONEY_CPI);
  } catch (error) {
    const yearOpensBeforeStatement = error instanceof BeforeStatement
      && error.read === STATEMENT_READS.balance && year === first;
    if (yearOpensBeforeStatement) return null;
    throw error;
  }
}

/** The last day the member builds a pension. */
function lastDayOf(b: Built): Date {
  const last = periodsOf(b).at(-1)?.span.to ?? null;
  if (last === null) {
    throw new RangeError('firstYearOver: a member still building a pension; '
      + 'call leave or optOut first');
  }
  return isoToDate(last);
}

/** The standard Annual Allowance for a tax year, from paye-calc's config,
 *  which owns it and throws for a year it holds no rates for. The taper
 *  is out of scope, so the standard figure is the one read. The allowance
 *  is UK-wide (Finance Act 2004 s.228), so the rUK config gives it for a
 *  Scottish member too. */
function standardAnnualAllowance(year: TaxYear): number {
  return getTaxYearConfig(year, TAX_REGIONS.rUK).annualAllowance.standard;
}
