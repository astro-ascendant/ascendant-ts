import { Array, DateTime, Effect, Option } from "effect";

import type { CurrentDasha, VimshottariDasha } from "../model.js";
import { contains } from "../query.js";
import { activeAt } from "../timeline.js";
import { pratyantardashas, sookshmas } from "./calculate.js";

/**
 * Finds the Mahadasha, Antardasha, Pratyantardasha and Sookshma active at an
 * instant (now by default); null when outside the timeline. Only the active
 * branch is subdivided below the Antardasha.
 */
export const at = Effect.fn("astro-ascendant/dasha/vimshottari/at")(function* (
  timeline: VimshottariDasha,
  when?: DateTime.Utc,
) {
  const instant = when ?? (yield* DateTime.now);
  const active = activeAt(timeline, instant);
  if (active === null) return null;
  // Both subdivisions tile the containing parent, so its active instant
  // belongs to a child even when rounding gives some children zero duration.
  const pratyantardasha = Option.getOrThrow(
    Array.findFirst(pratyantardashas(active.antardasha), (period) => contains(period, instant)),
  );
  const sookshma = Option.getOrThrow(
    Array.findFirst(sookshmas(pratyantardasha), (period) => contains(period, instant)),
  );
  return { ...active, pratyantardasha, sookshma } satisfies CurrentDasha;
});
