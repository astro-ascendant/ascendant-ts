import {
  Argala,
  ArudhaPada,
  AstroParams,
  Chart,
  CharaKarakas,
  Dasha,
  Ephemeris,
  Karakamsha,
  Provenance,
  RashiDrishti,
  SAV,
  Upapada,
} from "astro-ascendant";
import * as FocusedArgala from "astro-ascendant/argala";
import * as FocusedArudhaPada from "astro-ascendant/arudha-pada";
import * as FocusedCharaKarakas from "astro-ascendant/chara-karakas";
import * as DivisionalMapping from "astro-ascendant/chart/divisional-mapping";
import * as FocusedDasha from "astro-ascendant/dasha";
import * as FocusedChara from "astro-ascendant/dasha/chara";
import * as FocusedSthira from "astro-ascendant/dasha/sthira";
import * as FocusedVimshottari from "astro-ascendant/dasha/vimshottari";
import * as FocusedKarakamsha from "astro-ascendant/karakamsha";
import * as FocusedProvenance from "astro-ascendant/provenance";
import * as FocusedRashiDrishti from "astro-ascendant/rashi-drishti";
import * as FocusedSAV from "astro-ascendant/sav";
import * as Swisseph from "astro-ascendant/swisseph";
import * as FocusedUpapada from "astro-ascendant/upapada";
import { DateTime, Effect } from "effect";

const moment = Chart.Moment.make({
  date: DateTime.makeUnsafe("2000-01-01T12:00:00.000Z"),
});
const input = Chart.LocatedMoment.make({
  moment,
  latitude: 12.9716,
  longitude: 77.5946,
});

const packageWorkflow = Effect.gen(function* () {
  const calculation = yield* Chart.generate(input, [9]);
  const timeline = yield* Dasha.calculate(moment, calculation.placements);
  const current = yield* Dasha.at(timeline, moment.date);
  const chara = yield* Dasha.calculateChara(moment, calculation.placements);
  const sthira = yield* Dasha.calculateSthira(moment, calculation.placements);
  const currentRashi = yield* Dasha.atRashi(chara, moment.date);
  const sav = yield* SAV.calculate(calculation.placements);
  const charaKarakas = yield* CharaKarakas.calculate(calculation.placements);

  return { calculation, timeline, current, chara, sthira, currentRashi, sav, charaKarakas };
});

export const packageExports = [
  Chart.generate,
  Chart.D1Chart,
  Chart.DivisionalChart,
  Chart.ChartCalculation,
  Chart.LocatedMoment,
  Chart.Moment,
  AstroParams.layer,
  AstroParams.DefaultAstroParams,
  Ephemeris.Ephemeris,
  Dasha.calculate,
  Dasha.at,
  Dasha.pratyantardashas,
  Dasha.sookshmas,
  Dasha.calculateChara,
  Dasha.calculateSthira,
  Dasha.atRashi,
  FocusedDasha.calculate,
  FocusedDasha.at,
  FocusedDasha.pratyantardashas,
  FocusedDasha.sookshmas,
  FocusedDasha.calculateChara,
  FocusedDasha.calculateSthira,
  FocusedDasha.atRashi,
  FocusedChara.calculate,
  FocusedChara.at,
  FocusedSthira.calculate,
  FocusedSthira.at,
  FocusedVimshottari.calculate,
  FocusedVimshottari.at,
  FocusedVimshottari.pratyantardashas,
  FocusedVimshottari.sookshmas,
  FocusedDasha.CharaDasha,
  FocusedDasha.SthiraDasha,
  SAV.calculate,
  FocusedSAV.calculate,
  Argala.calculate,
  ArudhaPada.calculate,
  CharaKarakas.calculate,
  Karakamsha.calculate,
  Provenance.methods,
  RashiDrishti.calculate,
  Upapada.calculate,
  FocusedArgala.calculate,
  FocusedArudhaPada.calculate,
  FocusedCharaKarakas.calculate,
  FocusedKarakamsha.calculate,
  FocusedProvenance.methods,
  FocusedRashiDrishti.calculate,
  FocusedUpapada.calculate,
  Chart.getDivisionalTarget,
  DivisionalMapping.getDivisionalTarget,
  Swisseph.SwissephLayer,
  packageWorkflow,
];
