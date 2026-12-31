import { describe, expect, it } from "@effect/vitest";
import { Array as Arr, Effect, Equal } from "effect";

import * as Chart from "../src/chart/index.js";
import * as Argala from "../src/jaimini/argala/index.js";
import * as ArudhaPada from "../src/jaimini/arudha-pada/index.js";
import * as CharaKarakas from "../src/jaimini/chara-karakas/index.js";
import * as Karakamsha from "../src/jaimini/karakamsha/index.js";
import * as RashiDrishti from "../src/jaimini/rashi-drishti/index.js";
import * as Upapada from "../src/jaimini/upapada/index.js";
import { fixtures } from "./support/fixtures.js";

const exactDegreePlacements = fixtures.placementsFromLongitudes({
  Sun: 10,
  Moon: 41,
  Mars: 72,
  Mercury: 103,
  Jupiter: 134,
  Venus: 165,
  Saturn: 196,
});

describe("named Jaimini calculations", () => {
  it.effect("returns the D9 sign for each Atmakaraka", () =>
    Effect.gen(function* () {
      const result = yield* Karakamsha.calculate(exactDegreePlacements);

      // Saturn holds sole Atmakaraka at 196° (16° Libra); D9 part 4 from
      // movable Libra lands on Aquarius.
      expect(Equal.equals(result.placements, [{ planet: "Saturn", sign: "Aquarius" }])).toBe(true);
    }),
  );

  it.effect("follows the movable, fixed, and dual Rashi Drishti rules", () =>
    Effect.gen(function* () {
      const movable = yield* RashiDrishti.calculate("Aries");
      const fixed = yield* RashiDrishti.calculate("Taurus");
      const dual = yield* RashiDrishti.calculate("Gemini");

      expect(
        Equal.equals(movable, {
          provenance: { school: "Jaimini", method: "movable-fixed-dual", version: "2026-11-01" },
          reference: "Aries",
          targets: ["Leo", "Scorpio", "Aquarius"],
        }),
      ).toBe(true);
      // Fixed signs aspect the movable signs except the adjacent one (Aries).
      expect(fixed.targets).toEqual(["Cancer", "Libra", "Capricorn"]);
      // Dual signs aspect every other dual sign.
      expect(dual.targets).toEqual(["Virgo", "Sagittarius", "Pisces"]);
    }),
  );

  it.effect("projects Arudha Pada and exposes Upapada as house twelve", () =>
    Effect.gen(function* () {
      const arudha = yield* ArudhaPada.calculate(exactDegreePlacements, 1);
      const upapada = yield* Upapada.calculate(exactDegreePlacements);

      expect(arudha.house).toBe(1);
      expect(arudha.sourceSign).toBe("Aries");
      expect(arudha.lord).toBe("Mars");
      expect(upapada.house).toBe(12);
      expect(upapada.sourceSign).toBe("Pisces");
      expect(upapada.lord).toBe("Jupiter");
    }),
  );

  it.effect("returns Argala relations in forward and Ketu-reverse directions", () =>
    Effect.gen(function* () {
      const reverse = yield* Argala.calculate(exactDegreePlacements, { kind: "Ketu" });
      const forward = yield* Argala.calculate(exactDegreePlacements, {
        kind: "Sign",
        sign: "Aries",
      });

      expect(reverse.direction).toBe("reverse");
      expect(reverse.supporting).toHaveLength(3);
      expect(reverse.obstructing).toHaveLength(3);

      expect(forward.direction).toBe("forward");
      expect(forward.referenceSign).toBe("Aries");
      expect(Arr.map(forward.supporting, ({ sign }) => sign)).toEqual([
        "Taurus",
        "Cancer",
        "Aquarius",
      ]);
      expect(Arr.map(forward.obstructing, ({ sign }) => sign)).toEqual([
        "Pisces",
        "Capricorn",
        "Gemini",
      ]);
      expect(forward.supporting[0]).toMatchObject({ position: 2, planets: ["Moon"] });
      expect(forward.obstructing[2]).toMatchObject({ position: 3, planets: ["Mars"] });
    }),
  );

  it("names each module's error classes after their tags, keeping the old names as aliases", () => {
    const evidence = { placement: "Sun", expected: 1, actual: 0 } as const;
    const calculation = { message: "m", cause: undefined } as const;

    expect(Argala.ArgalaEvidenceError.make(evidence)._tag).toBe("ArgalaEvidenceError");
    expect(Argala.ArgalaCalculationError.make(calculation)._tag).toBe("ArgalaCalculationError");
    expect(ArudhaPada.ArudhaPadaEvidenceError.make(evidence)._tag).toBe("ArudhaPadaEvidenceError");
    expect(CharaKarakas.CharaKarakasEvidenceError.make(evidence)._tag).toBe(
      "CharaKarakasEvidenceError",
    );
    expect(Karakamsha.KarakamshaEvidenceError.make(evidence)._tag).toBe("KarakamshaEvidenceError");
    expect(Karakamsha.KarakamshaCalculationError.make(calculation)._tag).toBe(
      "KarakamshaCalculationError",
    );
    expect(Upapada.UpapadaEvidenceError.make(evidence)._tag).toBe("UpapadaEvidenceError");

    expect(Argala.EvidenceError).toBe(Argala.ArgalaEvidenceError);
    expect(Karakamsha.CalculationError).toBe(Karakamsha.KarakamshaCalculationError);
    expect(Upapada.EvidenceError).toBe(Upapada.UpapadaEvidenceError);
  });
});

