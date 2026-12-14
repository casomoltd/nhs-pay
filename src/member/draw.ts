/**
 * What one draw pays: each section's award, summed into one pension and one
 * automatic lump sum, and the cash taken across that total. Whether the
 * draw is allowed is `events.ts`'s, and what a partial retirement takes is
 * `partial.ts`'s.
 */
import {cashAt, nhsCommutationLimits} from '../commutation.js';
import type {
  CashChoice, Crystallised, DatedAmount,
} from '../commutation.js';
import {isoDate, isoToDate} from '../iso-date.js';
import {sumMoney} from '../pension/money.js';
import type {Built} from './built.js';
import {careerAward, section2015} from './career-average.js';
import {ownPots, windowOn, withdrawalsFrom} from './pots.js';
import type {Pot} from './pots.js';
import {lastLegacySpan} from './service.js';
import type {LegacyAccount} from './service.js';
import {SECTIONS} from './types.js';
import type {Award, Drawn, RemedyBasis, Taking} from './types.js';
import {finalSalaryValued, leftIn, legacyAward} from './valuation.js';

/** What a draw is priced on besides the member. */
interface DrawTerms {
  readonly on: Date;
  readonly taking: Taking;
  readonly basis: RemedyBasis;
  /** The Lump Sum Allowance earlier draws left. */
  readonly allowance: DatedAmount;
}

/** A draw's 2015 Section walks, in payment. */
type Walks2015 = Pick<Drawn, 'section2015' | 'remedyWindow'>;

/** SI 1995/300 reg E7(1) (SA-134): swapping pension for cash is for "a
 *  member whose pensionable employment ceases on or after 1st April
 *  2008". */
const SWAPPABLE_FROM = isoDate('2008-04-01');

/** What a draw pays, and the working behind it. */
export function priceDraw(
  b: Built, {on, taking, basis, allowance}: DrawTerms,
): Omit<Drawn, 'benefits'> {
  const taken = b.legacy.filter(({section}) =>
    taking.sections.includes(section));
  const legacy = taken.map((account) => ({
    account, award: whatIsLeft(b, account, basis, on),
  }));
  const {awards: awards2015, ...walks} =
    taking.sections.includes(SECTIONS.s2015)
      ? drawn2015(b, basis, on)
      : {awards: [], section2015: null, remedyWindow: null};
  const fixed = legacy
    .filter(({account}) => !swapsForCash(account))
    .map(({award}) => award);
  refuseNothingLeft(b, awards2015);
  const awards = [...legacy.map(({award}) => award), ...awards2015];
  return {
    ...paidFrom(b, {awards, fixed}, {on, cash: taking.cash, allowance}),
    ...walks,
  };
}

/** What some awards pay once the cash is taken across their total. `fixed`
 *  are the ones among them whose pension can't be swapped for any.
 *
 *  Each draw has a quarter of its own: the limit is "the applicable amount
 *  in relation to the relevant pension", the one the lump sum comes with, and
 *  "so much of the member's lump sum allowance as is available" when they
 *  become entitled to it (Finance Act 2004 Sch 29 para 2(a) and (b),
 *  SA-132). */
export function paidFrom(
  b: Built,
  {awards, fixed}: {
    readonly awards: readonly Award[]; readonly fixed: readonly Award[];
  },
  {on, cash, allowance}: {
    readonly on: Date; readonly cash: CashChoice;
    readonly allowance: DatedAmount;
  },
): Omit<Drawn, 'benefits' | keyof Walks2015> {
  const commutation = cashAt({
    swappable: summed(awards.filter((a) => !fixed.includes(a)), on),
    fixed: summed(fixed, on),
  }, cash, nhsCommutationLimits(b.run.prices, allowance));
  return {
    pension: commutation.residualPension,
    cash: commutation.lumpSum,
    awards,
    crystallised: summed(awards, on),
    commutation,
  };
}

/** Refuse a draw of the 2015 Section where a partial retirement took all of
 *  it and nothing is built since. A legacy section one took all of counts as
 *  drawn, so it never reaches here. */
function refuseNothingLeft(b: Built, awards: readonly Award[]): void {
  const emptied = awards.length > 0
    && withdrawalsFrom(b, SECTIONS.s2015).length > 0
    && awards.every(({pension}) => pension.beforeFactor.real === 0);
  if (emptied) {
    throw new RangeError(`draw: ${SECTIONS.s2015}, with nothing built since a `
      + 'partial retirement took all of it');
  }
}

/** A legacy section's award for what partial retirements left of it, priced
 *  on final pay now: the member "is treated as a member who is in
 *  pensionable employment in respect of so much of the member's pensionable
 *  service" as was not taken (SI 1995/300 reg E5A(11)(b), SA-134; SI
 *  2008/653 reg 2.D.5(9)(b), SA-135). On the 2015 basis that is the service before the
 *  remedy window, which is the 2015 Section's to pay. */
function whatIsLeft(
  b: Built, account: LegacyAccount, basis: RemedyBasis, on: Date,
): Award {
  return legacyAward(b, finalSalaryValued(account, basis), on, {
    share: leftIn(b, account.section), partialRetirement: false,
  });
}

/** The 2015 Section drawn in full: an award for each pot, a remedy window's
 *  first, and the walks of the window and of the current pot with the
 *  pension in payment. */
function drawn2015(
  b: Built, basis: RemedyBasis, on: Date,
): Walks2015 & {readonly awards: readonly Award[]} {
  const inPayment = (pot: Pot) => {
    const award = careerAward(b, pot, on);
    return {award, walk: () => section2015(b, pot, award.ledgers, {
      on, factor: award.pension.factor.factor,
    })};
  };
  const windowDrawn = windowOn(b, basis, on);
  const window = windowDrawn === null ? null : inPayment(windowDrawn);
  const own = ownPots(b, on).map(inPayment);
  return {
    awards: [...(window === null ? [] : [window]), ...own]
      .map(({award}) => award),
    section2015: own.at(-1)?.walk() ?? null,
    remedyWindow: window?.walk() ?? null,
  };
}

/** Whether a legacy section's pension can be swapped for cash: the 1995
 *  Section's, only where service in it ended on or after 1 April 2008. */
function swapsForCash(account: LegacyAccount): boolean {
  return account.section !== SECTIONS.s1995
    || isoToDate(lastLegacySpan(account).to) >= isoToDate(SWAPPABLE_FROM);
}

/** Awards added up, after each one's own factor. */
function summed(awards: readonly Award[], on: Date): Crystallised {
  return {
    pension: sumMoney(awards.map((a) => a.pension.after), on),
    automaticLumpSum: sumMoney(
      awards.map((a) => a.automaticLumpSum.after), on),
  };
}
