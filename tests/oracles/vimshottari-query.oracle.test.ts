/**
 * This oracle checks the four active periods returned by Vimshottari `at`.
 *
 * ```ts
 * at(timeline, nextPeriod.start) // → the next period at the shared boundary
 * at(timeline, lastPeriod.end) // → null
 * ```
 *
 * For every sampled instant, the result is the enclosing branch of half-open
 * periods, or null outside the timeline. The Vimshottari README specifies that
 * the two deepest levels split their parents by cycle weights, on whole
 * minutes from the parent's start. The model builds those cuts with integer
 * arithmetic and checks both sides of a selected boundary at all four levels.
 * Generated inputs supply contiguous Mahadashas and Antardashas directly.
 * Short parents exercise zero-duration children. The same queries can be
 * made against a controlled clock by omitting the time argument.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Cause, Clock, DateTime, Effect, Exit } from "effect";
import * as fc from "fast-check";

import { at } from "../../src/dasha/index.js";
import { vimshottariDasha } from "../../src/provenance.js";

const minute = 60_000;
const cycle = [
  "Ketu",
  "Venus",
  "Sun",
  "Moon",
  "Mars",
  "Rahu",
  "Jupiter",
  "Saturn",
  "Mercury",
] as const;
const weights = [7, 20, 6, 10, 7, 18, 16, 19, 17] as const;
type Period = { lord: (typeof cycle)[number]; start: number; end: number };
const law = "Vimshottari active periods at shared boundaries";
const arbitrary = fc.record({
  origin: fc.constantFrom(Date.UTC(2000, 1, 29), Date.UTC(2026, 11, 31), Date.UTC(1999, 0, 31)),
  spanMinutes: fc.oneof(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 2_880, max: 500_000 })),
  lordIndex: fc.integer({ min: 0, max: 8 }),
  childIndex: fc.integer({ min: 1, max: 8 }),
  grandchildIndex: fc.integer({ min: 1, max: 8 }),
  useClock: fc.boolean(),
});
type History = {
  origin: number;
  spanMinutes: number;
  lordIndex: number;
  childIndex: number;
  grandchildIndex: number;
  useClock: boolean;
};

function parents({ origin, spanMinutes, lordIndex }: History) {
  const start = origin + 17;
  const span = spanMinutes * minute + 321;
  return Array.from({ length: 2 }, (_, index) => {
    const first = start + index * 2 * span;
    return {
      period: { lord: cycle[(lordIndex + index) % 9]!, start: first, end: first + 2 * span },
      children: Array.from({ length: 2 }, (_, child) => ({
        lord: cycle[(lordIndex + index + child) % 9]!,
        start: first + child * span,
        end: first + (child + 1) * span,
      })),
    };
  });
}

function subdivide(parent: Period): Period[] {
  const first = cycle.indexOf(parent.lord);
  const positions = Array.from({ length: 9 }, (_, index) => (first + index) % 9);
  const cuts = Arr.map(positions, (_, index) => {
    const share = Arr.reduce(positions.slice(0, index), 0, (sum, lord) => sum + weights[lord]!);
    // Round the elapsed share to the nearest minute using integer arithmetic.
    return (
      parent.start +
      minute * Math.floor(((parent.end - parent.start) * share + 60 * minute) / (120 * minute))
    );
  });
  return Arr.map(positions, (position, index) => ({
    lord: cycle[position]!,
    start: cuts[index]!,
    end: cuts[index + 1] ?? parent.end,
  }));
}

function queryTimes(history: History) {
  const top = parents(history);
  const first = top[0]!;
  const antar = first.children[0]!;
  const pratyantar = subdivide(antar)[history.childIndex]!;
  const sookshma = subdivide(pratyantar)[history.grandchildIndex]!;
  const boundaries = [
    first.period.start,
    antar.end,
    first.period.end,
    pratyantar.start,
    sookshma.start,
    top[1]!.period.end,
  ];
  return Arr.flatMap(boundaries, (boundary) => [boundary - 1, boundary, boundary + 1]);
}

function model(history: History) {
  const branches = Arr.flatMap(parents(history), ({ period, children }) =>
    Arr.flatMap(children, (antar) =>
      Arr.flatMap(subdivide(antar), (pratyantar) =>
        Arr.map(
          subdivide(pratyantar),
          (sookshma) => [period, antar, pratyantar, sookshma] as const,
        ),
      ),
    ),
  );
  return Arr.map(queryTimes(history), (instant) => ({
    instant,
    active:
      Option.getOrUndefined(
        Arr.findFirst(branches, (branch) =>
          Arr.every(branch, ({ start, end }) => start <= instant && instant < end),
        ),
      ) ?? null,
  }));
}

function dates(period: Period) {
  return { start: DateTime.makeUnsafe(period.start), end: DateTime.makeUnsafe(period.end) };
}

oracleProperty({
  id: law,
  owns: [
    "src/dasha/vimshottari/query.ts#at",
    "src/dasha/vimshottari/calculate.ts#pratyantardashas",
    "src/dasha/vimshottari/calculate.ts#sookshmas",
    "src/dasha/timeline.ts#subdivideProportionally",
  ],
  law: {
    statement:
      "At every sampled instant, at returns the four containing periods with shared boundaries owned by the next period, or null outside the timeline.",
    authority:
      "src/dasha/vimshottari/README.md (active levels and minute-rounded weights); tests/dasha-levels.test.ts (half-open query boundaries).",
    limits:
      "Synthetic contiguous parent periods with generated durations, explicit query times and a controlled clock. Does not check how birth data produces the parent timeline.",
  },
  histories: {
    arbitrary,
    runs: 40,
    fixedSeeds: [42],
    states: ["all four levels and timeline ends", "zero-duration children", "default time"],
    constructed: [
      {
        name: "leap-day boundaries",
        enters: ["all four levels and timeline ends"],
        build: (base) => ({ ...base, origin: Date.UTC(2000, 1, 29) }),
      },
      {
        name: "sub-minute parents queried with the clock",
        enters: ["zero-duration children", "default time"],
        build: (base) => ({ ...base, spanMinutes: 0, useClock: true }),
      },
    ],
    fixed: [
      {
        name: "a Sookshma boundary whose exact offset ends in a half minute",
        history: {
          origin: Date.UTC(2000, 1, 29),
          spanMinutes: 430_070,
          lordIndex: 2,
          childIndex: 5,
          grandchildIndex: 1,
          useClock: false,
        },
      },
    ],
  },
  reached: ({ spanMinutes, useClock }) => [
    "all four levels and timeline ends",
    ...(spanMinutes === 0 ? ["zero-duration children"] : []),
    ...(useClock ? ["default time"] : []),
  ],
  model,
  driver(history, observe) {
    const timeline = Arr.map(parents(history), ({ period, children }) => ({
      ...dates(period),
      mahadasha: period.lord,
      provenance: vimshottariDasha.provenance,
      antardashas: Arr.map(children, (child) => ({
        ...dates(child),
        mahadasha: period.lord,
        antardasha: child.lord,
      })),
    }));
    for (const instant of queryTimes(history)) {
      const nanos = BigInt(instant) * 1_000_000n;
      const result = Effect.runSyncExit(
        Effect.suspend(() =>
          history.useClock
            ? Effect.provideService(at(timeline), Clock.Clock, {
                currentTimeMillis: Effect.succeed(instant),
                currentTimeMillisUnsafe: () => instant,
                currentTimeNanos: Effect.succeed(nanos),
                currentTimeNanosUnsafe: () => nanos,
                monotonicTimeNanos: Effect.succeed(0n),
                monotonicTimeNanosUnsafe: () => 0n,
                sleep: () => Effect.void,
              })
            : at(timeline, DateTime.makeUnsafe(instant)),
        ),
      );
      if (Exit.isFailure(result)) {
        observe(String(instant), Cause.pretty(result.cause));
        continue;
      }
      const active = result.value;
      observe(
        String(instant),
        active == null
          ? active
          : Arr.map(
              [
                [active.mahadasha?.mahadasha, active.mahadasha],
                [active.antardasha?.antardasha, active.antardasha],
                [active.pratyantardasha?.pratyantardasha, active.pratyantardasha],
                [active.sookshma?.sookshma, active.sookshma],
              ] as const,
              ([lord, period]) => ({
                lord,
                start: period?.start.epochMilliseconds,
                end: period?.end.epochMilliseconds,
              }),
            ),
      );
    }
  },
  check(_history, trace, expected) {
    for (const [index, { instant, active }] of expected.entries()) {
      const wrong = differs(String(instant), law, trace[index]?.value, active);
      if (wrong !== undefined) return wrong;
    }
    return pass;
  },
  calibrations: [
    {
      name: "timeline start returns null",
      law,
      history: { constructed: "leap-day boundaries" },
      corrupt(trace) {
        return Arr.map(trace, (observation, index) =>
          index === 1 ? { ...observation, value: null } : observation,
        );
      },
    },
  ],
});
