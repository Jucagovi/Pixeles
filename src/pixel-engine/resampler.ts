import type { AutoGridResult, PixelBuffer } from './types';

/**
 * Downsamples source image to a logical pixel grid using Nearest-Neighbor
 * sampling at the center of each logical cell (with optional X/Y offset).
 */
export function resampleNearest(
  source: PixelBuffer,
  pixelSize: number,
  offsetX: number,
  offsetY: number,
  alphaCutoffEnabled: boolean,
  alphaCutoff: number
): PixelBuffer {
  const step = Math.max(1, Math.round(pixelSize));
  const outW = Math.max(1, Math.floor(source.width / step));
  const outH = Math.max(1, Math.floor(source.height / step));
  const out = new Uint8ClampedArray(outW * outH * 4);

  const half = Math.floor(step / 2);
  const srcW = source.width;
  const srcH = source.height;
  const srcData = source.data;

  for (let ly = 0; ly < outH; ly++) {
    const sy = Math.min(srcH - 1, Math.max(0, ly * step + half + offsetY));
    for (let lx = 0; lx < outW; lx++) {
      const sx = Math.min(srcW - 1, Math.max(0, lx * step + half + offsetX));
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (ly * outW + lx) * 4;

      let a = srcData[sIdx + 3];
      if (alphaCutoffEnabled) {
        a = a >= alphaCutoff ? 255 : 0;
      }

      if (a === 0) {
        out[dIdx] = 0;
        out[dIdx + 1] = 0;
        out[dIdx + 2] = 0;
        out[dIdx + 3] = 0;
      } else {
        out[dIdx] = srcData[sIdx];
        out[dIdx + 1] = srcData[sIdx + 1];
        out[dIdx + 2] = srcData[sIdx + 2];
        out[dIdx + 3] = a;
      }
    }
  }

  return { width: outW, height: outH, data: out };
}

/**
 * Estimates the underlying logical pixel size and grid offset (Auto Grid / Pixel Snap)
 * by analyzing horizontal and vertical color gradient periodicity.
 */
export function detectAutoPixelGrid(source: PixelBuffer): AutoGridResult {
  const { width, height, data } = source;
  if (width < 16 || height < 16) {
    return { pixelSize: 1, offsetX: 0, offsetY: 0, confidence: 0 };
  }

  // Compute 1D edge profiles along X and Y (sampling up to 256 rows/cols for speed)
  const stepY = Math.max(1, Math.floor(height / 256));
  const stepX = Math.max(1, Math.floor(width / 256));

  const gradX = new Float64Array(width);
  for (let y = 0; y < height; y += stepY) {
    for (let x = 1; x < width; x++) {
      const i1 = (y * width + x) * 4;
      const i0 = i1 - 4;
      const diff =
        Math.abs(data[i1] - data[i0]) +
        Math.abs(data[i1 + 1] - data[i0 + 1]) +
        Math.abs(data[i1 + 2] - data[i0 + 2]) +
        Math.abs(data[i1 + 3] - data[i0 + 3]);
      gradX[x] += diff;
    }
  }

  const gradY = new Float64Array(height);
  for (let x = 0; x < width; x += stepX) {
    for (let y = 1; y < height; y++) {
      const i1 = (y * width + x) * 4;
      const i0 = ((y - 1) * width + x) * 4;
      const diff =
        Math.abs(data[i1] - data[i0]) +
        Math.abs(data[i1 + 1] - data[i0 + 1]) +
        Math.abs(data[i1 + 2] - data[i0 + 2]) +
        Math.abs(data[i1 + 3] - data[i0 + 3]);
      gradY[y] += diff;
    }
  }

  const maxCandidate = Math.min(24, Math.floor(Math.min(width, height) / 8));
  let bestSize = 1;
  let bestScore = -Infinity;
  let bestOffsetX = 0;
  let bestOffsetY = 0;

  let totalGradX = 0;
  for (let x = 1; x < width; x++) totalGradX += gradX[x];
  let totalGradY = 0;
  for (let y = 1; y < height; y++) totalGradY += gradY[y];

  const avgX = totalGradX / Math.max(1, width - 1);
  const avgY = totalGradY / Math.max(1, height - 1);

  if (avgX === 0 && avgY === 0) {
    return { pixelSize: 1, offsetX: 0, offsetY: 0, confidence: 0 };
  }

  for (let p = 2; p <= maxCandidate; p++) {
    let maxPeakX = 0;
    let oxBest = 0;
    for (let ox = 0; ox < p; ox++) {
      let sum = 0;
      let count = 0;
      for (let x = ox === 0 ? p : ox; x < width; x += p) {
        sum += gradX[x];
        count++;
      }
      const meanOnGrid = count > 0 ? sum / count : 0;
      if (meanOnGrid > maxPeakX) {
        maxPeakX = meanOnGrid;
        oxBest = ox;
      }
    }

    let maxPeakY = 0;
    let oyBest = 0;
    for (let oy = 0; oy < p; oy++) {
      let sum = 0;
      let count = 0;
      for (let y = oy === 0 ? p : oy; y < height; y += p) {
        sum += gradY[y];
        count++;
      }
      const meanOnGrid = count > 0 ? sum / count : 0;
      if (meanOnGrid > maxPeakY) {
        maxPeakY = meanOnGrid;
        oyBest = oy;
      }
    }

    // Ratio of on-grid gradient to overall average gradient
    const ratioX = avgX > 0 ? maxPeakX / avgX : 1;
    const ratioY = avgY > 0 ? maxPeakY / avgY : 1;
    // Slight preference for larger factors when multiples tie (e.g. 8 over 4 if 8 aligns all edges)
    const score = (ratioX + ratioY) * 0.5;

    if (score > bestScore && score > 1.25) {
      bestScore = score;
      bestSize = p;
      bestOffsetX = oxBest;
      bestOffsetY = oyBest;
    }
  }

  const confidence = bestSize === 1 ? 0 : Math.min(1, Math.max(0, (bestScore - 1.2) / 1.5));
  return {
    pixelSize: bestSize,
    offsetX: bestOffsetX,
    offsetY: bestOffsetY,
    confidence
  };
}
