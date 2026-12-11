import { rgbToVec, vecDistanceSq, type LabVec } from './colorSpace';
import type { ColorSpace, PixelBuffer, QuantizeAlgorithm, RGB } from './types';

interface ColorSample {
  r: number;
  g: number;
  b: number;
  vec: LabVec;
  weight: number;
}

function collectSamples(buffer: PixelBuffer, space: ColorSpace): ColorSample[] {
  const { data } = buffer;
  // Quantize RGB slightly into 6-bit-per-channel buckets if huge, or exact for typical pixel art
  const map = new Map<number, { r: number; g: number; b: number; count: number }>();

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = (r << 16) | (g << 8) | b;
    const existing = map.get(key);
    if (existing) {
      existing.count++;
    } else {
      map.set(key, { r, g, b, count: 1 });
    }
  }

  const samples: ColorSample[] = [];
  for (const item of map.values()) {
    samples.push({
      r: item.r,
      g: item.g,
      b: item.b,
      vec: rgbToVec(item.r, item.g, item.b, space),
      weight: item.count
    });
  }
  return samples;
}

function averageBucketColor(bucket: ColorSample[]): RGB {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let wSum = 0;

  for (const s of bucket) {
    rSum += s.r * s.weight;
    gSum += s.g * s.weight;
    bSum += s.b * s.weight;
    wSum += s.weight;
  }

  if (wSum === 0) return { r: 0, g: 0, b: 0 };
  return {
    r: Math.round(rSum / wSum),
    g: Math.round(gSum / wSum),
    b: Math.round(bSum / wSum)
  };
}

function medianCut(samples: ColorSample[], maxColors: number): RGB[] {
  if (samples.length === 0) return [{ r: 0, g: 0, b: 0 }];
  if (samples.length <= maxColors) {
    return samples.map((s) => ({ r: s.r, g: s.g, b: s.b }));
  }

  const buckets: ColorSample[][] = [samples];

  while (buckets.length < maxColors) {
    // Pick bucket with largest perceptual range * log(weight)
    let bestIdx = -1;
    let bestScore = -1;
    let bestAxis: 'L' | 'a' | 'b' = 'L';

    for (let i = 0; i < buckets.length; i++) {
      const bucket = buckets[i];
      if (bucket.length <= 1) continue;

      let minL = Infinity, maxL = -Infinity;
      let minA = Infinity, maxA = -Infinity;
      let minB = Infinity, maxB = -Infinity;

      for (const s of bucket) {
        if (s.vec.L < minL) minL = s.vec.L;
        if (s.vec.L > maxL) maxL = s.vec.L;
        if (s.vec.a < minA) minA = s.vec.a;
        if (s.vec.a > maxA) maxA = s.vec.a;
        if (s.vec.b < minB) minB = s.vec.b;
        if (s.vec.b > maxB) maxB = s.vec.b;
      }

      const rangeL = maxL - minL;
      const rangeA = maxA - minA;
      const rangeB = maxB - minB;
      const maxRange = Math.max(rangeL, rangeA, rangeB);

      if (maxRange > bestScore) {
        bestScore = maxRange;
        bestIdx = i;
        bestAxis = maxRange === rangeL ? 'L' : maxRange === rangeA ? 'a' : 'b';
      }
    }

    if (bestIdx === -1) break;

    const target = buckets.splice(bestIdx, 1)[0];
    target.sort((x, y) => x.vec[bestAxis] - y.vec[bestAxis]);

    // Split by weighted median
    let totalW = 0;
    for (const s of target) totalW += s.weight;
    const halfW = totalW / 2;
    let acc = 0;
    let splitIdx = 1;
    for (let i = 0; i < target.length - 1; i++) {
      acc += target[i].weight;
      if (acc >= halfW) {
        splitIdx = i + 1;
        break;
      }
    }

    buckets.push(target.slice(0, splitIdx), target.slice(splitIdx));
  }

  return buckets.map(averageBucketColor);
}

