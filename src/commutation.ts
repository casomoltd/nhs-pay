/**
 * Commutation — exchanging annual pension for a tax-free lump
 * sum, and the caps on how much of it may be taken.
 *
 * Separate from the projection because it IS separate: nothing
 * in `pension-projection.ts` calls into here and the ledger
 * applies no commutation. It is a choice taken AT retirement, on
 * a pension already produced. It borrows two types from the
 * pension layer: `ProjectionMoney`, the pair every figure travels
 * as, and the `Prices` the projection ran with, so the allowance
 * is carried forward at the assumption the pension was projected
 * at. The allowance itself, and the date it is stated on, are the
 * caller's to give. `memberBenefits` calls {@link cashAt} across
 * every section's crystallised total.
 *
 * ── Only one figure here is an NHS rule ─────────────
 *
 * The commutation RATE — £12 of cash per £1 of pension — is the
 * scheme's own. The three caps are statutory and bind every
 * registered pension scheme in the UK: the 25% of capital value,
 * the 20:1 factor that capital value is measured with, and the
 * Lump Sum Allowance. They are grouped apart below, and the
 * scheme's rate is passed to the solver as a parameter rather
 * than read from the module, so the statutory half can move to a
 * scheme-neutral home without a redesign.
 */

import {invariant} from './errors.js';
import {divideMoney, minusMoney, moneyAt, sumMoney} from './pension/money.js';
import type {ProjectionMoney} from './pension/money.js';
import type {Prices} from './pension/prices.js';
import {ON_THE_LIMIT, PER_CENT} from './values.js';

// ── The scheme's own rule ───────────────────────────

/**
 * Commutation: £12 lump sum per £1 of annual pension given up.
 *
 * The NHS scheme's rate. Other schemes commute at other rates,
 * which is why {@link lumpSumLimit} takes it as an argument
 * instead of reading it here.
 *
 * Source: NHSBSA Key Notes, 2015 Scheme Estimates (V2) —
 * **not archived**; see docs/how-it-works.md's source table.
 * NHSBSA states the same terms to members, publicly, at
 * <https://www.nhsbsa.nhs.uk/employee-section/
 * understanding-your-statement/maximum-lump-sum> ("reducing your
 * pension by £1 for every £12"). Named here as well as in the
 * table because the Key Notes document has no public URL, so
 * without it this constant is the one figure in the module a
 * reader cannot go and check.
 */
export const COMMUTATION_FACTOR = 12;

// ── HMRC's rules ────────────────────────────────────
// None of the three below is an NHS rule. They are limbs of one
// statutory test — Schedule 29 Finance Act 2004, paragraphs 2
// and 2C — which makes the permitted maximum the LOWEST of the
// applicable amount and the member's two available allowances.
// The Lump Sum and Death Benefit Allowance is larger than the
// Lump Sum Allowance and never binds on what is modelled here,
// so two are applied.

/**
 * The most of a member's benefits HMRC lets them take as a
 * tax-free lump sum, as a percentage.
 *
 * Exported because it is the only part of the commutation rule
 * a member can be told directly — {@link lumpSumLimit} is the
 * cap in pounds, which answers "how much" but never "why that
 * much". A consumer explaining the swap needs this figure, and
 * a consumer that writes its own copy of it is one that can
 * drift from the library that applies it.
 *
 * THIS IS THE FORM THE STATUTE USES. Schedule 29 FA 2004
 * paragraph 2C gives the defined-benefits applicable amount as
 * `(A + (B × C)) / 4`, where A is the amount of the lump sum, B
 * is the relevant valuation factor ({@link VALUATION_FACTOR})
 * and C is the pension payable in the 12 months beginning with
 * the day the member becomes entitled to it. `A + (B × C)` IS
 * the capital value, so a quarter of it is this constant.
 *
 * Two things follow, and both are load-bearing. C is the pension
 * AFTER commutation, which is what makes the cap a fixed point
 * rather than a percentage of anything the caller already holds.
 * And the one-third-of-the-remaining-pension form that guidance
 * often quotes is this same rule solved for A: 4A = A + (B × C)
 * gives A = B × C / 3. Both reach 30P/7 at a 12:1 rate, verified
 * numerically either way. Do NOT "correct" this constant to a
 * third — it would be the same number and the wrong citation.
 *
 * Source: Schedule 29 Finance Act 2004, paragraphs 2 (the
 * permitted maximum is the LOWEST of three amounts) and 2C (the
 * defined-benefits applicable amount, which invokes B by
 * reference to s.276 rather than restating 20). Verified against
 * the Act on 27 August 2026. Paragraph 2C's formula is published
 * as an image, so its shape is corroborated by the variable
 * definitions in the surrounding text and by HMRC's own
 * 20P / (3 + 20/CF), which agrees to the penny.
 */
