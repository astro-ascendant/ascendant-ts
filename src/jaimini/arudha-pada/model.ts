import { Schema } from "effect";

import { Houses, RashiLords, Rashis } from "../../chart/model.js";
import { JaiminiArudhaPadaProvenance } from "../../provenance.js";

export { JaiminiArudhaPadaProvenance as Provenance } from "../../provenance.js";

export const Result = Schema.Struct({
  provenance: JaiminiArudhaPadaProvenance,
  house: Houses,
  sourceSign: Rashis,
  lord: RashiLords,
  lordSign: Rashis,
  sign: Rashis,
});
export type Result = typeof Result.Type;

export class ArudhaPadaEvidenceError extends Schema.TaggedError<
  ArudhaPadaEvidenceError,
  { readonly brand: unique symbol }
>()("ArudhaPadaEvidenceError", {
  placement: RashiLords,
  expected: Schema.Literal(1),
  actual: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
}) {}

/** @deprecated Use `ArudhaPadaEvidenceError`; the unprefixed name collides across Jaimini modules. */
export const EvidenceError = ArudhaPadaEvidenceError;
export type EvidenceError = ArudhaPadaEvidenceError;
