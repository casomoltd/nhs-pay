/**
 * Two years' qualifying service: how each section counts them, who doesn't
 * need them, and where someone short of them is refused. Each rule is tested
 * on both sides of its line. The members are invented, on £40,000 a year.
 */
import {taxYearEnd} from '@casomoltd/paye-calc';
import {describe, expect, it} from 'vitest';
import {NOT_MODELLED} from '../src/errors.js';
import {isoDate} from '../src/iso-date.js';
import {firstYearOver, SECTIONS} from '../src/member/index.js';
import type {
  MemberBenefits, Membership, SectionId,
} from '../src/member/index.js';
import {flatPayMember, s1995, s2008, s2015, SLICE} from './flat-pay-member.js';

const automaticOnly = {kind: 'automatic-only'} as const;
const JUNE = isoDate('2026-06-01');
/** 61 in June 2026: under the 2008 Section's 65 and a 2015 pension age of
 *  67, and left the 1995 Section before 60. */
const BORN = '1965-01-01';
const SHORT = expect.objectContaining(
  {code: NOT_MODELLED.underTwoYearsService}) as Error;

const member = (...service: Membership[]) =>
  flatPayMember(service, {born: BORN});
const drawing = (
  benefits: MemberBenefits,
  sections: readonly SectionId[] = benefits.sections, on = JUNE,
) => {
  const [first, ...rest] = sections;
  return () => benefits.draw(
    on, {sections: [first, ...rest], cash: automaticOnly});
};

describe('two years, and a day under', () => {
  it.each([
    ['1995 (SI 1995/300 reg L1(1)(a), SA-134)', s1995, 2005],
    ['2008 (SI 2008/653 reg 2.D.1(2)(a), SA-135)', s2008, 2009],
    ['2015 (SI 2015/94 reg 72(a), SA-136)', s2015, 2016],
  ] as const)('in the %s Section', (_, inSection, year) => {
    const left = (day: string) =>
      member(inSection(`${year}-04-01`, `${year + 2}-${day}`));
    expect(drawing(left('03-31'))).not.toThrow();
    expect(() => left('03-31').now()).not.toThrow();
    expect(drawing(left('03-30'))).toThrow(SHORT);
    expect(() => left('03-30').now()).toThrow(SHORT);
  });

  it('added up to exactly two from spells joined, whatever floating point '
    + 'makes of it', () => {
    // Six days, then a year and 359.
    expect(drawing(member(
      s1995('2005-04-01', '2005-04-06'), s1995('2005-05-01', '2007-04-24'),
    ))).not.toThrow();
  });
});

describe('who doesn\'t need them', () => {
  it('someone who left the 1995 Section at 60 (SI 1995/300 reg E1(1), '
    + 'SA-134)', () => {
    const left = (day: string) => flatPayMember(
      [s1995('2009-01-01', day)], {born: '1950-01-01'});
    expect(drawing(left('2010-01-01'))).not.toThrow();
    expect(drawing(left('2009-12-31'))).toThrow(SHORT);
  });

  it('someone who draws the 2008 Section at 65 (SI 2008/653 reg '
    + '2.D.1(2)(d), SA-135)', () => {
    const year = flatPayMember(
      [s2008('2012-04-01', '2013-03-31')], {born: '1961-01-01'});
    expect(drawing(year, year.sections, isoDate('2026-01-01')))
      .not.toThrow();
    expect(drawing(year, year.sections, isoDate('2025-12-31')))
      .toThrow(SHORT);
  });

  it('someone who stops building the 2015 Section after their pension age '
    + '(SI 2015/94 reg 73(1)(b), SA-136)', () => {
    // 66 on 1 January 2026, their State Pension age.
    const left = (day: string) => flatPayMember(
      [s2015('2025-04-01', day)], {born: '1960-01-01'});
    expect(drawing(left('2026-01-01'))).not.toThrow();
    expect(drawing(left('2025-12-31'))).toThrow(SHORT);
  });
});

