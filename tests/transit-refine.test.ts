import { describe, expect, it } from "@effect/vitest";

import { Longitude } from "../src/chart/model.js";
import {
  nextProbe,
  recordProbe,
  RefineState,
  startRefine,
  type RefineBounds,
} from "../src/transit/refine.js";
import type { LongitudeSample } from "../src/transit/search.js";

function sample(julianDay: number): LongitudeSample {
  return { julianDay, longitude: Longitude.make(10), speed: 1 };
}

/** A line through zero at day 3.3, so every probe has a known value. */
function valueOf(at: LongitudeSample): number {
  return at.julianDay - 3.3;
}

const BOUNDS: RefineBounds = { precisionMinutes: 1, maxIterations: 60 };

function start(low: number, high: number, bounds: RefineBounds = BOUNDS): RefineState {
  return startRefine(
    {
      low: sample(low),
      lowValue: valueOf(sample(low)),
      high: sample(high),
      highValue: valueOf(sample(high)),
    },
    bounds,
  );
}

function bracketing(state: RefineState) {
  if (!RefineState.$is("Bracketing")(state))
    throw new Error(`expected Bracketing, got ${state._tag}`);
  return state;
}

function probeOnce(state: RefineState, slopeOf?: (at: LongitudeSample) => number, bounds = BOUNDS) {
  const current = bracketing(state);
  const day = nextProbe(current, slopeOf);
  const at = sample(day);
  return { day, next: recordProbe(current, { sample: at, value: valueOf(at) }, bounds) };
}

describe("Transit refinement", () => {
  it("stops as an exact root when a bracket end is already on zero", () => {
    const state = start(3.3, 10);
    expect(state._tag).toBe("ExactRoot");
    expect(RefineState.$is("ExactRoot")(state) && state.sample.julianDay).toBe(3.3);
  });

  it("stops as narrowed when the bracket starts within the precision", () => {
    const state = start(3.3 - 0.2 / 1440, 3.3 + 0.4 / 1440);
    expect(state._tag).toBe("Narrowed");
    // The end nearer zero wins.
    expect(RefineState.$is("Narrowed")(state) && state.sample.julianDay).toBe(3.3 - 0.2 / 1440);
  });

  it("finds a linear crossing in one probe without a supplied slope", () => {
    expect(probeOnce(start(0, 10)).day).toBeCloseTo(3.3, 9);
  });

  it("bisects when the Newton step leaves the bracket", () => {
    expect(probeOnce(start(0, 10), () => 0.1).day).toBe(5);
  });

  it("bisects on the second probe when the bracket has not halved", () => {
    // A slope far too steep creeps from the lower end: the bracket barely shrinks.
    const first = probeOnce(start(0, 10), () => 100);
    const stalled = bracketing(first.next);
    const second = bracketing(probeOnce(stalled, () => 100).next);
    expect(second.upper.julianDay - second.lower.julianDay).toBeCloseTo(
      (stalled.upper.julianDay - stalled.lower.julianDay) / 2,
      9,
    );
  });

  it("stops as settled when two probes land within half the precision", () => {
    const first = probeOnce(start(0, 10), () => 2);
    const current = bracketing(first.next);
    const at = sample(first.day + 0.1 / 1440);
    const state = recordProbe(current, { sample: at, value: valueOf(at) }, BOUNDS);
    expect(state._tag).toBe("Settled");
  });

  it("stops as an exact root when a probe lands on zero", () => {
    const current = bracketing(start(0, 10));
    const state = recordProbe(current, { sample: sample(3.3), value: 0 }, BOUNDS);
    expect(state._tag).toBe("ExactRoot");
  });

  it("stops as iteration-capped when the probe budget runs out first", () => {
    const bounds = { precisionMinutes: 1, maxIterations: 1 };
    const { next } = probeOnce(start(0, 10, bounds), () => 100, bounds);
    expect(next._tag).toBe("IterationCapped");
  });

  it("converges to the root through the machine", () => {
    let state = start(0, 10);
    while (RefineState.$is("Bracketing")(state)) state = probeOnce(state, () => 2).next;
    expect(state._tag).not.toBe("IterationCapped");
    expect(Math.abs(state.sample.julianDay - 3.3) * 1440).toBeLessThanOrEqual(1);
  });
});