describe("unchecked Chara Karaka longitudes", () => {
  // Placements parsed from JSON without decoding can carry any value as a longitude.
  function withSunLongitude(longitude: unknown): Chart.Placements {
    const placements = fixtures.placementsFromLongitudes();
    return {
      ...placements,
      planets: Arr.map(placements.planets, (planet) =>
        planet.name === "Sun"
          ? { ...planet, longitude: longitude as typeof planet.longitude }
          : planet,
      ),
    };
  }

  const invalid: ReadonlyArray<unknown> = [
    "1e300000000",
    "1e-300000000",
    "10",
    null,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -1,
    360,
  ];

  it.effect("fails Chara Karakas and Karakamsha with a typed error before reading digits", () =>
    Effect.gen(function* () {
      for (const longitude of invalid) {
        const charaKarakas = yield* Effect.flip(
          CharaKarakas.calculate(withSunLongitude(longitude)),
        );
        expect(charaKarakas._tag).toBe("CharaKarakasParseError");

        const karakamsha = yield* Effect.flip(Karakamsha.calculate(withSunLongitude(longitude)));
        expect(karakamsha._tag).toBe("KarakamshaCalculationError");
      }
    }),
  );

  it("rejects an Exact Degree of anything but a finite number", () => {
    for (const longitude of ["1e300000000", "1e-300000000", Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(() => CharaKarakas.exactDegreeOf(longitude as never)).toThrow(RangeError);
    }
  });

  it("rejects comparing a caller-built Exact Degree outside the range of exactDegreeOf", () => {
    const valid = CharaKarakas.exactDegreeOf(fixtures.sourcePlanet("Sun", 5e-324).longitude);
    expect(valid.scale).toBe(324);
    expect(CharaKarakas.compareExactDegrees(valid, valid)).toBe(0);

    const value = valid.value;
    const invalid: ReadonlyArray<unknown> = [
      { coefficient: 1n, scale: 1e9, value },
      { coefficient: 1n, scale: 341, value },
      { coefficient: 1n, scale: -1, value },
      { coefficient: 1n, scale: 1.5, value },
      { coefficient: 1n, scale: Number.NaN, value },
      { coefficient: 1n, scale: "1", value },
      { coefficient: 1, scale: 0, value },
    ];
    for (const degree of invalid) {
      expect(() => CharaKarakas.compareExactDegrees(degree as never, valid)).toThrow(RangeError);
      expect(() => CharaKarakas.compareExactDegrees(valid, degree as never)).toThrow(RangeError);
    }
  });

  it("still reads small longitudes printed with an exponent", () => {
    const degree = CharaKarakas.exactDegreeOf(fixtures.sourcePlanet("Sun", 1e-7).longitude);
    expect(degree.coefficient).toBe(1n);
    expect(degree.scale).toBe(7);
    expect(degree.value).toBe(1e-7);
  });
});
