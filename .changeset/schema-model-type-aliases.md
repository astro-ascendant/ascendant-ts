---
"astro-ascendant": minor
---

Export schema-derived model types such as `ChartCalculation` and `LocatedMoment` as type aliases. If your application adds fields through TypeScript module augmentation of one of these models, define a local type such as `ChartCalculation & { applicationId: string }` for the enriched value.
