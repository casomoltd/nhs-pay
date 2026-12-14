/**
 * Which spells of service a legacy pension treats as continuous: split at
 * every gap of 12 months or more, each side is a run with final pay of its
 * own. How a run is priced is `final-salary.ts`'s.
 *
 * The 2015 Section spells linked to a legacy section are spells here too,
 * since its final pay follows them, but they earn it no membership. So a
 * run can hold no membership at all: a member who breaks 2015 Section
 * service and comes back starts a run that is all 2015 Section.
 */
import {invariant} from '../errors.js';
import type {IsoDate} from '../iso-date.js';
import {gapsIn, groupsSplitBy, lastsAtLeast} from '../span.js';
import type {ClosedSpan, Duration, Span} from '../span.js';

/** A spell of service a legacy pension's final pay follows. */
export interface Spell {
  readonly span: ClosedSpan;
  /** Whether it earns this pension membership, as the section's own
   *  service does and a linked 2015 Section spell does not. */
  readonly counts: boolean;
}

/** Spells with no gap of 12 months between them. */
export interface Run {
  /** The service that earns membership, in date order. */
  readonly counted: readonly ClosedSpan[];
  /** All of it, which its final pay is measured over, back from the last
   *  day. */
  readonly service: readonly ClosedSpan[];
  readonly endedOn: IsoDate;
}

/** The gap that ends a run. "Less than 12 months" is continuous: SI
 *  1995/300 reg L4(2) (SA-134) and SI 2008/653 reg 2.A.4(4) and (5)
 *  (SA-135). */
const ENDS_A_RUN: Duration = {months: 12};

/** The gaps in service that end a run, in date order. */
export function runEndsIn(spans: readonly Span[]): ClosedSpan[] {
  return gapsIn(spans).filter((gap) => lastsAtLeast(gap, ENDS_A_RUN));
}

/** Whether the gap between two spans ends a run. */
export function runEndsBetween(earlier: Span, later: Span): boolean {
  return runEndsIn([earlier, later]).length > 0;
}

/** The runs a pension's spells fall into, in date order. */
export function runsOf(spells: readonly Spell[]): Run[] {
  return groupsSplitBy(spells, (earlier, later) =>
    runEndsBetween(earlier.span, later.span)).map(joined);
}

/** Every spell as one run, whatever the gaps between them. */
export function joined(spells: readonly Spell[]): Run {
  const last = spells.at(-1);
  invariant(last !== undefined, 'a run of no service');
  return {
    counted: spells.filter((s) => s.counts).map((s) => s.span),
    service: spells.map((s) => s.span),
    endedOn: last.span.to,
  };
}
