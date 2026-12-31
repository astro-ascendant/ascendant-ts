import { Array, Effect, Schema } from "effect";

import { AstroParams } from "../astro-params/service.js";
import { Ephemeris } from "../ephemeris/service.js";
import { ChartCalculationError, LocatedMomentValidationError } from "./error.js";
import {
  ChartCalculation,
  type ChartParams,
  Division,
  LocatedMoment,
  Planets,
  Sex,
} from "./model.js";
import { placementsFromEvidence, type PlacementEvidence } from "./placements.js";
import { projectCharts } from "./projection.js";

/** `ChartParams`, also accepting the explicit `sex: undefined` that callers without exactOptionalPropertyTypes may pass. */
const ChartInput = Schema.Struct({ ...LocatedMoment.fields, sex: Schema.optional(Sex) });

/** Decodes the Chart parameters, so out-of-range or malformed input fails typed before any ephemeris call. */
function validateInput(input: ChartParams) {
  return Effect.mapError(Schema.decodeEffect(ChartInput)(input), (cause) =>
    LocatedMomentValidationError.make({
      message: "Moment, geographic coordinates and sex must be valid",
      cause,
    }),
  );
}

const RequestedDivisions = Schema.Array(Division);

/**
 * Decodes the requested Divisions before any ephemeris call. The length is bounded first,
 * at one entry per supported Division, so request size cannot scale validation or chart work.
 */
function validateDivisions(divisions: unknown) {
  const decoded: Effect.Effect<readonly Division[], string | Schema.SchemaError> =
    Array.isArray(divisions) && divisions.length > Division.literals.length
      ? Effect.fail(`At most ${Division.literals.length} Divisions may be requested`)
      : Schema.decodeUnknownEffect(RequestedDivisions)(divisions);
  return Effect.mapError(decoded, (cause) =>
    ChartCalculationError.make({
      stage: "validation",
      message: "Divisions must be supported Divisions, at most one entry per Division",
      cause,
    }),
  );
}

const calculatePlacementEvidence = Effect.fnUntraced(
  function* (input: LocatedMoment) {
    const astroParams = yield* AstroParams;
    const ephemeris = yield* Ephemeris;
    const julianDay = yield* ephemeris.dateToJulianDay(input.moment.date);
    const houses = yield* ephemeris.calculateHouses(
      julianDay,
      input.latitude,
      input.longitude,
      astroParams.houseSystem,
      astroParams.ayanamsa,
    );
    const planetEntries = yield* Effect.forEach(
      Planets.literals,
      (planet) =>
        Effect.map(
          ephemeris.calculatePosition(julianDay, planet, astroParams.ayanamsa),
          (position) => [planet, position] as const,
        ),
      { concurrency: "unbounded" },
    );

    return { houses, planetEntries } satisfies PlacementEvidence;
  },
  Effect.mapError((cause) =>
    ChartCalculationError.make({
      stage: "placements",
      message: "Could not calculate Placements",
      cause,
    }),
  ),
);

export const generate = Effect.fn("astro-ascendant/chart/generate")(function* (
  input: ChartParams,
  divisions: readonly Division[] = [],
) {
  const astroParams = yield* AstroParams;
  const params = yield* validateInput(input);
  const requested = yield* validateDivisions(divisions);
  const evidence = yield* calculatePlacementEvidence(params);
  const placements = yield* placementsFromEvidence(evidence);
  const charts = yield* projectCharts(
    placements,
    evidence.houses,
    params.moment.date,
    params.longitude,
    requested,
    params.sex,
  );

  return ChartCalculation.make({ placements, charts, astroParams });
});
