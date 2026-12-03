import { describe, expect, it } from "@effect/vitest";
import { Context, Deferred, Effect, Fiber, Layer, Ref } from "effect";

import { withPositionCache } from "../src/ephemeris/cached.js";
import { EphemerisError } from "../src/ephemeris/error.js";
import { JulianDay } from "../src/ephemeris/model.js";
import { Ephemeris } from "../src/ephemeris/service.js";
import {
  ephemerisTestLayer,
  houseData,
  planetaryPosition,
  WHOLE_SIGN_CUSPS,
} from "./support/ephemeris.js";

const JULIAN_DAY = JulianDay.make(2_460_000);

function succeedBackend(calls: Ref.Ref<number>, houseCalls?: Ref.Ref<number>) {
  return ephemerisTestLayer({
    position: () =>
      Effect.as(
        Ref.update(calls, (count) => count + 1),
        planetaryPosition(100, 1),
      ),
    houses: (houseSystem) =>
      (houseCalls === undefined ? Effect.void : Ref.update(houseCalls, (count) => count + 1)).pipe(
        Effect.as(houseData(WHOLE_SIGN_CUSPS, houseSystem)),
      ),
  });
}

function buildCached(backend: Layer.Layer<Ephemeris>) {
  return Effect.scoped(Layer.build(withPositionCache().pipe(Layer.provide(backend)))).pipe(
    Effect.map((context) => Context.get(context, Ephemeris)),
  );
}

describe("Ephemeris position cache", () => {
  it.effect("shares one pending lookup across concurrent identical requests", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const backend = succeedBackend(calls);
      const cached = yield* buildCached(backend);

      const positions = yield* Effect.all(
        Array.from({ length: 10 }, () => cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri")),
        { concurrency: "unbounded" },
      );

      expect(yield* calls.pipe(Ref.get)).toBe(1);
      expect(positions.map((position) => position.longitude)).toEqual(
        Array.from({ length: 10 }, () => 100),
      );
    }),
  );

  it.effect("caches repeats while separating distinct keys", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const backend = succeedBackend(calls);
      const cached = yield* buildCached(backend);

      yield* cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri");
      yield* cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri");
      yield* cached.calculatePosition(JULIAN_DAY, "Moon", "Lahiri");
      expect(yield* calls.pipe(Ref.get)).toBe(2);

      yield* cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri");
      yield* cached.calculatePosition(JULIAN_DAY, "Moon", "Lahiri");
      expect(yield* calls.pipe(Ref.get)).toBe(2);
    }),
  );

  it.effect("does not cache failures", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const failNext = yield* Ref.make(true);
      const flaky = ephemerisTestLayer({
        position: () =>
          Ref.update(calls, (count) => count + 1).pipe(
            Effect.andThen(Ref.getAndSet(failNext, false)),
            Effect.flatMap((shouldFail) =>
              shouldFail
                ? Effect.fail(EphemerisError.make({ operation: "test", cause: new Error("boom") }))
                : Effect.succeed(planetaryPosition(100, 1)),
            ),
          ),
      });
      const cached = yield* buildCached(flaky);

      const first = yield* Effect.flip(cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri"));
      expect(first._tag).toBe("EphemerisError");
      const second = yield* cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri");
      expect(second.longitude).toBe(100);
      expect(yield* calls.pipe(Ref.get)).toBe(2);
    }),
  );

  it.effect("delegates dates and houses to the backend without caching them", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const houseCalls = yield* Ref.make(0);
      const backend = succeedBackend(calls, houseCalls);
      const cached = yield* buildCached(backend);

      const first = yield* cached.calculateHouses(JULIAN_DAY, 0, 0, "WholeSign", "Lahiri");
      const second = yield* cached.calculateHouses(JULIAN_DAY, 0, 0, "WholeSign", "Lahiri");
      expect(first.cusps).toEqual(second.cusps);
      expect(first.houseSystem).toBe("WholeSign");
      expect(yield* houseCalls.pipe(Ref.get)).toBe(2);
      expect(yield* calls.pipe(Ref.get)).toBe(0);
    }),
  );

  it.effect("rejects non-literal lookup components without caching or calling the backend", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const cached = yield* succeedBackend(calls).pipe(buildCached);
      const invalid: ReadonlyArray<readonly [unknown, unknown, unknown]> = [
        [JULIAN_DAY, "Sun", `Lahiri|${"x".repeat(10_000)}`],
        [JULIAN_DAY, "Sun", "toString"],
        [JULIAN_DAY, "Sun", ["Lahiri"]],
        [JULIAN_DAY, "Sun|Lahiri", "Lahiri"],
        [JULIAN_DAY, "constructor", "Lahiri"],
        [Number.NaN, "Sun", "Lahiri"],
      ];

      for (const [julianDay, planet, ayanamsa] of invalid) {
        const error = yield* Effect.flip(
          cached.calculatePosition(julianDay as never, planet as never, ayanamsa as never),
        );
        expect(error._tag).toBe("EphemerisError");
      }
      expect(yield* calls.pipe(Ref.get)).toBe(0);
    }),
  );

  it.effect(
    "keeps a shared lookup alive for other waiters when its first caller is interrupted",
    () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make(0);
        const started = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const slow = ephemerisTestLayer({
          position: () =>
            Ref.update(calls, (count) => count + 1).pipe(
              Effect.andThen(Deferred.succeed(started, undefined)),
              Effect.andThen(Deferred.await(release)),
              Effect.as(planetaryPosition(100, 1)),
            ),
        });
        const cached = yield* buildCached(slow);

        const first = yield* Effect.forkChild(
          cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri"),
        );
        yield* Deferred.await(started);
        const second = yield* Effect.forkChild(
          cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri"),
        );
        yield* Effect.yieldNow;
        yield* Fiber.interrupt(first);
        yield* Deferred.succeed(release, undefined);

        const shared = yield* Fiber.join(second);
        const later = yield* cached.calculatePosition(JULIAN_DAY, "Sun", "Lahiri");
        expect(shared.longitude).toBe(100);
        expect(later.longitude).toBe(100);
        expect(yield* calls.pipe(Ref.get)).toBe(1);
      }),
  );
});
