import { describe, expect, it } from "@effect/vitest";
import { Option, String as Str, Array, DateTime, Effect, Equal } from "effect";

import * as Model from "../src/chart/index.js";
import * as Dasha from "../src/dasha/index.js";
import { fixtures } from "./support/fixtures.js";

function placementsWithMoonStar(name: Model.Stars, lord: Model.Planets, pada: 1 | 2 | 3 | 4) {
  const base = fixtures.placementsFromLongitudes();
  return Model.Placements.make({
    lagna: base.lagna,
    planets: Array.map(base.planets, (planet) =>
      planet.name === "Moon"
        ? Model.SourcePlanet.make({
            name: planet.name,
            longitude: planet.longitude,
            is_retrograde: planet.is_retrograde,
            star: Model.Star.make({ name, lord, pada }),
          })
        : planet,
    ),
  });
}

describe("Dasha", () => {
  it.effect("derives nine ordered Mahadashas with typed UTC intervals", () =>
    Effect.gen(function* () {
      const timeline = yield* Dasha.calculate(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Moon: 40 }),
      );

      expect(
        Equal.equals(
          Array.map(timeline, ({ mahadasha }) => mahadasha),
          ["Ketu", "Venus", "Sun", "Moon", "Mars", "Rahu", "Jupiter", "Saturn", "Mercury"],
        ),
      ).toBe(true);
      expect(
        Array.every(timeline, ({ start, end }) => start.epochMilliseconds < end.epochMilliseconds),
      ).toBe(true);
    }),
  );

  it.effect("starts Mahadasha and Antardasha sequences from the Moon's nakshatra lord", () =>
    Effect.gen(function* () {
      const venus = yield* Dasha.calculate(
        fixtures.moment(),
        placementsWithMoonStar("Bharani", "Venus", 4),
      );
      const rahu = yield* Dasha.calculate(
        fixtures.moment(),
        placementsWithMoonStar("Ardra", "Rahu", 1),
      );

      expect(Array.map(venus, ({ mahadasha }) => mahadasha)).toEqual([
        "Venus",
        "Sun",
        "Moon",
        "Mars",
        "Rahu",
        "Jupiter",
        "Saturn",
        "Mercury",
        "Ketu",
      ]);
      expect(Array.map(rahu, ({ mahadasha }) => mahadasha)).toEqual([
        "Rahu",
        "Jupiter",
        "Saturn",
        "Mercury",
        "Ketu",
        "Venus",
        "Sun",
        "Moon",
        "Mars",
      ]);
      expect(Array.map(venus[0]?.antardashas ?? [], ({ antardasha }) => antardasha)).toEqual([
        "Venus",
        "Sun",
        "Moon",
        "Mars",
        "Rahu",
        "Jupiter",
        "Saturn",
        "Mercury",
        "Ketu",
      ]);
      expect(Array.map(rahu[0]?.antardashas ?? [], ({ antardasha }) => antardasha)).toEqual([
        "Rahu",
        "Jupiter",
        "Saturn",
        "Mercury",
        "Ketu",
        "Venus",
        "Sun",
        "Moon",
        "Mars",
      ]);
    }),
  );

  it.effect("finds the active periods using half-open UTC intervals", () =>
    Effect.gen(function* () {
      const timeline = yield* Dasha.calculate(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Moon: 40 }),
      );
      const first = Array.getUnsafe(timeline, 0);
      const current = yield* Dasha.at(timeline, first.start);
      const atEnd = yield* Dasha.at(timeline, Array.getUnsafe(timeline, timeline.length - 1).end);

      expect(current?.mahadasha.mahadasha).toBe(first.mahadasha);
      expect(current?.antardasha.antardasha).toBe(first.antardashas[0]?.antardasha);
      expect(atEnd).toBeNull();

      // A shared boundary belongs to the following period, at both levels.
      const second = Array.getUnsafe(timeline, 1);
      const atMahadashaBoundary = yield* Dasha.at(timeline, second.start);
      expect(atMahadashaBoundary?.mahadasha.mahadasha).toBe(second.mahadasha);
      expect(atMahadashaBoundary?.antardasha.antardasha).toBe(second.antardashas[0]?.antardasha);
      const nextAntardasha = Array.getUnsafe(first.antardashas, 1);
      const atAntardashaBoundary = yield* Dasha.at(timeline, nextAntardasha.start);
      expect(atAntardashaBoundary?.mahadasha.mahadasha).toBe(first.mahadasha);
      expect(atAntardashaBoundary?.antardasha.antardasha).toBe(nextAntardasha.antardasha);
    }),
  );

  it.effect("calculates forward and reverse Chara sign sequences from Lagna", () =>
    Effect.gen(function* () {
      const forward = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes(),
      );
      const reverse = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({}, { lagnaLongitude: 90 }),
      );

      expect(Array.map(forward.mahadashas, ({ mahadasha }) => mahadasha)).toEqual([
        "Aries",
        "Taurus",
        "Gemini",
        "Cancer",
        "Leo",
        "Virgo",
        "Libra",
        "Scorpio",
        "Sagittarius",
        "Capricorn",
        "Aquarius",
        "Pisces",
      ]);
      expect(Array.map(reverse.mahadashas.slice(0, 4), ({ mahadasha }) => mahadasha)).toEqual([
        "Cancer",
        "Gemini",
        "Taurus",
        "Aries",
      ]);
      expect(
        Array.map(forward.mahadashas[0]?.antardashas ?? [], ({ antardasha }) => antardasha),
      ).toEqual([
        "Taurus",
        "Gemini",
        "Cancer",
        "Leo",
        "Virgo",
        "Libra",
        "Scorpio",
        "Sagittarius",
        "Capricorn",
        "Aquarius",
        "Pisces",
        "Aries",
      ]);
      expect(forward.mahadashas[0]?.end.epochMilliseconds).toBe(Date.UTC(2002, 0, 1, 12));
    }),
  );

  it.effect("applies the explicit Scorpio and corrected Aquarius co-lord rules", () =>
    Effect.gen(function* () {
      const bothScorpio = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Mars: 215, Ketu: 225 }),
      );
      const bothAquarius = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Saturn: 305, Rahu: 315 }),
      );
      const oneScorpio = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Mars: 215, Ketu: 250 }),
      );
      const scorpio = Option.getOrUndefined(
        Array.findFirst(bothScorpio.mahadashas, ({ mahadasha }) => mahadasha === "Scorpio"),
      );
      const aquarius = Option.getOrUndefined(
        Array.findFirst(bothAquarius.mahadashas, ({ mahadasha }) => mahadasha === "Aquarius"),
      );
      const oneScorpioPeriod = Option.getOrUndefined(
        Array.findFirst(oneScorpio.mahadashas, ({ mahadasha }) => mahadasha === "Scorpio"),
      );

      if (scorpio === undefined || aquarius === undefined || oneScorpioPeriod === undefined) {
        return yield* Effect.die("Expected Scorpio and Aquarius test periods");
      }
      expect(scorpio.end.epochMilliseconds - scorpio.start.epochMilliseconds).toBeGreaterThan(
        11 * 365 * 24 * 60 * 60 * 1000,
      );
      expect(aquarius.end.epochMilliseconds - aquarius.start.epochMilliseconds).toBeGreaterThan(
        11 * 365 * 24 * 60 * 60 * 1000,
      );
      expect(oneScorpioPeriod.end.epochMilliseconds).toBe(
        DateTime.add(oneScorpioPeriod.start, { years: 1 }).epochMilliseconds,
      );
    }),
  );

  it.effect("resolves Chara co-lords by association count, then exact degree", () =>
    Effect.gen(function* () {
      const associationWinner = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Saturn: 62, Rahu: 31, Moon: 100 }),
      );
      const degreeWinner = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Saturn: 62, Rahu: 35 }),
      );
      const marsAssociationWinner = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Mars: 62, Ketu: 250, Venus: 64 }),
      );
      const ketuDegreeWinner = yield* Dasha.calculateChara(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({ Mars: 62, Ketu: 255 }),
      );
      const associationAquarius = Option.getOrUndefined(
        Array.findFirst(associationWinner.mahadashas, ({ mahadasha }) => mahadasha === "Aquarius"),
      );
      const degreeAquarius = Option.getOrUndefined(
        Array.findFirst(degreeWinner.mahadashas, ({ mahadasha }) => mahadasha === "Aquarius"),
      );
      const associationScorpio = Option.getOrUndefined(
        Array.findFirst(
          marsAssociationWinner.mahadashas,
          ({ mahadasha }) => mahadasha === "Scorpio",
        ),
      );
      const degreeScorpio = Option.getOrUndefined(
        Array.findFirst(ketuDegreeWinner.mahadashas, ({ mahadasha }) => mahadasha === "Scorpio"),
      );
      if (
        associationAquarius === undefined ||
        degreeAquarius === undefined ||
        associationScorpio === undefined ||
        degreeScorpio === undefined
      ) {
        return yield* Effect.die("Expected Scorpio and Aquarius Chara periods");
      }
      expect(associationAquarius.end.epochMilliseconds).toBe(
        DateTime.add(associationAquarius.start, { years: 8 }).epochMilliseconds,
      );
      expect(degreeAquarius.end.epochMilliseconds).toBe(
        DateTime.add(degreeAquarius.start, { years: 9 }).epochMilliseconds,
      );
      expect(associationScorpio.end.epochMilliseconds).toBe(
        DateTime.add(associationScorpio.start, { years: 7 }).epochMilliseconds,
      );
      expect(degreeScorpio.end.epochMilliseconds).toBe(
        DateTime.add(degreeScorpio.start, { years: 1 }).epochMilliseconds,
      );
    }),
  );

  it.effect("rejects duplicate planet evidence before sign-strength scoring", () =>
    Effect.gen(function* () {
      const chara = yield* Effect.flip(
        Dasha.calculateChara(
          fixtures.moment(),
          fixtures.placementsFromLongitudes({}, { duplicate: "Moon" }),
        ),
      );
      const sthira = yield* Effect.flip(
        Dasha.calculateSthira(
          fixtures.moment(),
          fixtures.placementsFromLongitudes({}, { duplicate: "Moon" }),
        ),
      );

      expect(chara._tag).toBe("DashaEvidenceError");
      expect(sthira._tag).toBe("DashaEvidenceError");
      if (chara._tag === "DashaEvidenceError") expect(chara.placement).toBe("Moon");
      if (sthira._tag === "DashaEvidenceError") expect(sthira.placement).toBe("Moon");
    }),
  );

  it.effect("calculates Sthira from the deterministic Brahma strength scorecard", () =>
    Effect.gen(function* () {
      const timeline = yield* Dasha.calculateSthira(
        fixtures.moment(),
        fixtures.placementsFromLongitudes(),
      );
      const first = timeline.mahadashas[0];

      expect(timeline.brahma.planet).toBe("Mercury");
      expect(timeline.brahma.sign).toBe("Cancer");
      expect(timeline.brahma.selection.referenceSign).toBe("Aries");
      expect(timeline.brahma.selection.atmakaraka).toEqual({
        planet: "Sun",
        sign: "Aries",
        resolution: "natural-strength-on-exact-degree-tie",
      });
      expect(timeline.brahma.selection.rashiBalas).toEqual([
        {
          sign: "Aries",
          charaBala: 15,
          sthiraBala: 60,
          drishtiBala: 60,
          planetCount: 1,
          aspectingPlanets: ["Jupiter"],
          total: 135,
        },
        {
          sign: "Libra",
          charaBala: 15,
          sthiraBala: 60,
          drishtiBala: 60,
          planetCount: 1,
          aspectingPlanets: ["Jupiter"],
          total: 135,
        },
      ]);
      expect(
        Array.map(timeline.brahma.selection.candidates, ({ planet, total }) => ({ planet, total })),
      ).toEqual([
        { planet: "Mercury", total: 127.5 },
        { planet: "Jupiter", total: 112.5 },
        { planet: "Mars", total: 82.5 },
      ]);
      expect(Array.map(timeline.mahadashas.slice(0, 3), ({ mahadasha }) => mahadasha)).toEqual([
        "Cancer",
        "Leo",
        "Virgo",
      ]);
      expect(first?.end.epochMilliseconds).toBe(Date.UTC(2007, 0, 1, 12));
      expect(Array.map(first?.antardashas ?? [], ({ antardasha }) => antardasha)).toEqual([
        "Cancer",
        "Leo",
        "Virgo",
        "Libra",
        "Scorpio",
        "Sagittarius",
        "Capricorn",
        "Aquarius",
        "Pisces",
        "Aries",
        "Taurus",
        "Gemini",
      ]);
      expect(first?.antardashas[0]?.end.epochMilliseconds).toBe(Date.UTC(2000, 7, 1, 12));
    }),
  );

  it.effect("uses exact degree and natural strength as deterministic Brahma tie-breakers", () =>
    Effect.gen(function* () {
      const degreeWinner = yield* Dasha.calculateSthira(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({
          Sun: 10,
          Moon: 40,
          Mars: 160,
          Mercury: 41,
          Jupiter: 190,
          Venus: 70,
          Saturn: 220,
        }),
      );
      const naturalWinner = yield* Dasha.calculateSthira(
        fixtures.moment(),
        fixtures.placementsFromLongitudes({
          Sun: 10,
          Moon: 40,
          Mars: 160,
          Mercury: 40,
          Jupiter: 130,
          Venus: 70,
          Saturn: 220,
        }),
      );

      expect(degreeWinner.brahma.planet).toBe("Mercury");
      expect(naturalWinner.brahma.planet).toBe("Jupiter");
    }),
  );

  it.effect("keeps sign periods contiguous and queries them as half-open intervals", () =>
    Effect.gen(function* () {
      const timeline = yield* Dasha.calculateSthira(
        fixtures.moment(),
        fixtures.placementsFromLongitudes(),
      );
      const first = Array.getUnsafe(timeline.mahadashas, 0);
      const last = Array.getUnsafe(timeline.mahadashas, timeline.mahadashas.length - 1);
      const current = yield* Dasha.atRashi(timeline, first.start);
      const atEnd = yield* Dasha.atRashi(timeline, last.end);

      expect(
        Array.every(
          timeline.mahadashas,
          (period, index) =>
            index === 0 ||
            timeline.mahadashas[index - 1]?.end.epochMilliseconds ===
              period.start.epochMilliseconds,
        ),
      ).toBe(true);
      expect(
        Array.every(
          timeline.mahadashas,
          (period) =>
            period.antardashas.length === 12 &&
            period.antardashas[11]?.end.epochMilliseconds === period.end.epochMilliseconds,
        ),
      ).toBe(true);
      expect(current?.system).toBe("Sthira");
      expect(current?.mahadasha.mahadasha).toBe("Cancer");
      expect(current?.antardasha.antardasha).toBe("Cancer");
      expect(atEnd).toBeNull();
    }),
  );

  it.effect(
    "places every Antardasha boundary on a whole day when the Moon starts a nakshatra",
    () =>
      Effect.gen(function* () {
        // Antardasha lengths are multiples of 1/120 year, which is exactly 3 days in a 30-day month.
        const timeline = yield* Dasha.calculate(
          fixtures.moment("2000-01-01T00:00:00.000Z"),
          fixtures.placementsFromLongitudes({ Moon: 0 }),
        );
        const boundaries = Array.flatMap(timeline, ({ antardashas }) =>
          Array.flatMap(antardashas, ({ start, end }) => [start, end]),
        );

        expect(boundaries).toHaveLength(9 * 9 * 2);
        expect(
          Array.filter(
            boundaries,
            (boundary) => !boundary.pipe(DateTime.formatIso, Str.endsWith("T00:00:00.000Z")),
          ),
        ).toEqual([]);
        // Antardashas tile their Mahadasha without gaps and end exactly on its end.
        for (const { start, end, antardashas } of timeline) {
          expect(DateTime.formatIso(antardashas[0]!.start)).toBe(DateTime.formatIso(start));
          for (const [index, antardasha] of antardashas.slice(1).entries()) {
            expect(DateTime.formatIso(antardasha.start)).toBe(
              DateTime.formatIso(antardashas[index]!.end),
            );
          }
          expect(DateTime.formatIso(antardashas[antardashas.length - 1]!.end)).toBe(
            DateTime.formatIso(end),
          );
        }
      }),
  );

  it.effect("keeps a Feb 29 birth's leap day in later Chara Mahadasha ends", () =>
    Effect.gen(function* () {
      const chara = yield* Dasha.calculateChara(
        fixtures.moment("2000-02-29T12:00:00.000Z"),
        fixtures.placementsFromLongitudes(),
      );
      const ends = Array.map(chara.mahadashas, ({ end }) => DateTime.formatIso(end));
      const leapEnds = Array.filter(ends, (end) => {
        const year = Number(Str.slice(0, 4)(end));
        return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      });

      expect(leapEnds.length).toBeGreaterThan(0);
      expect(Array.map(leapEnds, (end) => Str.slice(5, 10)(end))).toEqual(
        Array.map(leapEnds, () => "02-29"),
      );
      expect(Array.every(ends, (end) => Str.startsWith("02-2")(Str.slice(5, 10)(end)))).toBe(true);
    }),
  );

  it.effect("counts the Moon's elapsed arc exactly, not to a hundredth of an arcminute", () =>
    Effect.gen(function* () {
      // 60.004 arcminutes into Ashwini (Ketu, 7 years over 800'): 7 * 60.004 / 800 = 0.525035
      // years, which is 6 months 9 days 18 minutes in the Dasha calendar. Rounding the arc to
      // 60.00' would give 6 months 9 days exactly and start the Ketu period 18 minutes late.
      const timeline = yield* Dasha.calculate(
        fixtures.moment("2000-01-01T12:00:00.000Z"),
        fixtures.placementsFromLongitudes({ Moon: 1 + 0.004 / 60 }),
      );

      expect(DateTime.formatIso(timeline[0]!.start)).toBe("1999-06-22T11:42:00.000Z");
    }),
  );
});
