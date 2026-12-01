import { Config, Context, Effect, Layer, Schema } from "effect";

import { Ayanamsa, HouseSystem, Options } from "./model.js";

class Service extends Context.Service<
  Service,
  {
    readonly ayanamsa: Ayanamsa;
    readonly houseSystem: HouseSystem;
  }
>()("astro-ascendant/astro-params/service") {}

/** Decodes host-supplied options so only known Ayanamsa and House System literals reach the service. */
const decodeOptions = Effect.fnUntraced(function* (options: unknown) {
  const decoded = yield* Schema.decodeUnknownEffect(Options)(options);
  return Service.of(decoded);
});

export function layer(options: Options) {
  return Layer.effect(Service, decodeOptions(options));
}

export function layerConfig(config: Config.Wrap<Options>) {
  return Layer.effect(
    Service,
    Effect.flatMap(Config.unwrap(config), (o) => decodeOptions(o)),
  );
}

const defaultLayer = Layer.succeed(
  Service,
  Service.of({
    ayanamsa: "KrishnamurtiVP291",
    houseSystem: "Placidus",
  }),
);

export { Service as AstroParams, defaultLayer as DefaultAstroParams };
