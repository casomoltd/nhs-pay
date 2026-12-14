/**
 * The first day a member can come back to build the 2015 Section, and a
 * return the library refuses because of what they drew while away. The
 * member is invented, and past every age that matters here. What a return
 * does to the pot is `member-events.test.ts`'s.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {SECTIONS} from '../src/member/index.js';
import type {LegacySectionId, Membership} from '../src/member/index.js';
import {flatPayMember, s1995, s2008, s2015} from './flat-pay-member.js';

const BORN = {born: '1950-01-01'};
/** The member with one section drawn on 1 January 2013, then back. */
const drawnThenBack = (
  service: readonly Membership[], section: LegacySectionId, on: string,
) => flatPayMember(service, BORN).draw(isoDate('2013-01-01'), {
  sections: [section], cash: {kind: 'automatic-only'},
}).benefits.rejoin(isoDate(on));

describe('the 2015 Section, which opened on 1 April 2015 (SI 2015/94, '
  + 'SA-136)', () => {
  it('can\'t be joined by coming back before then', () => {
    const back = (on: string) => () => flatPayMember(
      [s1995('2000-04-01', '2010-03-31')], BORN).rejoin(isoDate(on));
    expect(back('2012-04-01')).toThrow(RangeError);
    expect(back('2015-03-31')).toThrow(/rejoin: .*before .* opened/);
    expect(back('2015-04-01')).not.toThrow();
  });

  it('can\'t hold service from before then on the record', () => {
    const from = (day: string) => () => flatPayMember([s2015(day, null)]);
    expect(from('2010-04-01')).toThrow(/section-2015 .*before .* opened/);
    expect(from('2015-03-31')).toThrow(RangeError);
    expect(from('2015-04-01')).not.toThrow();
  });
});

describe('coming back after drawing a legacy section', () => {
  it.each([
    [SECTIONS.s2008, s2008('2008-04-01', '2012-03-31')],
    [SECTIONS.s1995, s1995('2000-04-01', '2012-03-31')],
  ] as const)('isn\'t modelled where it puts remedy service in %s '
    + '(PSPJOA 2022 ss.1 and 4(9)(a), SA-130)', (section, legacy) => {
    const refused = expect.objectContaining(
      {code: NOT_MODELLED.remedyAfterLegacyDraw});
    const back = (on: string) => () => drawnThenBack([legacy], section, on);
    expect(back('2016-04-01')).toThrow(refused);
    // Exactly five years away is the first gap that leaves no remedy.
    expect(back('2017-03-31')).toThrow(refused);
    expect(back('2017-04-01')).not.toThrow();
  });

  it('is fine where the remedy service goes on the other section', () => {
    const back = drawnThenBack([
      s1995('1995-04-01', '2003-03-31'), s2008('2009-04-01', '2012-03-31'),
    ], SECTIONS.s1995, '2016-04-01');
    expect(back.sections).toEqual([SECTIONS.s2008, SECTIONS.s2015]);
    expect(back.remedy).toBe(true);
  });

  it('is fine where final pay would have two long gaps in it, since a 2008 '
    + 'pension in payment is never worked out again (SI 2015/95 reg 16, '
    + 'SA-137)', () => {
    // A year away before the 2015 Section, then three after it.
    const away = flatPayMember([
      s2008('2012-04-02', '2014-03-31'), s2015('2015-04-01', '2018-03-31'),
    ], {born: '1955-01-01'});
    const unordered = expect.objectContaining(
      {code: NOT_MODELLED.finalPayBreaks});
    const on = isoDate('2021-04-01');
    expect(() => away.rejoin(on)).toThrow(unordered);

    const back = away.draw(isoDate('2020-01-01'), {
      sections: [SECTIONS.s2008], cash: {kind: 'automatic-only'},
    }).benefits.rejoin(on);
    expect(back.sections).toEqual([SECTIONS.s2015]);
    expect(back.now().bySection).toHaveLength(1);
    // A year's input is worked as if nothing were drawn, so it needs that
    // final pay once the second gap is behind the year.
    expect(() => back.pensionInputPeriod(taxYearEnd(2023), 0))
      .toThrow(unordered);
    expect(() => back.pensionInputPeriod(taxYearEnd(2019), 0)).not.toThrow();
  });
});
