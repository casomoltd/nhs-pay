/**
 * Pay above the scale salary: each element's price and pensionability as a
 * Post pays it, a contract's full-time week and FTE, and what elements do
 * to a Post's tax, NI and contribution. With no elements a Post is a plain
 * scale salary (post.test.ts holds that).
 */

import {describe, expect, it} from 'vitest';
import {
  CONTRACT_FAMILIES,
  PAY_ELEMENT_KINDS,
  Post,
  RRP_BASES,
  RRP_TERMS,
  RuleUnsourced,
  SESSION_ALLOWANCES,
  WEEK_UNITS,
  fteOf,
  standardWeek,
} from '../src/index.js';
import type {PayElement} from '../src/index.js';
import {
  getTaxYearConfig, NATION_KEYS, TAX_BAND_NAMES, TAX_REGIONS,
} from '@casomoltd/paye-calc';

const YEAR = '2026-27';
/** A day in the 2026-27 scheme year, which the weeks are held for. */
const ON = new Date(2026, 5, 1);
const post = (salary: number, nation: 'england' | 'scotland' | 'wales') =>
  Post.offScale(salary, {nation, payYear: YEAR, taxYear: YEAR});
const hours = (count: number) => ({unit: WEEK_UNITS.hours, count});
const pas = (count: number) => ({unit: WEEK_UNITS.pas, count});
const sessions = (count: number) => ({unit: WEEK_UNITS.sessions, count});

describe('standardWeek', () => {
  it('reads each family in the unit its contract counts', () => {
    // #sa-41: the handbook's 37.5 hours.
    expect(standardWeek(ON, 'england', CONTRACT_FAMILIES.afc))
      .toEqual(hours(37.5));
    // #sa-13, 2026-27 Annex B: rates on a 36-hour week.
    expect(standardWeek(ON, 'scotland', CONTRACT_FAMILIES.afc))
      .toEqual(hours(36));
    // #sa-94, Schedule 02 para 2: 40 hours.
    expect(standardWeek(ON, 'england', CONTRACT_FAMILIES.resident))
      .toEqual(hours(40));
    // #sa-93, Schedule 3 para 2: ten Programmed Activities.
    expect(standardWeek(ON, 'england', CONTRACT_FAMILIES.consultant))
      .toEqual(pas(10));
    // #sa-99, para 2.19: ten sessions.
    expect(standardWeek(ON, 'wales', CONTRACT_FAMILIES.consultant))
      .toEqual(sessions(10));
    // #sa-103, Schedule 4 para 4: 10 Sessions.
    expect(standardWeek(ON, 'wales', CONTRACT_FAMILIES.sas))
      .toEqual(sessions(10));
    // #sa-115, Schedule 4 para 4: 10 Programmed Activities.
    expect(standardWeek(ON, NATION_KEYS.northernIreland, CONTRACT_FAMILIES.sas))
      .toEqual(pas(10));
  });

  it('reads every nation the contract table sources', () => {
    // #sa-114, para 18.a.i: 40 hours.
    expect(standardWeek(
      ON, NATION_KEYS.northernIreland, CONTRACT_FAMILIES.resident,
    )).toEqual(hours(40));
    // #sa-97, para 4: 37½ hours.
    expect(standardWeek(ON, 'wales', CONTRACT_FAMILIES.salariedGp))
      .toEqual(hours(37.5));
    // #sa-111, section 4 para 1: 37½ hours.
    expect(standardWeek(ON, 'scotland', CONTRACT_FAMILIES.salariedDental))
      .toEqual(hours(37.5));
  });

  it('refuses a year no source sets rather than borrow one', () => {
    expect(() => standardWeek(
      new Date(2020, 5, 1), 'england', CONTRACT_FAMILIES.resident,
    )).toThrow(RangeError);
  });
});

describe('fteOf', () => {
  it('is the week over the standard week', () => {
    expect(fteOf(hours(30), ON, 'england', CONTRACT_FAMILIES.afc))
      .toBeCloseTo(0.8, 10);
    expect(fteOf(pas(7), ON, 'england', CONTRACT_FAMILIES.consultant))
      .toBeCloseTo(0.7, 10);
  });

  it('gives 1 for a whole-time AfC week in England and in Scotland', () => {
    // #sa-41 and #sa-13, as in standardWeek above.
    expect(fteOf(hours(37.5), ON, 'england', CONTRACT_FAMILIES.afc)).toBe(1);
    expect(fteOf(hours(36), ON, 'scotland', CONTRACT_FAMILIES.afc)).toBe(1);
  });

  it('stops at 1: hours above full-time are not a larger post', () => {
    expect(fteOf(hours(48), ON, 'england', CONTRACT_FAMILIES.resident))
      .toBe(1);
  });

  it('refuses a week in a unit the contract does not count', () => {
    expect(() => fteOf(
      hours(40), ON, 'england', CONTRACT_FAMILIES.consultant,
    )).toThrow(RangeError);
  });
});

