---
"astro-ascendant": major
---

Validate methodology and transit inputs that hosts may forward from end users.

- `AstroParams.layer` and `AstroParams.layerConfig` now decode their options against the `Options` schema when the layer is built. An unknown ayanamsa or house system, a valid name with extra text, an `Object.prototype` member name, or a non-string fails with `SchemaError`. Both layers now carry `SchemaError` in their error channel (`layer` was previously infallible); `DefaultAstroParams` and `Runtime.MainLayer` are unchanged.
- The position cache from `withPositionCache` validates the Julian Day, planet and ayanamsa before building a key. Invalid input fails with `EphemerisError` and never creates a cache entry or reaches the backend, and keys that do not round-trip exactly are rejected.
- The Swiss Ephemeris adapter maps only known string names to native ids. Anything else fails with `EphemerisError` before any native call.
- `TransitRequest.includeCharts` accepts at most one entry per supported Division (16). Longer lists fail with `TransitValidationError`, and duplicates are removed once before charts are generated for each event.
