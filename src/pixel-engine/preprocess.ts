import type { PixelBuffer, PreprocessParams } from './types';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Resizes source image bilinearly before pixelation so non-integer
 * aspect/resolution adjustments align cleanly to the target logical grid.
 */
export function applyPreScale(
  source: PixelBuffer,
  preScalePct: number
): PixelBuffer {
  if (preScalePct === 100 || preScalePct <= 0) {
    return source;
  }

  const scale = preScalePct / 100;
  const dstW = Math.max(1, Math.round(source.width * scale));
  const dstH = Math.max(1, Math.round(source.height * scale));
  if (dstW === source.width && dstH === source.height) {
    return source;
  }

  const srcW = source.width;
  const srcH = source.height;
  const src = source.data;
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  const xRatio = srcW / dstW;
  const yRatio = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const dIdx = (y * dstW + x) * 4;
      out[dIdx] = clampByte(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      out[dIdx + 1] = clampByte(src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11);
      out[dIdx + 2] = clampByte(src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11);
      out[dIdx + 3] = clampByte(src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11);
    }
  }

  return { width: dstW, height: dstH, data: out };
}

/**
 * Applies brightness, contrast, saturation and optional 3x3 sharpening
 * before resampling and color quantization.
 */
export function applyPreprocess(
  source: PixelBuffer,
  params: PreprocessParams
): PixelBuffer {
  const scaled = applyPreScale(source, params.preScalePct ?? 100);
  const { brightness, contrast, saturation, sharpen } = params;
  const isIdentity =
    brightness === 0 && contrast === 0 && saturation === 0 && sharpen === 0;

  if (isIdentity) {
    return scaled;
  }

  const { width, height, data } = scaled;
  const out = new Uint8ClampedArray(data.length);

  // Contrast factor
  const cVal = (contrast / 100) * 255;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
  const brightOffset = (brightness / 100) * 255;
  const satFactor = 1 + saturation / 100;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }

    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // Brightness
    if (brightness !== 0) {
      r += brightOffset;
      g += brightOffset;
      b += brightOffset;
    }

    // Contrast
    if (contrast !== 0) {
      r = contrastFactor * (r - 128) + 128;
      g = contrastFactor * (g - 128) + 128;
      b = contrastFactor * (b - 128) + 128;
    }

    // Saturation (Rec.709 luminance)
    if (saturation !== 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = lum + (r - lum) * satFactor;
      g = lum + (g - lum) * satFactor;
      b = lum + (b - lum) * satFactor;
    }

    out[i] = clampByte(r);
    out[i + 1] = clampByte(g);
    out[i + 2] = clampByte(b);
    out[i + 3] = a;
  }

  if (sharpen <= 0) {
    return { width, height, data: out };
  }

  // 3x3 Unsharp/Sharpen convolution blended by amount
  const amount = (sharpen / 100) * 1.2;
  const sharpened = new Uint8ClampedArray(out.length);

  for (let y = 0; y < height; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDown = y < height - 1 ? y + 1 : height - 1;

    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = out[idx + 3];
      if (a === 0) {
        sharpened[idx + 3] = 0;
        continue;
      }

      const xLeft = x > 0 ? x - 1 : 0;
      const xRight = x < width - 1 ? x + 1 : width - 1;

      const idxUp = (yUp * width + x) * 4;
      const idxDown = (yDown * width + x) * 4;
      const idxLeft = (y * width + xLeft) * 4;
      const idxRight = (y * width + xRight) * 4;

      for (let c = 0; c < 3; c++) {
        const center = out[idx + c];
        const neighbors =
          (out[idxUp + c] + out[idxDown + c] + out[idxLeft + c] + out[idxRight + c]) * 0.25;
        const val = center + (center - neighbors) * amount;
        sharpened[idx + c] = clampByte(val);
      }
      sharpened[idx + 3] = a;
    }
  }

  return { width, height, data: sharpened };
}
