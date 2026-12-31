---
"astro-ascendant": patch
---

`Chart.generate` decodes its requested divisions and `sex` before any ephemeris call. A divisions list longer than the supported Divisions (16), or holding a value outside them, fails with `ChartCalculationError` (stage `"validation"`); an invalid `sex` fails with `LocatedMomentValidationError`. `getDivisionalTarget` fails with `DivisionalMappingError` for an unsupported division instead of throwing.
