import type { PixelBuffer, RGB } from './types';

export type SeamlessMode = 'blend' | 'mirror';

export interface ParallaxLayerConfig {
  id: string;
  name: string;
  visible: boolean;
  sourceType: 'band' | 'custom';
  startXPct: number; // 0..100
  endXPct: number; // 0..100
  startYPct: number; // 0..100
  endYPct: number; // 0..100
  scrollFactorX: number; // 0.05..1.5
  offsetY: number; // px
  makeSeamless: boolean;
  seamlessMode: SeamlessMode;
  seamlessOverlapPct: number; // 5..30
  atmosphereTintPct: number; // 0..80
}

export interface BuiltParallaxLayer {
  config: ParallaxLayerConfig;
  buffer: PixelBuffer;
}

/**
 * Extracts a rectangular region [startXPct..endXPct, startYPct..endYPct] from source.
 * Preserves full canvas height (transparent outside Y band) and trims width to the X selection
 * so horizontal parallax tiling loops cleanly over the selected width.
 */
export function extractBandLayer(
  source: PixelBuffer,
  startXPct: number,
  endXPct: number,
  startYPct: number,
  endYPct: number
): PixelBuffer {
  const { width, height, data } = source;

  const x0 = Math.max(0, Math.min(width - 1, Math.floor((Math.min(startXPct, endXPct) / 100) * width)));
  const x1 = Math.max(x0, Math.min(width - 1, Math.floor((Math.max(startXPct, endXPct) / 100) * (width - 1))));
  const outW = Math.max(1, x1 - x0 + 1);

  const y0 = Math.max(0, Math.min(height - 1, Math.floor((Math.min(startYPct, endYPct) / 100) * height)));
  const y1 = Math.max(y0, Math.min(height - 1, Math.floor((Math.max(startYPct, endYPct) / 100) * (height - 1))));

  const out = new Uint8ClampedArray(outW * height * 4);

  for (let y = y0; y <= y1; y++) {
    const srcRowStart = (y * width + x0) * 4;
    const srcRowEnd = srcRowStart + outW * 4;
    const dstRowStart = y * outW * 4;
    out.set(data.subarray(srcRowStart, srcRowEnd), dstRowStart);
  }

  return { width: outW, height, data: out };
}

/**
 * Makes a PixelBuffer horizontally tileable (seamless) using either
 * edge crossfade blending or symmetric edge mirroring.
 */
export function makeHorizontalSeamless(
  buffer: PixelBuffer,
  mode: SeamlessMode,
  overlapPct: number
): PixelBuffer {
  const { width, height, data } = buffer;
  if (width < 8) return buffer;

  const out = new Uint8ClampedArray(data);
  const overlapW = Math.max(2, Math.min(Math.floor(width / 2), Math.round((overlapPct / 100) * width)));

  if (mode === 'mirror') {
    // Mirror the rightmost overlapW pixels smoothly into the left edge
    for (let y = 0; y < height; y++) {
      for (let dx = 0; dx < overlapW; dx++) {
        const t = dx / overlapW; // 0 at edge, 1 at inner bound
        const leftX = dx;
        const mirrorX = width - 1 - dx;
        const lIdx = (y * width + leftX) * 4;
        const mIdx = (y * width + mirrorX) * 4;

        // Blend edge toward mirrored counterpart so left=0 matches right=width-1
        const blend = (1 - t) * 0.5;
        for (let c = 0; c < 4; c++) {
          const lv = data[lIdx + c];
          const mv = data[mIdx + c];
          out[lIdx + c] = Math.round(lv * (1 - blend) + mv * blend);
          out[mIdx + c] = Math.round(mv * (1 - blend) + lv * blend);
        }
      }
    }
    return { width, height, data: out };
  }

  // 'blend': crossfade right-edge strip onto left-edge strip
  for (let y = 0; y < height; y++) {
    for (let dx = 0; dx < overlapW; dx++) {
      const t = dx / overlapW; // 0 at x=0, 1 at x=overlapW
      const leftX = dx;
      const rightX = width - overlapW + dx;
      const lIdx = (y * width + leftX) * 4;
      const rIdx = (y * width + rightX) * 4;

      const la = data[lIdx + 3];
      const ra = data[rIdx + 3];
      if (la === 0 && ra === 0) continue;

      for (let c = 0; c < 4; c++) {
        const lv = data[lIdx + c];
        const rv = data[rIdx + c];
        out[lIdx + c] = Math.round(rv * (1 - t) + lv * t);
      }
    }
  }

  return { width, height, data: out };
}

