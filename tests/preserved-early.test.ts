/**
 * Preserved legacy pensions drawn early: which table a member who left first
 * reads, and who can't draw at all; and that nothing at all is drawn
 * before 55, which `projection-agreement.test.ts` holds `projectPension`
 * to as well. GAD's guidance (SA-143) says which
 * tables, and the factors are typed from the current workbook (SA-01). The
 * members are invented, on £40,000 a year with no inflation.
 */
import {describe, expect, it} from 'vitest';
import type {FactorOutcome} from '../src/factor-basis.js';
import {isoDate, isoToDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {Award} from '../src/member/index.js';
import {factor1995} from '../src/sections/section-1995.js';
import {factor2008} from '../src/sections/section-2008.js';
import {factor2015} from '../src/sections/section-2015.js';
import {flatPayMember, PAY, s1995, s2008, s2015} from './flat-pay-member.js';

const on = (day: string) => isoToDate(isoDate(day));
const read = (outcome: FactorOutcome | null) =>
  outcome?.source === 'table'
    ? [outcome.provenance.tableRef, outcome.factor]
    : outcome?.source;
/** Turns 55 on 1 January 2026 and 60 on 1 January 2031. */
const BORN = '1971-01-01';
const born = on(BORN);
const LEFT = on('2010-03-31');

const taking1995 = {
  sections: [SECTIONS.s1995], cash: {kind: 'automatic-only'},
} as const;
const taking2008 = {...taking1995, sections: [SECTIONS.s2008]} as const;

describe('the 1995 Section, left first', () => {
  it('reads 1-401 for the pension and 1-407 for the lump sum from 55 (GAD, '
    + 'SA-143, page 8; tables 1-401 and 1-407, SA-01)', () => {
    const at = (day: string) => [
      read(factor1995(born, LEFT, on(day), 'pension')),
      read(factor1995(born, LEFT, on(day), 'lump-sum')),
    ];
    expect(at('2026-01-01')).toEqual([['1-401', 0.805], ['1-407', 0.906]]);
    expect(at('2027-06-01')).toEqual([['1-401', 0.854], ['1-407', 0.932]]);
  });

  it('reads what a member retiring from service reads (SA-143, page 8: '
    + '"active members before age 60 or preserved members aged 55 or over")',
  () => {
    const drawn = on('2028-04-20');
    for (const applies of ['pension', 'lump-sum'] as const) {
      expect(factor1995(born, LEFT, drawn, applies))
        .toEqual(factor1995(born, drawn, drawn, applies));
    }
  });

  it('has no right to draw early having left on or before 30 March 2000 (SI '
    + '1995/300 reg L1(3)(d)(i), SA-134: "left pensionable employment after '
    + '30th March 2000")', () => {
    const drawing = (left: string, drawn: string) => () =>
      factor1995(born, on(left), on(drawn), 'pension');
    expect(drawing('2000-03-30', '2030-12-31')).toThrow(RangeError);
    expect(drawing('2000-03-31', '2030-12-31')).not.toThrow();
    expect(drawing('2000-03-30', '2031-01-01')).not.toThrow();
  });
});

describe('the 2008 Section, left first', () => {
  it('reads 1-402 from 55, as a member retiring from service does (GAD, '
    + 'SA-143, page 10; table 1-402, SA-01)', () => {
    expect(read(factor2008(born, LEFT, on('2026-01-01'))))
      .toEqual(['1-402', 0.631]);
    expect(read(factor2008(born, LEFT, on('2027-06-01'))))
      .toEqual(['1-402', 0.67]);
    const drawn = on('2030-09-17');
    expect(factor2008(born, LEFT, drawn))
      .toEqual(factor2008(born, drawn, drawn));
  });
});

describe('nothing is drawn before 55, our own limit', () => {
  const REFUSED = new RangeError(
    'the library doesn\'t price a pension drawn before 55');
  const DAY_BEFORE = '2025-12-31';
  const BIRTHDAY = '2026-01-01';

  it.each([
    ['1995, left first', (day: Date) => factor1995(born, LEFT, day, 'pension')],
    ['1995 lump sum', (day: Date) => factor1995(born, day, day, 'lump-sum')],
    ['2008, left first', (day: Date) => factor2008(born, LEFT, day)],
    ['2008, in service', (day: Date) => factor2008(born, day, day)],
    ['2015', (day: Date) => factor2015(born, day, 'pension')],
    ['2015 additional pension',
      (day: Date) => factor2015(born, day, 'additional-pension')],
  ])('no factor is read: %s', (_, factorOn) => {
    expect(() => factorOn(on(DAY_BEFORE))).toThrow(REFUSED);
    expect(() => factorOn(on(BIRTHDAY))).not.toThrow();
  });

  const in1995 = flatPayMember([
    s1995('2002-04-01', '2022-03-31'), s2015('2022-04-01', null),
  ], {born: BORN}).chooseMcCloud('legacy-basis');
  const in2008 = flatPayMember([
    s2008('2009-04-01', '2022-03-31'), s2015('2022-04-01', null),
  ], {born: BORN}).chooseMcCloud('legacy-basis');
  const taking2015 = {...taking1995, sections: [SECTIONS.s2015]} as const;

  it.each([
    ['the 1995 Section, in service', in1995, taking1995],
    ['the 1995 Section, having left',
      in1995.leave(isoDate('2024-03-31')), taking1995],
    ['the 2008 Section, in service and linked', in2008, taking2008],
    ['the 2008 Section, having left',
      in2008.leave(isoDate('2024-03-31')), taking2008],
    ['the 2015 Section, having left',
      in2008.leave(isoDate('2024-03-31')), taking2015],
  ])('draw: %s', (_, member, taking) => {
    expect(() => member.draw(isoDate(DAY_BEFORE), taking)).toThrow(REFUSED);
    expect(() => member.draw(isoDate(BIRTHDAY), taking)).not.toThrow();
  });

  it('partial retirement', () => {
    const part = (day: string) => () => in2008.retirePartially(isoDate(day), {
      share: 0.5, hoursKept: 0.8, cash: {kind: 'automatic-only'},
    });
    expect(part(DAY_BEFORE)).toThrow(REFUSED);
    expect(part(BIRTHDAY)).not.toThrow();
  });
});

describe('a member who left and draws early', () => {
  const factors = ([award]: readonly Award[]) =>
    [read(award.pension.factor), read(award.automaticLumpSum.factor)];

  it('is paid the preserved pension, each part on its own table (SA-143, '
    + 'page 8; 1-401 and 1-407, SA-01)', () => {
    const {awards, pension, cash} = flatPayMember(
      [s1995('2000-04-01', '2010-03-31')], {born: BORN},
    ).draw(isoDate('2027-06-01'), taking1995);
    expect(factors(awards)).toEqual([['1-401', 0.854], ['1-407', 0.932]]);
    // Ten years of £40,000 over 80, and three times that.
    expect(pension.real).toBeCloseTo(5_000 * 0.854, 6);
    expect(cash.real).toBeCloseTo(15_000 * 0.932, 6);
  });

  it('is paid the 2008 Section\'s on 1-402 (SA-143, page 10; SA-01)', () => {
    const {pension} = flatPayMember(
      [s2008('2009-04-01', '2014-03-31')], {born: BORN},
    ).draw(isoDate('2027-06-01'), taking2008);
    expect(pension.real).toBeCloseTo(5 * PAY / 60 * 0.67, 6);
  });

  it('can draw the day after their last, or years after it', () => {
    const left = flatPayMember([
      s1995('2002-04-01', '2022-03-31'), s2015('2022-04-01', null),
    ], {born: BORN}).chooseMcCloud('legacy-basis');
    const drawnAfter = (last: string) => left.leave(isoDate(last))
      .draw(isoDate('2027-06-01'), taking1995).awards;
    const sameDay = drawnAfter('2027-06-01');
    expect(factors(sameDay)).toEqual([['1-401', 0.854], ['1-407', 0.932]]);
    expect(factors(drawnAfter('2027-05-31'))).toEqual(factors(sameDay));
    expect(factors(drawnAfter('2026-04-30'))).toEqual(factors(sameDay));
  });

  it('can draw having opted out and stayed in NHS work, priced as if they had '
    + 'taken the day\'s break the scheme asks for (our simplification)',
  () => {
    const optedOut = flatPayMember([
      s1995('2002-04-01', '2022-03-31'), s2015('2022-04-01', null),
    ], {born: BORN}).chooseMcCloud('legacy-basis')
      .optOut(isoDate('2026-06-30'));
    expect(factors(optedOut.draw(isoDate('2027-06-01'), taking1995).awards))
      .toEqual([['1-401', 0.854], ['1-407', 0.932]]);
  });

  it('can draw a 2008 pension with no link while still in service (NHSBSA, '
    + 'retire and return V3, SA-149)', () => {
    const unlinked = flatPayMember([
      s2008('2008-04-01', '2012-03-31'), s2015('2018-04-01', null),
    ], {born: BORN});
    expect(factors(unlinked.draw(isoDate('2027-06-01'), taking2008).awards)[0])
      .toEqual(['1-402', 0.67]);
  });

  it('is refused having left the 1995 Section by 30 March 2000 (reg '
    + 'L1(3)(d)(i), SA-134)', () => {
    expect(() => flatPayMember(
      [s1995('1996-04-01', '2000-03-30')], {born: BORN},
    ).draw(isoDate('2030-12-31'), taking1995))
      .toThrow(/1995 Section pension .*gives no right to/);
  });
});
