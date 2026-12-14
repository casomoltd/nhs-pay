/**
 * Redacted documents the scheme printed for real members, against the
 * library. Each document in `fixtures/statements/` names its row in
 * docs/source-archive.md, and every figure on it is either checked or
 * skipped, with the reason in words. A skip is a limit of the paper or of
 * the library, never a figure that came out wrong.
 *
 * The two factor tables beside them are GAD's issue of 30 June 2023, which
 * the library no longer holds. Each row names GAD's workbook, the sheet it
 * was transcribed from and where GAD publishes it.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import type {Applies1995} from '../src/factor-basis.js';
import {isoDate, isoToDate} from '../src/iso-date.js';
import {factor1995, RULES_1995} from '../src/sections/section-1995.js';
import {parseCsv} from './helpers.js';

interface Statement {
  readonly source: string;
  readonly printed: Readonly<Record<string, string>>;
  readonly notPrinted: readonly string[];
}

const FOLDER = path.join(import.meta.dirname, 'fixtures', 'statements');
const read = (file: string): Statement => JSON.parse(
  fs.readFileSync(path.join(FOLDER, file), 'utf-8')) as Statement;
const statements = fs.readdirSync(FOLDER)
  .filter((name) => name.endsWith('.json'))
  .map(read);

const pounds = ({printed}: Statement, label: string): number => {
  const amount = /^£([\d,]+\.\d\d)/.exec(printed[label]);
  if (amount === null) throw new Error(`${label} is no amount`);
  return Number(amount[1].replaceAll(',', ''));
};
/** Half a penny: how far a printed amount can be from the one it rounds. */
const ROUNDED = 0.005;

/** One figure per label, each checked or skipped for a reason. */
type Outcome = (() => void) | string;

const DEPENDANTS = 'the library models no survivor or death benefit';

const left1995 = read('sa-154.json');
const OF_1995_LEAVER: Record<string, Outcome> = {
  'Normal Pension Age': () => {
    expect(left1995.printed['Normal Pension Age'])
      .toBe(`${RULES_1995.pensionAge} years`);
  },
  'Lump Sum': () => {
    // Three times a pension that prints as £8,221.81 is up to a penny and a
    // half from three times £8,221.81.
    const multiple = RULES_1995.automaticLumpSum?.multiple ?? 0;
    const off = pounds(left1995, 'Lump Sum')
      - multiple * pounds(left1995, 'Pension');
    expect(Math.abs(off)).toBeLessThan((multiple + 1) * ROUNDED);
  },
  'Pension': 'it holds increases the page gives no date or rate for, so pay '
    + 'times membership over 80 is not the figure printed',
  'Pay': 'it prices the pension only before those increases',
  'Reckonable Membership': 'it is longer than the time from the date joined to '
    + 'the date updated to, and the page doesn\'t say what else it counts',
  'Date first joined NHS Pension Scheme':
    'nothing printed can be worked from it alone',
  'Updated To': 'the page doesn\'t say it is the last day of service',
  'Adult Dependant Pension': DEPENDANTS,
};

const earlyPayment = read('sa-155.json');
/** The pension before its reduction, which isn't printed: half of it is the
 *  Survivor Pension. */
const unreduced = 2 * pounds(earlyPayment, 'Survivor Pension');
/** A factor as the tables print one. */
const factorOf = (amount: number, whole: number) => (amount / whole).toFixed(3);

const lumpSumMultiple = RULES_1995.automaticLumpSum?.multiple ?? 0;
const pensionReduction = factorOf(pounds(earlyPayment, 'Pension'), unreduced);
const lumpSumReduction = factorOf(
  pounds(earlyPayment, 'Lump Sum Retiring Allowance'),
  lumpSumMultiple * unreduced);

/** What the library reads for an invented member who left on the estimate's
 *  last day of employment and draws early, on a day of its own. */
const readHavingLeft = (applies: Applies1995) => factor1995(
  new Date(1970, 0, 1), isoToDate(isoDate('2000-03-31')),
  new Date(2026, 5, 1), applies);

