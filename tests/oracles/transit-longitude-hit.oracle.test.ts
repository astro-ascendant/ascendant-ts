/**
 * This oracle checks the first fixed-target event returned by `findTransits`
 * when the same crossing is approached in both search directions.
 *
 * ```ts
 * findTransits({ ...request, targetLongitude: 90, direction: "forward" }) // → Cancer
 * findTransits({ ...request, targetLongitude: 90, direction: "backward" }) // → Cancer
 * ```
 *
 * For every sampled constant motion, a longitude hit or cusp crossing reports
 * the sign containing the target, regardless of search direction. The transit
 * README defines this as the sign at the event and makes `from` inclusive.
 * The model locates the target in the zodiac and pins the crossing to one
 * instant. The driver starts before, after, or exactly at that instant and
 * checks the returned event against the requested precision. These cases use
 * synthetic motion and a controlled cusp, with one event per request.
 * An antipodal crossing alone leaves that request exhausted with no hits.
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import { Array as Arr, Option, Cause, DateTime, Effect, Exit, Layer } from "effect";
import * as fc from "fast-check";

import { Longitude } from "../../src/chart/index.js";
import { findTransits, type TransitRequest } from "../../src/transit/index.js";
import { ephemerisTestLayer, planetaryPosition } from "../support/ephemeris.js";
import { fixtures } from "../support/fixtures.js";
import { transitFixtures } from "../support/transit.js";

const { JD0, astroLayer, expectedMoment } = transitFixtures;
const directions = ["forward", "backward"] as const;
const signs = [
  "Aries",
  "Taurus",
  "Gemini",
  "Cancer",
  "Leo",
  "Virgo",
  "Libra",
  "Scorpio",
  "Sagittarius",
  "Capricorn",
  "Aquarius",
  "Pisces",
] as const;
const law = "Fixed transit targets have a direction-independent sign";
type History = {
  kind: "longitude-hit" | "cusp-crossing";
  target: number;
  speed: number;
  distanceDays: number;
  precisionMinutes: number;
};

function model({ kind, target, speed }: History) {
  return Arr.map(directions, (direction) => ({
    direction,
    kind,
    planet: "Mars",
    sign: signs[Math.floor(target / 30)]!,
    is_retrograde: speed < 0,
  }));
}

function reached({ kind, target, speed, distanceDays }: History) {
  return [
    ...(kind === "longitude-hit" && target === 90 && speed < 0 ? ["retrograde hit at 90°"] : []),
    ...(kind === "longitude-hit" && distanceDays === 0 ? ["hit at the search start"] : []),
    ...(kind === "cusp-crossing" && target === 90 ? ["cusp at 90°"] : []),
  ];
}

function runTransit(request: TransitRequest, ephemeris: ReturnType<typeof ephemerisTestLayer>) {
  const layer = Layer.merge(astroLayer, ephemeris);
  return Effect.runSyncExit(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(layer);
        return yield* Effect.provideContext(findTransits(request), services);
      }),
    ),
  );
}

oracleProperty({
  id: law,
  owns: ["src/transit/search.ts#fixedTargetHit"],
  law: {
    statement:
      "Every sampled first fixed-target crossing appears within the requested precision, reports the sign containing the target in both directions, and includes a crossing at the search start.",
    authority: "src/transit/README.md (Guarantees and Reading an event).",
    limits:
      "One crossing under constant synthetic Mars motion, at selected fixed longitudes and cusps near sign boundaries.",
  },
  histories: {
    arbitrary: fc.record({
      kind: fc.constantFrom("longitude-hit" as const, "cusp-crossing" as const),
      target: fc.constantFrom(0, 30, 60, 89.875, 90, 90.125, 120, 330, 359.875),
      speed: fc.constantFrom(-0.5, -0.125, 0.125, 0.5),
      distanceDays: fc.constantFrom(0, 13 / 1440, 0.125, 1, 2, 7),
      precisionMinutes: fc.constantFrom(1, 12),
    }),
    runs: 50,
    fixedSeeds: [42],
    states: ["retrograde hit at 90°", "hit at the search start", "cusp at 90°"],
    constructed: [
      {
        name: "retrograde Mars at 90°",
        enters: ["retrograde hit at 90°"],
        build: (base): History => ({
          ...base,
          kind: "longitude-hit",
          target: 90,
          speed: -0.5,
          distanceDays: 2,
        }),
      },
      {
        name: "start exactly at 90°",
        enters: ["hit at the search start"],
        build: (base): History => ({ ...base, kind: "longitude-hit", target: 90, distanceDays: 0 }),
      },
      {
        name: "first cusp at 90°",
        enters: ["cusp at 90°"],
        build: (base): History => ({ ...base, kind: "cusp-crossing", target: 90 }),
      },
    ],
    fixed: [
      {
        name: "a crossing inside the first sweep step",
        history: {
          kind: "longitude-hit",
          target: 90,
          speed: -0.5,
          distanceDays: 13 / 1440,
          precisionMinutes: 1,
        },
      },
    ],
  },
  model,
  reached,
  driver({ kind, target, speed, distanceDays, precisionMinutes }, observe) {
    const crossing = expectedMoment(0);
    const ephemeris = ephemerisTestLayer({
      cusps: Array.from({ length: 12 }, (_, index) => (target + 30 * index) % 360),
      position: (julianDay) =>
        Effect.succeed(planetaryPosition(target + speed * (julianDay - JD0), speed)),
    });
    for (const direction of directions) {
      const fromDate = expectedMoment(direction === "forward" ? -distanceDays : distanceDays);
      const request = {
        planet: "Mars",
        from: fixtures.locatedMoment(DateTime.formatIso(fromDate)),
        count: 1,
        direction,
        kinds: [kind] as const,
        precisionMinutes,
        maxYears: 0.1,
        ...(kind === "longitude-hit"
          ? { targetLongitude: Longitude.make(target) }
          : { house: 1 as const }),
      } as const;
      const result = runTransit(request, ephemeris);
      if (Exit.isFailure(result)) {
        observe(direction, Cause.pretty(result.cause));
        continue;
      }
      observe(
        direction,
        Arr.map(result.value, (event) => ({
          event: {
            direction: event.direction,
            kind: event.kind,
            planet: event.planet,
            sign: event.sign,
            is_retrograde: event.is_retrograde,
          },
          minutes: Math.abs(event.moment.epochMilliseconds - crossing.epochMilliseconds) / 60_000,
          longitude: event.longitude,
        })),
      );
    }
  },
  check({ target, speed, precisionMinutes }, trace, expected) {
    for (const [index, event] of expected.entries()) {
      const checkpoint = event.direction;
      const hits = trace[index]?.value;
      if (!Arr.isArray(hits) || hits.length !== 1) {
        return violation(checkpoint, "expected exactly one crossing", law, {
          actual: hits,
          expected: event,
        });
      }
      const hit = hits[0] as { event: unknown; minutes: number; longitude: number };
      const wrong = differs(checkpoint, law, hit.event, event, "crossing metadata differs");
      if (wrong !== undefined) return wrong;
      if (!(hit.minutes <= precisionMinutes)) {
        return violation(checkpoint, "event time exceeds the requested precision", law, {
          actual: hit.minutes,
          expected: precisionMinutes,
        });
      }
      const delta = Math.abs(hit.longitude - target);
      const longitudeError = Math.min(delta, 360 - delta);
      const tolerance = (Math.abs(speed) * precisionMinutes) / 1440 + 1e-8;
      if (!(hit.longitude >= 0 && hit.longitude < 360 && longitudeError <= tolerance)) {
        return violation(checkpoint, "sampled longitude is too far from the target", law, {
          actual: hit.longitude,
          expected: target,
        });
      }
    }
    return pass;
  },
  calibrations: [
    {
      name: "a retrograde forward hit reports Gemini",
      law,
      difference: "crossing metadata differs",
      history: { constructed: "retrograde Mars at 90°" },
      corrupt(trace, history) {
        const event = { ...model(history)[0], sign: "Gemini" };
        return [
          { checkpoint: "forward", value: [{ event, minutes: 0, longitude: 90 }] },
          ...trace.slice(1),
        ];
      },
    },
  ],
});

const oppositeLaw = "A transit crossing the antipode leaves the fixed target unmet";
const oppositeCases = Arr.flatMap(directions, (direction) =>
  Arr.flatMap([-0.5, 0.5], (speed) =>
    Arr.map(["longitude-hit", "cusp-crossing"] as const, (kind) => ({ direction, speed, kind })),
  ),
);

oracleProperty({
  id: oppositeLaw,
  owns: ["src/transit/search.ts#fixedTargetHit"],
  law: {
    statement:
      "For every sampled search window containing only a crossing of the point opposite the fixed target, the search exhausts with no matching events.",
    authority:
      "src/transit/README.md (named targets and typed exhaustion); tests/transit.test.ts (opposite target and opposite cusp).",
    limits:
      "Linear Mars motion across the point opposite the fixed 90° target, with no true crossing in the window.",
  },
  histories: {
    enumerated: oppositeCases,
    states: directions,
  },
  label: ({ direction, speed, kind }) => `${kind} ${direction} at ${speed}° per day`,
  reached: ({ direction }) => [direction],
  model: () => ({ tag: "TransitSearchExhausted", found: [] }),
  driver({ direction, speed, kind }, observe) {
    const from = expectedMoment(direction === "forward" ? -1 : 1);
    const result = runTransit(
      {
        planet: "Mars",
        direction,
        from: fixtures.locatedMoment(DateTime.formatIso(from)),
        count: 1,
        maxYears: 0.01,
        kinds: [kind],
        ...(kind === "longitude-hit" ? { targetLongitude: Longitude.make(90) } : { house: 4 }),
      },
      transitFixtures.linearLayer(270, speed),
    );
    if (Exit.isSuccess(result)) {
      observe("target", { kinds: Arr.map(result.value, (event) => event.kind) });
      return;
    }
    const error = Option.getOrUndefined(
      Arr.findFirst(result.cause.reasons, Cause.isFailReason),
    )?.error;
    observe(
      "target",
      error?._tag === "TransitSearchExhausted"
        ? { tag: error._tag, found: Arr.map(error.found, (event) => event.kind) }
        : Cause.pretty(result.cause),
    );
  },
  check(_history, trace, expected) {
    return differs("target", oppositeLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "the opposite point is reported as a hit",
      law: oppositeLaw,
      history: { enumerated: "longitude-hit forward at 0.5° per day" },
      corrupt: () => [{ checkpoint: "target", value: { kinds: ["longitude-hit"] } }],
    },
  ],
});
