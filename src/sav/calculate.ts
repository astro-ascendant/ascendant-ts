import { Array, Effect, Record } from "effect";

import type { Placements } from "../chart/model.js";
import { ashtakavarga } from "../provenance.js";
import { Placement, Zodiac } from "../utils/index.js";
import {
  ASHTAKAVARGA_ENTITY_ORDER,
  ASHTAKAVARGA_PLANET_ORDER,
  CONTRIBUTION_OFFSETS,
  DUAL_LORD_PAIRS,
  EXPECTED_BAV_TOTALS,
  EXPECTED_SAV_TOTAL,
  GRAHA_GUNAKAR,
  RASHI_GUNAKAR,
  TRIKONA_GROUPS,
} from "./constants.js";
import { SAVCalculationError } from "./error.js";
import {
  AshtakavargaEntities,
  AshtakavargaPlanets,
  AshtakavargaResult,
  AshtakavargaTotals,
  BhinnaAshtakavarga,
  Pinda,
  ReducedAshtakavarga,
  ShodhyaPinda,
  SignScores,
} from "./model.js";

type EntityPositions = Readonly<Record<AshtakavargaEntities, Zodiac.RashiIndex>>;

function signScoresFromArray(scores: readonly number[]): SignScores {
  return Record.fromEntries(
    Array.map(Zodiac.SIGNS, (rashi, index) => [rashi, Array.getUnsafe(scores, index)] as const),
  ) as SignScores;
}

const signScores = Effect.fnUntraced(function* (scores: readonly number[]) {
  if (scores.length !== Zodiac.SIGNS.length) {
    return yield* SAVCalculationError.make({
      message: `Expected 12 sign scores; received ${scores.length}`,
      cause: { expected: Zodiac.SIGNS.length, actual: scores.length },
    });
  }
  return signScoresFromArray(scores);
});

const total = (scores: SignScores): number =>
  Array.reduce(Zodiac.SIGNS, 0, (sum, rashi) => sum + scores[rashi]);

const entityPositions = Effect.fnUntraced(function* (placements: Placements) {
  const planetPosition = Effect.fnUntraced(function* (name: AshtakavargaPlanets) {
    const match = yield* Placement.exactlyOnce(placements, name, (count) =>
      SAVCalculationError.make({
        message: `Placements must contain exactly one ${name}; received ${count}`,
        cause: { planet: name, count },
      }),
    );
    return Zodiac.indexOfLongitude(match.longitude);
  });

  const positions = yield* Effect.all(
    Array.map(ASHTAKAVARGA_ENTITY_ORDER, (entity) =>
      entity === "Lagna"
        ? Effect.succeed(Zodiac.indexOfLongitude(placements.lagna.longitude))
        : planetPosition(entity),
    ),
    { concurrency: "unbounded" },
  );

  return Record.fromEntries(
    Array.map(ASHTAKAVARGA_ENTITY_ORDER, (entity, i) => [entity, Array.getUnsafe(positions, i)]),
  ) as EntityPositions;
});

const calculateSignScores = Effect.fnUntraced(function* (
  target: AshtakavargaEntities,
  positions: EntityPositions,
) {
  return yield* signScores(
    Array.map(Zodiac.SIGNS, (_, signIndex) =>
      Array.reduce(ASHTAKAVARGA_ENTITY_ORDER, 0, (score, contributor) => {
        const distance = Zodiac.houseDistance(positions[contributor], signIndex);
        return score + (CONTRIBUTION_OFFSETS[target][contributor].includes(distance) ? 1 : 0);
      }),
    ),
  );
});

const calculateBhinna = Effect.fnUntraced(function* (positions: EntityPositions) {
  const bhinnaEntries = yield* Effect.all(
    Array.map(ASHTAKAVARGA_ENTITY_ORDER, (entity) =>
      calculateSignScores(entity, positions).pipe(
        Effect.map((scores) => [entity, scores] as const),
      ),
    ),
    { concurrency: "unbounded" },
  );
  return Record.fromEntries(bhinnaEntries) as BhinnaAshtakavarga;
});

const validateBhinna = Effect.fnUntraced(function* (bhinna: BhinnaAshtakavarga) {
  for (const entity of ASHTAKAVARGA_ENTITY_ORDER) {
    const actual = total(bhinna[entity]);
    const expected = EXPECTED_BAV_TOTALS[entity];
    if (actual !== expected) {
      return yield* SAVCalculationError.make({
        message: `Invalid ${entity} BAV total: ${actual}; expected ${expected}`,
        cause: { entity, actual, expected },
      });
    }
  }
});

const calculateSarva = Effect.fnUntraced(function* (bhinna: BhinnaAshtakavarga) {
  const sarva = yield* signScores(
    Array.map(Zodiac.SIGNS, (rashi) =>
      Array.reduce(ASHTAKAVARGA_PLANET_ORDER, 0, (score, planet) => score + bhinna[planet][rashi]),
    ),
  );
  const actual = total(sarva);
  if (actual !== EXPECTED_SAV_TOTAL) {
    return yield* SAVCalculationError.make({
      message: `Invalid SAV total: ${actual}; expected ${EXPECTED_SAV_TOTAL}`,
      cause: { actual, expected: EXPECTED_SAV_TOTAL },
    });
  }
  return sarva;
});