function findNearestPaletteColor(r: number, g: number, b: number, palette: RGB[]): RGB {
  let best = palette[0];
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    const dr = r - p.r;
    const dg = g - p.g;
    const db = b - p.b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/**
 * Applies atmospheric depth tint toward skyColor, optionally snapping back
 * to the active palette to preserve strict pixel-art color count.
 */
export function applyAtmosphereTint(
  buffer: PixelBuffer,
  skyColor: RGB,
  tintPct: number,
  palette?: RGB[]
): PixelBuffer {
  if (tintPct <= 0) return buffer;
  const t = Math.max(0, Math.min(0.9, tintPct / 100));
  const { width, height, data } = buffer;
  const out = new Uint8ClampedArray(data.length);

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) {
      out[i + 3] = 0;
      continue;
    }
    const r = Math.round(data[i] * (1 - t) + skyColor.r * t);
    const g = Math.round(data[i + 1] * (1 - t) + skyColor.g * t);
    const b = Math.round(data[i + 2] * (1 - t) + skyColor.b * t);

    if (palette && palette.length > 0) {
      const snapped = findNearestPaletteColor(r, g, b, palette);
      out[i] = snapped.r;
      out[i + 1] = snapped.g;
      out[i + 2] = snapped.b;
    } else {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
    }
    out[i + 3] = a;
  }

  return { width, height, data: out };
}

export function createDefaultParallaxLayers(count: 3 | 4 | 5): ParallaxLayerConfig[] {
  if (count === 3) {
    return [
      {
        id: 'layer-sky',
        name: '01_Cielo_Fondo',
        visible: true,
        sourceType: 'band',
        startXPct: 0,
        endXPct: 100,
        startYPct: 0,
        endYPct: 45,
        scrollFactorX: 0.15,
        offsetY: 0,
        makeSeamless: true,
        seamlessMode: 'blend',
        seamlessOverlapPct: 12,
        atmosphereTintPct: 0
      },
      {
        id: 'layer-mid',
        name: '02_Montanas_Medio',
        visible: true,
        sourceType: 'band',
        startXPct: 0,
        endXPct: 100,
        startYPct: 35,
        endYPct: 75,
        scrollFactorX: 0.45,
        offsetY: 0,
        makeSeamless: true,
        seamlessMode: 'blend',
        seamlessOverlapPct: 10,
        atmosphereTintPct: 0
      },
      {
        id: 'layer-fg',
        name: '03_Primer_Plano',
        visible: true,
        sourceType: 'band',
        startXPct: 0,
        endXPct: 100,
        startYPct: 65,
        endYPct: 100,
        scrollFactorX: 1.0,
        offsetY: 0,
        makeSeamless: true,
        seamlessMode: 'blend',
        seamlessOverlapPct: 8,
        atmosphereTintPct: 0
      }
    ];
  }

  if (count === 5) {
    return [0, 1, 2, 3, 4].map((i) => ({
      id: `layer-${i}`,
      name: `0${i + 1}_Capa_${i + 1}`,
      visible: true,
      sourceType: 'band',
      startXPct: 0,
      endXPct: 100,
      startYPct: Math.max(0, i * 20 - 5),
      endYPct: Math.min(100, (i + 1) * 20 + 5),
      scrollFactorX: Number((0.1 + i * 0.225).toFixed(2)),
      offsetY: 0,
      makeSeamless: true,
      seamlessMode: 'blend',
      seamlessOverlapPct: 10,
      atmosphereTintPct: 0
    }));
  }

  // Default 4 layers
  return [
    {
      id: 'layer-0',
      name: '01_Cielo',
      visible: true,
      sourceType: 'band',
      startXPct: 0,
      endXPct: 100,
      startYPct: 0,
      endYPct: 35,
      scrollFactorX: 0.1,
      offsetY: 0,
      makeSeamless: true,
      seamlessMode: 'blend',
      seamlessOverlapPct: 12,
      atmosphereTintPct: 0
    },
    {
      id: 'layer-1',
      name: '02_Lejano',
      visible: true,
      sourceType: 'band',
      startXPct: 0,
      endXPct: 100,
      startYPct: 25,
      endYPct: 60,
      scrollFactorX: 0.3,
      offsetY: 0,
      makeSeamless: true,
      seamlessMode: 'blend',
      seamlessOverlapPct: 10,
      atmosphereTintPct: 0
    },
    {
      id: 'layer-2',
      name: '03_Medio',
      visible: true,
      sourceType: 'band',
      startXPct: 0,
      endXPct: 100,
      startYPct: 50,
      endYPct: 80,
      scrollFactorX: 0.65,
      offsetY: 0,
      makeSeamless: true,
      seamlessMode: 'blend',
      seamlessOverlapPct: 10,
      atmosphereTintPct: 0
    },
    {
      id: 'layer-3',
      name: '04_Primer_Plano',
      visible: true,
      sourceType: 'band',
      startXPct: 0,
      endXPct: 100,
      startYPct: 72,
      endYPct: 100,
      scrollFactorX: 1.0,
      offsetY: 0,
      makeSeamless: true,
      seamlessMode: 'blend',
      seamlessOverlapPct: 8,
      atmosphereTintPct: 0
    }
  ];
}

export function buildParallaxMetadataJson(
  layers: BuiltParallaxLayer[],
  sourceName: string
): string {
  const metadata = {
    generator: 'Pixeles',
    sourceImage: sourceName,
    layers: layers.map((l, idx) => ({
      index: idx,
      name: l.config.name,
      fileName: `${l.config.name}.png`,
      width: l.buffer.width,
      height: l.buffer.height,
      scrollFactorX: l.config.scrollFactorX,
      offsetY: l.config.offsetY,
      seamless: l.config.makeSeamless
    }))
  };
  return JSON.stringify(metadata, null, 2);
}
