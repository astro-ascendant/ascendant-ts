---
"astro-ascendant": patch
---

Reject Chara Karaka and Karakamsha longitudes that are not finite numbers in [0, 360) with `CharaKarakasParseError`, and make `ExactDegree.of` refuse non-number input, so unchecked placements can no longer request unbounded powers of ten.