export const HMRC_LUMP_SUM_CAP_PCT = 25;

/**
 * The statutory factor turning an annual defined-benefit pension
 * into a capital value: capital value is 20 × annual pension.
 *
 * Named because it is a RULE, not arithmetic. A statutory
 * factor written as a bare `20` inside an expression is
 * invisible to a search, to a citation and to a test, and reads
 * as a coefficient someone chose.
 *
 * Reached by reference, not by repetition: Schedule 29 paragraph
 * 2C names "the relevant valuation factor" as its B rather than
 * writing 20 into the lump sum rule, so the factor and the cap
 * are one rule in two provisions and a change to s.276 would
 * move the cap without touching Schedule 29.
 *
 * Source: Finance Act 2004 s.276, "Relevant valuation factor":
 * "the relevant valuation factor in relation to any registered
 * pension scheme, or any arrangement under a registered pension
 * scheme, is 20", unless a higher one is agreed with HMRC.
 * Verified against the Act on 27 August 2026.
 */
export const VALUATION_FACTOR = 20;

/**
 * The Lump Sum Allowance: the absolute cap on tax-free pension
 * cash, in pounds.
 *
 * £268,275 since 6 April 2024, when it replaced the Lifetime
 * Allowance. FROZEN IN LAW — it is not indexed, so its real
 * value erodes every year it stands.
 *
 * "Frozen" states the LAW, not how a projection should treat it.
 * Whether to carry this figure forward in real terms is the
 * CALLER's assumption, declared through
 * {@link CommutationLimits.allowance}. Do not read this comment
 * as an instruction to hold the figure fixed in cash.
 *
 * This is the STANDARD allowance. A member holding a Lifetime
 * Allowance protection has a higher one — HMRC PTM174700 puts
 * fixed protection 2016 at £312,500, 2014 at £375,000 and 2012
 * at £450,000, with the other classes worked out per member.
 * None of them is modelled here and none is detectable from
 * what this library is given.
 *
 * Source: ITEPA 2003 s.637P, verified against the Act on
 * 27 August 2026 — <https://www.legislation.gov.uk/ukpga/2003/1/
 * part/9/chapter/15A>. Cited to the instrument rather than to
 * HMRC's Pensions Tax Manual, which is written for
 * administrators and gave the wrong section number when this
 * figure was first transcribed. Its source-archive row is in
 * docs/how-it-works.md.
 */
export const LUMP_SUM_ALLOWANCE = 268275;

// ── A statutory figure that caps nothing here ───────

/**
 * The statutory **Lump Sum and Death Benefit Allowance**: "An individual's
 * 'lump sum and death benefit allowance' is £1,073,100" (ITEPA 2003 s.637R,
 * SA-133). Not one of the three above: it limits no lump sum
 * here. The NHS scheme's least pension for a partial retirement is a share
 * of it (`member/partial.ts`).
 */
export const LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE = 1073100;

// ── Which limb bound ────────────────────────────────

/**
 * The two limbs of the permitted maximum, as a const object so
 * the keys are reachable at a call site instead of a bare
 * literal repeated across modules.
 *
 * `Scheme` IS A MISLEADING NAME AND IS KNOWN TO BE. Both limbs
 * are statutory and bind every registered pension scheme in the
 * UK; the scheme's only contribution to this swap is
 * {@link COMMUTATION_FACTOR}. The name has already leaked into
 * prose that told members "the scheme stops the swap at 25%",
 * which was wrong wherever it appeared.
 *
 * It is not renamed in place on purpose. The whole statutory
 * half of this module moves to the UK-tax library
 * (casomoltd/nhs-pay#15, casomoltd/paye-calc#30), and renaming
 * here as well would spend two breaking changes on one defect.
 * When the rule lands in its new home the key should be named
 * for the statute — `Applicable`, after the applicable amount
 * in Schedule 29 paragraph 2C.
 *
 * Until then: read `Scheme` as the name of a discriminant, not
 * as an attribution, and never render it to a member.
 */