describe('a break in a legacy section, for someone short of two years', () => {
  it.each([
    ['1995 (SI 1995/300 reg L4(4), SA-134)', s1995, 2000],
    ['2008 (SI 2008/653 regs 2.A.4(5) and 2.A.6(4), SA-135)', s2008, 2009],
  ] as const)('joins under 12 months in the %s Section, and not at 12 '
    + '(NHSBSA, refunds guide V1, SA-167)', (_, inSection, year) => {
    // Eighteen months, then eighteen more.
    const back = (day: string) => member(
      inSection(`${year}-04-01`, `${year + 1}-09-30`),
      inSection(`${year + 2}-${day}`, `${year + 4}-03-31`));
    expect(drawing(back('09-30'))).not.toThrow();
    expect(drawing(back('10-01'))).toThrow(SHORT);
  });

  it('leaves two years before it to count after it (SI 1995/300 regs C3(4) '
    + 'and L4(6), SA-134; SI 2008/653 reg 2.A.6(8), SA-135)', () => {
    const then18Months = (first: Membership, second: Membership) =>
      drawing(member(first, second));
    expect(then18Months(
      s1995('2000-04-01', '2002-03-31'), s1995('2003-04-01', '2004-09-30'),
    )).not.toThrow();
    expect(then18Months(
      s2008('2009-04-01', '2011-03-31'), s2008('2012-04-01', '2013-09-30'),
    )).not.toThrow();
  });

  it('leaves a first spell short of them with no pension, whatever follows '
    + '(NHSBSA, refunds guide V1, SA-167: "their only options ... are either '
    + 'a refund of contributions or to consider a transfer")', () => {
    const first = s1995('2000-04-01', '2001-09-30');
    expect(drawing(member(first, s1995('2002-10-01', '2006-03-31'))))
      .toThrow(SHORT);
    expect(drawing(member(first, s1995('2002-09-30', '2006-03-31'))))
      .not.toThrow();
    // In the 2008 Section too, drawn under 65.
    expect(drawing(member(
      s2008('2009-04-01', '2010-09-30'), s2008('2011-10-01', '2015-03-31'),
    ))).toThrow(SHORT);
    // And for someone whose last spell ends at 60, which needs no two years.
    expect(drawing(flatPayMember([
      s1995('2005-04-01', '2006-09-30'), s1995('2007-10-01', '2010-01-01'),
    ], {born: '1950-01-01'}))).toThrow(SHORT);
  });

  it('leaves it with none where the later spells are linked, for a draw and '
    + 'a partial retirement alike', () => {
    const serving = member(
      s1995('2012-04-01', '2013-03-31'), s1995('2014-04-01', '2015-03-31'),
      s2015('2015-04-01', null));
    expect(drawing(serving.leave(isoDate('2026-05-01')), [SECTIONS.s1995]))
      .toThrow(SHORT);
    expect(() => serving.retirePartially(
      JUNE, {share: 0.5, hoursKept: 0.8, cash: automaticOnly}))
      .toThrow(SHORT);
  });
});

describe('a legacy section and the 2015', () => {
  /** Away five years to the day before the return, or a day longer. */
  const FIVE_AWAY = s2015('2019-04-01', '2020-03-31');
  const LONGER = s2015('2019-04-02', '2020-04-01');

  it.each([['1995', s1995], ['2008', s2008]] as const)(
    'share one count while the link holds, from the %s (SI 2015/95 reg '
    + '7(5), SA-137)', (_, inSection) => {
      const year = inSection('2013-04-01', '2014-03-31');
      expect(drawing(member(year, FIVE_AWAY))).not.toThrow();
      expect(drawing(member(year, LONGER))).toThrow(SHORT);
      // Neither one alone.
      const apart = member(year, LONGER);
      for (const section of apart.sections) {
        expect(drawing(apart, [section])).toThrow(SHORT);
      }
    });

  it('count apart once it breaks, and a legacy one that qualified counts '
    + 'for both (SI 2015/94 reg 22(1)(e) and (7), SA-136)', () => {
    const twoYears = s1995('2012-04-01', '2014-03-31');
    expect(drawing(member(twoYears, LONGER))).not.toThrow();
    expect(drawing(member(s1995('2012-04-02', '2014-03-31'), LONGER)))
      .toThrow(SHORT);
  });

  it('don\'t count a first legacy spell too short to join the second (SI '
    + '1995/300 reg C3(4), SA-134)', () => {
    // A year, half a year, then a year of the 2015 Section, linked.
    const back = (day: string) => drawing(member(
      s1995('2012-04-01', '2013-03-31'), s1995(day, '2014-09-30'),
      s2015('2015-04-01', '2016-03-31'),
    ), [SECTIONS.s2015]);
    expect(back('2014-03-31')).not.toThrow();
    expect(back('2014-04-01')).toThrow(SHORT);
  });

  it('are told apart by a leaving at 60, which exempts the 1995 alone, as the '
    + 'link ends its service with the 2015 Section\'s (SI 2015/95 reg 7(1), '
    + 'SA-137)', () => {
    const linked = (left: string) => flatPayMember([
      s1995('2014-10-01', '2015-03-31'), s2015('2015-04-01', left),
    ], {born: '1956-01-01'});
    const own1995 = [SECTIONS.s1995];
    expect(drawing(linked('2016-01-01'), own1995)).not.toThrow();
    expect(drawing(linked('2015-12-31'), own1995)).toThrow(SHORT);
    expect(drawing(linked('2016-01-01'), [SECTIONS.s2015])).toThrow(SHORT);
  });

  it('share it only as far as the link goes, which a longer gap ends', () => {
    // A year and a half by the gap, however much follows it.
    const left = member(
      s1995('2013-04-01', '2014-03-31'), s2015('2015-04-01', '2015-09-30'),
      s2015('2020-10-02', '2024-03-31'));
    expect(drawing(left, [SECTIONS.s1995])).toThrow(SHORT);
  });
});

