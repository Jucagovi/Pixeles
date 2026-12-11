import type { ColorSpace } from './types';

export interface LabVec {
  L: number;
  a: number;
  b: number;
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/**
 * Converts sRGB (0..255) to Oklab perceptual color space.
 * Scaled so Euclidean distance is comparable across channels.
 */
export function rgbToOklab(r: number, g: number, b: number): LabVec {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  };
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

/**
 * Converts sRGB (0..255) to CIELAB (D65).
 */
export function rgbToLab(r: number, g: number, b: number): LabVec {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883;

  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz)
  };
}

export function rgbToVec(r: number, g: number, b: number, space: ColorSpace): LabVec {
  if (space === 'oklab') return rgbToOklab(r, g, b);
  if (space === 'lab') return rgbToLab(r, g, b);
  return { L: r, a: g, b };
}

export function vecDistanceSq(v1: LabVec, v2: LabVec): number {
  const dL = v1.L - v2.L;
  const da = v1.a - v2.a;
  const db = v1.b - v2.b;
  return dL * dL + da * da + db * db;
}
