/**
 * This oracle checks the seven role assignments returned by
 * `CharaKarakas.calculate` for complete classical planetary evidence.
 *
 * ```ts
 * calculate(chartWithVenusAndSaturnTiedForFirst) // → both planets hold the first two roles
 * ```
 *
 * For every sampled chart, each planet occupies the roles for its position
 * in descending exact degree order, sharing every occupied role with its
 * ties. Reordering the input placements preserves the result. The Jaimini
 * methodology specifies exact-degree ranking and shared roles. The model counts
 * planets strictly above and at each degree, so it can assign rank ranges
 * without sorting the input by degree or reproducing production's tie groups.
 * Degrees come from integer tenths of a degree, including ties across Signs.
 * The same entry point reports its method and identifies a missing or repeated
 * classical planet by name and count.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, Option, Cause, Effect, Exit, Order } from "effect";
import * as fc from "fast-check";

import { Placements } from "../../src/chart/index.js";
import { calculate } from "../../src/jaimini/chara-karakas/index.js";
import { fixtures } from "../support/fixtures.js";

const planets = ["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"] as const;
const roles = [
  "Atmakaraka",
  "Amatyakaraka",
  "Bhratrikaraka",
  "Matrikaraka",
  "Putrakaraka",
  "Gnatikaraka",
  "Darakaraka",
] as const;
const law = "Chara Karaka shared ranks";
const evidenceLaw = "Chara Karaka requires each classical planet exactly once";
const provenance = {
  school: "Jaimini",
  method: "exact-degree-shared-roles",
  version: "2026-11-01",
};
const arbitrary = fc.record({
  tenths: fc.array(fc.integer({ min: 0, max: 299 }), { minLength: 7, maxLength: 7 }),
  rotation: fc.integer({ min: 0, max: 8 }),
});
type History = { tenths: number[]; rotation: number };

function model({ tenths }: History) {
  const ranges = Arr.map(planets, (planet, index) => {
    const degree = tenths[index]!;
    const above = Arr.filter(tenths, (other) => other > degree).length;
    const tied = Arr.filter(tenths, (other) => other === degree).length;
    return { planet, degree: degree / 10, above, end: above + tied };
  });
  const assignments = Rec.fromEntries(
    Arr.map(roles, (role, rank) => [
      role,
      Arr.map(
        Arr.filter(ranges, ({ above, end }) => above <= rank && rank < end),
        ({ planet, degree }) => ({ planet, degree }),
      ),
    ]),
  );
  return { assignments, provenance };
}

function reaches({ tenths }: History) {
  const ranks = Arr.sort(tenths, Order.flip(Order.Number));
  return [
    ...(ranks[0] === ranks[1] ? ["first tie"] : []),
    ...(ranks[2] === ranks[3] ? ["middle tie"] : []),
    ...(ranks[5] === ranks[6] ? ["last tie"] : []),
  ];
}

oracleProperty({
  id: law,
  owns: ["src/jaimini/chara-karakas/calculate.ts#calculate"],
  law: {
    statement:
      "Every occupied rank is assigned to all planets tied at that degree in canonical planet order, regardless of placement order, and the result identifies the ranking method.",
    authority:
      "src/provenance.ts (jaiminiCharaKarakas exact-degree ranking and shared roles); src/chart/internal/constants.ts (classical planet order).",
    limits: "Complete evidence with degrees on a tenth-degree grid.",
  },
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [42],
    states: ["first tie", "middle tie", "last tie"],
    constructed: [
      {
        name: "ties across the ranking",
        enters: ["first tie", "middle tie", "last tie"],
        build: (base): History => ({ ...base, tenths: [285, 11, 285, 112, 112, 11, 53] }),
      },
      {
        name: "one tie occupies every role",
        enters: ["first tie", "middle tie", "last tie"],
        build: (base): History => ({ ...base, tenths: [11, 11, 11, 11, 11, 11, 11] }),
      },
    ],
  },
  model,
  reached: reaches,
  driver({ tenths, rotation }, observe) {
    const longitudes = Rec.fromEntries(
      Arr.map(planets, (planet, index) => [planet, (index * 300 + tenths[index]!) / 10]),
    );
    const placements = fixtures.placementsFromLongitudes(longitudes);
    const reversed = Arr.reverse(placements.planets);
    const reordered = Placements.make({
      lagna: placements.lagna,
      planets: [...reversed.slice(rotation), ...reversed.slice(0, rotation)],
    });
    for (const chart of [placements, reordered]) {
      const result = Effect.runSyncExit(Effect.suspend(() => calculate(chart)));
      observe("assignments", Exit.isSuccess(result) ? result.value : Cause.pretty(result.cause));
    }
  },
  check(_history, trace, expected) {
    return (
      differs("assignments", law, trace[0]?.value, expected, "assignments on original evidence") ??
      differs("assignments", law, trace[1]?.value, expected, "assignments on reordered evidence") ??
      pass
    );
  },
  calibrations: [
    {
      name: "a tied planet loses the first role",
      law,
      history: { constructed: "ties across the ranking" },
      corrupt(trace, history) {
        const expected = model(history);
        return [
          {
            checkpoint: "assignments",
            value: {
              ...expected,
              assignments: {
                ...expected.assignments,
                Atmakaraka: expected.assignments.Atmakaraka?.slice(0, 1),
              },
            },
          },
          ...trace.slice(1),
        ];
      },
    },
  ],
});

const invalidPlacements = Arr.flatMap(planets, (planet) => [
  { planet, count: 0 },
  { planet, count: 2 },
]);

oracleProperty({
  id: evidenceLaw,
  owns: ["src/jaimini/chara-karakas/calculate.ts#calculate"],
  law: {
    statement:
      "For every sampled chart with one missing or repeated classical planet, calculation reports that planet and its actual count instead of assigning roles.",
    authority:
      "src/provenance.ts (jaiminiCharaKarakas requires all seven planets); src/jaimini/chara-karakas/model.ts (CharaKarakasEvidenceError).",
    limits: "One invalid planet per chart.",
  },
  histories: {
    enumerated: invalidPlacements,
    states: ["missing", "duplicate"],
  },
  label: ({ planet, count }) => `${planet} × ${count}`,
  reached: ({ count }) => [count === 0 ? "missing" : "duplicate"],
  model: ({ planet, count }) => ({
    tag: "CharaKarakasEvidenceError",
    placement: planet,
    expected: 1,
    actual: count,
  }),
  driver({ planet, count }, observe) {
    const chart = fixtures.placementsFromLongitudes(
      {},
      count === 0 ? { omit: [planet] } : { duplicate: planet },
    );
    const result = Effect.runSyncExit(Effect.suspend(() => calculate(chart)));
    const error = Exit.isFailure(result)
      ? Option.getOrUndefined(Arr.findFirst(result.cause.reasons, Cause.isFailReason))?.error
      : undefined;
    observe(
      "evidence error",
      error?._tag === "CharaKarakasEvidenceError"
        ? {
            tag: error._tag,
            placement: error.placement,
            expected: error.expected,
            actual: error.actual,
          }
        : Exit.isSuccess(result)
          ? result.value
          : Cause.pretty(result.cause),
    );
  },
  check(_history, trace, expected) {
    return differs("evidence error", evidenceLaw, trace[0]?.value, expected) ?? pass;
  },
  calibrations: [
    {
      name: "duplicate count is dropped",
      law: evidenceLaw,
      history: { enumerated: "Sun × 2" },
      corrupt: () => [
        {
          checkpoint: "evidence error",
          value: { tag: "CharaKarakasEvidenceError", placement: "Sun", expected: 1 },
        },
      ],
    },
  ],
});