/** Every age that gives a factor in the table the library reads for a
 *  benefit, as issued on 30 June 2023: the issue in use on the day
 *  estimated to. */
const agesReading = (applies: Applies1995, factor: string) => {
  const outcome = readHavingLeft(applies);
  if (outcome.source !== 'table') throw new Error(`no table for ${applies}`);
  const {tableRef} = outcome.provenance;
  return new Set(
    parseCsv(`statements/erf-${tableRef}-2023-06-30.csv`).flatMap((row) =>
      Object.keys(row).filter((month) => /^m\d+$/.test(month)
        && row[month] === factor).map((month) => `${row.age} ${month}`)));
};

const OF_EARLY_PAYMENT: Record<string, Outcome> = {
  'Last Day of Pensionable Employment': () => {
    // The first day a 1995 Section member could leave on and later draw
    // early (SI 1995/300 reg L1(3)(d)(i), SA-134), and this one could. The
    // day before is `preserved-early.test.ts`'s.
    expect(earlyPayment.printed['Last Day of Pensionable Employment'])
      .toBe('31 March 2000');
    expect(() => readHavingLeft('pension')).not.toThrow();
  },
  'Pension': () => {
    expect(pensionReduction).toBe('0.880');
    // If the scheme reads the tables the library does, one age gives both
    // printed reductions.
    const lumpSumAges = agesReading('lump-sum', lumpSumReduction);
    const ages = [...agesReading('pension', pensionReduction)]
      .filter((age) => lumpSumAges.has(age));
    expect(ages).toHaveLength(1);
  },
  'Lump Sum Retiring Allowance': () => {
    expect(lumpSumReduction).toBe('0.951');
  },
  'Survivor Pension': `${DEPENDANTS}; it is read for the pension before its `
    + 'reduction, which isn\'t printed',
  'Life Assurance Lump Sum': `${DEPENDANTS}; at three times the pension, it `
    + 'agrees with the Survivor Pension on what that pension is',
  'Pensionable Pay': 'pay times membership over 80 is a quarter of the pension '
    + 'before its reduction, and the page doesn\'t say which increases that '
    + 'holds or why',
  'Total Membership at Last Day of Pensionable Employment': 'it is shorter than '
    + 'the time between the two days of employment, with no absence printed, '
    + 'and the page doesn\'t say why',
  'First Day of Pensionable Employment':
    'nothing printed can be worked from it alone',
  'Date Estimated to': 'the library holds only the tables in use from 1 '
    + 'December 2026, and the age on that day is redacted',
  'Additional Membership at Last Day of Pensionable Employment': 'it is nil',
  'Membership transferred from a former Scheme': 'it is nil',
  'Mental Health Officer Doubled Years entitlement': 'it is nil',
  'Non-pensionable employment (unpaid absence)': 'it is nil',
};

const OUTCOMES: Record<string, Record<string, Outcome>> = {
  'SA-154': OF_1995_LEAVER,
  'SA-155': OF_EARLY_PAYMENT,
};

describe('every statement', () => {
  it('names a row of the source archive', () => {
    const archive = fs.readFileSync(
      path.join(import.meta.dirname, '..', 'docs', 'source-archive.md'),
      'utf-8');
    expect(statements.length).toBeGreaterThan(0);
    for (const {source} of statements) {
      expect(archive).toContain(`<a id="${source.toLowerCase()}"></a>`);
    }
  });

  it('has each figure checked, or skipped for a reason', () => {
    expect(new Set(statements.map(({source}) => source)))
      .toEqual(new Set(Object.keys(OUTCOMES)));
    for (const {source, printed} of statements) {
      expect(new Set(Object.keys(OUTCOMES[source])))
        .toEqual(new Set(Object.keys(printed)));
    }
  });
});

describe.each(Object.entries(OUTCOMES))('%s', (_, outcomes) => {
  for (const [label, outcome] of Object.entries(outcomes)) {
    if (typeof outcome === 'function') it(label, outcome);
    // Skipped so the run prints the figure and why nothing checks it.
    else it.skip(`${label}: ${outcome}`);
  }
});
