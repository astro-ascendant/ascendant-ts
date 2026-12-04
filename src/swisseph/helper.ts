import { Record as Rec, Effect } from "effect";

import type { Ayanamsa, HouseSystem } from "../astro-params/model.js";
import type { Houses, Planets } from "../chart/model.js";
import { EphemerisError } from "../ephemeris/error.js";
import { SIDEREAL_MODE, CELESTIAL_BODY, HOUSE_SYSTEM } from "./model.js";

/** Reads one house's cusp from the native thirteen-slot array, where slot 0 is unused. */
export const nativeCuspOf = Effect.fnUntraced(function* (
  houses: { readonly cusps: ReadonlyArray<number> },
  house: Houses,
) {
  const cusp = houses.cusps[house];
  if (cusp === undefined) {
    return yield* EphemerisError.make({
      operation: "calculateHouses",
      cause: new Error(`Native house data has no cusp for house ${house}`),
    });
  }
  return cusp;
});

/** Reads a native id only for an own, string key of a mapping table, so inherited or non-string keys never match. */
function ownEntry<V>(table: Readonly<Record<string, V>>, key: unknown): V | undefined {
  return typeof key === "string" && Rec.has(table, key) ? table[key] : undefined;
}

export const siderealModeOf = Effect.fnUntraced(function* (ayanamsa: Ayanamsa) {
  const mode = ownEntry(SIDEREAL_MODE, ayanamsa);
  if (mode === undefined) {
    return yield* EphemerisError.make({
      operation: "siderealModeOf",
      cause: new Error("Unknown ayanamsa"),
    });
  }
  return mode;
});

export const celestialBodyOf = Effect.fnUntraced(function* (planet: Planets) {
  const cb = ownEntry(CELESTIAL_BODY, planet);
  if (cb === undefined) {
    return yield* EphemerisError.make({
      operation: "celestialBodyOf",
      cause: new Error("Unknown planet"),
    });
  }
  return cb;
});

export const houseSystemOf = Effect.fnUntraced(function* (system: HouseSystem) {
  const hs = ownEntry(HOUSE_SYSTEM, system);
  if (hs === undefined) {
    return yield* EphemerisError.make({
      operation: "houseSystemOf",
      cause: new Error("Unknown house system"),
    });
  }
  return hs;
});
