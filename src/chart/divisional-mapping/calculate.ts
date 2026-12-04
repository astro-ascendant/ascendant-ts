import { Effect } from "effect";

import { normalizeLongitude } from "../../utils/position.js";
import type { Division } from "../model.js";
import { Degree, Longitude } from "../model.js";
import { DivisionalMappingError } from "./error.js";
import { sourcePositionOf, subdivisionOf, targetSignOf } from "./helper.js";
import type { DivisionalTarget } from "./model.js";

/** Keeps rounding at the top of a half-open target sign inside that sign. */
function longitudeInsideTargetSign(signIndex: number, degree: number): Longitude {
  const end = (signIndex + 1) * 30;
  // Each sign end is a positive multiple of 30, so none is a power of two.
  const previous = end - 2 ** (Math.floor(Math.log2(end)) - 52);
  return Longitude.make(Math.min(signIndex * 30 + degree, previous));
}

export const getDivisionalTarget = Effect.fn(
  "astro-ascendant/chart/divisional-mapping/getDivisionalTarget",
)(function* (longitude: number, division: Division) {
  const normalizedLongitude = yield* normalizeLongitude(longitude).pipe(
    Effect.mapError((cause) =>
      DivisionalMappingError.make({ message: "Invalid longitude for divisional mapping", cause }),
    ),
  );
  const source = sourcePositionOf(normalizedLongitude);

  if (division === 1) {
    return source;
  }

  const subdivision = subdivisionOf(source, division);
  const signIndex = targetSignOf(source, subdivision, division);

  return {
    signIndex,
    degree: Degree.make(subdivision.degree),
    longitude:
      division === 2 || division === 9
        ? longitudeInsideTargetSign(signIndex, subdivision.degree)
        : Longitude.inSign(signIndex, subdivision.degree),
  } satisfies DivisionalTarget;
});