function kMeansQuantize(
  samples: ColorSample[],
  maxColors: number,
  space: ColorSpace
): RGB[] {
  if (samples.length === 0) return [{ r: 0, g: 0, b: 0 }];
  if (samples.length <= maxColors) {
    return samples.map((s) => ({ r: s.r, g: s.g, b: s.b }));
  }

  // Seed centroids using Median Cut for fast deterministic convergence
  const initial = medianCut(samples, maxColors);
  let centroids: LabVec[] = initial.map((c) => rgbToVec(c.r, c.g, c.b, space));
  let centroidRgb: RGB[] = initial;

  const assignments = new Int32Array(samples.length);
  const maxIter = 10;

  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;

    for (let i = 0; i < samples.length; i++) {
      const sv = samples[i].vec;
      let bestK = 0;
      let bestDist = Infinity;
      for (let k = 0; k < centroids.length; k++) {
        const d = vecDistanceSq(sv, centroids[k]);
        if (d < bestDist) {
          bestDist = d;
          bestK = k;
        }
      }
      if (assignments[i] !== bestK) {
        assignments[i] = bestK;
        changed = true;
      }
    }

    if (!changed && iter > 0) break;

    const rSums = new Float64Array(centroids.length);
    const gSums = new Float64Array(centroids.length);
    const bSums = new Float64Array(centroids.length);
    const wSums = new Float64Array(centroids.length);

    for (let i = 0; i < samples.length; i++) {
      const k = assignments[i];
      const s = samples[i];
      rSums[k] += s.r * s.weight;
      gSums[k] += s.g * s.weight;
      bSums[k] += s.b * s.weight;
      wSums[k] += s.weight;
    }

    const nextRgb: RGB[] = [];
    const nextVec: LabVec[] = [];
    for (let k = 0; k < centroids.length; k++) {
      if (wSums[k] > 0) {
        const rgb = {
          r: Math.round(rSums[k] / wSums[k]),
          g: Math.round(gSums[k] / wSums[k]),
          b: Math.round(bSums[k] / wSums[k])
        };
        nextRgb.push(rgb);
        nextVec.push(rgbToVec(rgb.r, rgb.g, rgb.b, space));
      } else {
        nextRgb.push(centroidRgb[k]);
        nextVec.push(centroids[k]);
      }
    }
    centroidRgb = nextRgb;
    centroids = nextVec;
  }

  return centroidRgb;
}

export function extractPalette(
  buffer: PixelBuffer,
  algorithm: QuantizeAlgorithm,
  maxColors: number,
  space: ColorSpace
): RGB[] {
  const samples = collectSamples(buffer, space);
  const palette =
    algorithm === 'kmeans'
      ? kMeansQuantize(samples, maxColors, space)
      : medianCut(samples, maxColors);

  // Sort palette by luminance (dark to light) for deterministic index order (great for Palette Swapping)
  return palette.sort((a, b) => {
    const lumA = 0.2126 * a.r + 0.7152 * a.g + 0.0722 * a.b;
    const lumB = 0.2126 * b.r + 0.7152 * b.g + 0.0722 * b.b;
    return lumA - lumB;
  });
}

export function findNearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  paletteVecs: LabVec[],
  space: ColorSpace
): number {
  const v = rgbToVec(r, g, b, space);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < paletteVecs.length; i++) {
    const d = vecDistanceSq(v, paletteVecs[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Remaps an already quantized buffer's palette indices onto a target swap palette.
 */
export function applyPaletteSwap(
  indices: Int16Array,
  alphaData: Uint8ClampedArray,
  width: number,
  height: number,
  swapPalette: RGB[]
): PixelBuffer {
  const out = new Uint8ClampedArray(width * height * 4);
  const len = swapPalette.length;
  if (len === 0) return { width, height, data: out };

  for (let i = 0; i < indices.length; i++) {
    const pIdx = indices[i];
    const dIdx = i * 4;
    if (pIdx < 0 || alphaData[dIdx + 3] === 0) {
      out[dIdx + 3] = 0;
      continue;
    }
    const c = swapPalette[pIdx % len];
    out[dIdx] = c.r;
    out[dIdx + 1] = c.g;
    out[dIdx + 2] = c.b;
    out[dIdx + 3] = alphaData[dIdx + 3];
  }

  return { width, height, data: out };
}
