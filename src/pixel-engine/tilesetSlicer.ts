import type { PixelBuffer } from './types';

export interface TilesetSliceParams {
  tileWidth: number;
  tileHeight: number;
  marginX: number;
  marginY: number;
  spacingX: number;
  spacingY: number;
  removeEmpty: boolean;
  deduplicate: boolean;
  columns: number;
  outSpacing: number;
}

export interface TileOccurrence {
  row: number;
  col: number;
  srcX: number;
  srcY: number;
}

export interface ExtractedTile {
  id: number;
  hash: string;
  buffer: PixelBuffer;
  occurrences: TileOccurrence[];
}

export interface TileMapEntry {
  row: number;
  col: number;
  tileId: number;
}

export interface TilesetResult {
  tiles: ExtractedTile[];
  packedBuffer: PixelBuffer;
  columns: number;
  rows: number;
  totalCellsScanned: number;
  emptyCellsDiscarded: number;
  duplicatesRemoved: number;
  tileMap: TileMapEntry[];
}

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

function hashTilePixels(data: Uint8ClampedArray): { hash: string; isEmpty: boolean } {
  let hash = FNV_OFFSET_BASIS;
  let isEmpty = true;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a > 0) {
      isEmpty = false;
      hash ^= BigInt(data[i]);
      hash = (hash * FNV_PRIME) & MASK_64;
      hash ^= BigInt(data[i + 1]);
      hash = (hash * FNV_PRIME) & MASK_64;
      hash ^= BigInt(data[i + 2]);
      hash = (hash * FNV_PRIME) & MASK_64;
      hash ^= BigInt(a);
      hash = (hash * FNV_PRIME) & MASK_64;
    } else {
      // Normalize RGB to 0 for fully transparent pixels
      hash ^= 0n;
      hash = (hash * FNV_PRIME) & MASK_64;
    }
  }

  return {
    hash: hash.toString(16).padStart(16, '0'),
    isEmpty
  };
}

function extractCell(
  source: PixelBuffer,
  srcX: number,
  srcY: number,
  tileW: number,
  tileH: number
): PixelBuffer {
  const out = new Uint8ClampedArray(tileW * tileH * 4);
  const srcW = source.width;
  const srcData = source.data;

  for (let y = 0; y < tileH; y++) {
    const sy = srcY + y;
    if (sy >= source.height) break;
    for (let x = 0; x < tileW; x++) {
      const sx = srcX + x;
      if (sx >= srcW) break;
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (y * tileW + x) * 4;
      out[dIdx] = srcData[sIdx];
      out[dIdx + 1] = srcData[sIdx + 1];
      out[dIdx + 2] = srcData[sIdx + 2];
      out[dIdx + 3] = srcData[sIdx + 3];
    }
  }

  return { width: tileW, height: tileH, data: out };
}

/**
 * Slices a PixelBuffer into grid cells, discards empty cells, deduplicates identical
 * tiles via 64-bit FNV-1a hash, and packs unique tiles into a compact sprite sheet.
 */
