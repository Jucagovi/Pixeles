import type { PixelBuffer } from './types';

export type AnimationAlignment = 'none' | 'bottom-center' | 'center';

export interface AnimationSliceParams {
  rows: number;
  columns: number;
  maxFrames: number; // 0 = rows * columns
  marginX: number;
  marginY: number;
  spacingX: number;
  spacingY: number;
  alignment: AnimationAlignment;
  bottomPadding: number;
  skipEmptyFrames: boolean;
}

export interface AnimationTag {
  name: string;
  from: number;
  to: number;
  direction: 'forward' | 'reverse' | 'pingpong';
}

export interface AnimationSliceResult {
  frames: PixelBuffer[];
  frameWidth: number;
  frameHeight: number;
}

interface ContentBounds {
  isEmpty: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  comX: number;
}

function measureContentBounds(buf: PixelBuffer): ContentBounds {
  const { width, height, data } = buf;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let sumX = 0;
  let count = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumX += x;
        count++;
      }
    }
  }

  return {
    isEmpty: count === 0,
    minX,
    minY,
    maxX,
    maxY,
    comX: count > 0 ? sumX / count : width / 2
  };
}

function realignFrame(
  buf: PixelBuffer,
  bounds: ContentBounds,
  alignment: AnimationAlignment,
  bottomPadding: number
): PixelBuffer {
  if (alignment === 'none' || bounds.isEmpty) {
    return buf;
  }

  const { width, height, data } = buf;
  const out = new Uint8ClampedArray(width * height * 4);

  const contentW = bounds.maxX - bounds.minX + 1;
  const contentH = bounds.maxY - bounds.minY + 1;

  let dstStartX: number;
  let dstStartY: number;

  if (alignment === 'bottom-center') {
    // Align horizontal center of mass (or bbox center blended) to frame center
    const centerOffset = bounds.comX - bounds.minX;
    dstStartX = Math.round(width / 2 - centerOffset);
    dstStartY = height - bottomPadding - contentH;
  } else {
    dstStartX = Math.round((width - contentW) / 2);
    dstStartY = Math.round((height - contentH) / 2);
  }

  for (let sy = bounds.minY; sy <= bounds.maxY; sy++) {
    const dy = dstStartY + (sy - bounds.minY);
    if (dy < 0 || dy >= height) continue;
    for (let sx = bounds.minX; sx <= bounds.maxX; sx++) {
      const dx = dstStartX + (sx - bounds.minX);
      if (dx < 0 || dx >= width) continue;
      const sIdx = (sy * width + sx) * 4;
      const dIdx = (dy * width + dx) * 4;
      out[dIdx] = data[sIdx];
      out[dIdx + 1] = data[sIdx + 1];
      out[dIdx + 2] = data[sIdx + 2];
      out[dIdx + 3] = data[sIdx + 3];
    }
  }

  return { width, height, data: out };
}

/**
 * Slices a sprite strip/sheet into individual animation frames, optionally
 * trimming and aligning each frame to a floor pivot or geometric center.
 */
