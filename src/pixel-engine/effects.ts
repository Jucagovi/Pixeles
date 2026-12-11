import type { PixelBuffer } from './types';

export interface DropShadowParams {
  enabled: boolean;
  opacity: number; // 10..100
  offsetY: number; // -8..16
  widthScale: number; // 40..120 (%)
  heightPx: number; // 2..16 px
}

export interface ReflectionParams {
  enabled: boolean;
  opacity: number; // 10..90
  gapY: number; // 0..8 px
  ripple: boolean;
}

export interface EffectsParams {
  shadow: DropShadowParams;
  reflection: ReflectionParams;
}

function measureOpaqueBounds(buf: PixelBuffer): {
  isEmpty: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const { width, height, data } = buf;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { isEmpty: maxX === -1, minX, minY, maxX, maxY };
}

/**
 * Draws an elliptical pixel-art ground shadow beneath the opaque silhouette
 * without overwriting opaque sprite pixels.
 */
export function applyDropShadow(
  source: PixelBuffer,
  params: DropShadowParams
): PixelBuffer {
  if (!params.enabled) return source;
  const bounds = measureOpaqueBounds(source);
  if (bounds.isEmpty) return source;

  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data);

  const spriteW = bounds.maxX - bounds.minX + 1;
  const rx = Math.max(2, (spriteW * (params.widthScale / 100)) * 0.5);
  const ry = Math.max(1, params.heightPx * 0.5);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = Math.min(height - 1, bounds.maxY + params.offsetY);
  const alphaVal = Math.max(10, Math.min(255, Math.round((params.opacity / 100) * 255)));

  const yStart = Math.max(0, Math.floor(cy - ry));
  const yEnd = Math.min(height - 1, Math.ceil(cy + ry));
  const xStart = Math.max(0, Math.floor(cx - rx));
  const xEnd = Math.min(width - 1, Math.ceil(cx + rx));

  for (let y = yStart; y <= yEnd; y++) {
    const dy = (y - cy) / ry;
    for (let x = xStart; x <= xEnd; x++) {
      const dx = (x - cx) / rx;
      if (dx * dx + dy * dy <= 1.0) {
        const idx = (y * width + x) * 4;
        if (out[idx + 3] === 0) {
          out[idx] = 8;
          out[idx + 1] = 12;
          out[idx + 2] = 20;
          out[idx + 3] = alphaVal;
        }
      }
    }
  }

  return { width, height, data: out };
}

/**
 * Generates an inverted semi-transparent water/ice reflection below the sprite's base.
 */
export function applyWaterReflection(
  source: PixelBuffer,
  params: ReflectionParams
): PixelBuffer {
  if (!params.enabled) return source;
  const bounds = measureOpaqueBounds(source);
  if (bounds.isEmpty) return source;

  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data);
  const baseAlpha = Math.max(0.05, Math.min(0.9, params.opacity / 100));
  const spriteH = bounds.maxY - bounds.minY + 1;

  for (let offset = 0; offset < spriteH; offset++) {
    const srcY = bounds.maxY - offset;
    const dstY = bounds.maxY + 1 + params.gapY + offset;
    if (dstY < 0 || dstY >= height) break;

    const fade = 1 - offset / Math.max(1, spriteH);
    const rippleDx = params.ripple ? Math.round(Math.sin(offset * 0.65)) : 0;

    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const dstX = x + rippleDx;
      if (dstX < 0 || dstX >= width) continue;

      const sIdx = (srcY * width + x) * 4;
      const sa = data[sIdx + 3];
      if (sa === 0) continue;

      const dIdx = (dstY * width + dstX) * 4;
      if (out[dIdx + 3] === 0) {
        out[dIdx] = data[sIdx];
        out[dIdx + 1] = data[sIdx + 1];
        out[dIdx + 2] = data[sIdx + 2];
        out[dIdx + 3] = Math.round(sa * baseAlpha * fade);
      }
    }
  }

  return { width, height, data: out };
}

function pixelsEqual(data: Uint8ClampedArray, i1: number, i2: number): boolean {
  return (
    data[i1] === data[i2] &&
    data[i1 + 1] === data[i2 + 1] &&
    data[i1 + 2] === data[i2 + 2] &&
    data[i1 + 3] === data[i2 + 3]
  );
}

function copyPixel(
  src: Uint8ClampedArray,
  sIdx: number,
  dst: Uint8ClampedArray,
  dIdx: number
): void {
  dst[dIdx] = src[sIdx];
  dst[dIdx + 1] = src[sIdx + 1];
  dst[dIdx + 2] = src[sIdx + 2];
  dst[dIdx + 3] = src[sIdx + 3];
}

/**
 * Clean 2x EPX / Scale2x algorithm: smooths diagonal corners without
 * introducing blurry colors or breaking the pixel-art palette.
 */
function scale2xEpx(source: PixelBuffer): PixelBuffer {
  const { width: w, height: h, data: src } = source;
  const outW = w * 2;
  const outH = h * 2;
  const out = new Uint8ClampedArray(outW * outH * 4);

  const idxAt = (x: number, y: number) =>
    (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = idxAt(x, y);
      const a = idxAt(x, y - 1); // Top
      const b = idxAt(x + 1, y); // Right
      const c = idxAt(x - 1, y); // Left
      const d = idxAt(x, y + 1); // Bottom

      let p1 = p;
      let p2 = p;
      let p3 = p;
      let p4 = p;

      const caEq = pixelsEqual(src, c, a);
      const cbEq = pixelsEqual(src, c, b);
      const adEq = pixelsEqual(src, a, d);
      const abEq = pixelsEqual(src, a, b);
      const dcEq = pixelsEqual(src, d, c);
      const bdEq = pixelsEqual(src, b, d);

      if (!cbEq && !adEq) {
        if (caEq) p1 = a;
        if (abEq) p2 = b;
        if (dcEq) p3 = c;
        if (bdEq) p4 = d;
      }

      const dx = x * 2;
      const dy = y * 2;
      copyPixel(src, p1, out, (dy * outW + dx) * 4);
      copyPixel(src, p2, out, (dy * outW + (dx + 1)) * 4);
      copyPixel(src, p3, out, ((dy + 1) * outW + dx) * 4);
      copyPixel(src, p4, out, ((dy + 1) * outW + (dx + 1)) * 4);
    }
  }

  return { width: outW, height: outH, data: out };
}

export function scalePixelArt(
  source: PixelBuffer,
  factor: 1 | 2 | 4,
  algorithm: 'nearest' | 'epx'
): PixelBuffer {
  if (factor === 1) return source;
  if (algorithm === 'epx') {
    const x2 = scale2xEpx(source);
    return factor === 4 ? scale2xEpx(x2) : x2;
  }

  const outW = source.width * factor;
  const outH = source.height * factor;
  const out = new Uint8ClampedArray(outW * outH * 4);
  const src = source.data;

  for (let y = 0; y < outH; y++) {
    const sy = Math.floor(y / factor);
    for (let x = 0; x < outW; x++) {
      const sx = Math.floor(x / factor);
      const sIdx = (sy * source.width + sx) * 4;
      const dIdx = (y * outW + x) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }

  return { width: outW, height: outH, data: out };
}