export function sliceAndPackTileset(
  source: PixelBuffer,
  params: TilesetSliceParams
): TilesetResult {
  const tileW = Math.max(1, Math.round(params.tileWidth));
  const tileH = Math.max(1, Math.round(params.tileHeight));
  const marginX = Math.max(0, Math.round(params.marginX));
  const marginY = Math.max(0, Math.round(params.marginY));
  const spacingX = Math.max(0, Math.round(params.spacingX));
  const spacingY = Math.max(0, Math.round(params.spacingY));
  const outSpacing = Math.max(0, Math.round(params.outSpacing));

  const stepX = tileW + spacingX;
  const stepY = tileH + spacingY;

  const tiles: ExtractedTile[] = [];
  const hashToId = new Map<string, number>();
  const tileMap: TileMapEntry[] = [];

  let totalCellsScanned = 0;
  let emptyCellsDiscarded = 0;
  let duplicatesRemoved = 0;

  let row = 0;
  for (let sy = marginY; sy + tileH <= source.height; sy += stepY, row++) {
    let col = 0;
    for (let sx = marginX; sx + tileW <= source.width; sx += stepX, col++) {
      totalCellsScanned++;
      const cellBuf = extractCell(source, sx, sy, tileW, tileH);
      const { hash, isEmpty } = hashTilePixels(cellBuf.data);

      if (params.removeEmpty && isEmpty) {
        emptyCellsDiscarded++;
        continue;
      }

      if (params.deduplicate && hashToId.has(hash)) {
        const existingId = hashToId.get(hash)!;
        tiles[existingId].occurrences.push({ row, col, srcX: sx, srcY: sy });
        tileMap.push({ row, col, tileId: existingId });
        duplicatesRemoved++;
        continue;
      }

      const id = tiles.length;
      if (params.deduplicate) {
        hashToId.set(hash, id);
      }
      tiles.push({
        id,
        hash,
        buffer: cellBuf,
        occurrences: [{ row, col, srcX: sx, srcY: sy }]
      });
      tileMap.push({ row, col, tileId: id });
    }
  }

  const cols = Math.max(1, Math.min(Math.max(1, tiles.length), Math.round(params.columns)));
  const rows = tiles.length === 0 ? 1 : Math.ceil(tiles.length / cols);

  const packedW = tiles.length === 0 ? tileW : cols * tileW + Math.max(0, cols - 1) * outSpacing;
  const packedH = tiles.length === 0 ? tileH : rows * tileH + Math.max(0, rows - 1) * outSpacing;
  const packedData = new Uint8ClampedArray(packedW * packedH * 4);

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const c = i % cols;
    const r = Math.floor(i / cols);
    const dstX = c * (tileW + outSpacing);
    const dstY = r * (tileH + outSpacing);

    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        const sIdx = (y * tileW + x) * 4;
        const dIdx = ((dstY + y) * packedW + (dstX + x)) * 4;
        packedData[dIdx] = t.buffer.data[sIdx];
        packedData[dIdx + 1] = t.buffer.data[sIdx + 1];
        packedData[dIdx + 2] = t.buffer.data[sIdx + 2];
        packedData[dIdx + 3] = t.buffer.data[sIdx + 3];
      }
    }
  }

  return {
    tiles,
    packedBuffer: { width: packedW, height: packedH, data: packedData },
    columns: cols,
    rows,
    totalCellsScanned,
    emptyCellsDiscarded,
    duplicatesRemoved,
    tileMap
  };
}

export function buildTilesetMetadataJson(
  result: TilesetResult,
  params: TilesetSliceParams,
  sourceName: string
): string {
  const tileW = Math.max(1, Math.round(params.tileWidth));
  const tileH = Math.max(1, Math.round(params.tileHeight));
  const outSpacing = Math.max(0, Math.round(params.outSpacing));

  const metadata = {
    generator: 'Pixeles',
    sourceImage: sourceName,
    sheet: {
      width: result.packedBuffer.width,
      height: result.packedBuffer.height,
      tileWidth: tileW,
      tileHeight: tileH,
      columns: result.columns,
      rows: result.rows,
      spacing: outSpacing
    },
    stats: {
      totalCellsScanned: result.totalCellsScanned,
      emptyCellsDiscarded: result.emptyCellsDiscarded,
      duplicatesRemoved: result.duplicatesRemoved,
      uniqueTiles: result.tiles.length
    },
    tiles: result.tiles.map((t, idx) => {
      const col = idx % result.columns;
      const row = Math.floor(idx / result.columns);
      return {
        id: t.id,
        hash: t.hash,
        x: col * (tileW + outSpacing),
        y: row * (tileH + outSpacing),
        width: tileW,
        height: tileH,
        occurrences: t.occurrences
      };
    }),
    tileMap: result.tileMap
  };

  return JSON.stringify(metadata, null, 2);
}

