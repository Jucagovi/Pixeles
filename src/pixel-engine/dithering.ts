import { rgbToVec, type LabVec } from './colorSpace';
import { findNearestPaletteIndex } from './quantizer';
import type { ColorSpace, DitherMethod, PixelBuffer, RGB } from './types';

const BAYER_2X2 = [
  [0 / 4 - 0.375, 2 / 4 - 0.375],
  [3 / 4 - 0.375, 1 / 4 - 0.375]
];

const BAYER_4X4 = [
  [0 / 16 - 0.46875, 8 / 16 - 0.46875, 2 / 16 - 0.46875, 10 / 16 - 0.46875],
  [12 / 16 - 0.46875, 4 / 16 - 0.46875, 14 / 16 - 0.46875, 6 / 16 - 0.46875],
  [3 / 16 - 0.46875, 11 / 16 - 0.46875, 1 / 16 - 0.46875, 9 / 16 - 0.46875],
  [15 / 16 - 0.46875, 7 / 16 - 0.46875, 13 / 16 - 0.46875, 5 / 16 - 0.46875]
];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export interface QuantizedOutput {
  buffer: PixelBuffer;
  indices: Int16Array;
}

export function quantizeAndDither(
  source: PixelBuffer,
  palette: RGB[],
  space: ColorSpace,
  method: DitherMethod,
  intensity: number
): QuantizedOutput {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  const indices = new Int16Array(width * height);
  indices.fill(-1);

  if (palette.length === 0) {
    return { buffer: { width, height, data: out }, indices };
  }

  const paletteVecs: LabVec[] = palette.map((c) => rgbToVec(c.r, c.g, c.b, space));
  const strength = Math.max(0, Math.min(1, intensity / 100));

  if (method === 'floyd-steinberg' && strength > 0) {
    // Work on float buffer for error diffusion
    const buf = new Float32Array(width * height * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      buf[j] = data[i];
      buf[j + 1] = data[i + 1];
      buf[j + 2] = data[i + 2];
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const aIdx = p * 4;
        const a = data[aIdx + 3];
        if (a === 0) {
          out[aIdx + 3] = 0;
          continue;
        }

        const fIdx = p * 3;
        const oldR = clampByte(buf[fIdx]);
        const oldG = clampByte(buf[fIdx + 1]);
        const oldB = clampByte(buf[fIdx + 2]);

        const palIdx = findNearestPaletteIndex(oldR, oldG, oldB, paletteVecs, space);
        const chosen = palette[palIdx];
        indices[p] = palIdx;

        out[aIdx] = chosen.r;
        out[aIdx + 1] = chosen.g;
        out[aIdx + 2] = chosen.b;
        out[aIdx + 3] = a;

        const errR = (oldR - chosen.r) * strength;
        const errG = (oldG - chosen.g) * strength;
        const errB = (oldB - chosen.b) * strength;

        const distribute = (nx: number, ny: number, weight: number) => {
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
          const np = ny * width + nx;
          if (data[np * 4 + 3] === 0) return;
          const nf = np * 3;
          buf[nf] += errR * weight;
          buf[nf + 1] += errG * weight;
          buf[nf + 2] += errB * weight;
        };

        distribute(x + 1, y, 7 / 16);
        distribute(x - 1, y + 1, 3 / 16);
        distribute(x, y + 1, 5 / 16);
        distribute(x + 1, y + 1, 1 / 16);
      }
    }

    return { buffer: { width, height, data: out }, indices };
  }

  // Ordered dithering (Bayer 2x2 / 4x4) or no dithering
  const spread = 64 * strength;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p * 4;
      const a = data[idx + 3];
      if (a === 0) {
        out[idx + 3] = 0;
        continue;
      }

      let r = data[idx];
      let g = data[idx + 1];
      let b = data[idx + 2];

      if (method === 'bayer2x2' && strength > 0) {
        const threshold = BAYER_2X2[y & 1][x & 1] * spread;
        r = clampByte(r + threshold);
        g = clampByte(g + threshold);
        b = clampByte(b + threshold);
      } else if (method === 'bayer4x4' && strength > 0) {
        const threshold = BAYER_4X4[y & 3][x & 3] * spread;
        r = clampByte(r + threshold);
        g = clampByte(g + threshold);
        b = clampByte(b + threshold);
      }

      const palIdx = findNearestPaletteIndex(r, g, b, paletteVecs, space);
      const chosen = palette[palIdx];
      indices[p] = palIdx;

      out[idx] = chosen.r;
      out[idx + 1] = chosen.g;
      out[idx + 2] = chosen.b;
      out[idx + 3] = a;
    }
  }

  return { buffer: { width, height, data: out }, indices };
}
