/**
 * Chart.generate locates every D1 planet in the unique house starting at or
 * before its longitude. A planet exactly on a cusp belongs to the house that
 * starts there. The interval from the last cusp to the first can cross 0°.
 *
 * ```ts
 * generate(input) // → House 12 contains 0° when cusps 12 and 1 are 330° and 1°
 * generate(input) // → House 1 contains 1° when its cusp is 1°
 * ```
 *
 * The model sorts the input cusps by absolute longitude and finds the last
 * cusp at or before each planet. It checks the full occupant list in every
 * returned D1 house. Generated unequal widths tile a full circle and put
 * planets on either side of a cusp and across 0°. A fixed history also checks
 * the immediately adjacent representable longitudes at 1°.
 * The ephemeris is controlled. The oracle checks D1 occupancy and cusp
 * validation, while the existing chart tests check the other chart fields.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Cause, Effect, Exit, Layer } from "effect";
import * as fc from "fast-check";

import * as AstroParams from "../../src/astro-params/index.js";
import * as Chart from "../../src/chart/index.js";
import { ephemerisTestLayer } from "../support/ephemeris.js";
import { fixtures } from "../support/fixtures.js";

const occupancyLaw = "D1 houses partition planetary longitudes at their cusps";
const partitionLaw = "D1 cusps must partition the zodiac exactly once";
const tick = 1 / 16;
type History = {
  origin: number;
  widthOffsets: number[];
  cuspIndex: number;
  spacing: "grid" | "adjacent";
};

function wrap(longitude: number): number {
  return longitude >= 360 ? longitude - 360 : longitude < 0 ? longitude + 360 : longitude;
}

function cuspsOf({ origin, widthOffsets }: History) {
  let longitude = origin * tick;
  return Arr.flatMap(widthOffsets, (offset) => {
    const pair = [wrap(longitude), wrap(longitude + 30 + offset)];
    longitude += 60;
    return pair;
  });
}

function adjacentLongitude(cusp: number, direction: -1 | 1): number {
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, cusp === 0 && direction === -1 ? 360 : cusp);
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(direction));
  return bits.getFloat64(0);
}

function positionsOf(history: History) {
  const cusp = cuspsOf(history)[history.cuspIndex]!;
  const rahu = wrap(cusp + 91.5);
  return {
    Sun: history.spacing === "grid" ? wrap(cusp - tick) : adjacentLongitude(cusp, -1),
    Moon: cusp,
    Mars: history.spacing === "grid" ? wrap(cusp + tick) : adjacentLongitude(cusp, 1),
    Mercury: 360 - tick,
    Jupiter: 0,
    Venus: tick,
    Saturn: wrap(history.origin * tick + 18),
    Rahu: rahu,
    Ketu: wrap(rahu + 180),
  };
}

function occupancyModel(history: History) {
  const cusps = cuspsOf(history);
  const ordered = Arr.map(cusps, (cusp, index) => ({ cusp, index })).sort(
    (a, b) => a.cusp - b.cusp,
  );
  const destinations = Arr.map(Rec.toEntries(positionsOf(history)), ([planet, longitude]) => ({
    planet,
    house: (
      Option.getOrUndefined(Arr.findLast(ordered, ({ cusp }) => cusp <= longitude)) ??
      ordered.at(-1)!
    ).index,
  }));
  return Arr.map(cusps, (cusp, index) => ({
    cusp,
    planets: Arr.map(
      Arr.filter(destinations, ({ house }) => house === index),
      ({ planet }) => planet,
    ).sort(),
  }));
}

function generateWithCusps(
  cusps: readonly number[],
  longitudes?: Partial<Record<Chart.Planets, number>>,
) {
  const layer = Layer.merge(
    AstroParams.layer({ ayanamsa: "Lahiri", houseSystem: "Placidus" }),
    ephemerisTestLayer({ cusps, ...(longitudes === undefined ? {} : { longitudes }) }),
  );
  return Effect.runPromiseExit(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(layer);
        return yield* Effect.provideContext(Chart.generate(fixtures.locatedMoment()), services);
      }),
    ),
  );
}

oracleProperty({
  id: occupancyLaw,
  owns: ["src/chart/projection.ts#planetsInCuspHouses"],
  law: {
    statement:
      "For every sampled unequal cusp partition, each D1 planet occupies the house from its preceding cusp to the next cusp, including the starting cusp and wrapping through zero.",
    authority:
      "src/chart/README.md (D1 houses begin at the selected cusps); src/provenance.ts (d1ChartProjection); the chart projection boundary cases requested in this change.",
    limits:
      "Controlled ephemeris, positive unequal house widths, D1 cusps and occupants. No assertion about the order of occupants within one house.",
  },
  histories: {
    arbitrary: fc.record({
      origin: fc.integer({ min: 0, max: 5759 }),
      widthOffsets: fc.array(fc.integer({ min: 1, max: 15 }), { minLength: 6, maxLength: 6 }),
      cuspIndex: fc.integer({ min: 0, max: 11 }),
      spacing: fc.constantFrom("grid" as const, "adjacent" as const),
    }),
    runs: 36,
    fixedSeeds: [42],
    states: ["exact first cusp at zero", "zero inside the twelfth house", "unequal cusps"],
    constructed: [
      {
        name: "planets straddle an exact Aries cusp",
        enters: ["exact first cusp at zero", "unequal cusps"],
        build: (base): History => ({ ...base, origin: 0, cuspIndex: 0, spacing: "grid" }),
      },
      {
        name: "the twelfth house contains zero",
        enters: ["zero inside the twelfth house", "unequal cusps"],
        build: (base): History => ({ ...base, origin: 16, cuspIndex: 0, spacing: "grid" }),
      },
    ],
    fixed: [
      {
        name: "one representable longitude below the first cusp stays in house twelve",
        history: {
          origin: 16,
          widthOffsets: [1, 4, 8, 10, 2, 2],
          cuspIndex: 0,
          spacing: "adjacent",
        },
      },
    ],
  },
  reached(history) {
    const cusps = cuspsOf(history);
    return [
      "unequal cusps",
      ...(cusps[0] === 0 && history.cuspIndex === 0 ? ["exact first cusp at zero"] : []),
      ...(cusps.at(-1)! > cusps[0]! && cusps[0]! > 0 ? ["zero inside the twelfth house"] : []),
    ];
  },
  model: occupancyModel,
  driver(history, observe) {
    return generateWithCusps(cuspsOf(history), positionsOf(history)).then((result) => {
      const chart = Exit.isSuccess(result) ? result.value?.charts?.[0] : undefined;
      observe(
        "D1 houses",
        chart?.division === 1
          ? Arr.map(Chart.Houses.literals, (house) => ({
              cusp: chart.houses[house].cusp,
              planets: Arr.map(chart.houses[house].planets, ({ name }) => name).sort(),
            }))
          : Exit.isFailure(result)
            ? Cause.pretty(result.cause)
            : chart?.division,
      );
    });
  },
  check(_history, trace, expected) {
    return differs("D1 houses", occupancyLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a planet on the first cusp is assigned to the preceding house",
      law: occupancyLaw,
      history: { constructed: "planets straddle an exact Aries cusp" },
      corrupt(_trace, history) {
        const houses = occupancyModel(history);
        return [
          {
            checkpoint: "D1 houses",
            value: Arr.map(houses, (house, index) => ({
              ...house,
              planets:
                index === 0
                  ? Arr.filter(house.planets, (planet) => planet !== "Moon")
                  : index === 11
                    ? [...house.planets, "Moon"].sort()
                    : house.planets,
            })),
          },
        ];
      },
    },
  ],
});

const validCusps = cuspsOf({
  origin: 16,
  widthOffsets: [1, 4, 8, 10, 2, 2],
  cuspIndex: 0,
  spacing: "grid",
});
const cuspPartitions = [
  {
    name: "distinct cusps with a nearly full-circle house",
    cusps: [
      1 + 12 * Number.EPSILON,
      ...Array.from({ length: 11 }, (_, i) => 1 + i * Number.EPSILON),
    ],
    valid: true,
  },
  {
    name: "repeated cusp",
    cusps: Arr.map(validCusps, (cusp, index) => (index === 1 ? validCusps[0]! : cusp)),
    valid: false,
  },
  {
    name: "cusps make two laps",
    cusps: Arr.map(validCusps, (cusp, index) =>
      index === 1 ? validCusps[2]! : index === 2 ? validCusps[1]! : cusp,
    ),
    valid: false,
  },
];

oracleProperty({
  id: partitionLaw,
  owns: ["src/chart/projection.ts#validateHouseCusps"],
  law: {
    statement:
      "Chart.generate preserves distinct cusps that make one turn around the zodiac. Repeated cusps and additional turns fail at the houses stage.",
    authority: "src/chart/README.md (the cusps must divide the circle into twelve houses).",
    limits: "Normalized cusps, including tightly spaced values, with controlled ephemeris results.",
  },
  histories: { enumerated: cuspPartitions, states: Arr.map(cuspPartitions, ({ name }) => name) },
  label: ({ name }) => name,
  reached: ({ name }) => [name],
  model: ({ cusps, valid }) =>
    valid ? { cusps } : { tag: "ChartCalculationError", stage: "houses" },
  driver({ cusps }, observe) {
    return generateWithCusps(cusps).then((result) => {
      const chart = Exit.isSuccess(result) ? result.value?.charts?.[0] : undefined;
      if (chart?.division === 1) {
        observe("chart result", {
          cusps: Arr.map(Chart.Houses.literals, (house) => chart.houses[house].cusp),
        });
        return;
      }
      const error = Exit.isFailure(result)
        ? Option.getOrUndefined(Arr.findFirst(result.cause.reasons, Cause.isFailReason))?.error
        : undefined;
      observe(
        "chart result",
        error?._tag === "ChartCalculationError"
          ? { tag: error._tag, stage: error.stage }
          : error?._tag,
      );
    });
  },
  check(_history, trace, expected) {
    return differs("chart result", partitionLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a non-partition reaches chart projection",
      law: partitionLaw,
      history: { enumerated: "repeated cusp" },
      corrupt: () => [
        { checkpoint: "chart result", value: { tag: "ChartCalculationError", stage: "mapping" } },
      ],
    },
  ],
});
