---
"astro-ascendant": major
---

Change `DefaultAstroParams` (and so `Runtime.MainLayer`) to the `Lahiri` ayanamsa and `WholeSign` houses, from `KrishnamurtiVP291` and `Placidus`. Charts and transits built on the defaults now return different longitudes and house placements; pass `AstroParams.layer({ ayanamsa: "KrishnamurtiVP291", houseSystem: "Placidus" })` to keep the previous behaviour.