export const LUMP_SUM_CAPS = {
  Scheme: 'scheme',
  Allowance: 'allowance',
} as const;

/** Which limb of the permitted maximum bound. */
export type LumpSumCap =
  (typeof LUMP_SUM_CAPS)[keyof typeof LUMP_SUM_CAPS];

// ── Inputs ──────────────────────────────────────────

/**
 * A cash amount and the date it is stated in.
 *
 * The pairing is the point. An amount without its date cannot be
 * moved into another ruler, and it cannot say which ruler it is
 * already in — cash at retirement and today's money are the same
 * number in different units. A function handed a bare number has
 * to assume one, and its assumption is unwritten.
 */
export interface DatedAmount {
  readonly amount: number;
  readonly asAt: Date;
}

/**
 * Everything the permitted maximum depends on besides the
 * pension itself.
 *
 * EVERY FIELD IS REQUIRED. Each selects WHICH answer you get,
 * not how it is computed, so a default would hand a
 * plausible-but-wrong figure to a caller who forgot it — with no
 * error, no type failure and no failing test. A cap is exactly
 * the kind of figure that looks right at every value except the
 * ones it exists to catch.
 */
export interface CommutationLimits {
  /**
   * The SCHEME's commutation rate — £ of lump sum per £1 of
   * pension. {@link COMMUTATION_FACTOR} for the NHS. The only
   * non-statutory input here.
   */
  readonly commutationFactor: number;
  /**
   * The lump sum allowance, and the date it is stated in.
   *
   * Modelled as a REAL-TERMS constant: the today's-money run
   * tests `amount` as given, and the cash run tests the same cap
   * carried forward to the pension's own date. That is an
   * assumption — the allowance is frozen in law — and a consumer
   * showing these figures should say so.
   */
  readonly allowance: DatedAmount;
  /**
   * The price series the pension was PROJECTED with, used to
   * carry the allowance to the pension's own date.
   *
   * PASS THE ONE FROM `projectPension`'s RESULT. Taking the
   * object rather than a bare rate removes the need to restate
   * the assumption, and gives the conversion the run's own
   * anchor — but it does not make a mismatch impossible:
   * `createPrices` is exported, so a caller can still build a
   * series the pension was never projected with. That is a
   * caller error this library cannot detect.
   */
  readonly prices: Prices;
}

/**
 * The NHS binding of {@link CommutationLimits}.
 *
 * Every field of that interface is required so a non-NHS caller
 * cannot inherit an NHS default by omitting one. That stops a
 * field being LEFT OUT; it does nothing to stop several call
 * sites each assembling the same NHS combination by hand and one
 * of them getting it subtly wrong — a different `asAt`, a
 * `createPrices` of its own, a literal `12`. Two consumers
 * already spelled the date two ways.
 *
 * So the scheme's rate is bound once, here, and the caller gives the
 * other two. Pass the `prices` your own projection returned.
 *
 * `allowance` is what the member has left of the Lump Sum Allowance:
 * {@link standardLumpSumAllowance} where no earlier lump sum used any, and
 * `MemberBenefits.allowanceLeft` after a draw. Both are dated at their
 * prices' own anchor, so pass the one that came from these `prices`: an
 * allowance dated anywhere else is converted across a gap the projection
 * never travelled. It is asked for rather than assumed whole, because a
 * second lump sum tested against a whole allowance reads as tax-free when
 * it isn't (ITEPA 2003 s.637Q, SA-133).
 */
export function nhsCommutationLimits(
  prices: Prices,
  allowance: DatedAmount,
): CommutationLimits {
  return {commutationFactor: COMMUTATION_FACTOR, allowance, prices};
}

/** The whole Lump Sum Allowance, stated at the run date, for a member who
 *  has used none of it. */
