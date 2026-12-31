/**
 * Exact Degree comparison (ADR-0005): a longitude's position within its Sign,
 * read from the stored decimal digits rather than binary arithmetic, so two
 * planets at the same printed position compare as tied instead of splitting
 * on a remainder artifact.
 */
import { String as Str, Function } from "effect";

import { Degree, type Longitude } from "../chart/model.js";

/** A Degree as an exact decimal: `coefficient × 10^-scale`, with `value` its Degree. */
export interface ExactDegree {
  readonly coefficient: bigint;
  readonly scale: number;
  readonly value: Degree;
}

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

/**
 * An upper bound on the `scale` `of` produces: a finite number prints with at
 * most 16 fraction digits and a decimal exponent of at least -324 (`5e-324`).
 */
const MAX_SCALE = 16 + 324;

/** Refuses a caller-built Exact Degree whose `scale` could request an unbounded power of ten. */
function assertBounded(degree: ExactDegree): void {
  if (
    typeof degree.coefficient !== "bigint" ||
    !Number.isSafeInteger(degree.scale) ||
    degree.scale < 0 ||
    degree.scale > MAX_SCALE
  ) {
    throw new RangeError(
      `An Exact Degree needs a bigint coefficient and an integer scale in [0, ${MAX_SCALE}]`,
    );
  }
}

/** The exact Degree within its Sign of a stored longitude. */
export function of(longitude: Longitude): ExactDegree {
  // Only a finite number prints with a bounded exponent; any other value could
  // request an unbounded power of ten from its text.
  if (typeof longitude !== "number" || !Number.isFinite(longitude)) {
    throw new RangeError("An Exact Degree needs a finite number longitude");
  }
  // A finite number always prints as digits with an optional fraction and exponent.
  const [mantissa, exponentText] = Str.split(Str.toLowerCase(longitude.toString()), "e");
  const [whole, fraction = ""] = Str.split(mantissa, ".");

  const exponent = exponentText === undefined ? 0 : Number.parseInt(exponentText, 10);
  let coefficient = BigInt(`${whole}${fraction}`);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    coefficient *= powerOfTen(-scale);
    scale = 0;
  }

  coefficient %= 30n * powerOfTen(scale);
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale -= 1;
  }

  return {
    coefficient,
    scale,
    value: Degree.make(Number(`${coefficient.toString()}e-${scale}`)),
  };
}

/** Orders two exact Degrees: negative when `left` is lower, zero only on an exact tie. */
export const compare = Function.dual<
  (right: ExactDegree) => (left: ExactDegree) => number,
  (left: ExactDegree, right: ExactDegree) => number
>(2, (left, right) => {
  assertBounded(left);
  assertBounded(right);
  const commonScale = Math.max(left.scale, right.scale);
  const leftCoefficient = left.coefficient * powerOfTen(commonScale - left.scale);
  const rightCoefficient = right.coefficient * powerOfTen(commonScale - right.scale);
  return leftCoefficient < rightCoefficient ? -1 : leftCoefficient > rightCoefficient ? 1 : 0;
});
