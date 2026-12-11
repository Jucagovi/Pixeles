import { applyAutoOutline, removeBackground } from './background';
import { quantizeAndDither } from './dithering';
import { applyDropShadow, applyWaterReflection } from './effects';
import { applyPreprocess } from './preprocess';
import { applyPaletteSwap, extractPalette } from './quantizer';
import { resampleNearest } from './resampler';
import type { PipelineParams, PipelineResult, PixelBuffer, RGB } from './types';

function collectUniquePalette(buffer: PixelBuffer, limit = 256): RGB[] {
  const seen = new Set<number>();
  const colors: RGB[] = [];
  const data = buffer.data;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    if (!seen.has(key)) {
      seen.add(key);
      colors.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
      if (colors.length >= limit) break;
    }
  }
  return colors;
}

export function runPixelPipeline(
  source: PixelBuffer,
  params: PipelineParams
): PipelineResult {
  const t0 = performance.now();

  if (!params.enabled) {
    return {
      logicalBuffer: source,
      palette: [],
      durationMs: 0
    };
  }

  const preprocessed = applyPreprocess(source, params.preprocess);

  const resampled = resampleNearest(
    preprocessed,
    params.pixelSize,
    params.sampleOffsetX,
    params.sampleOffsetY,
    params.alphaCutoffEnabled,
    params.alphaCutoff
  );

  // Remove background before quantization so palette extraction ignores background colors
  const bgCleaned = removeBackground(resampled, params.background);

  let finalBuffer: PixelBuffer;
  let finalPalette: RGB[];

  if (params.preserveOriginalPalette && !params.lockedPalette) {
    finalBuffer = bgCleaned;
    finalPalette = collectUniquePalette(bgCleaned, 256);
  } else {
    const basePalette =
      params.lockedPalette && params.lockedPalette.length > 0
        ? params.lockedPalette
        : extractPalette(
            bgCleaned,
            params.quantizeAlgorithm,
            params.maxColors,
            params.colorSpace
          );

    const quantized = quantizeAndDither(
      bgCleaned,
      basePalette,
      params.colorSpace,
      params.ditherMethod,
      params.ditherIntensity
    );

    finalBuffer = quantized.buffer;
    finalPalette = basePalette;

    if (params.swapPalette && params.swapPalette.length > 0) {
      finalBuffer = applyPaletteSwap(
        quantized.indices,
        quantized.buffer.data,
        bgCleaned.width,
        bgCleaned.height,
        params.swapPalette
      );
      finalPalette = params.swapPalette;
    }
  }

  const outlined = applyAutoOutline(finalBuffer, params.outline, finalPalette);
  finalBuffer = outlined.buffer;

  if (outlined.outlineColor) {
    const oc = outlined.outlineColor;
    const exists = finalPalette.some((c) => c.r === oc.r && c.g === oc.g && c.b === oc.b);
    if (!exists) {
      finalPalette = [oc, ...finalPalette];
    }
  }

  if (params.effects?.reflection.enabled) {
    finalBuffer = applyWaterReflection(finalBuffer, params.effects.reflection);
  }
  if (params.effects?.shadow.enabled) {
    finalBuffer = applyDropShadow(finalBuffer, params.effects.shadow);
  }

  const durationMs = Math.round((performance.now() - t0) * 10) / 10;

  return {
    logicalBuffer: finalBuffer,
    palette: finalPalette,
    durationMs
  };
}
