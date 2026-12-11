import type { PixelBuffer } from './types';

export interface PropDetectParams {
  minArea: number; // minimum opaque pixels to keep an island
  padding: number; // transparent padding around cropped prop
  mergeDistance: number; // 0..8 px to merge nearby parts (e.g. detached shadows/particles)
}

export interface DetectedProp {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pixelCount: number;
  buffer: PixelBuffer;
}

export interface PropAtlasPlacement {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PropAtlasResult {
  atlasBuffer: PixelBuffer;
  placements: PropAtlasPlacement[];
}

/**
 * Finds connected opaque islands using BFS (optionally bridging gaps up to mergeDistance),
 * crops each prop to its bounding box + padding, and returns them sorted top-to-bottom, left-to-right.
 */
export function detectPropIslands(
  source: PixelBuffer,
  params: PropDetectParams
): DetectedProp[] {
  const { width, height, data } = source;
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const minArea = Math.max(1, Math.round(params.minArea));
  const pad = Math.max(0, Math.round(params.padding));
  const radius = Math.max(1, 1 + Math.round(params.mergeDistance));

  const rawIslands: Array<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    pixels: number[];
  }> = [];

  for (let startIdx = 0; startIdx < total; startIdx++) {
    if (visited[startIdx] || data[startIdx * 4 + 3] === 0) continue;

    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    queue[tail++] = startIdx;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    const pixels: number[] = [];

    while (head < tail) {
      const p = queue[head++];
      pixels.push(p);

      const x = p % width;
      const y = (p - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const nyStart = Math.max(0, y - radius);
      const nyEnd = Math.min(height - 1, y + radius);
      const nxStart = Math.max(0, x - radius);
      const nxEnd = Math.min(width - 1, x + radius);

      for (let ny = nyStart; ny <= nyEnd; ny++) {
        for (let nx = nxStart; nx <= nxEnd; nx++) {
          const np = ny * width + nx;
          if (!visited[np] && data[np * 4 + 3] > 0) {
            visited[np] = 1;
            queue[tail++] = np;
          }
        }
      }
    }

    if (pixels.length >= minArea) {
      rawIslands.push({ minX, minY, maxX, maxY, pixels });
    }
  }

  rawIslands.sort((a, b) => (a.minY !== b.minY ? a.minY - b.minY : a.minX - b.minX));

  return rawIslands.map((isl, idx) => {
    const bw = isl.maxX - isl.minX + 1;
    const bh = isl.maxY - isl.minY + 1;
    const outW = bw + pad * 2;
    const outH = bh + pad * 2;
    const out = new Uint8ClampedArray(outW * outH * 4);

    for (const p of isl.pixels) {
      const sx = p % width;
      const sy = (p - sx) / width;
      const dx = sx - isl.minX + pad;
      const dy = sy - isl.minY + pad;
      const sIdx = p * 4;
      const dIdx = (dy * outW + dx) * 4;
      out[dIdx] = data[sIdx];
      out[dIdx + 1] = data[sIdx + 1];
      out[dIdx + 2] = data[sIdx + 2];
      out[dIdx + 3] = data[sIdx + 3];
    }

    return {
      id: idx,
      name: `prop_${String(idx + 1).padStart(2, '0')}`,
      x: isl.minX,
      y: isl.minY,
      width: outW,
      height: outH,
      pixelCount: isl.pixels.length,
      buffer: { width: outW, height: outH, data: out }
    };
  });
}

/**
 * Packs variable-size props into a compact shelf-packed Atlas with JSON placements.
 */
export function packPropsAtlas(
  props: DetectedProp[],
  spacing = 2,
  maxAtlasWidth = 512
): PropAtlasResult {
  if (props.length === 0) {
    return {
      atlasBuffer: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
      placements: []
    };
  }

  const maxPropW = Math.max(...props.map((p) => p.width));
  const targetW = Math.max(maxPropW, maxAtlasWidth);

  let curX = 0;
  let curY = 0;
  let rowH = 0;
  let usedW = 0;

  const placements: PropAtlasPlacement[] = [];

  for (const prop of props) {
    if (curX > 0 && curX + prop.width > targetW) {
      curX = 0;
      curY += rowH + spacing;
      rowH = 0;
    }
    placements.push({
      id: prop.id,
      name: prop.name,
      x: curX,
      y: curY,
      width: prop.width,
      height: prop.height
    });
    usedW = Math.max(usedW, curX + prop.width);
    rowH = Math.max(rowH, prop.height);
    curX += prop.width + spacing;
  }

  const totalH = Math.max(1, curY + rowH);
  const totalW = Math.max(1, usedW);
  const atlasData = new Uint8ClampedArray(totalW * totalH * 4);

  for (let i = 0; i < props.length; i++) {
    const prop = props[i];
    const pos = placements[i];
    for (let y = 0; y < prop.height; y++) {
      for (let x = 0; x < prop.width; x++) {
        const sIdx = (y * prop.width + x) * 4;
        const dIdx = ((pos.y + y) * totalW + (pos.x + x)) * 4;
        atlasData[dIdx] = prop.buffer.data[sIdx];
        atlasData[dIdx + 1] = prop.buffer.data[sIdx + 1];
        atlasData[dIdx + 2] = prop.buffer.data[sIdx + 2];
        atlasData[dIdx + 3] = prop.buffer.data[sIdx + 3];
      }
    }
  }

  return {
    atlasBuffer: { width: totalW, height: totalH, data: atlasData },
    placements
  };
}

export function buildPropsAtlasJson(
  atlas: PropAtlasResult,
  sourceName: string
): string {
  return JSON.stringify(
    {
      generator: 'Pixeles',
      sourceImage: sourceName,
      atlas: {
        width: atlas.atlasBuffer.width,
        height: atlas.atlasBuffer.height
      },
      props: atlas.placements
    },
    null,
    2
  );
}