describe('earlier 1995 service, for someone who joined the 2008', () => {
  const twoYears = s1995('1999-04-01', '2001-03-31');

  it('counts from 1 October 2008 (SI 2008/653 reg 2.A.5(1)(i), SA-135)',
    () => {
      expect(drawing(member(twoYears, s2008('2008-10-01', '2009-09-30'))))
        .not.toThrow();
      const tooSoon = member(twoYears, s2008('2008-09-30', '2009-09-29'));
      expect(drawing(tooSoon, [SECTIONS.s2008])).toThrow(SHORT);
      // The other section can still be drawn.
      expect(drawing(tooSoon, [SECTIONS.s1995])).not.toThrow();
      expect(() => tooSoon.now()).toThrow(SHORT);
    });

  it('counts only where it had itself qualified', () => {
    const short = member(
      s1995('1999-04-01', '2000-09-30'), s2008('2008-10-01', '2010-03-31'));
    expect(drawing(short, [SECTIONS.s2008])).toThrow(SHORT);
    expect(drawing(short, [SECTIONS.s1995])).toThrow(SHORT);
  });
});

describe('a break in 2015 Section service (SI 2015/94 reg 23, SA-136)', () => {
  const year = (from: number) => s2015(`${from}-04-01`, `${from + 1}-03-31`);

  it('joins five years or less, and not a day longer', () => {
    expect(drawing(member(year(2015), year(2021)))).not.toThrow();
    expect(drawing(
      member(year(2015), s2015('2021-04-02', '2022-04-01')))).toThrow(SHORT);
  });

  it('longer than that leaves two years before it to count', () => {
    const first = s2015('2015-04-01', '2017-03-31');
    expect(drawing(member(first, year(2023)))).not.toThrow();
    expect(drawing(member(s2015('2015-04-02', '2017-03-31'), year(2023))))
      .toThrow(SHORT);
  });
});

describe('the McCloud years', () => {
  // A year of the 1995 Section, three away, and a year of the window.
  const choosing = () => member(
    s1995('2011-04-01', '2012-03-31'), s2015('2015-04-01', '2016-03-31'));

  it('are legacy service on legacy rules, so 12 months away is too long',
    () => {
      expect(drawing(choosing().chooseMcCloud('legacy-basis')))
        .toThrow(SHORT);
    });

  it('are 2015 service on 2015 rules, linked across five years or less '
    + '(SI 2023/985 reg 12(5), SA-140; SI 2015/95 reg 7(5), SA-137)', () => {
    expect(drawing(choosing().chooseMcCloud('section-2015-basis')))
      .not.toThrow();
  });
});