export interface ManualTileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Extracts an arbitrary region from source and places it into a targetWidth x targetHeight
 * tile buffer (centered if smaller, or cropped if larger).
 */
export function extractManualTile(
  source: PixelBuffer,
  rect: ManualTileRect,
  targetWidth: number,
  targetHeight: number
): PixelBuffer {
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));
  const out = new Uint8ClampedArray(tw * th * 4);

  const rx = Math.max(0, Math.round(rect.x));
  const ry = Math.max(0, Math.round(rect.y));
  const rw = Math.max(1, Math.round(rect.width));
  const rh = Math.max(1, Math.round(rect.height));

  const copyW = Math.min(tw, rw);
  const copyH = Math.min(th, rh);
  const dstOffX = Math.floor((tw - copyW) / 2);
  const dstOffY = Math.floor((th - copyH) / 2);

  for (let y = 0; y < copyH; y++) {
    const sy = ry + y;
    if (sy < 0 || sy >= source.height) continue;
    for (let x = 0; x < copyW; x++) {
      const sx = rx + x;
      if (sx < 0 || sx >= source.width) continue;
      const sIdx = (sy * source.width + sx) * 4;
      const dIdx = ((dstOffY + y) * tw + (dstOffX + x)) * 4;
      out[dIdx] = source.data[sIdx];
      out[dIdx + 1] = source.data[sIdx + 1];
      out[dIdx + 2] = source.data[sIdx + 2];
      out[dIdx + 3] = source.data[sIdx + 3];
    }
  }

  return { width: tw, height: th, data: out };
}

/**
 * Packs a list of manually captured tile buffers into a standard TilesetResult.
 */
export function packManualTiles(
  captures: Array<{ rect: ManualTileRect; buffer: PixelBuffer }>,
  tileWidth: number,
  tileHeight: number,
  columns: number,
  outSpacing: number
): TilesetResult {
  const tileW = Math.max(1, Math.round(tileWidth));
  const tileH = Math.max(1, Math.round(tileHeight));
  const spacing = Math.max(0, Math.round(outSpacing));

  const tiles: ExtractedTile[] = captures.map((cap, idx) => ({
    id: idx,
    hash: hashTilePixels(cap.buffer.data).hash,
    buffer: cap.buffer,
    occurrences: [{ row: 0, col: idx, srcX: cap.rect.x, srcY: cap.rect.y }]
  }));

  const cols = Math.max(1, Math.min(Math.max(1, tiles.length), Math.round(columns)));
  const rows = tiles.length === 0 ? 1 : Math.ceil(tiles.length / cols);

  const packedW = tiles.length === 0 ? tileW : cols * tileW + Math.max(0, cols - 1) * spacing;
  const packedH = tiles.length === 0 ? tileH : rows * tileH + Math.max(0, rows - 1) * spacing;
  const packedData = new Uint8ClampedArray(packedW * packedH * 4);

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const c = i % cols;
    const r = Math.floor(i / cols);
    const dstX = c * (tileW + spacing);
    const dstY = r * (tileH + spacing);

    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        const sIdx = (y * tileW + x) * 4;
        const dIdx = ((dstY + y) * packedW + (dstX + x)) * 4;
        packedData[dIdx] = t.buffer.data[sIdx];
        packedData[dIdx + 1] = t.buffer.data[sIdx + 1];
        packedData[dIdx + 2] = t.buffer.data[sIdx + 2];
        packedData[dIdx + 3] = t.buffer.data[sIdx + 3];
      }
    }
  }

  return {
    tiles,
    packedBuffer: { width: packedW, height: packedH, data: packedData },
    columns: cols,
    rows,
    totalCellsScanned: captures.length,
    emptyCellsDiscarded: 0,
    duplicatesRemoved: 0,
    tileMap: tiles.map((t, idx) => ({ row: 0, col: idx, tileId: t.id }))
  };
}