export function standardLumpSumAllowance(prices: Prices): DatedAmount {
  return {amount: LUMP_SUM_ALLOWANCE, asAt: prices.asOf};
}

// ── Outputs ─────────────────────────────────────────

/**
 * The permitted maximum tax-free lump sum, and the working
 * behind it.
 *
 * A value object rather than a number because a consumer that
 * stops a control at this figure has to be able to say WHY it
 * stopped, and a UI that re-derives "was it the allowance?" from
 * a comparison keeps a second copy of the rule in the layer
 * least able to test it.
 */
export interface LumpSumLimit {
  /** The most cash this ruler lets the member take tax-free, the automatic
   *  lump sums included. The lower of the two limbs, each of which counts
   *  the lump sum of any pension that can't be swapped. */
  readonly amount: number;
  /**
   * Which limb set `amount`. Equal limbs report `Allowance` — at
   * the crossover the allowance is what stops it moving.
   */
  readonly binding: LumpSumCap;
  /** The applicable-amount limb, before the allowance: worked on the
   *  pension that can be swapped, with the lump sum of any that can't
   *  added to it. */
  readonly schemeMax: number;
  /**
   * The allowance actually tested against, in this ruler — so a
   * consumer cites the figure that was applied rather than the
   * statutory one it assumes was applied.
   */
  readonly allowance: number;
  /**
   * `amount` as a share of the capital value of the benefits,
   * in percentage points.
   *
   * The unit the statute states the rule in, and the one a
   * member can check the rule against — so it is reported here
   * rather than left to a consumer to re-derive from the capital
   * value, which is not a figure this library otherwise hands
   * out. Where every pension drawn can be swapped, it is
   * HMRC_LUMP_SUM_CAP_PCT exactly when the scheme limb binds, and
   * LESS when the allowance does: a flat cash cap is a smaller
   * share of a larger pension. Pension that can't be swapped
   * counts in the capital value and gives only its own lump sum,
   * so beside some the share is below that cap on either limb. A
   * control whose ceiling is labelled 25% then is telling the
   * member a share they are not taking.
   */
  readonly sharePct: number;
}

/**
 * One reading per ruler.
 *
 * Named rather than left inline because it is public API: a
 * consumer writing a caption helper should not have to spell
 * `CommutationResult['limit']` to type its argument.
 */
export interface LumpSumLimits {
  readonly real: LumpSumLimit;
  readonly nominal: LumpSumLimit;
}

/** Commutation, in both rulers, from one call. */
export interface CommutationResult {
  readonly pensionGivenUp: ProjectionMoney;
  readonly residualPension: ProjectionMoney;
  readonly lumpSum: ProjectionMoney;
  /**
   * The full working behind each ruler's maximum — which limb
   * bound it, and both limbs' figures.
   *
   * TWO limits, not one flag, because the rulers can genuinely
   * disagree about which limb stopped the lump sum. They are not
   * one walk in different units: `real` is the model run at zero
   * CPI, growing 1.5% a year, while the allowance is carried
   * forward at CPI — so the pension's real-to-cash ratio and the
   * allowance's are different numbers. Around the crossover
   * there is a band where the allowance binds in today's money
   * and the scheme limb still binds in cash. A consumer shows
   * the limit for the ruler it is displaying; one flag for both
   * would caption one column with the other's reason.
   *
   * The maximum itself is `limit.<ruler>.amount`. It is not also
   * reported as a pair: two shapes for one number is two places
   * an edit can change it.
   */
  readonly limit: LumpSumLimits;
}

// ── The permitted maximum ───────────────────────────

