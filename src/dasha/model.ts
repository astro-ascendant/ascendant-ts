import { Schema } from "effect";

import { Degree, PlanetDignity, Planets, Rashis } from "../chart/model.js";
import { Roles } from "../jaimini/chara-karakas/model.js";
import {
  CharaDashaProvenance,
  SthiraDashaProvenance,
  VimshottariDashaProvenance,
} from "../provenance.js";

export {
  CharaDashaProvenance,
  SthiraDashaProvenance,
  VimshottariDashaProvenance,
} from "../provenance.js";

export const AntarDasha = Schema.Struct({
  mahadasha: Planets,
  antardasha: Planets,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
});
export type AntarDasha = typeof AntarDasha.Type;

/** The third Vimshottari level (Antara in KP usage): one ninth-cycle share of an Antardasha. */
export const PratyantarDasha = Schema.Struct({
  mahadasha: Planets,
  antardasha: Planets,
  pratyantardasha: Planets,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
});
export type PratyantarDasha = typeof PratyantarDasha.Type;

/** The fourth Vimshottari level: one ninth-cycle share of a Pratyantardasha. */
export const SookshmaDasha = Schema.Struct({
  mahadasha: Planets,
  antardasha: Planets,
  pratyantardasha: Planets,
  sookshma: Planets,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
});
export type SookshmaDasha = typeof SookshmaDasha.Type;

export const MahaDasha = Schema.Struct({
  mahadasha: Planets,
  provenance: VimshottariDashaProvenance,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  antardashas: Schema.Array(AntarDasha),
});
export type MahaDasha = typeof MahaDasha.Type;

export const VimshottariDasha = Schema.Array(MahaDasha);
export type VimshottariDasha = typeof VimshottariDasha.Type;

export const CurrentDasha = Schema.Struct({
  mahadasha: MahaDasha,
  antardasha: AntarDasha,
  pratyantardasha: PratyantarDasha,
  sookshma: SookshmaDasha,
});
export type CurrentDasha = typeof CurrentDasha.Type;

export const RashiAntarDasha = Schema.Struct({
  mahadasha: Rashis,
  antardasha: Rashis,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
});
export type RashiAntarDasha = typeof RashiAntarDasha.Type;

export const RashiMahaDasha = Schema.Struct({
  mahadasha: Rashis,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  antardashas: Schema.Array(RashiAntarDasha),
});
export type RashiMahaDasha = typeof RashiMahaDasha.Type;

export const EligibleBrahmaPlanets = Schema.Literals([
  "Sun",
  "Moon",
  "Mars",
  "Mercury",
  "Jupiter",
  "Venus",
] as const);
export type EligibleBrahmaPlanet = typeof EligibleBrahmaPlanets.Type;

export const RashiBala = Schema.Struct({
  sign: Rashis,
  charaBala: Schema.Finite,
  sthiraBala: Schema.Finite,
  drishtiBala: Schema.Finite,
  planetCount: Schema.Int,
  aspectingPlanets: Schema.Array(Planets),
  total: Schema.Finite,
});
export type RashiBala = typeof RashiBala.Type;

export const BrahmaCandidateScore = Schema.Struct({
  planet: EligibleBrahmaPlanets,
  sign: Rashis,
  dignity: PlanetDignity,
  dignityBala: Schema.Finite,
  charaKarakaRoles: Schema.Array(Roles),
  charaKarakaBala: Schema.Finite,
  kendradiHouseFromAtmakaraka: Schema.Int,
  kendradiBala: Schema.Finite,
  exactDegreeWithinSign: Degree,
  naturalStrength: Schema.Int,
  total: Schema.Finite,
});
export type BrahmaCandidateScore = typeof BrahmaCandidateScore.Type;

export const BrahmaSelection = Schema.Struct({
  rashiBalas: Schema.Tuple([RashiBala, RashiBala]),
  referenceSign: Rashis,
  referenceTieBreak: Schema.Literal("lagna-on-equal-rashi-bala"),
  atmakaraka: Schema.Struct({
    planet: Planets,
    sign: Rashis,
    resolution: Schema.Literals([
      "highest-exact-degree",
      "natural-strength-on-exact-degree-tie",
    ] as const),
  }),
  candidates: Schema.NonEmptyArray(BrahmaCandidateScore),
});
export type BrahmaSelection = typeof BrahmaSelection.Type;

export const CharaDasha = Schema.Struct({
  system: Schema.Literal("Chara"),
  provenance: CharaDashaProvenance,
  mahadashas: Schema.Array(RashiMahaDasha),
});
export type CharaDasha = typeof CharaDasha.Type;

export const Brahma = Schema.Struct({
  planet: EligibleBrahmaPlanets,
  sign: Rashis,
  source: Schema.Literal("strength"),
  selection: BrahmaSelection,
});
export type Brahma = typeof Brahma.Type;

export const SthiraDasha = Schema.Struct({
  system: Schema.Literal("Sthira"),
  provenance: SthiraDashaProvenance,
  brahma: Brahma,
  mahadashas: Schema.Array(RashiMahaDasha),
});
export type SthiraDasha = typeof SthiraDasha.Type;

export const RashiDasha = Schema.Union([CharaDasha, SthiraDasha]).pipe(
  Schema.toTaggedUnion("system"),
);
export type RashiDasha = typeof RashiDasha.Type;

export const CurrentRashiDasha = Schema.Struct({
  system: Schema.Literals(["Chara", "Sthira"] as const),
  mahadasha: RashiMahaDasha,
  antardasha: RashiAntarDasha,
});
export type CurrentRashiDasha = typeof CurrentRashiDasha.Type;