describe('someone still building, with an earlier spell a long break closed '
  + '(NHSBSA, refunds guide V1, SA-167)', () => {
  const on = s2015('2020-04-01', null);
  const holds = (benefits: MemberBenefits) => () => benefits.now();
  const input = (benefits: MemberBenefits) => () =>
    benefits.pensionInputPeriod(taxYearEnd(2027), 0);

  it('is refused for one short of two years, in what they hold and a '
    + 'year\'s input and allowance', () => {
    // The 1995 Section, ten years away, then the 2015.
    const since = (from: string) => member(
      s1995(from, '2010-03-31'), on);
    // The allowance needs a last day, which is still to come.
    const allowance = (benefits: MemberBenefits) => () => firstYearOver({
      benefits: [benefits.leave(isoDate('2027-03-31'))],
      today: new Date(2026, 2, 31), contributions: 0,
    });
    for (const asked of [holds, input, allowance]) {
      expect(asked(since('2009-04-01'))).toThrow(SHORT);
      expect(asked(since('2008-04-01'))).not.toThrow();
    }
  });

  it('can still draw a section that did qualify', () => {
    const both = member(
      s1995('1999-04-01', '2001-03-31'), s2008('2008-09-30', '2009-09-29'),
      on);
    expect(holds(both)).toThrow(SHORT);
    expect(drawing(both, [SECTIONS.s1995])).not.toThrow();
    expect(drawing(both, [SECTIONS.s2008])).toThrow(SHORT);
  });

  it.each([
    ['1995', s1995, 2000], ['2008', s2008, 2009],
  ] as const)('is refused at 12 months away in the %s Section, and not a day '
    + 'short of it', (_, inSection, year) => {
    const back = (day: string) => member(
      inSection(`${year}-04-01`, `${year + 1}-03-31`),
      inSection(`${year + 2}-${day}`, '2015-03-31'),
      s2015('2015-04-01', null));
    const choice = (benefits: MemberBenefits) =>
      benefits.remedy ? benefits.chooseMcCloud('legacy-basis') : benefits;
    expect(holds(back('03-31'))).not.toThrow();
    expect(input(choice(back('03-31')))).not.toThrow();
    expect(holds(back('04-01'))).toThrow(SHORT);
    expect(input(choice(back('04-01')))).toThrow(SHORT);
  });

  it('is refused at more than five years away in the 2015 Section, and not '
    + 'at five', () => {
    const back = (day: string) => member(
      s2015('2015-04-01', '2016-03-31'), s2015(day, null));
    expect(holds(back('2021-04-01'))).not.toThrow();
    expect(holds(back('2021-04-02'))).toThrow(SHORT);
    expect(input(back('2021-04-02'))).toThrow(SHORT);
  });

  it('is refused with a return still to come after more than five years, '
    + 'and not inside them', () => {
    // A year to 31 March 2022, and back after today, 31 March 2026.
    const back = (day: string) => member(
      s2015('2021-04-01', '2022-03-31'), s2015(day, null));
    for (const asked of [holds, input]) {
      expect(asked(back('2027-04-01'))).not.toThrow();
      expect(asked(back('2027-04-02'))).toThrow(SHORT);
    }
  });

  it('is read on the day of a return still to come, for a year\'s input',
    () => {
      // 64 when valued, and 65 by the return, when the 2008 Section pays.
      const back = flatPayMember(
        [s2008('2013-04-01', '2014-03-31'), s2015('2026-07-01', null)],
        {born: '1961-01-01', today: new Date(2025, 11, 31)});
      expect(holds(back)).toThrow(SHORT);
      expect(input(back)).not.toThrow();
    });

  it('is refused whatever else comes after that return', () => {
    const left = member(
      s2015('2019-04-01', '2020-03-31'), s2015('2026-05-01', '2026-06-30'));
    for (const asked of [holds, input]) expect(asked(left)).toThrow(SHORT);
    const rejoining = member(s2015('2019-04-01', '2020-03-31'))
      .rejoin(isoDate('2026-05-01'));
    for (const asked of [holds, input]) {
      expect(asked(rejoining)).toThrow(SHORT);
    }
  });

  it('isn\'t refused while the link still reaches what is being built', () => {
    // Half a year of 1995, five away, then the 2015 Section from July 2019
    // and a day short of two years in all on 30 December 2020.
    const linked = (back: string) => flatPayMember(
      [s1995('2014-01-01', '2014-06-30'), s2015(back, null)],
      {born: BORN, today: new Date(2020, 11, 30)});
    expect(holds(linked('2019-07-01'))).not.toThrow();
    expect(holds(linked('2019-07-02'))).toThrow(SHORT);
  });

  it('isn\'t refused for the 2008 Section from 65 (SI 2008/653 reg '
    + '2.D.1(2)(d), SA-135), nor for the 1995 having left it at 60 (SI '
    + '1995/300 reg E1(1), SA-134)', () => {
    const year2008 = (today: Date) => flatPayMember(
      [s2008('2013-04-01', '2014-03-31'), on], {born: '1961-01-01', today});
    for (const asked of [holds, input]) {
      expect(asked(year2008(new Date(2025, 11, 31)))).toThrow(SHORT);
      expect(asked(year2008(new Date(2026, 0, 1)))).not.toThrow();
    }
    const left1995 = (day: string) => flatPayMember(
      [s1995('2013-04-01', day), on], {born: '1954-01-01'});
    expect(holds(left1995('2013-12-31'))).toThrow(SHORT);
    expect(holds(left1995('2014-01-01'))).not.toThrow();
  });
});

