import { Option, Array, Function } from "effect";

import { Zodiac } from "../../utils/index.js";
import { EPS_PART } from "../../utils/position.js";
import { Degree, type Division, Longitude } from "../model.js";
import type { SourcePosition, Subdivision } from "./model.js";

/** Wheel positions of Cancer and Leo, the Moon's and Sun's Horas in D2. */
const CANCER_INDEX = 3;
const LEO_INDEX = 4;

export function sourcePositionOf(longitude: Longitude): SourcePosition {
  return {
    longitude,
    signIndex: Zodiac.indexOfLongitude(longitude),
    degree: Degree.of(longitude),
  };
}

/** The largest double below 30, the top of a Degree. */
const LARGEST_DEGREE = 30 - 2 ** -48;

function horaOrNavamshaSubdivision(source: SourcePosition, division: 2 | 9): Subdivision {
  const signStart = source.signIndex * division;
  const nearestPart = Math.round((source.degree * division) / 30);
  const nearestBoundaryLongitude = ((signStart + nearestPart) * 30) / division;
  const partIndex = nearestPart - Number(source.longitude < nearestBoundaryLongitude);
  const partStartLongitude = ((signStart + partIndex) * 30) / division;

  return {
    partIndex,
    degree: Math.min((source.longitude - partStartLongitude) * division, LARGEST_DEGREE),
  };
}

/**
 * Locates a degree within one of a division's equal subdivisions. Exact internal
 * boundaries belong to the following subdivision, while 30 degrees remains in
 * the final subdivision despite floating-point representation noise.
 */
export const subdivisionOf = Function.dual<
  (division: Division) => (source: SourcePosition) => Subdivision,
  (source: SourcePosition, division: Division) => Subdivision
>(2, (source, division) => {
  if (division === 2 || division === 9) return horaOrNavamshaSubdivision(source, division);

  const partSize = 30 / division;
  const scaledPart = source.degree / partSize;
  const nearestPart = Math.round(scaledPart);

  const partPosition =
    nearestPart < division && Math.abs(scaledPart - nearestPart) < EPS_PART
      ? nearestPart
      : scaledPart;

  const partIndex = Math.min(division - 1, Math.floor(partPosition));

  // When the scaled part rounds up to the next part boundary, the degree would be
  // exactly 30; keep it just inside the part, since a Degree is [0, 30).
  return {
    partIndex,
    degree: Math.min((partPosition - partIndex) * 30, LARGEST_DEGREE),
  };
});

export const targetSignOf = Function.dual<
  (subdivision: Subdivision, division: Exclude<Division, 1>) => (source: SourcePosition) => number,
  (source: SourcePosition, subdivision: Subdivision, division: Exclude<Division, 1>) => number
>(3, (source, subdivision, division) => {
  const { signIndex: sourceSignIndex, degree: degreeInSourceSign } = source;

  const { partIndex } = subdivision;

  const oddRashi = sourceSignIndex % 2 === 0;
  const modality = Zodiac.modalityOf(Zodiac.signAt(sourceSignIndex));
  const movable = modality === "Movable";
  const fixed = modality === "Fixed";

  switch (division) {
    case 2:
      // Parashari Hora: odd signs give Leo (Sun's hora) then Cancer (Moon's), even signs the reverse.
      return (oddRashi ? partIndex === 0 : partIndex === 1) ? LEO_INDEX : CANCER_INDEX;

    case 3:
      return (sourceSignIndex + Array.getUnsafe([0, 4, 8], partIndex)) % 12;

    case 4:
      return (sourceSignIndex + Array.getUnsafe([0, 3, 6, 9], partIndex)) % 12;

    case 7:
      return (sourceSignIndex + (oddRashi ? 0 : 6) + partIndex) % 12;

    case 9: {
      const start = movable ? sourceSignIndex : fixed ? sourceSignIndex + 8 : sourceSignIndex + 4;

      return (start + partIndex) % 12;
    }

    case 10: {
      const start = oddRashi ? sourceSignIndex : sourceSignIndex + 8;

      return (start + partIndex) % 12;
    }

    case 12:
      return (sourceSignIndex + partIndex) % 12;

    case 16:
      return ((movable ? 0 : fixed ? 4 : 8) + partIndex) % 12;

    case 20:
      return ((movable ? 0 : fixed ? 8 : 4) + partIndex) % 12;

    case 24:
      return ((oddRashi ? 4 : 3) + partIndex) % 12;

    case 27: {
      const start =
        sourceSignIndex % 4 === 0
          ? 0
          : sourceSignIndex % 4 === 1
            ? 3
            : sourceSignIndex % 4 === 2
              ? 6
              : 9;

      return (start + partIndex) % 12;
    }

    case 30: {
      const targets = oddRashi ? [0, 10, 8, 2, 6] : [1, 5, 11, 9, 7];

      const edges = oddRashi ? [5, 10, 18, 25] : [5, 12, 20, 25];

      const band = Option.getOrElse(
        Array.findFirstIndex(edges, (edge) => degreeInSourceSign < edge),
        () => targets.length - 1,
      );

      return Array.getUnsafe(targets, band);
    }

    case 40:
      return ((oddRashi ? 0 : 6) + partIndex) % 12;

    case 45:
      return ((movable ? 0 : fixed ? 4 : 8) + partIndex) % 12;

    case 60:
      return (sourceSignIndex + partIndex) % 12;
  }
});
