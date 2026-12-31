import { describe, expect, it } from "@effect/vitest";
import { Option, Array, Effect, Equal, Layer, Order, Record, Schema } from "effect";

import * as AstroParams from "../src/astro-params/index.js";
import * as Chart from "../src/chart/index.js";
import {
  EphemerisTestLayer,
  ephemerisTestLayer,
  houseData,
  planetaryPosition,
  WHOLE_SIGN_CUSPS,
} from "./support/ephemeris.js";
import { fixtures } from "./support/fixtures.js";

// Placidus cusps from the KP audit chart: unequal houses beginning in Libra.
const PLACIDUS_CUSPS = [
  207.85, 236.83, 266.36, 297.43, 329.47, 0.13, 27.85, 56.83, 86.36, 117.43, 149.47, 180.13,
];

function layerWith(
  houseSystem: AstroParams.Options["houseSystem"],
  ephemeris = EphemerisTestLayer,
) {
  return Layer.merge(AstroParams.layer({ ayanamsa: "Raman", houseSystem }), ephemeris);
}

function planetsOf(chart: Chart.Chart): readonly Chart.Planet[] {
  return Array.flatMap(Record.values(chart.houses), ({ planets }) => planets);
}

function houseOf(chart: Chart.Chart, planet: Chart.Planets): Chart.Houses | undefined {
  return Option.getOrUndefined(
    Array.findFirst(Chart.Houses.literals, (house) =>
      Array.some(chart.houses[house].planets, ({ name }) => name === planet),
    ),
  );
}

describe("Chart parameters", () => {
  it.effect("validates optional sex on chart parameters", () =>
    Effect.gen(function* () {
      const input = fixtures.locatedMoment();
      expect(Chart.ChartParams.make(input)).not.toHaveProperty("sex");
      for (const sex of Chart.Sex.literals) {
        expect(
          Chart.ChartParams.make({
            moment: input.moment,
            latitude: input.latitude,
            longitude: input.longitude,
            sex,
          }).sex,
        ).toBe(sex);
      }
      const decode = Schema.decodeUnknownEffect(Chart.ChartParams);
      const values = { moment: input.moment, latitude: input.latitude, longitude: input.longitude };
      expect(yield* Effect.flip(decode({ ...values, sex: "Unknown" }))).toBeInstanceOf(
        Schema.SchemaError,
      );
      expect(yield* Effect.flip(decode({ ...values, sex: null }))).toBeInstanceOf(
        Schema.SchemaError,
      );
    }),
  );
});

describe("Chart input validation", () => {
  let ephemerisCalls = 0;
  const countingEphemeris = ephemerisTestLayer({
    houses: (houseSystem) =>
      Effect.sync(() => {
        ephemerisCalls++;
        return houseData(WHOLE_SIGN_CUSPS, houseSystem);
      }),
    position: (_julianDay, _planet) =>
      Effect.sync(() => {
        ephemerisCalls++;
        return planetaryPosition(0, 1);
      }),
  });

  it.layer(layerWith("Placidus", countingEphemeris))((it) => {
    it.effect("rejects malformed divisions or sex typed, before any ephemeris call", () =>
      Effect.gen(function* () {
        const input = fixtures.locatedMoment();
        for (const divisions of [
          Array.makeBy(Chart.Division.literals.length + 1, () => 9),
          Array.makeBy(200_000, (index) => index + 100),
          [9, 5],
          [Number.NaN],
          ["9"],
          [null],
          null,
          "9",
        ]) {
          ephemerisCalls = 0;
          const error = yield* Effect.flip(
            Chart.generate(input, divisions as unknown as readonly Chart.Division[]),
          );
          expect(error._tag).toBe("ChartCalculationError");
          expect(error._tag === "ChartCalculationError" && error.stage).toBe("validation");
          expect(ephemerisCalls).toBe(0);
        }

        ephemerisCalls = 0;
        const error = yield* Effect.flip(
          Chart.generate({ ...input, sex: "Unknown" } as unknown as Chart.ChartParams),
        );
        expect(error._tag).toBe("LocatedMomentValidationError");
        expect(ephemerisCalls).toBe(0);

        // Callers without exactOptionalPropertyTypes may pass an explicit undefined.
        const { charts } = yield* Chart.generate({
          ...input,
          sex: undefined,
        } as unknown as Chart.ChartParams);
        expect(charts[0]).not.toHaveProperty("sex");
      }),
    );

    it.effect("accepts duplicates and D1 within the bound", () =>
      Effect.gen(function* () {
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [
          ...Chart.Division.literals.slice(0, 13),
          10,
          9,
          1,
        ]);
        expect(Array.map(charts, ({ division }) => division)).toEqual(
          Chart.Division.literals.slice(0, 13),
        );
      }),
    );
  });
});