describe('someone still building', () => {
  const joined2025 = () => member(s2015('2025-04-01', null));
  const taking = {share: 1, hoursKept: 0.8, cash: automaticOnly} as const;

  it('is told what they hold, and a year\'s input', () => {
    expect(joined2025().now().total.real).toBeCloseTo(SLICE, 6);
    expect(() => joined2025().pensionInputPeriod(taxYearEnd(2027), 0))
      .not.toThrow();
  });

  it('can\'t retire partially until they have them, at any age (SI 1995/300 '
    + 'reg E5A(1)(a)(ii), SA-134; SI 2015/94 reg 84(1)(c), SA-136)', () => {
    const part = (benefits: MemberBenefits, on: string) => () =>
      benefits.retirePartially(isoDate(on), taking);
    expect(part(joined2025(), '2027-03-31')).toThrow(SHORT);
    expect(part(joined2025(), '2027-04-01')).not.toThrow();
    const at71 = flatPayMember(
      [s2015('2025-04-01', null)], {born: '1955-01-01'});
    expect(part(at71, '2027-03-31')).toThrow(SHORT);
  });

  it('takes a share of a first 2008 spell short of them from 65, as a full '
    + 'draw takes it, and not before (SI 2008/653 regs 2.D.1(2)(d) and '
    + '2.D.5(1)(b), SA-135; our reading)', () => {
    // 65 on 1 January 2026.
    const serving = flatPayMember([
      s2008('2012-04-02', '2013-03-31'), s2008('2014-04-01', '2015-03-31'),
      s2015('2015-04-01', null),
    ], {born: '1961-01-01'});
    for (const [on, earns] of [
      ['2025-12-31', false], ['2026-01-01', true],
    ] as const) {
      const part = () => serving.retirePartially(
        isoDate(on), {...taking, share: 0.2});
      const full = drawing(
        serving.leave(isoDate(on)), [SECTIONS.s2008], isoDate(on));
      for (const asked of [part, full]) {
        if (earns) expect(asked).not.toThrow();
        else expect(asked).toThrow(SHORT);
      }
    }
  });

  it('is refused once they leave short of them, and can come back', () => {
    const left = joined2025().leave(isoDate('2026-03-31'));
    expect(() => left.now()).toThrow(SHORT);
    expect(drawing(left)).toThrow(SHORT);
    expect(() => left.pensionInputPeriod(taxYearEnd(2026), 0))
      .toThrow(SHORT);
    expect(() => firstYearOver({
      benefits: [left], today: new Date(2026, 2, 31), contributions: 0,
    })).toThrow(SHORT);
    const back = left.rejoin(isoDate('2026-04-01'));
    expect(drawing(back.leave(isoDate('2027-03-31')), back.sections,
      isoDate('2027-06-01'))).not.toThrow();
  });

  it('isn\'t refused today for a leaving still to come', () => {
    const leaving = joined2025().leave(isoDate('2026-12-31'));
    expect(() => leaving.now()).not.toThrow();
    expect(() => leaving.pensionInputPeriod(taxYearEnd(2027), 0))
      .toThrow(SHORT);
    // The same from a record that ends after today.
    expect(member(s2015('2025-04-01', '2026-12-31')).now().total.real)
      .toBeCloseTo(SLICE, 6);
  });

  it('isn\'t refused a year\'s input for a leaving by which they qualify',
    () => {
      const leaving = joined2025().leave(isoDate('2027-06-30'));
      expect(() => leaving.pensionInputPeriod(taxYearEnd(2027), 0))
        .not.toThrow();
    });
});