export function sliceAnimationFrames(
  source: PixelBuffer,
  params: AnimationSliceParams
): AnimationSliceResult {
  const rows = Math.max(1, Math.round(params.rows));
  const cols = Math.max(1, Math.round(params.columns));
  const marginX = Math.max(0, Math.round(params.marginX));
  const marginY = Math.max(0, Math.round(params.marginY));
  const spacingX = Math.max(0, Math.round(params.spacingX));
  const spacingY = Math.max(0, Math.round(params.spacingY));

  const usableW = Math.max(1, source.width - marginX * 2 - spacingX * (cols - 1));
  const usableH = Math.max(1, source.height - marginY * 2 - spacingY * (rows - 1));

  const frameW = Math.max(1, Math.floor(usableW / cols));
  const frameH = Math.max(1, Math.floor(usableH / rows));

  const totalLimit =
    params.maxFrames > 0 ? Math.min(rows * cols, params.maxFrames) : rows * cols;

  const frames: PixelBuffer[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (frames.length >= totalLimit) break;

      const srcX = marginX + c * (frameW + spacingX);
      const srcY = marginY + r * (frameH + spacingY);
      const cellData = new Uint8ClampedArray(frameW * frameH * 4);

      for (let y = 0; y < frameH; y++) {
        const sy = srcY + y;
        if (sy >= source.height) break;
        for (let x = 0; x < frameW; x++) {
          const sx = srcX + x;
          if (sx >= source.width) break;
          const sIdx = (sy * source.width + sx) * 4;
          const dIdx = (y * frameW + x) * 4;
          cellData[dIdx] = source.data[sIdx];
          cellData[dIdx + 1] = source.data[sIdx + 1];
          cellData[dIdx + 2] = source.data[sIdx + 2];
          cellData[dIdx + 3] = source.data[sIdx + 3];
        }
      }

      const rawBuf: PixelBuffer = { width: frameW, height: frameH, data: cellData };
      const bounds = measureContentBounds(rawBuf);

      if (params.skipEmptyFrames && bounds.isEmpty) {
        continue;
      }

      const aligned = realignFrame(
        rawBuf,
        bounds,
        params.alignment,
        params.bottomPadding
      );
      frames.push(aligned);
    }
    if (frames.length >= totalLimit) break;
  }

  return { frames, frameWidth: frameW, frameHeight: frameH };
}

export function buildAnimationSpriteSheet(
  frames: PixelBuffer[],
  frameW: number,
  frameH: number
): PixelBuffer {
  if (frames.length === 0) {
    return { width: frameW, height: frameH, data: new Uint8ClampedArray(frameW * frameH * 4) };
  }
  const sheetW = frameW * frames.length;
  const sheetH = frameH;
  const out = new Uint8ClampedArray(sheetW * sheetH * 4);

  for (let f = 0; f < frames.length; f++) {
    const src = frames[f].data;
    const dstOffsetX = f * frameW;
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        const sIdx = (y * frameW + x) * 4;
        const dIdx = (y * sheetW + (dstOffsetX + x)) * 4;
        out[dIdx] = src[sIdx];
        out[dIdx + 1] = src[sIdx + 1];
        out[dIdx + 2] = src[sIdx + 2];
        out[dIdx + 3] = src[sIdx + 3];
      }
    }
  }

  return { width: sheetW, height: sheetH, data: out };
}

export function buildAnimationMetadataJson(options: {
  sourceName: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  fps: number;
  tags: AnimationTag[];
  alignment: AnimationAlignment;
}): string {
  const durationMs = Math.max(10, Math.round(1000 / Math.max(1, options.fps)));
  const pivot =
    options.alignment === 'bottom-center'
      ? { x: 0.5, y: 1.0 }
      : { x: 0.5, y: 0.5 };

  const frames: Record<string, unknown> = {};
  for (let i = 0; i < options.frameCount; i++) {
    frames[`${options.sourceName}_${i}`] = {
      frame: {
        x: i * options.frameWidth,
        y: 0,
        w: options.frameWidth,
        h: options.frameHeight
      },
      rotated: false,
      trimmed: false,
      spriteSourceSize: {
        x: 0,
        y: 0,
        w: options.frameWidth,
        h: options.frameHeight
      },
      sourceSize: { w: options.frameWidth, h: options.frameHeight },
      duration: durationMs
    };
  }

  const metadata = {
    frames,
    meta: {
      app: 'Pixeles',
      version: '1.0',
      format: 'RGBA8888',
      size: {
        w: options.frameWidth * options.frameCount,
        h: options.frameHeight
      },
      pivot,
      frameTags: options.tags.map((t) => ({
        name: t.name,
        from: Math.max(0, Math.min(options.frameCount - 1, t.from)),
        to: Math.max(0, Math.min(options.frameCount - 1, t.to)),
        direction: t.direction
      }))
    }
  };

  return JSON.stringify(metadata, null, 2);
}
