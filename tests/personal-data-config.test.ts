/**
 * What `casomo.config.mjs` tells `check-personal-data`: the statements, which
 * were printed for real members, are read, and a printed date of birth in
 * one is found. The dates are invented.
 */
import {describe, expect, it} from 'vitest';
// @ts-expect-error the config is plain JavaScript, with no types to read
import config from '../casomo.config.mjs';

/** What the check reads of a rule, by its own header. */
interface Rule {
  readonly re: RegExp;
  readonly allow: (found: string) => boolean;
  readonly context: (before: string) => boolean;
}

const {personalData: {allow, rules: [printedBirth]}} = config as {
  readonly personalData: {
    readonly allow: readonly RegExp[]; readonly rules: readonly [Rule];
  };
};

/** The dates the rule reports in a line, by the check's own steps. */
const found = (line: string): string[] => [...line.matchAll(printedBirth.re)]
  .filter((match) => printedBirth.context(line.slice(0, match.index)))
  .map(([date]) => date)
  .filter((date) => !printedBirth.allow(date));

describe('the personal data check', () => {
  it('reads the statements, and no other test', () => {
    const exempt = (file: string) => allow.some((path) => path.test(file));
    expect(exempt('tests/fixtures/statements/sa-154.json')).toBe(false);
    expect(exempt('tests/fixtures/invented-member.json')).toBe(true);
    expect(exempt('tests/ledger.test.ts')).toBe(true);
    expect(exempt('src/index.ts')).toBe(false);
  });

  it('finds a printed date of birth', () => {
    expect(found('"Date of birth": "31/12/1900"')).toEqual(['31/12/1900']);
    expect(found('Born 3/2/1900')).toEqual(['3/2/1900']);
  });

  it('lets the 1 January placeholder and every other date through', () => {
    expect(found('"Date of birth": "01/01/1900"')).toEqual([]);
    expect(found('"Last day of service": "31/12/1999"')).toEqual([]);
  });
});
