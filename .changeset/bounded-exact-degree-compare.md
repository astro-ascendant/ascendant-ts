---
"astro-ascendant": patch
---

Make `CharaKarakas.compareExactDegrees` throw a `RangeError` when either Exact Degree has a non-bigint `coefficient` or a `scale` that is not an integer in the range `exactDegreeOf` produces, so caller-built objects can no longer request an unbounded power of ten.