describe('Post.elementLines', () => {
  const lineOf = (p: Post, element: PayElement) =>
    p.withAdjustments({elements: [element]}).elementLines[0];

  it('prices a percentage on the pro-rated scale salary', () => {
    const p = post(40_000, 'england').withAdjustments({fte: 0.5});
    const rrp: PayElement = {
      kind: PAY_ELEMENT_KINDS.rrp,
      amount: {basis: RRP_BASES.percent, pct: 10},
      term: RRP_TERMS.long,
    };
    expect(lineOf(p, rrp)?.pay).toBe(2_000);
  });

  it('prices a session allowance from its published rate', () => {
    const line = lineOf(post(40_000, 'scotland'), {
      kind: PAY_ELEMENT_KINDS.sessionAllowance,
      id: SESSION_ALLOWANCES.scotlandOnCallAvailability,
      sessionsPerYear: 52,
    });
    // #sa-13: £27.51 a session for 2026-27.
    expect(line?.pay).toBeCloseTo(27.51 * 52, 2);
    expect(line?.pensionable).toBe(true);
  });

  it('refuses an allowance the post\'s nation does not pay', () => {
    expect(() => lineOf(post(40_000, 'england'), {
      kind: PAY_ELEMENT_KINDS.sessionAllowance,
      id: SESSION_ALLOWANCES.scotlandOnCallAvailability,
      sessionsPerYear: 52,
    })).toThrow(RangeError);
  });

  it('counts a long-term premium and not a short-term one', () => {
    const rrp = (term: (typeof RRP_TERMS)[keyof typeof RRP_TERMS]) =>
      lineOf(post(40_000, 'england'), {
        kind: PAY_ELEMENT_KINDS.rrp,
        amount: {basis: RRP_BASES.annual, pounds: 1_000},
        term,
      });
    expect(rrp(RRP_TERMS.long)?.pensionable).toBe(true);
    expect(rrp(RRP_TERMS.short)?.pensionable).toBe(false);
  });

  it('never counts overtime, and counts additional hours', () => {
    const p = post(40_000, 'england');
    expect(lineOf(p, {kind: PAY_ELEMENT_KINDS.overtime, pounds: 1})
      ?.pensionable).toBe(false);
    expect(lineOf(p, {kind: PAY_ELEMENT_KINDS.additionalHours, pounds: 1})
      ?.pensionable).toBe(true);
  });

  it('refuses the Welsh sleeping-in allowance until it is sourced', () => {
    expect(() => lineOf(post(40_000, 'wales'), {
      kind: PAY_ELEMENT_KINDS.sessionAllowance,
      id: SESSION_ALLOWANCES.walesSleepingIn,
      sessionsPerYear: 10,
    })).toThrow(RuleUnsourced);
  });
});

describe('a Post with pay elements', () => {
  const config = getTaxYearConfig(YEAR, TAX_REGIONS.rUK);
  const basicRate = config.incomeTaxBands
    .find((band) => band.name === TAX_BAND_NAMES.basicRate)?.rate ?? NaN;
  const base = post(40_000, 'england');
  const withOvertime = base.withAdjustments({
    elements: [{kind: PAY_ELEMENT_KINDS.overtime, pounds: 5_000}],
  });

  it('adds every element to gross and only the pensionable to the base', () => {
    expect(withOvertime.grossPay).toBe(45_000);
    expect(withOvertime.pensionablePay).toBe(40_000);
  });

  it('takes the contribution on pensionable pay and taxes the gross', () => {
    expect(withOvertime.pensionContribution)
      .toBeCloseTo(base.pensionContribution, 2);
    // The £5,000 stays inside the basic-rate band and the NI main-rate band,
    // at the rates paye-calc's 2026-27 rUK config holds.
    expect(withOvertime.tax - base.tax).toBeCloseTo(5_000 * basicRate, 0);
    expect(withOvertime.nationalInsurance - base.nationalInsurance)
      .toBeCloseTo(5_000 * config.nationalInsurance.mainRate, 0);
  });

  it('raises the tier when a pensionable element crosses a threshold', () => {
    const unsocial = base.withAdjustments({
      elements: [{kind: PAY_ELEMENT_KINDS.unsocialHours, pounds: 20_000}],
    });
    expect(unsocial.pensionablePay).toBe(60_000);
    // NHSBSA 2026/27 tiers, "NHSBSA — cost of being in the Scheme" (as in
    // src/pension.ts): £40,000 is tier 4 at 9.8%, £60,000 tier 5 at 10.7%.
    expect(base.pensionRate).toBeCloseTo(9.8, 10);
    expect(unsocial.pensionRate).toBeCloseTo(10.7, 10);
  });

  it('prices take-home on pensionable and non-pensionable pay and a '
    + 'sacrifice together', () => {
    const mixed = base.withAdjustments({
      salarySacrifice: 1_000,
      elements: [
        {kind: PAY_ELEMENT_KINDS.unsocialHours, pounds: 3_000},
        {kind: PAY_ELEMENT_KINDS.overtime, pounds: 2_000},
      ],
    });
    // £40,000 + £3,000 unsocial − £1,000 sacrifice; the overtime isn't
    // pensionable. Tier 4 at 9.8% (NHSBSA 2026/27, as above).
    expect(mixed.grossPay).toBe(45_000);
    expect(mixed.pensionablePay).toBe(42_000);
    expect(mixed.pensionContribution).toBeCloseTo(42_000 * 0.098, 0);
    // Taxed and NI'd on gross less the sacrifice: NI is that of a plain
    // £44,000 post, and tax that of the same pay less the contribution,
    // since the contribution comes off before tax alone.
    const assessed = post(44_000, 'england');
    expect(mixed.nationalInsurance).toBe(assessed.nationalInsurance);
    const afterContribution = post(44_000 - mixed.pensionContribution, 'england')
      .withAdjustments({pensionOptedOut: true});
    expect(mixed.tax).toBeCloseTo(afterContribution.tax, 0);
  });
});
