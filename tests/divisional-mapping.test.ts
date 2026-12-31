import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { getDivisionalTarget } from "../src/chart/divisional-mapping/index.js";
import type { Division } from "../src/chart/model.js";

describe("divisional mapping", () => {
  it.effect("maps D2 to the Parashari Hora: Leo and Cancer by odd or even sign", () =>
    Effect.gen(function* () {
      // [longitude, expected sign index]: Aries (odd) 5 and 20, Taurus (even) 35 and 50, Scorpio (even) 215.
      for (const [longitude, signIndex] of [
        [5, 4],
        [20, 3],
        [35, 3],
        [50, 4],
        [215, 3],
      ] as const) {
        expect((yield* getDivisionalTarget(longitude, 2)).signIndex).toBe(signIndex);
      }
    }),
  );

  it.effect("fails typed, never with a defect, for an unsupported division", () =>
    Effect.gen(function* () {
      for (const division of [0, 5, -9, 2.5, Number.NaN, "9"]) {
        // A defect would escape Effect.flip and fail the test.
        const error = yield* Effect.flip(getDivisionalTarget(5, division as unknown as Division));
        expect(error._tag).toBe("DivisionalMappingError");
      }
    }),
  );
});