/**
 * The permitted maximum tax-free lump sum: the LOWER of the
 * scheme's 25%-of-capital-value limb and the lump sum allowance.
 *
 * One statutory test, not two rules bolted together, so the
 * `min` below is the rule rather than a convenience.
 *
 * The scheme limb is a fixed point, not a percentage of anything
 * the caller already holds: the cap is on the lump sum as a
 * share of the CAPITAL VALUE of the benefits, and taking a lump
 * sum lowers the pension that value is measured from. With `c`
 * the cap, `v` the valuation factor and `f` the commutation
 * factor, capital value is `v × residual + lumpSum`, and solving
 *
 *     L = c × (v × (P − L/f) + L)
 *
 * for L gives the expression below. With an automatic lump sum A
 * already paid, only the cash above it gives up pension:
 *
 *     L = c × (v × (P − (L − A)/f) + L)
 *
 * which is the same solution with `P + A/f` in place of `P` — on
 * today's constants `(60P + 5A)/14`, and `30P/7` where A is nothing.
 *
 * Written from the named constants rather than from its rearrangement — the familiar
 * `(20P) / (3 + 20/f)` is this same solution with `c = 0.25`
 * already substituted in, which hides the one number a reader
 * would want to check.
 *
 * Module-private, and deliberately so: it solves ONE ruler, so
 * both money arguments must already be in that ruler. Exporting
 * it would put a pair of bare, ruler-less numbers on the public
 * API — the very thing {@link DatedAmount} exists to prevent.
 * Callers get both rulers' limits from {@link commute}, and from
 * {@link cashAt} through a `Drawn`, via {@link limitsIn}.
 */
function lumpSumLimit(
  {pension, automatic, allowance, commutationFactor}: {
    /** In one ruler. */
    readonly pension: number;
    /** The automatic lump sum, in the same ruler: paid without any
     *  pension being given up, and counted in the capital value. */
    readonly automatic: number;
    /** In the SAME ruler as `pension` — the reason this takes a
     *  record rather than two same-typed positionals, where a
     *  transposition would compile and read plausibly. */
    readonly allowance: number;
    readonly commutationFactor: number;
  },
): Omit<LumpSumLimit, 'sharePct'> {
  if (commutationFactor <= 0) {
    throw new RangeError(
      `Commutation factor must be positive, got `
      + `${commutationFactor}`,
    );
  }
  if (pension < 0 || allowance < 0 || automatic < 0) {
    throw new RangeError(
      `Pension, automatic lump sum and allowance must be `
      + `non-negative, got ${pension}, ${automatic} and ${allowance}`,
    );
  }
  const cap = HMRC_LUMP_SUM_CAP_PCT / PER_CENT;
  const schemeMax =
    (VALUATION_FACTOR * cap * (pension + automatic / commutationFactor))
    / (1 - cap + (VALUATION_FACTOR * cap) / commutationFactor);
  // One comparison decides both the figure and the reason, so
  // the two cannot drift into disagreeing.
  const boundByAllowance = allowance <= schemeMax;
  const amount = boundByAllowance ? allowance : schemeMax;

  /* The statute caps the lump sum at a quarter of the capital
     value of the benefits crystallised. This solves that
     as a fixed point, so checking the SOLVED form would prove
     only that the rearrangement agrees with itself; checking the
     ORIGINAL form proves the rearrangement is right. This is the
     one guard here that could fail without the line above it
     already being obviously wrong. The tolerance absorbs rounding
     and nothing else: where the scheme limb binds the two sides are
     equal, and float leaves them up to about 6e-11 of the capital
     value apart across the realistic range. */
  const capitalValue = capitalValueOf(
    amount, {pension, automatic}, commutationFactor);
  invariant(
    amount - cap * capitalValue <= Math.abs(capitalValue) * ON_THE_LIMIT,
    `Lump sum ${amount} exceeds ${HMRC_LUMP_SUM_CAP_PCT}% of `
    + `capital value ${capitalValue} — the fixed point is wrong`,
  );

  return {
    amount,
    binding: boundByAllowance
      ? LUMP_SUM_CAPS.Allowance
      : LUMP_SUM_CAPS.Scheme,
    schemeMax,
    allowance,
  };
}

/**
 * The capital value of what is crystallised, where `amount` is the most
 * cash that is tax-free: all the cash paid, and the pension left after it.
 * The automatic lump sum is paid in full even where `amount` is less, and
 * only cash above it costs pension.
 */
function capitalValueOf(
  amount: number,
  {pension, automatic}: {
    readonly pension: number; readonly automatic: number;
  },
  commutationFactor: number,
): number {
  const paid = Math.max(amount, automatic);
  const pensionLeft = pension - (paid - automatic) / commutationFactor;
  return VALUATION_FACTOR * pensionLeft + paid;
}

