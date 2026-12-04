import { describe, expect, it } from "@effect/vitest";
import { Record as Rec, Array as Arr, Effect, Equal, Layer, Schema } from "effect";

import * as AstroParams from "../src/astro-params/index.js";
import * as Chart from "../src/chart/index.js";
import * as Dasha from "../src/dasha/index.js";
import * as Argala from "../src/jaimini/argala/index.js";
import * as ArudhaPada from "../src/jaimini/arudha-pada/index.js";
import * as CharaKarakas from "../src/jaimini/chara-karakas/index.js";
import * as Karakamsha from "../src/jaimini/karakamsha/index.js";
import * as RashiDrishti from "../src/jaimini/rashi-drishti/index.js";
import * as Upapada from "../src/jaimini/upapada/index.js";
import * as Provenance from "../src/provenance.js";
import * as SAV from "../src/sav/index.js";
import { EphemerisTestLayer } from "./support/ephemeris.js";
import { fixtures } from "./support/fixtures.js";

describe("Astrology method provenance", () => {
  it("requires every registered methodology to carry a valid, versioned specification", () => {
    for (const specification of Rec.values(Provenance.methods)) {
      expect(Schema.is(Provenance.MethodSpecification)(specification)).toBe(true);
      expect(
        Arr.every<Provenance.MethodStep>(
          specification.steps,
          ({ id, description }) => id.length > 0 && description.length > 0,
        ),
      ).toBe(true);
      expect(Arr.every(specification.verification, (check) => check.length > 0)).toBe(true);
    }
  });

  it("gives each method a distinct provenance identity", () => {
    const identities = Arr.map(Rec.values(Provenance.methods), ({ provenance }) =>
      JSON.stringify(provenance),
    );

    expect(new Set(identities).size).toBe(identities.length);
  });

  it.layer(Layer.merge(AstroParams.DefaultAstroParams, EphemerisTestLayer))((it) => {
    it.effect("binds every provenance-bearing calculation to its registry specification", () =>
      Effect.gen(function* () {
        const placements = fixtures.placementsFromLongitudes();
        const generated = yield* Chart.generate(fixtures.locatedMoment(), [9]);
        const { charts } = generated;
        const [d1, d9] = charts;
        const chara = yield* Dasha.calculateChara(fixtures.moment(), placements);
        const sthira = yield* Dasha.calculateSthira(fixtures.moment(), placements);
        const vimshottari = yield* Dasha.calculate(fixtures.moment(), placements);
        const ashtakavarga = yield* SAV.calculate(placements);
        const argala = yield* Argala.calculate(placements, { kind: "Sign", sign: "Aries" });
        const arudha = yield* ArudhaPada.calculate(placements, 1);
        const karakas = yield* CharaKarakas.calculate(placements);
        const karakamsha = yield* Karakamsha.calculate(placements);
        const drishti = yield* RashiDrishti.calculate("Aries");
        const upapada = yield* Upapada.calculate(placements);

        expect(
          Equal.equals(
            [
              d1.provenance,
              d9?.provenance,
              argala.provenance,
              arudha.provenance,
              karakas.provenance,
              karakamsha.provenance,
              drishti.provenance,
              upapada.provenance,
              chara.provenance,
              sthira.provenance,
              generated.placements.provenance,
              vimshottari[0]?.provenance,
              ashtakavarga.provenance,
            ],
            [
              Provenance.methods.d1ChartProjection.provenance,
              Provenance.methods.divisionalChartProjection.provenance,
              Provenance.methods.jaiminiArgala.provenance,
              Provenance.methods.jaiminiArudhaPada.provenance,
              Provenance.methods.jaiminiCharaKarakas.provenance,
              Provenance.methods.jaiminiKarakamsha.provenance,
              Provenance.methods.jaiminiRashiDrishti.provenance,
              Provenance.methods.jaiminiUpapada.provenance,
              Provenance.methods.charaDasha.provenance,
              Provenance.methods.sthiraDasha.provenance,
              Provenance.methods.placements.provenance,
              Provenance.methods.vimshottariDasha.provenance,
              Provenance.methods.ashtakavarga.provenance,
            ],
          ),
        ).toBe(true);
      }),
    );
  });
});
