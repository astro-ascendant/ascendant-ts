import { describe, expect, it } from "@effect/vitest";
import { Config, ConfigProvider, Effect, Equal, Layer, Schema } from "effect";

import * as AstroParams from "../src/astro-params/index.js";

describe("AstroParams", () => {
  it("rejects unknown methodology values", () => {
    expect(() => AstroParams.Ayanamsa.make("Unknown" as never)).toThrow();
    expect(() => AstroParams.HouseSystem.make("Unknown" as never)).toThrow();
  });

  it.layer(AstroParams.DefaultAstroParams)((it) => {
    it.effect("provides default options through the service boundary", () =>
      Effect.gen(function* () {
        const defaults = yield* AstroParams.AstroParams;

        expect(Equal.equals(defaults, { ayanamsa: "Lahiri", houseSystem: "WholeSign" })).toBe(true);
      }),
    );
  });

  it.layer(AstroParams.layer({ ayanamsa: "Raman", houseSystem: "Placidus" }))((it) => {
    it.effect("provides caller-selected options", () =>
      Effect.gen(function* () {
        const configured = yield* AstroParams.AstroParams;

        expect(Equal.equals(configured, { ayanamsa: "Raman", houseSystem: "Placidus" })).toBe(true);
      }),
    );
  });

  it.layer(
    AstroParams.layerConfig({
      ayanamsa: Config.schema(AstroParams.Ayanamsa, "ayanamsa"),
      houseSystem: Config.schema(AstroParams.HouseSystem, "houseSystem"),
    }).pipe(
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ ayanamsa: "Krishnamurti", houseSystem: "Koch" }),
        ),
      ),
    ),
  )((it) => {
    it.effect("provides options decoded from Config", () =>
      Effect.gen(function* () {
        const configured = yield* AstroParams.AstroParams;

        expect(Equal.equals(configured, { ayanamsa: "Krishnamurti", houseSystem: "Koch" })).toBe(
          true,
        );
      }),
    );
  });

  it.effect("fails to build the layer for options outside the schema", () =>
    Effect.gen(function* () {
      const invalid: ReadonlyArray<unknown> = [
        { ayanamsa: "Unknown", houseSystem: "Placidus" },
        { ayanamsa: "Lahiri|padding", houseSystem: "Placidus" },
        { ayanamsa: "toString", houseSystem: "Placidus" },
        { ayanamsa: ["Lahiri"], houseSystem: "Placidus" },
        { ayanamsa: "Lahiri", houseSystem: "constructor" },
        { ayanamsa: "Lahiri", houseSystem: 1 },
      ];

      for (const options of invalid) {
        const error = yield* Effect.flip(
          Effect.scoped(Layer.build(AstroParams.layer(options as AstroParams.Options))),
        );
        expect(Schema.isSchemaError(error)).toBe(true);
      }
    }),
  );

  it.effect("fails to build the Config layer for values outside the schema", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        Effect.scoped(
          Layer.build(
            AstroParams.layerConfig({
              ayanamsa: Config.String("ayanamsa") as never,
              houseSystem: Config.String("houseSystem") as never,
            }).pipe(
              Layer.provide(
                ConfigProvider.layer(
                  ConfigProvider.fromUnknown({ ayanamsa: "Lahiri|x", houseSystem: "Placidus" }),
                ),
              ),
            ),
          ),
        ),
      );
      expect(Schema.isSchemaError(error)).toBe(true);
    }),
  );
});