/** A lump sum as a share of the capital value, in percentage points. */
function sharePctOf(lumpSum: number, capitalValue: number): number {
  return capitalValue === 0 ? 0 : (lumpSum / capitalValue) * PER_CENT;
}

// ── Commutation ─────────────────────────────────────

/**
 * Commutation at a fraction of the permitted maximum, reported
 * in both rulers.
 *
 * Takes the pension as a {@link ProjectionMoney} rather than a
 * bare number so the ruler travels with the money. A dateless
 * figure cannot say which ruler it is in, and the allowance is a
 * cash amount tested on a date — so the two could only be
 * compared by assuming, which is the defect this signature
 * removes.
 *
 * ERF/LRF is applied BEFORE commutation (§1.18), so `pension` is
 * the pension at retirement after any factor.
 */
export function commute(
  pension: ProjectionMoney,
  fraction: number,
  limits: CommutationLimits,
): CommutationResult {
  if (!(fraction >= 0 && fraction <= 1)) {
    // A caller's mistake, not a library bug, so not `invariant`:
    // see the note at the top of errors.ts.
    throw new RangeError(
      `Commutation fraction must be 0–1, got ${fraction}`,
    );
  }
  const {commutationFactor} = limits;
  const nothing = moneyAt({nominal: 0, real: 0}, pension.asAt);
  const {today, cash} = limitsIn({
    swappable: {pension, automaticLumpSum: nothing},
    fixed: {pension: nothing, automaticLumpSum: nothing},
  }, limits);

  const lumpSum = moneyAt({
    real: today.amount * fraction,
    nominal: cash.amount * fraction,
  }, pension.asAt);
  const pensionGivenUp = divideMoney(lumpSum, commutationFactor);

  return {
    lumpSum,
    pensionGivenUp,
    residualPension: minusMoney(pension, pensionGivenUp),
    limit: {real: today, nominal: cash},
  };
}

// ── Cash across a whole drawing ────────────────────────

/**
 * What a member takes as cash at one drawing, across every section drawn
 * that day: one total, because the scheme's rate is £12 for each £1 of
 * pension in every section and the limit is a quarter of the capital value
 * of everything crystallised. So nothing about the answer depends on
 * which section the cash comes from, and no source is modelled.
 *
 * - `automatic-only`: the 1995 Section's automatic lump sum and
 *   nothing more — nil where the member holds none.
 * - `maximum`: up to the permitted maximum, which counts the
 *   automatic lump sum, and never less than it.
 * - `amount`: a stated total, the automatic lump sum included, in
 *   today's money — the field says which ruler, because a bare amount
 *   could be either.
 */
export const CASH_CHOICES = {
  automaticOnly: 'automatic-only',
  maximum: 'maximum',
  amount: 'amount',
} as const;

export type CashChoice =
  | {readonly kind: typeof CASH_CHOICES.automaticOnly}
  | {readonly kind: typeof CASH_CHOICES.maximum}
  | {
    readonly kind: typeof CASH_CHOICES.amount;
    readonly todaysMoney: number;
  };

/** A pension and the automatic lump sum that comes with it, both after
 *  their factors. */
export interface Crystallised {
  readonly pension: ProjectionMoney;
  readonly automaticLumpSum: ProjectionMoney;
}

/** What one drawing crystallises, by whether the scheme lets the member
 *  swap its pension for cash. */
interface CrystallisedForCash {
  readonly swappable: Crystallised;
  /** Pension that can't be swapped, whose automatic lump sum is paid all
   *  the same: 1995 Section service that ended before 1 April 2008 (SI
   *  1995/300 reg E7(1), SA-134). */
  readonly fixed: Crystallised;
}

/**
 * The cash at a drawing over the crystallised total. `lumpSum` in the
 * result is ALL the cash, the automatic lump sum included, and
 * `pensionGivenUp` is only what the cash above it cost.
 *
 * **Pension that can't be swapped** stays out of the swap: its automatic
 * lump sum is paid, uses up allowance first, and the rest of the maximum
 * is worked on the pension that can be. That order is our reading: reg E7(1)
 * says which pension is barred, and nothing about the limits.
 *
 * On `maximum` the automatic lump sum is paid even where the Lump Sum
 * Allowance is below it, so `lumpSum` can exceed `limit.amount` there:
 * the excess is taxed rather than refused, and `limit` still says what
 * was tax-free.
 *
 * Throws RangeError for a stated amount below the automatic lump sum,
 * which is paid whether or not it is asked for, or above the permitted
 * maximum, which the scheme does not pay.
 */
