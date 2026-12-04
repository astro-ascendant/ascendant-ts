/**
 * This oracle checks the values and backend calls observed through
 * `withPositionCache` for sequential position requests.
 *
 * ```ts
 * lookup(key); lookup(key); lookup(key) // → failure, retry succeeds, reuse the success
 * ```
 *
 * For every sampled sequence, a successful result is reused only for the
 * same Julian day, planet, and ayanamsa, and a failed call stays retryable.
 * `withPositionCache` documents both promises. The reference model stores
 * only successes and predicts the full list of calls the backend should see.
 * Additional histories use a controlled clock to check expiry and a one-entry
 * cache to check capacity. Malformed keys never reach the backend. A provider
 * failure crossing the untyped adapter seam is wrapped and stays retryable.
 * Date and house calls reach the backend on every request. Concurrent requests
 * and cancellation remain covered by the existing cache tests.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Cause, Clock, Context, DateTime, Effect, Exit, Layer } from "effect";
import { TestClock } from "effect/testing";
import * as fc from "fast-check";

import { Houses } from "../../src/chart/index.js";
import {
  Ephemeris,
  EphemerisError,
  JulianDay,
  withPositionCache,
  type PositionCacheOptions,
} from "../../src/ephemeris/index.js";
import {
  ephemerisTestLayer,
  houseData,
  planetaryPosition,
  WHOLE_SIGN_CUSPS,
} from "../support/ephemeris.js";

const law = "Ephemeris position cache values and retries";
const backendFailure = {
  tag: "EphemerisError",
  operation: "backend lookup",
  cause: "scripted first failure",
};
const keys = Arr.flatMap([2_460_000, 2_460_001], (day) =>
  Arr.flatMap(["Sun", "Moon"] as const, (planet) =>
    Arr.map(["Lahiri", "Raman"] as const, (ayanamsa) => ({ day, planet, ayanamsa })),
  ),
);
const arbitrary = fc.record({
  requests: fc.array(fc.integer({ min: 0, max: keys.length - 1 }), { minLength: 1, maxLength: 20 }),
  failFirst: fc.boolean(),
});
type History = { requests: number[]; failFirst: boolean };

function model({ requests, failFirst }: History) {
  const attempts = new Set<number>();
  const successes = new Map<number, number>();
  const calls: (typeof keys)[number][] = [];
  const positions = Arr.map(requests, (index) => {
    const cached = successes.get(index);
    if (cached !== undefined) return cached;

    calls.push(keys[index]!);
    if (failFirst && !attempts.has(index)) {
      attempts.add(index);
      return backendFailure;
    }

    successes.set(index, calls.length);
    return calls.length;
  });
  return { calls, positions };
}

oracleProperty({
  id: law,
  owns: [
    "src/ephemeris/cached.ts#withPositionCache",
    "src/ephemeris/cached.ts#positionCacheKey",
    "src/ephemeris/cached.ts#parseCacheKey",
    "src/ephemeris/cached.ts#validatedCacheKey",
  ],
  law: {
    statement:
      "Every sampled sequential request reuses its own key's successful position, and a failure is retried on the next request for that key.",
    authority:
      "src/ephemeris/cached.ts (withPositionCache documents key separation and failure retry).",
    limits: "Valid keys and sequential requests within the configured cache lifetime and capacity.",
  },
  histories: {
    arbitrary,
    runs: 50,
    fixedSeeds: [42],
    states: ["retry and hit across key components"],
    constructed: [
      {
        name: "same-key retry then change each key component",
        enters: ["retry and hit across key components"],
        build: () => ({ requests: [0, 0, 0, 1, 2, 4, 1, 2, 4, 0], failFirst: true }),
      },
    ],
  },
  reached({ requests, failFirst }) {
    const retried = Arr.filter(requests, (index) => index === 0).length >= 3;
    return failFirst && retried && Arr.every([1, 2, 4], (index) => requests.includes(index))
      ? ["retry and hit across key components"]
      : [];
  },
  model,
  driver(history, observe) {
    const calls: Array<{ day: number; planet: string; ayanamsa: string }> = [];
    const backend = Layer.effect(
      Ephemeris,
      Effect.map(Ephemeris, (service) =>
        Ephemeris.of({
          ...service,
          calculatePosition: (julianDay, planet, ayanamsa) =>
            Effect.gen(function* () {
              const day = Number(julianDay);
              const seen = Arr.some(
                calls,
                (call) => call.day === day && call.planet === planet && call.ayanamsa === ayanamsa,
              );
              calls.push({ day, planet, ayanamsa });
              if (history.failFirst && !seen) {
                return yield* EphemerisError.make({
                  operation: backendFailure.operation,
                  cause: backendFailure.cause,
                });
              }
              return planetaryPosition(calls.length, 1);
            }),
        }),
      ),
    ).pipe(Layer.provide(ephemerisTestLayer()));
    const cache = withPositionCache({ timeToLive: "Infinity" }).pipe(Layer.provide(backend));
    return Effect.runPromise(
      Effect.gen(function* () {
        const services = yield* Layer.build(cache);
        const ephemeris = Context.get(services, Ephemeris);
        const positions = [];
        for (const index of history.requests) {
          const { day, planet, ayanamsa } = keys[index]!;
          const result = yield* Effect.exit(
            ephemeris.calculatePosition(JulianDay.make(day), planet, ayanamsa),
          );
          if (Exit.isSuccess(result)) {
            positions.push(result.value?.longitude);
            continue;
          }
          const error = Option.getOrUndefined(
            Arr.findFirst(result.cause.reasons, Cause.isFailReason),
          )?.error;
          positions.push(
            error !== undefined
              ? {
                  tag: error._tag,
                  operation: error.operation,
                  cause: typeof error.cause === "string" ? error.cause : undefined,
                }
              : Cause.pretty(result.cause),
          );
        }
        observe("requests", { calls, positions });
      }).pipe(Effect.scoped),
    );
  },
  check(_history, trace, expected) {
    return differs("requests", law, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a transient failure stays cached",
      law,
      history: { constructed: "same-key retry then change each key component" },
      corrupt(_trace, history) {
        const expected = model(history);
        const positions = Arr.map(expected.positions, (position, index) =>
          index === 1 ? backendFailure : position,
        );
        return [{ checkpoint: "requests", value: { ...expected, positions } }];
      },
    },
  ],
});

function withCache<A, E>(
  backend: Layer.Layer<Ephemeris>,
  options: PositionCacheOptions | undefined,
  use: (service: Context.Service.Shape<typeof Ephemeris>) => Effect.Effect<A, E>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const cache = yield* Layer.build(withPositionCache(options).pipe(Layer.provide(backend)));
      return yield* use(Context.get(cache, Ephemeris));
    }),
  );
}

const lifetimeLaw = "Ephemeris cache obeys configured capacity and expiration";
const lifetimeHistories = [
  {
    name: "configured lifetime",
    ttl: 100,
    capacity: 2,
    requests: [
      [0, 0],
      [99, 0],
      [100, 0],
      [101, 0],
    ],
  },
  {
    name: "default lifetime",
    ttl: null,
    capacity: null,
    requests: [
      [0, 0],
      [599_999, 0],
      [600_000, 0],
      [600_001, 0],
    ],
  },
  {
    name: "one-entry capacity",
    ttl: 100,
    capacity: 1,
    requests: [
      [0, 0],
      [1, 1],
      [2, 1],
      [3, 0],
    ],
  },
] as const;

oracleProperty({
  id: lifetimeLaw,
  owns: ["src/ephemeris/cached.ts#withPositionCache"],
  law: {
    statement:
      "A successful position remains reusable until expiration or displacement from a one-entry cache.",
    authority:
      "src/ephemeris/cached.ts (PositionCacheOptions, documented success lifetime, and default TTL).",
    limits: "Sequential lookups, simulated time, and a full cache with one entry.",
  },
  histories: {
    enumerated: lifetimeHistories,
    states: Arr.map(lifetimeHistories, ({ name }) => name),
  },
  label: ({ name }) => name,
  reached: ({ name }) => [name],
  model({ ttl, capacity, requests }) {
    const cached = new Map<number, { expires: number; value: number }>();
    let calls = 0;
    return Arr.map(requests, ([time, key]) => {
      const entry = cached.get(key);
      if (entry !== undefined && time < entry.expires) return entry.value;
      if (capacity === 1) cached.clear();
      const value = ++calls;
      cached.set(key, { expires: time + (ttl ?? 600_000), value });
      return value;
    });
  },
  driver({ ttl, capacity, requests }, observe) {
    let calls = 0;
    const backend = ephemerisTestLayer({
      position: () => Effect.sync(() => planetaryPosition(++calls, 1)),
    });
    const options = ttl === null ? undefined : { timeToLive: ttl, capacity };
    return Effect.runPromiseExit(
      Effect.scoped(
        Effect.gen(function* () {
          const clock = yield* TestClock.make();
          return yield* withCache(backend, options, (service) =>
            Effect.forEach(requests, ([time, key]) =>
              Effect.gen(function* () {
                yield* clock.setTime(time);
                const position = yield* service.calculatePosition(
                  JulianDay.make(2_460_000 + key),
                  "Sun",
                  "Lahiri",
                );
                return position.longitude;
              }),
            ),
          ).pipe(Effect.provideService(Clock.Clock, clock));
        }),
      ),
    ).then((result) =>
      observe("positions", Exit.isSuccess(result) ? result.value : Cause.pretty(result.cause)),
    );
  },
  check(_history, trace, expected) {
    return differs("positions", lifetimeLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "an expired position is reused",
      law: lifetimeLaw,
      history: { enumerated: "configured lifetime" },
      corrupt: () => [{ checkpoint: "positions", value: [1, 1, 1, 1] }],
    },
  ],
});

const adapterLaw = "Ephemeris cache validates position inputs and delegates date and house lookups";
const adapterCases = ["invalid position", "provider failure", "date", "houses"] as const;

oracleProperty({
  id: adapterLaw,
  owns: ["src/ephemeris/cached.ts#withPositionCache", "src/ephemeris/cached.ts#validatedCacheKey"],
  law: {
    statement:
      "Invalid position keys fail before any backend request. Untyped provider failures are wrapped and can be retried. Repeated dates and houses are delegated each time.",
    authority:
      "tests/ephemeris-cache.test.ts (invalid keys); src/ephemeris/cached.ts (withPositionCache documents uncached delegation).",
    limits:
      "One malformed key component at a time, a provider returning an untyped failure, and repeated identical date and house calls.",
  },
  histories: { enumerated: adapterCases, states: adapterCases },
  label: (kind) => kind,
  reached: (kind) => [kind],
  model(kind) {
    const invalid = { tag: "EphemerisError", operation: "calculatePosition", hasCause: true };
    const values = {
      "invalid position": [invalid, invalid, invalid],
      "provider failure": [invalid, invalid],
      date: [1, 2],
      houses: [
        { houseSystem: "WholeSign", cusps: Array.from({ length: 12 }, (_, index) => 30 * index) },
        {
          houseSystem: "WholeSign",
          cusps: Array.from({ length: 12 }, (_, index) => 30 * ((index + 1) % 12)),
        },
      ],
    }[kind];
    return { values, calls: kind === "invalid position" ? 0 : 2 };
  },
  driver(kind, observe) {
    let calls = 0;
    const backend = Layer.succeed(
      Ephemeris,
      Ephemeris.of({
        calculatePosition: () =>
          Effect.suspend(() => {
            calls++;
            return kind === "provider failure"
              ? Effect.fail("provider returned an untyped error" as never)
              : Effect.succeed(planetaryPosition(calls, 1));
          }),
        dateToJulianDay: () => Effect.sync(() => JulianDay.make(++calls)),
        calculateHouses: (_day, _latitude, _longitude, houseSystem) =>
          Effect.sync(() => {
            const rotation = 30 * calls++;
            return houseData(
              Arr.map(WHOLE_SIGN_CUSPS, (cusp) => (cusp + rotation) % 360),
              houseSystem,
            );
          }),
      }),
    );
    const day = JulianDay.make(2_460_000);
    return Effect.runPromiseExit(
      withCache(backend, undefined, (service) =>
        Effect.gen(function* () {
          switch (kind) {
            case "date":
              return yield* Effect.forEach([0, 0], (time) =>
                service.dateToJulianDay(DateTime.makeUnsafe(time)),
              );
            case "houses":
              return yield* Effect.forEach([0, 0], () =>
                Effect.map(service.calculateHouses(day, 0, 0, "WholeSign", "Lahiri"), (houses) => ({
                  houseSystem: houses.houseSystem,
                  cusps: Arr.map(Houses.literals, (house) => houses.cusps[house]),
                })),
              );
            case "invalid position":
            case "provider failure": {
              const requests =
                kind === "provider failure"
                  ? ([
                      [day, "Sun", "Lahiri"],
                      [day, "Sun", "Lahiri"],
                    ] as const)
                  : ([
                      [Number.NaN, "Sun", "Lahiri"],
                      [day, "Sun|Moon", "Lahiri"],
                      [day, "Sun", "Lahiri|Raman"],
                    ] as const);
              return yield* Effect.forEach(requests, ([julianDay, planet, ayanamsa]) =>
                Effect.gen(function* () {
                  const exit = yield* Effect.exit(
                    service.calculatePosition(
                      julianDay as never,
                      planet as never,
                      ayanamsa as never,
                    ),
                  );
                  if (Exit.isSuccess(exit)) return exit.value.longitude;
                  const error = Option.getOrUndefined(
                    Arr.findFirst(exit.cause.reasons, Cause.isFailReason),
                  )?.error;
                  return error !== undefined
                    ? {
                        tag: error._tag,
                        operation: error.operation,
                        hasCause: error.cause !== undefined,
                      }
                    : Cause.pretty(exit.cause);
                }),
              );
            }
          }
        }),
      ),
    ).then((result) =>
      observe("backend", {
        values: Exit.isSuccess(result) ? result.value : Cause.pretty(result.cause),
        calls,
      }),
    );
  },
  check(_history, trace, expected) {
    return differs("backend", adapterLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a rejected key reaches the backend",
      law: adapterLaw,
      history: { enumerated: "invalid position" },
      corrupt: (trace) =>
        Arr.map(trace, (observation) => ({
          ...observation,
          value:
            observation.value !== null && typeof observation.value === "object"
              ? { ...observation.value, calls: 1 }
              : observation.value,
        })),
    },
  ],
});