/**
 * Trikona reduction, then Ekadhipatya reduction of each pair of signs one planet rules
 * (BPHS 68.1-5). Occupancy decides the pair: with a planet in both signs nothing is reduced;
 * with a planet in only one, the empty sign loses the occupied sign's score (to zero at
 * most); with a planet in neither, the larger score keeps the difference and the smaller
 * becomes zero. Cases checked against translations of BPHS 68.2-5 at vedicspace.com and
 * divyachadhava.com, not yet a printed edition.
 */
const reduceScores = Effect.fnUntraced(function* (
  scores: SignScores,
  occupied: ReadonlySet<number>,
) {
  const reduced = Array.map(Zodiac.SIGNS, (rashi) => scores[rashi]);

  for (const group of TRIKONA_GROUPS) {
    const minimum = Math.min(...Array.map(group, (index) => reduced[index] ?? 0));
    for (const index of group) reduced[index] = (reduced[index] ?? 0) - minimum;
  }

  for (const [first, second] of DUAL_LORD_PAIRS) {
    const firstValue = reduced[first] ?? 0;
    const secondValue = reduced[second] ?? 0;
    const firstOccupied = occupied.has(first);
    const secondOccupied = occupied.has(second);
    if (firstOccupied && secondOccupied) continue;
    if (firstOccupied) {
      reduced[second] = Math.max(0, secondValue - firstValue);
    } else if (secondOccupied) {
      reduced[first] = Math.max(0, firstValue - secondValue);
    } else if (firstValue >= secondValue) {
      reduced[first] = firstValue - secondValue;
      reduced[second] = 0;
    } else {
      reduced[first] = 0;
      reduced[second] = secondValue - firstValue;
    }
  }

  return yield* signScores(reduced);
});

const calculateReduced = Effect.fnUntraced(function* (
  bhinna: BhinnaAshtakavarga,
  positions: EntityPositions,
) {
  // Only the seven planets occupy signs here; the Lagna and the nodes do not count.
  const occupied = new Set(Array.map(ASHTAKAVARGA_PLANET_ORDER, (planet) => positions[planet]));
  const reducedEntries = yield* Effect.forEach(
    ASHTAKAVARGA_PLANET_ORDER,
    (planet) =>
      reduceScores(bhinna[planet], occupied).pipe(
        Effect.map((scores) => [planet, scores] as const),
      ),
    { concurrency: "unbounded" },
  );
  return Record.fromEntries(reducedEntries) as ReducedAshtakavarga;
});

function calculatePlanetPinda(scores: SignScores, positions: EntityPositions): Pinda {
  const rashi_pinda = Array.reduce(
    Zodiac.SIGNS,
    0,
    (sum, rashi, index) => sum + scores[rashi] * (RASHI_GUNAKAR[index] ?? 0),
  );
  const graha_pinda = Array.reduce(
    ASHTAKAVARGA_PLANET_ORDER,
    0,
    (sum, planet) => sum + scores[Zodiac.signAt(positions[planet])] * GRAHA_GUNAKAR[planet],
  );
  return { rashi_pinda, graha_pinda, shodhya_pinda: rashi_pinda + graha_pinda } satisfies Pinda;
}

function calculateShodhyaPinda(
  reduced: ReducedAshtakavarga,
  positions: EntityPositions,
): ShodhyaPinda {
  return Record.fromEntries(
    Array.map(
      ASHTAKAVARGA_PLANET_ORDER,
      (planet) => [planet, calculatePlanetPinda(reduced[planet], positions)] as const,
    ),
  ) as ShodhyaPinda;
}

const calculateTotals = Effect.fnUntraced(function* (bhinna: BhinnaAshtakavarga) {
  const entityTotals = yield* Effect.all(
    Array.map(ASHTAKAVARGA_ENTITY_ORDER, (entity) =>
      Effect.sync(() => total(bhinna[entity])).pipe(Effect.map((t) => [entity, t] as const)),
    ),
    { concurrency: "unbounded" },
  );
  const sarvaTotal = total(yield* calculateSarva(bhinna));
  return Record.fromEntries([...entityTotals, ["sarva", sarvaTotal]]) as AshtakavargaTotals;
});

export const calculate = Effect.fn("astro-ascendant/sav/calculate")(function* (
  placements: Placements,
) {
  const positions = yield* entityPositions(placements);
  const bhinna = yield* calculateBhinna(positions);
  yield* validateBhinna(bhinna);
  const sarva = yield* calculateSarva(bhinna);
  const reduced = yield* calculateReduced(bhinna, positions);
  const shodhya_pinda = calculateShodhyaPinda(reduced, positions);
  const totals = yield* calculateTotals(bhinna);

  return {
    provenance: ashtakavarga.provenance,
    bhinna,
    sarva,
    reduced,
    shodhya_pinda,
    totals,
  } satisfies AshtakavargaResult;
});
