import type { BackgroundParams, OutlineParams, PixelBuffer, RGB } from './types';

const MAX_RGB_DIST = Math.sqrt(255 * 255 * 3); // ~441.67

function colorDistSq(r1: number, g1: number, b1: number, key: RGB): number {
  const dr = r1 - key.r;
  const dg = g1 - key.g;
  const db = b1 - key.b;
  return dr * dr + dg * dg + db * db;
}

/**
 * Removes background using either edge-seeded Flood-Fill or global Chroma Key,
 * followed by optional halo de-fringing and isolated-pixel despeckle.
 */
export function removeBackground(
  source: PixelBuffer,
  params: BackgroundParams
): PixelBuffer {
  if (!params.enabled || !params.keyColor) {
    return source;
  }

  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data);
  const key = params.keyColor;

  const thresholdDist = (params.tolerance / 100) * MAX_RGB_DIST;
  const thresholdSq = thresholdDist * thresholdDist;

  if (params.mode === 'global') {
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      if (colorDistSq(out[i], out[i + 1], out[i + 2], key) <= thresholdSq) {
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
      }
    }
  } else {
    // Edge-seeded BFS Flood-Fill
    const total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (x: number, y: number) => {
      const p = y * width + x;
      if (visited[p]) return;
      const idx = p * 4;
      const a = out[idx + 3];
      if (a === 0 || colorDistSq(out[idx], out[idx + 1], out[idx + 2], key) <= thresholdSq) {
        visited[p] = 1;
        queue[tail++] = p;
      }
    };

    for (let x = 0; x < width; x++) {
      tryEnqueue(x, 0);
      if (height > 1) tryEnqueue(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      tryEnqueue(0, y);
      if (width > 1) tryEnqueue(width - 1, y);
    }

    while (head < tail) {
      const p = queue[head++];
      const idx = p * 4;
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;

      const x = p % width;
      const y = (p - x) / width;

      if (x > 0) tryEnqueue(x - 1, y);
      if (x < width - 1) tryEnqueue(x + 1, y);
      if (y > 0) tryEnqueue(x, y - 1);
      if (y < height - 1) tryEnqueue(x, y + 1);
    }
  }

  // De-fringing: erode border pixels contaminated by keyColor or semi-transparent
  if (params.defringePasses > 0) {
    const fringeDist = Math.min(MAX_RGB_DIST, ((params.tolerance + 12) / 100) * MAX_RGB_DIST * 1.35);
    const fringeSq = fringeDist * fringeDist;

    for (let pass = 0; pass < params.defringePasses; pass++) {
      const toClear: number[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x;
          const idx = p * 4;
          const a = out[idx + 3];
          if (a === 0) continue;

          const hasTransparentNeighbor =
            (x > 0 && out[(p - 1) * 4 + 3] === 0) ||
            (x < width - 1 && out[(p + 1) * 4 + 3] === 0) ||
            (y > 0 && out[(p - width) * 4 + 3] === 0) ||
            (y < height - 1 && out[(p + width) * 4 + 3] === 0);

          if (!hasTransparentNeighbor) continue;

          if (a < 255 || colorDistSq(out[idx], out[idx + 1], out[idx + 2], key) <= fringeSq) {
            toClear.push(idx);
          }
        }
      }

      for (const idx of toClear) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      }
    }
  }

  // Despeckle: remove isolated single pixels with no opaque 8-connected neighbors
  if (params.despeckle) {
    const toClear: number[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const idx = p * 4;
        if (out[idx + 3] === 0) continue;

        let opaqueNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (out[(ny * width + nx) * 4 + 3] > 0) {
              opaqueNeighbors++;
              break;
            }
          }
          if (opaqueNeighbors > 0) break;
        }

        if (opaqueNeighbors === 0) {
          toClear.push(idx);
        }
      }
    }

    for (const idx of toClear) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    }
  }

  return { width, height, data: out };
}

/**
 * Generates a crisp 1px pixel-art outline around opaque silhouettes.
 */
export function applyAutoOutline(
  source: PixelBuffer,
  outline: OutlineParams,
  activePalette: RGB[]
): { buffer: PixelBuffer; outlineColor: RGB | null } {
  if (!outline.enabled) {
    return { buffer: source, outlineColor: null };
  }

  let color: RGB = { r: 0, g: 0, b: 0 };
  if (outline.mode === 'custom') {
    color = outline.customColor;
  } else if (outline.mode === 'palette-dark' && activePalette.length > 0) {
    // Pick darkest color from active palette (sorted by luminance, or find min)
    let minLum = Infinity;
    for (const c of activePalette) {
      const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      if (lum < minLum) {
        minLum = lum;
        color = c;
      }
    }
    // Darken slightly if it's still bright
    color = {
      r: Math.max(0, Math.round(color.r * 0.65)),
      g: Math.max(0, Math.round(color.g * 0.65)),
      b: Math.max(0, Math.round(color.b * 0.65))
    };
  }

  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data);
  const dirs4: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1]
  ];
  const dirs8: ReadonlyArray<readonly [number, number]> = [
    ...dirs4,
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1]
  ];
  const dirs = outline.connectivity === 8 ? dirs8 : dirs4;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p * 4;
      if (data[idx + 3] > 0) continue;

      let touchesOpaque = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (data[(ny * width + nx) * 4 + 3] > 0) {
          touchesOpaque = true;
          break;
        }
      }

      if (touchesOpaque) {
        out[idx] = color.r;
        out[idx + 1] = color.g;
        out[idx + 2] = color.b;
        out[idx + 3] = 255;
      }
    }
  }

  return { buffer: { width, height, data: out }, outlineColor: color };
}
