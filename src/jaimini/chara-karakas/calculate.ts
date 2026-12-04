import { Array, Effect, Order } from "effect";

import { Placements } from "../../chart/model.js";
import { jaiminiCharaKarakas } from "../../provenance.js";
import { ExactDegree, Placement } from "../../utils/index.js";
import { CLASSICAL_PLANET_ORDER } from "./helper.js";
import type { CharaKarakasParseError, Holder, RankedHolder, Result } from "./model.js";
import { CharaKarakasEvidenceError } from "./model.js";

type RankedPlanet = Pick<RankedHolder, "planet" | "exactDegree">;

const byExactDegreeDescending = Order.make<RankedPlanet>((left, right) =>
  Order.Number(ExactDegree.compare(right.exactDegree, left.exactDegree), 0),
);

export const calculate = Effect.fn("astro-ascendant/jaimini/chara-karakas/calculate")(function* (
  placements: Placements,
): Effect.fn.Return<Result, CharaKarakasEvidenceError | CharaKarakasParseError> {
  const required = yield* Placement.requireEach(
    placements,
    CLASSICAL_PLANET_ORDER,
    (placement, actual) => CharaKarakasEvidenceError.make({ placement, expected: 1, actual }),
  );
  // The stable sort retains classical planet order within each tie.
  const holders = Array.sort(
    Array.map(CLASSICAL_PLANET_ORDER, (planet) => ({
      planet,
      exactDegree: ExactDegree.of(required[planet].longitude),
    })),
    byExactDegreeDescending,
  );
  const groups = Array.groupWith(
    holders,
    (left, right) => ExactDegree.compare(left.exactDegree, right.exactDegree) === 0,
  );
  const byRank = Array.flatMap(groups, (group) => {
    const degree = group[0].exactDegree.value;
    const tiedHolders = Array.map(group, ({ planet }): Holder => ({ planet, degree }));
    return Array.map(group, () => tiedHolders);
  });

  return {
    provenance: jaiminiCharaKarakas.provenance,
    // Each of the seven classical planets contributes one rank for the seven roles.
    assignments: {
      Atmakaraka: Array.getUnsafe(byRank, 0),
      Amatyakaraka: Array.getUnsafe(byRank, 1),
      Bhratrikaraka: Array.getUnsafe(byRank, 2),
      Matrikaraka: Array.getUnsafe(byRank, 3),
      Putrakaraka: Array.getUnsafe(byRank, 4),
      Gnatikaraka: Array.getUnsafe(byRank, 5),
      Darakaraka: Array.getUnsafe(byRank, 6),
    },
  };
});
