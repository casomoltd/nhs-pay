/**
 * Spans of days and the gaps between them, both sides of every line a
 * scheme rule draws. Dates are counted by hand off a calendar.
 */
import {describe, expect, it} from 'vitest';
import {isoDate, isoToDate} from '../src/iso-date.js';
import {
  between, gapBetween, lastsAtLeast, lastsLongerThan, since, stretchesOf, upTo,
} from '../src/span.js';
import {spanOf} from './helpers.js';

const TWELVE_MONTHS = {months: 12};

describe('between', () => {
  it('refuses an end before its start', () => {
    expect(() => between(isoDate('2015-04-01'), isoDate('2015-03-31')))
      .toThrow(RangeError);
  });

  it('takes a single day', () => {
    expect(spanOf('2015-04-01', '2015-04-01'))
      .toEqual({from: '2015-04-01', to: '2015-04-01'});
  });
});

describe('gapBetween', () => {
  const left = spanOf('2005-04-01', '2010-03-31');

  it('is null where one span runs straight into the next', () => {
    expect(gapBetween(left, spanOf('2010-04-01', null))).toBeNull();
  });

  it('is the days between, both ends included', () => {
    expect(gapBetween(left, spanOf('2010-04-02', null)))
      .toEqual({from: '2010-04-01', to: '2010-04-01'});
  });
});

describe('a gap against a length of time', () => {
  it.each([
    ['a day short', '2011-03-30', false, false],
    ['exactly that long', '2011-03-31', true, false],
    ['a day over', '2011-04-01', true, true],
  ])('%s', (_, to, atLeast, longer) => {
    const gap = spanOf('2010-04-01', to);
    expect(lastsAtLeast(gap, TWELVE_MONTHS)).toBe(atLeast);
    expect(lastsLongerThan(gap, TWELVE_MONTHS)).toBe(longer);
  });
});

describe('stretchesOf', () => {
  it('joins spans that run on and keeps a gap', () => {
    expect(stretchesOf([
      spanOf('2005-04-01', '2010-03-31'), spanOf('2010-04-01', '2012-03-31'),
      spanOf('2013-04-01', null),
    ])).toEqual([
      {from: '2005-04-01', to: '2012-03-31'}, {from: '2013-04-01', to: null},
    ]);
  });
});

describe('part of a span', () => {
  const open = spanOf('2010-04-01', null);
  const on = (iso: string) => isoToDate(isoDate(iso));

  it('ends on the day asked, or is nothing before it starts', () => {
    expect(upTo(open, on('2012-06-30')))
      .toEqual({from: '2010-04-01', to: '2012-06-30'});
    expect(upTo(open, on('2010-03-31'))).toBeNull();
  });

  it('starts on the day asked, or is nothing after it ends', () => {
    expect(since(open, on('2015-04-01')))
      .toEqual({from: '2015-04-01', to: null});
    expect(since(spanOf('2010-04-01', '2015-03-31'), on('2015-04-01')))
      .toBeNull();
  });
});
