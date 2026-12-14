/**
 * An invented member whose pensions are worked by hand: on £40,000 in every
 * year to 2026 and, past 60 where GAD's curve is flat, every year after it,
 * valued on 31 March 2026.
 */
import {isoDate} from '../src/iso-date.js';
import {memberBenefits, SECTIONS} from '../src/member/index.js';
import type {MemberBenefits, Membership} from '../src/member/index.js';
import type {MemberPay} from '../src/pay-path.js';
import {schemeYearEnd} from '../src/pension/scheme-year.js';
import {spanOf} from './helpers.js';

export const PAY = 40_000;
/** A whole year's slice of it. */
export const SLICE = PAY / 54;
/** The in-service rise with no inflation: CPI + 1.5 (SI 2015/94 Sch 9 para
 *  1, SA-136). */
export const RISE = 1.015;

/** The scheme years from `first` to `last`. */
export const eachYear = (first: number, last: number): number[] =>
  Array.from({length: last - first + 1}, (_, i) => first + i);

/** Whole slices banked in some scheme years, each raised every April after
 *  its own to the one that opens `to`. */
export const banked = (years: readonly number[], to: number): number =>
  years.reduce((sum, year) => sum + SLICE * RISE ** (to - year), 0);

export const s1995 = (from: string, to: string | null): Membership =>
  ({section: SECTIONS.s1995, span: spanOf(from, to)});
export const s2008 = (from: string, to: string | null): Membership =>
  ({section: SECTIONS.s2008, span: spanOf(from, to)});
export const s2015 = (from: string, to: string | null): Membership =>
  ({section: SECTIONS.s2015, span: spanOf(from, to)});

/** Twenty years of the 1995 Section, a quarter of £40,000 a year, then the
 *  2015 Section. */
export const TWENTY_YEARS = [
  s1995('2002-04-01', '2022-03-31'), s2015('2022-04-01', null),
];

export interface FlatPayGiven {
  readonly born?: string;
  /** A year's pay, where it isn't £40,000. */
  readonly paid?: Readonly<Record<number, number>>;
  /** Pay on 31 March 2026, where it isn't. */
  readonly current?: number;
  readonly pay?: Partial<MemberPay>;
  /** A 2015 Section balance at 31 March 2026. */
  readonly stated?: number;
  /** Inflation ahead, where there is any. */
  readonly assumedCpi?: number;
  /** The day they are valued on, where it isn't 31 March 2026. */
  readonly today?: Date;
}

export function flatPayMember(service: readonly Membership[], {
  born = '1960-01-01', paid = {}, current = PAY, pay = {}, stated,
  assumedCpi = 0, today = new Date(2026, 2, 31),
}: FlatPayGiven = {}): MemberBenefits {
  return memberBenefits({
    dateOfBirth: isoDate(born),
    service,
    pay: {
      declared: Array.from({length: 30}, (_, i) => 1996 + i).map((year) => ({
        schemeYearEnd: schemeYearEnd(year), todaysMoney: paid[year] ?? PAY,
      })),
      current: {todaysMoney: current, asAt: isoDate('2026-03-31')},
      ladder: null, partTime: false,
      sacrifices: [], statedBeforeSacrifice: [],
      ...pay,
    },
    statement: stated === undefined
      ? null
      : {accruedPension: stated, yearEnd: schemeYearEnd(2026)},
  }, {assumedCpi, pastYears: 'assumed'}, today);
}