describe("Chart calculation", () => {
  it.layer(layerWith("Placidus"))((it) => {
    it.effect("preserves sex through generated charts and chart schema round trips", () =>
      Effect.gen(function* () {
        for (const sex of Chart.Sex.literals) {
          const { moment, latitude, longitude } = fixtures.locatedMoment();
          const input = Chart.ChartParams.make({ moment, latitude, longitude, sex });
          const { charts } = yield* Chart.generate(input, [9, 10]);
          expect(Array.map(charts, (chart) => chart.sex)).toEqual([sex, sex, sex]);
          for (const chart of charts) {
            const encoded = yield* Schema.encodeEffect(Chart.Chart)(chart);
            expect(encoded.sex).toBe(sex);
            const decoded = yield* Schema.decodeEffect(Chart.Chart)(encoded);
            expect(decoded.sex).toBe(sex);
            expect(
              yield* Effect.flip(
                Schema.decodeUnknownEffect(Chart.Chart)({ ...encoded, sex: "Unknown" }),
              ),
            ).toBeInstanceOf(Schema.SchemaError);
          }
        }
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        for (const chart of charts) {
          expect(chart).not.toHaveProperty("sex");
          const encoded = yield* Schema.encodeEffect(Chart.Chart)(chart);
          expect(yield* Schema.decodeEffect(Chart.Chart)(encoded)).not.toHaveProperty("sex");
        }
      }),
    );

    it.effect("rejects coordinates or moments outside their valid ranges", () =>
      Effect.gen(function* () {
        const { moment, latitude, longitude } = fixtures.locatedMoment();
        for (const input of [
          { moment, latitude: 90.5, longitude },
          { moment, latitude, longitude: -180.5 },
          { moment, latitude: Number.NaN, longitude },
          { moment: { date: "2000-01-01" }, latitude, longitude },
        ]) {
          const error = yield* Effect.flip(Chart.generate(input as Chart.ChartParams));
          expect(error._tag).toBe("LocatedMomentValidationError");
        }
      }),
    );

    it.effect("returns requested divisions exactly once, D1 first, in stable order", () =>
      Effect.gen(function* () {
        for (const [requested, expected] of [
          [
            [1, 9, 10],
            [1, 9, 10],
          ],
          [
            [10, 9, 9, 1],
            [1, 9, 10],
          ],
        ] as const) {
          const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [...requested]);

          expect(
            Equal.equals(
              Array.map(charts, ({ division }) => division),
              [...expected],
            ),
          ).toBe(true);
          expect(Array.every(charts, ({ houses }) => Record.size(houses) === 12)).toBe(true);
        }
      }),
    );

    it.effect("records the calculation's AstroParams and the D1 KP evidence", () =>
      Effect.gen(function* () {
        const calculation = yield* Chart.generate(fixtures.locatedMoment());
        const [d1] = calculation.charts;

        expect(
          Equal.equals(
            calculation.astroParams,
            AstroParams.Options.make({ ayanamsa: "Raman", houseSystem: "Placidus" }),
          ),
        ).toBe(true);
        expect(d1.houses[1].significations).toContain("physical body");
        expect(d1.houses[1].cusp).toBe(0);
        expect(d1.houses[1].signLord).toBe("Mars");
        expect(d1.houses[1].starLord).toBe("Ketu");
        expect(d1.houses[1].subLord).toBe("Ketu");
        expect(d1.houses[1].subSubLord).toBe("Ketu");
        expect(d1.planetSignifications.Sun.level2).toEqual([1]);
        expect(d1.houseSignificators[1].level4).toEqual(["Mars"]);
        expect(d1.rulingPlanets).toHaveLength(5);
        expect(d1.planetSignifications.Rahu.agent).toBeDefined();
        expect(d1.planetSignifications.Ketu.agent).toBeDefined();
        expect(d1.angles.mc).toBe(270);
      }),
    );

    it.effect("derives D1 as an identity projection of Placements", () =>
      Effect.gen(function* () {
        const { placements, charts } = yield* Chart.generate(fixtures.locatedMoment());
        const [d1] = charts;

        expect(d1.division).toBe(1);
        expect(d1.houses[1].lagna?.sign.name).toBe("Aries");
        expect(d1.houses[1].lagna?.longitude).toBe(placements.lagna.longitude);
        for (const source of placements.planets) {
          const planet = Option.getOrUndefined(
            Array.findFirst(planetsOf(d1), ({ name }) => name === source.name),
          );
          expect(planet?.longitude).toBe(source.longitude);
        }
      }),
    );

    it.effect("keeps KP lords, angles and significations off divisional charts", () =>
      Effect.gen(function* () {
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        const d9 = charts[1];
        if (d9 === undefined) return yield* Effect.die("Expected a D9 chart");

        for (const key of ["angles", "planetSignifications", "houseSignificators", "rulingPlanets"])
          expect(d9).not.toHaveProperty(key);
        for (const house of Record.values(d9.houses)) {
          expect(house).not.toHaveProperty("starLord");
          expect(house).not.toHaveProperty("subLord");
          expect(house).not.toHaveProperty("subSubLord");
        }
      }),
    );
  });

  it.layer(layerWith("Placidus", ephemerisTestLayer({ cusps: PLACIDUS_CUSPS })))((it) => {
    it.effect("places D1 planets by the House system's cusps, not by Sign", () =>
      Effect.gen(function* () {
        const [d1] = (yield* Chart.generate(fixtures.locatedMoment())).charts;

        // Venus at 120° is in Leo, the 11th Sign from a Libra Lagna, but it
        // precedes the 11th cusp at 149.47°, so Placidus puts it in house 10.
        expect(d1.houses[1].lagna?.sign.name).toBe("Libra");
        expect(houseOf(d1, "Venus")).toBe(10);
        expect(d1.houses[10].cusp).toBe(117.43);
      }),
    );

    it.effect("counts divisional houses as whole Signs from the mapped Lagna", () =>
      Effect.gen(function* () {
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        const d9 = charts[1];
        if (d9 === undefined) return yield* Effect.die("Expected a D9 chart");
        const lagnaSign = d9.houses[1].lagna?.sign.name;
        if (lagnaSign === undefined) return yield* Effect.die("Expected a D9 Lagna");
        const lagnaIndex = Chart.Rashis.literals.indexOf(lagnaSign);

        for (const house of Chart.Houses.literals) {
          const sign = Array.getUnsafe(Chart.Rashis.literals, (lagnaIndex + house - 1) % 12);
          expect(d9.houses[house].sign).toBe(sign);
          expect(d9.houses[house].cusp).toBe(Chart.Rashis.literals.indexOf(sign) * 30);
          expect(Array.every(d9.houses[house].planets, (planet) => planet.sign.name === sign)).toBe(
            true,
          );
        }
        expect(Array.map(planetsOf(d9), ({ name }) => name).sort()).toEqual(
          Array.sort(Chart.Planets.literals, Order.String),
        );
      }),
    );
  });

  it.layer(
    layerWith(
      "Placidus",
      ephemerisTestLayer({ cusps: [0, 0, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330] }),
    ),
  )((it) => {
    it.effect("fails instead of substituting houses when D1 cusps are degenerate", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(Chart.generate(fixtures.locatedMoment()));

        expect(error._tag).toBe("ChartCalculationError");
        expect(error._tag === "ChartCalculationError" && error.stage).toBe("houses");
      }),
    );
  });

  it.layer(
    layerWith(
      "WholeSign",
      ephemerisTestLayer({
        cusps: [180, 210, 240, 270, 300, 330, 0, 30, 60, 90, 120, 150],
        longitudes: { Rahu: 31.003451 },
      }),
    ),
  )((it) => {
    it.effect("keeps point sign lords distinct from the house cusp sign lord", () =>
      Effect.gen(function* () {
        const [d1] = (yield* Chart.generate(fixtures.locatedMoment())).charts;
        const ketu = Option.getOrUndefined(
          Array.findFirst(planetsOf(d1), ({ name }) => name === "Ketu"),
        );
        const lagna = d1.houses[1].lagna;

        expect(lagna?.sign.name).toBe("Libra");
        expect(lagna?.sign.lord).toBe("Venus");
        expect(ketu?.longitude).toBeCloseTo(211.003451, 9);
        expect(ketu?.sign.name).toBe("Scorpio");
        expect(ketu?.sign.lord).toBe("Mars");
        expect(ketu?.sign.lord).not.toBe(lagna?.sign.lord);
      }),
    );
  });

  it.layer(
    layerWith(
      "WholeSign",
      ephemerisTestLayer({ longitudes: { Saturn: 190, Jupiter: 95 }, retrograde: ["Saturn"] }),
    ),
  )((it) => {
    it.effect("preserves each planet's retrograde state in D9", () =>
      Effect.gen(function* () {
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        const d9 = charts[1];
        if (d9 === undefined) return yield* Effect.die("Expected a D9 chart");
        const saturn = Option.getOrUndefined(
          Array.findFirst(planetsOf(d9), ({ name }) => name === "Saturn"),
        );
        const jupiter = Option.getOrUndefined(
          Array.findFirst(planetsOf(d9), ({ name }) => name === "Jupiter"),
        );

        expect(saturn?.is_retrograde).toBe(true);
        expect(jupiter?.is_retrograde).toBe(false);
      }),
    );

    it.effect("derives dignity from each division's mapped sign", () =>
      Effect.gen(function* () {
        const { charts } = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        const jupiters = Array.map(charts, (chart) =>
          Option.getOrUndefined(
            Array.findFirst(planetsOf(chart), ({ name }) => name === "Jupiter"),
          ),
        );

        expect(jupiters[0]?.sign.name).toBe("Cancer");
        expect(jupiters[0]?.in_sign).toEqual(["EXALTED"]);
        expect(jupiters[1]?.sign.name).toBe("Leo");
        expect(jupiters[1]?.in_sign).toEqual(["FRIEND"]);
      }),
    );
  });

  for (const [longitude, name, lord, pada] of [
    [360 / 27, "Bharani", "Venus", 1],
    [13.333333333333332, "Ashwini", "Ketu", 4],
  ] as const) {
    it.layer(
      layerWith(
        "Placidus",
        ephemerisTestLayer({ position: () => Effect.succeed(planetaryPosition(longitude, 1)) }),
      ),
    )((it) => {
      it.effect(`places the Moon at ${longitude} in ${name} pada ${pada}`, () =>
        Effect.gen(function* () {
          const calculation = yield* Chart.generate(fixtures.locatedMoment());
          const moon = Option.getOrUndefined(
            Array.findFirst(calculation.placements.planets, (planet) => planet.name === "Moon"),
          );

          expect(moon?.star).toEqual({ name, lord, pada });
        }),
      );
    });
  }

  for (const [label, date, longitude, lord] of [
    ["east of Greenwich, already Monday locally", "2024-06-02T20:00:00.000Z", 77.5946, "Moon"],
    ["west of Greenwich, still Sunday locally", "2024-06-03T04:00:00.000Z", -77, "Sun"],
  ] as const) {
    it.layer(layerWith("Placidus"))((it) => {
      it.effect(`takes the day lord from the local weekday: ${label}`, () =>
        Effect.gen(function* () {
          const { charts } = yield* Chart.generate(
            fixtures.locatedMoment(date, 12.9716, longitude),
          );

          expect(charts[0].rulingPlanets[4]).toBe(lord);
        }),
      );
    });
  }
});
