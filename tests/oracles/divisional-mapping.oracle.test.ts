/**
 * These oracles check the sign, degree, and longitude returned by
 * `getDivisionalTarget` around every D2 and D9 subdivision boundary.
 *
 * ```ts
 * getDivisionalTarget(15, 2) // → Cancer, 0°, 90°
 * getDivisionalTarget(10, 9) // → Cancer, 0°, 90°
 * ```
 *
 * The representable longitude just below either example still belongs to the
 * previous subdivision. Tests use the half-open intervals documented in
 * the mapping helper.
 *
 * For every sampled D2 boundary and its neighbors, the two Horas alternate
 * Leo/Cancer in odd signs and Cancer/Leo in even signs. For every sampled D9
 * boundary and its neighbors, the Navamshas follow the zodiac in order from Aries.
 * In each division the source interval spans 30 target degrees. Its first
 * longitude has degree zero, and the target longitude locates that degree in
 * the selected target sign, as specified by `Degree` and `Longitude.inSign`.
 *
 * The model enumerates the target signs for each subdivision of the wheel and
 * interpolates from the nearest boundary. A repeating D9 boundary is represented
 * by the nearest JavaScript number. The driver calls the public mapping once per
 * input. The check requires the exact sign and boundary coordinates, and allows
 * up to 2⁻³⁹ degrees of floating-point error for interior coordinates while
 * requiring a positive degree and a longitude inside the target sign.
 * The samples cover the boundary, both adjacent doubles, and both sides at
 * 2⁻²⁰ degrees. The public mapping also preserves the normalized position in
 * D1, returns valid coordinates for the other supported divisions, and
 * reports a typed error for non-finite input.
 * D27 applies the traditional starting signs by element. D30 uses unequal
 * bands, with each shared edge assigned to the following band.
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Calibration } from "@tanstack/oracles";
import { String as Str, Array as Arr, Option, Cause, Effect, Exit } from "effect";

import { getDivisionalTarget } from "../../src/chart/divisional-mapping/index.js";
import { Division as SupportedDivision } from "../../src/chart/index.js";

type Division = 2 | 9;
type Side = (typeof sides)[number];
type History = { division: Division; side: Side };
type Target = { signIndex: number; degree: number; longitude: number };

const sides = ["near below", "adjacent below", "at", "adjacent above", "near above"] as const;
const coordinateTolerance = 2 ** -39;
const nearOffset = 2 ** -20;
const lastDegree = 30 - 2 ** -48;
const horaSigns = [4, 3, 3, 4] as const;
const checkpoint = "divisional target";

function adjacent(value: number, direction: -1 | 1): number {
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(direction));
  return bits.getFloat64(0);
}

function samples({ division, side }: History) {
  return Array.from({ length: division * 12 }, (_, edge) => {
    const boundary = (edge * 30) / division;
    const lowerAnchor = edge === 0 ? 360 : boundary;
    const inputs = {
      "near below": lowerAnchor - nearOffset,
      "adjacent below": adjacent(lowerAnchor, -1),
      at: boundary,
      "adjacent above": adjacent(boundary, 1),
      "near above": boundary + nearOffset,
    };
    return { edge, input: inputs[side], boundary, lowerAnchor };
  });
}

function model(history: History) {
  const { division, side } = history;
  const below = Str.endsWith("below")(side);
  return Arr.map(samples(history), ({ edge, input, boundary, lowerAnchor }) => {
    const band = (edge + 12 * division - Number(below)) % (12 * division);
    const signIndex = division === 2 ? horaSigns[band % 4]! : band % 12;
    const degree = below
      ? Math.min(lastDegree, 30 - (lowerAnchor - input) * division)
      : (input - boundary) * division;
    const endOfSign = (signIndex + 1) * 30;
    const longitude = Math.min(signIndex * 30 + degree, adjacent(endOfSign, -1));
    return { input, target: { signIndex, degree, longitude } };
  });
}

function driver(history: History, observe: (name: string, value: unknown) => void) {
  for (const { input } of samples(history)) {
    const result = Effect.runSyncExit(
      Effect.suspend(() => getDivisionalTarget(input, history.division)),
    );
    observe(checkpoint, Exit.isSuccess(result) ? result.value : Cause.pretty(result.cause));
  }
}

function matchesTarget(actual: unknown, expected: Target): boolean {
  if (actual === null || typeof actual !== "object") return false;
  if (!("signIndex" in actual && "degree" in actual && "longitude" in actual)) return false;
  const { signIndex, degree, longitude } = actual;
  if (signIndex !== expected.signIndex) return false;
  if (expected.degree === 0) return degree === 0 && longitude === expected.longitude;

  return (
    typeof degree === "number" &&
    degree > 0 &&
    degree < 30 &&
    Math.abs(degree - expected.degree) <= coordinateTolerance &&
    typeof longitude === "number" &&
    longitude >= signIndex * 30 &&
    longitude < (signIndex + 1) * 30 &&
    Math.abs(longitude - expected.longitude) <= coordinateTolerance
  );
}

function boundaryOracle(division: Division) {
  const histories = Arr.map(sides, (side) => ({ division, side }));
  return {
    histories: { enumerated: histories, states: sides },
    label(history: History) {
      return history.side;
    },
    reached(history: History) {
      return [history.side];
    },
    model,
    driver,
  };
}

function check(law: string) {
  return function checkTargets(
    _history: History,
    observations: ReadonlyArray<{ checkpoint: string; value: unknown }>,
    expected: ReturnType<typeof model>,
  ) {
    const mismatches = Arr.flatMap(expected, ({ input, target }, index) => {
      const actual = observations[index]?.value;
      return matchesTarget(actual, target) ? [] : [{ input, actual, expected: target }];
    });
    const first = mismatches[0];
    if (first === undefined) return pass;
    return violation(
      checkpoint,
      `${mismatches.length} of ${expected.length} targets differ, first at ${first.input}°`,
      law,
      { actual: first.actual, expected: first.expected },
    );
  };
}

function calibrations(law: string): ReadonlyArray<Calibration<History, History>> {
  const fields = ["signIndex", "degree", "longitude"] as const;
  return Arr.map(fields, (field) => ({
    name: `rejects a wrong ${field}`,
    law,
    history: { enumerated: "at" },
    corrupt(trace, history) {
      const target = model(history)[0]!.target;
      return Arr.map(trace, (observation, index) =>
        index === 0 ? { ...observation, value: { ...target, [field]: -1 } } : observation,
      );
    },
  }));
}

const horaLaw = "D2 Hora boundary coordinates";
const navamshaLaw = "D9 Navamsha boundary coordinates";
const limits =
  "Five samples per subdivision boundary, with binary64 rounding for interior coordinates.";

oracleProperty({
  id: horaLaw,
  owns: [
    "src/chart/divisional-mapping/calculate.ts#getDivisionalTarget",
    "src/chart/divisional-mapping/helper.ts#sourcePositionOf",
    "src/chart/divisional-mapping/helper.ts#horaOrNavamshaSubdivision",
    "src/chart/divisional-mapping/calculate.ts#longitudeInsideTargetSign",
    "src/chart/divisional-mapping/helper.ts#targetSignOf",
  ],
  law: {
    statement:
      "For every sampled D2 boundary and neighbor, the target lies at its scaled degree in the Hora selected by the source sign and half-open subdivision.",
    authority:
      "tests/divisional-mapping.test.ts (Parashari Hora); src/chart/divisional-mapping/helper.ts (half-open subdivisions); src/chart/model.ts (Degree and Longitude.inSign).",
    limits,
  },
  ...boundaryOracle(2),
  check: check(horaLaw),
  calibrations: calibrations(horaLaw),
});

oracleProperty({
  id: navamshaLaw,
  owns: [
    "src/chart/divisional-mapping/calculate.ts#getDivisionalTarget",
    "src/chart/divisional-mapping/helper.ts#sourcePositionOf",
    "src/chart/divisional-mapping/helper.ts#horaOrNavamshaSubdivision",
    "src/chart/divisional-mapping/calculate.ts#longitudeInsideTargetSign",
    "src/chart/divisional-mapping/helper.ts#targetSignOf",
  ],
  law: {
    statement:
      "For every sampled D9 boundary and neighbor, the target lies at its scaled degree in the Navamsha selected by the half-open subdivisions in zodiac order from Aries.",
    authority:
      "src/chart/divisional-mapping/helper.ts (half-open subdivisions and Navamsha starting signs); src/chart/model.ts (Degree and Longitude.inSign).",
    limits,
  },
  ...boundaryOracle(9),
  check: check(navamshaLaw),
  calibrations: calibrations(navamshaLaw),
});

const mappingLaw = "Divisional mapping returns valid coordinates or a typed longitude error";
const sampleInputs = [
  -721,
  -1,
  0,
  4.5,
  5,
  10,
  12,
  15,
  18,
  20,
  25,
  29,
  adjacent(30, -1),
  30,
  35,
  40,
  42,
  42.5,
  48,
  50,
  55,
  59,
  adjacent(60, -1),
  359.75,
  adjacent(360, -1),
  360,
  721,
];
const invalidInputs = [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
const divisionCases = Arr.map(SupportedDivision.literals, (division) => ({ division }));

oracleProperty({
  id: mappingLaw,
  owns: [
    "src/chart/divisional-mapping/calculate.ts#getDivisionalTarget",
    "src/chart/divisional-mapping/helper.ts#targetSignOf",
  ],
  law: {
    statement:
      "For every sampled finite longitude and supported division, mapping yields valid sign coordinates and preserves the normalized input in D1. A non-finite input yields a DivisionalMappingError with its cause.",
    authority:
      "src/chart/divisional-mapping/README.md (maps a longitude to its position); src/chart/model.ts (Degree and Longitude ranges); getDivisionalTarget (D1 source position and DivisionalMappingError).",
    limits:
      "Representative inputs for each supported division. Only D1 is checked here for the exact sign.",
  },
  histories: {
    enumerated: divisionCases,
    states: ["D1", "divisional"],
  },
  label: ({ division }) => `D${division}`,
  reached: ({ division }) => [division === 1 ? "D1" : "divisional"],
  model: ({ division }) => ({
    d1:
      division === 1
        ? Arr.map(sampleInputs, (input) => {
            const remainder = input % 360;
            const longitude = remainder < 0 ? remainder + 360 : remainder;
            const signIndex = Math.floor(longitude / 30);
            return { signIndex, degree: longitude - signIndex * 30, longitude };
          })
        : undefined,
    invalid: Arr.map(invalidInputs, () => ({
      tag: "DivisionalMappingError",
      hasMessage: true,
      hasCause: true,
    })),
  }),
  driver({ division }, observe) {
    for (const input of [...sampleInputs, ...invalidInputs]) {
      const result = Effect.runSyncExit(Effect.suspend(() => getDivisionalTarget(input, division)));
      if (Exit.isSuccess(result)) {
        observe("mapping", result.value);
        continue;
      }
      const error = Option.getOrUndefined(
        Arr.findFirst(result.cause.reasons, Cause.isFailReason),
      )?.error;
      observe(
        "mapping",
        error?._tag === "DivisionalMappingError"
          ? {
              tag: error._tag,
              hasMessage: typeof error.message === "string" && error.message.length > 0,
              hasCause: error.cause !== undefined,
            }
          : Cause.pretty(result.cause),
      );
    }
  },
  check(_history, trace, expected) {
    const coordinates = Arr.map(trace.slice(0, sampleInputs.length), ({ value }) => value);
    for (const [index, value] of coordinates.entries()) {
      if (
        value === null ||
        typeof value !== "object" ||
        !("signIndex" in value && "degree" in value && "longitude" in value)
      ) {
        return violation("mapping", `missing coordinates for ${sampleInputs[index]}`, mappingLaw);
      }
      const { signIndex, degree, longitude } = value;
      if (
        typeof signIndex !== "number" ||
        !Number.isInteger(signIndex) ||
        signIndex < 0 ||
        signIndex > 11 ||
        typeof degree !== "number" ||
        !(degree >= 0 && degree < 30) ||
        typeof longitude !== "number" ||
        !Number.isFinite(longitude) ||
        Math.abs(signIndex * 30 + degree - longitude) > coordinateTolerance
      ) {
        return violation("mapping", `invalid coordinates for ${sampleInputs[index]}`, mappingLaw, {
          actual: value,
          expected: "valid sign, degree, and longitude",
        });
      }
    }
    return (
      (expected.d1 === undefined
        ? undefined
        : differs("D1", mappingLaw, coordinates, expected.d1)) ??
      differs(
        "invalid input",
        mappingLaw,
        Arr.map(trace.slice(sampleInputs.length), ({ value }) => value),
        expected.invalid,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a non-finite input loses its typed error",
      law: mappingLaw,
      history: { enumerated: "D1" },
      corrupt: (trace) => trace.slice(0, -1),
    },
  ],
});

const bandLaw = "D27 and D30 choose the sign for each traditional band";
const bandDivisions = [27, 30] as const;

function bandCases(division: (typeof bandDivisions)[number]) {
  if (division === 27) {
    // Aries, Cancer, Libra, Capricorn are the starts for the four elements.
    const starts = [0, 3, 6, 9, 0, 3, 6, 9, 0, 3, 6, 9];
    return Arr.flatMap(starts, (start, sign) =>
      Array.from({ length: 27 }, (_, part) => ({
        input: sign * 30 + ((part + 0.5) * 30) / 27,
        target: (start + part) % 12,
      })),
    );
  }

  const odd = [
    [0, 5],
    [10, 5],
    [8, 8],
    [2, 7],
    [6, 5],
  ] as const;
  const even = [
    [1, 5],
    [5, 7],
    [11, 8],
    [9, 5],
    [7, 5],
  ] as const;
  return Arr.flatMap(
    Array.from({ length: 12 }, (_, sign) => sign),
    (sign) => {
      let start = 30 * sign;
      const bands: ReadonlyArray<readonly [number, number]> = sign % 2 === 0 ? odd : even;
      return Arr.flatMap(bands, ([target, width]) => {
        const samples = [start, start + 0.125, start + width - 0.125];
        start += width;
        return Arr.map(samples, (input) => ({ input, target }));
      });
    },
  );
}

oracleProperty({
  id: bandLaw,
  owns: ["src/chart/divisional-mapping/helper.ts#targetSignOf"],
  law: {
    statement:
      "Each sampled D27 band counts from the starting sign for its source element. Each sampled D30 band, including its start, maps to the sign in the odd or even source table.",
    authority:
      "Brihat Parasara Hora Sastra, R. Santhanam translation, chapter 6 verses 24–28 and the accompanying D27 and D30 tables; Parashari provenance in src/provenance.ts.",
    limits:
      "D27 band interiors and the beginning and interior of each D30 band. Coordinates within the mapped sign are checked by the mapping oracle.",
  },
  histories: { enumerated: bandDivisions, states: ["D27", "D30"] },
  label: (division) => `D${division}`,
  reached: (division) => [`D${division}`],
  model: (division) => Arr.map(bandCases(division), ({ target }) => target),
  driver(division, observe) {
    for (const { input } of bandCases(division)) {
      const result = Effect.runSyncExit(Effect.suspend(() => getDivisionalTarget(input, division)));
      observe(
        String(input),
        Exit.isSuccess(result) ? result.value?.signIndex : Cause.pretty(result.cause),
      );
    }
  },
  check(_history, trace, expected) {
    for (const [index, target] of expected.entries()) {
      const actual = trace[index];
      const difference = differs(actual?.checkpoint ?? "band", bandLaw, actual?.value, target);
      if (difference !== undefined) return difference;
    }
    return pass;
  },
  calibrations: [
    {
      name: "the first band uses the next sign",
      law: bandLaw,
      history: { enumerated: "D27" },
      corrupt: (trace) =>
        Arr.map(trace, (entry, index) => (index === 0 ? { ...entry, value: 1 } : entry)),
    },
  ],
});