export function cashAt(
  {swappable, fixed}: CrystallisedForCash,
  choice: CashChoice,
  limits: CommutationLimits,
): CommutationResult {
  const {commutationFactor} = limits;
  const {asAt} = swappable.pension;
  const pension = sumMoney([swappable.pension, fixed.pension], asAt);
  const automatic = sumMoney(
    [swappable.automaticLumpSum, fixed.automaticLumpSum], asAt);
  const {today, cash} = limitsIn({swappable, fixed}, limits);
  const taken = cashTaken(choice, automatic, {today, cash}, limits);
  const lumpSum = moneyAt(taken, pension.asAt);
  const pensionGivenUp = divideMoney(
    minusMoney(lumpSum, automatic), commutationFactor,
  );
  return {
    lumpSum,
    pensionGivenUp,
    residualPension: minusMoney(pension, pensionGivenUp),
    limit: {real: today, nominal: cash},
  };
}

/**
 * The permitted maximum in both rulers, with an automatic lump sum
 * counted in, and the lump sum of pension that can't be swapped taken off
 * the allowance first. The allowance is a real-terms constant: the
 * today's-money reading tests it at the run date, where a caller usually
 * states it, and the cash reading tests the same cap carried to the
 * pension's own date.
 */
function limitsIn(
  {swappable, fixed}: CrystallisedForCash, limits: CommutationLimits,
): {today: LumpSumLimit; cash: LumpSumLimit} {
  const {commutationFactor} = limits;
  const whole = allowancesIn(swappable.pension.asAt, limits);
  const one = (ruler: 'real' | 'nominal'): LumpSumLimit => {
    const paidAnyway = fixed.automaticLumpSum[ruler];
    const pension = swappable.pension[ruler];
    const automatic = swappable.automaticLumpSum[ruler];
    const limit = lumpSumLimit({
      pension, automatic, commutationFactor,
      allowance: Math.max(0, whole[ruler] - paidAnyway),
    });
    const amount = Math.min(whole[ruler], paidAnyway + limit.amount);
    return {
      amount,
      binding: limit.binding,
      schemeMax: paidAnyway + limit.schemeMax,
      allowance: whole[ruler],
      sharePct: sharePctOf(amount, capitalValueOf(amount, {
        pension: pension + fixed.pension[ruler],
        automatic: automatic + paidAnyway,
      }, commutationFactor)),
    };
  };
  return {today: one('real'), cash: one('nominal')};
}

/** The allowance in both rulers, for a pension starting on `asAt`. */
function allowancesIn(
  asAt: Date, {allowance, prices}: CommutationLimits,
): {readonly real: number; readonly nominal: number} {
  return {
    real: prices.valueAt(allowance.amount, allowance.asAt, prices.asOf),
    nominal: prices.valueAt(allowance.amount, allowance.asAt, asAt),
  };
}

/** The total cash a choice takes, in both rulers. */
function cashTaken(
  choice: CashChoice,
  automatic: ProjectionMoney,
  limit: {today: LumpSumLimit; cash: LumpSumLimit},
  {prices}: CommutationLimits,
): {nominal: number; real: number} {
  if (choice.kind === CASH_CHOICES.automaticOnly) {
    return {nominal: automatic.nominal, real: automatic.real};
  }
  if (choice.kind === CASH_CHOICES.maximum) {
    return {
      nominal: Math.max(automatic.nominal, limit.cash.amount),
      real: Math.max(automatic.real, limit.today.amount),
    };
  }
  const value = choice.todaysMoney;
  if (value < automatic.real || value > limit.today.amount) {
    throw new RangeError(
      `Cash of ${value} is outside what can be taken: from the `
      + `automatic ${automatic.real} to the maximum `
      + `${limit.today.amount}`,
    );
  }
  return {
    nominal: prices.valueAt(value, prices.asOf, automatic.asAt),
    real: value,
  };
}
