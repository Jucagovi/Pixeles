import type { PixelBuffer, RGB } from './types';

export type TileAnimKind =
  | 'water'
  | 'lava'
  | 'wind'
  | 'wind-unidir'
  | 'sparkle'
  | 'float'
  | 'waterfall'
  | 'scroll-x'
  | 'breathe'
  | 'wave-flag'
  | 'flicker'
  | 'shake';

export interface TileAnimOptions {
  kind: TileAnimKind;
  frameCount: number;
  amplitude: number; // 1..8 px
  startRowPct: number; // 0..100
  endRowPct: number; // 0..100
  direction: 'normal' | 'reverse';
  shimmerDensity: number; // 0..100
}

export interface TileAnimSuggestion {
  kind: TileAnimKind;
  label: string;
  reason: string;
  recommendedFrames: number;
  recommendedFps: number;
  recommendedStartPct: number;
  recommendedEndPct: number;
  recommendedAmplitude: number;
}

function getLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function extractSortedTileColors(tile: PixelBuffer): RGB[] {
  const seen = new Map<number, RGB>();
  const data = tile.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    if (!seen.has(key)) {
      seen.set(key, { r: data[i], g: data[i + 1], b: data[i + 2] });
    }
  }
  return Array.from(seen.values()).sort(
    (a, b) => getLuminance(a.r, a.g, a.b) - getLuminance(b.r, b.g, b.b)
  );
}

/**
 * Analyzes a tile's color distribution and transparency to suggest
 * the most fitting procedural pixel-art animation.
 */
export function analyzeTileForAnimation(tile: PixelBuffer): TileAnimSuggestion {
  const data = tile.data;
  let opaque = 0;
  let blueDominant = 0;
  let warmDominant = 0;
  let greenDominant = 0;

  const total = tile.width * tile.height;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    opaque++;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (b > r * 1.15 && b >= g * 0.92) {
      blueDominant++;
    } else if (r > b * 1.35 && r >= g * 0.95) {
      warmDominant++;
    } else if (g > r * 1.1 && g > b * 1.1) {
      greenDominant++;
    }
  }

  if (opaque === 0) {
    return {
      kind: 'sparkle',
      label: 'Destello / Ciclo',
      reason: 'Tile vacío o sin píxeles opacos.',
      recommendedFrames: 4,
      recommendedFps: 6,
      recommendedStartPct: 0,
      recommendedEndPct: 100,
      recommendedAmplitude: 1
    };
  }

  const transparencyRatio = 1 - opaque / Math.max(1, total);
  const blueRatio = blueDominant / opaque;
  const warmRatio = warmDominant / opaque;
  const greenRatio = greenDominant / opaque;

  if (blueRatio >= 0.35) {
    return {
      kind: 'water',
      label: 'Agua / Oleaje suave',
      reason: 'Predominio de tonos azules/cianes detectado.',
      recommendedFrames: 8,
      recommendedFps: 8,
      recommendedStartPct: 0,
      recommendedEndPct: 100,
      recommendedAmplitude: 2
    };
  }

  if (warmRatio >= 0.35) {
    return {
      kind: 'lava',
      label: 'Lava / Fuego suave',
      reason: 'Predominio de tonos cálidos (rojo/naranja/amarillo).',
      recommendedFrames: 8,
      recommendedFps: 8,
      recommendedStartPct: 0,
      recommendedEndPct: 100,
      recommendedAmplitude: 2
    };
  }

  if (greenRatio >= 0.35 || transparencyRatio > 0.25) {
    return {
      kind: 'wind-unidir',
      label: 'Brisa (una dirección)',
      reason:
        greenRatio >= 0.35
          ? 'Tonos verdes de vegetación detectados.'
          : 'Silueta con transparencia ideal para brisa suave.',
      recommendedFrames: 8,
      recommendedFps: 8,
      recommendedStartPct: 0,
      recommendedEndPct: 80,
      recommendedAmplitude: 2
    };
  }

  return {
    kind: 'sparkle',
    label: 'Destello / Ciclo',
    reason: 'Textura neutra: ciclo suave de reflejos.',
    recommendedFrames: 8,
    recommendedFps: 8,
    recommendedStartPct: 0,
    recommendedEndPct: 100,
    recommendedAmplitude: 1
  };
}

/**
 * Generates seamless pixel-art animation frames for a single tile,
 * respecting the active vertical band [startRowPct..endRowPct], amplitude,
 * direction and shimmer density.
 */
export function generateTileAnimationFrames(
  tile: PixelBuffer,
  options: TileAnimOptions
): PixelBuffer[] {
  const count = Math.max(2, Math.min(16, Math.round(options.frameCount)));
  const amp = Math.max(1, Math.min(16, Math.round(options.amplitude)));
  const dirSign = options.direction === 'reverse' ? -1 : 1;
  const { width: w, height: h, data: src } = tile;

  const startY = Math.max(0, Math.min(h - 1, Math.floor((Math.min(options.startRowPct, options.endRowPct) / 100) * h)));
  const endY = Math.max(startY, Math.min(h - 1, Math.floor((Math.max(options.startRowPct, options.endRowPct) / 100) * (h - 1))));
  const bandH = Math.max(1, endY - startY + 1);

  const sortedColors = extractSortedTileColors(tile);
  const topHighlight = sortedColors[sortedColors.length - 1];
  const secondHighlight = sortedColors[Math.max(0, sortedColors.length - 2)];
  const shimmerStep =
    options.shimmerDensity <= 0
      ? Infinity
      : Math.max(2, Math.round(12 - (options.shimmerDensity / 100) * 9));

  const frames: PixelBuffer[] = [];

  for (let f = 0; f < count; f++) {
    const out = new Uint8ClampedArray(src);
    const phase = (f / count) * Math.PI * 2 * dirSign;

    if (options.kind === 'water') {
      // Gentle wave oscillation + subtle 1px-per-step drift instead of large jumps
      const driftX = Math.round(Math.sin(phase) * amp * 0.5) * dirSign;
      for (let y = startY; y <= endY; y++) {
        const relY = (y - startY) / bandH;
        const waveDx = Math.round(Math.sin(relY * Math.PI * 2 + phase) * amp + driftX);
        for (let x = 0; x < w; x++) {
          const sx = (((x - waveDx) % w) + w) % w;
          const sIdx = (y * w + sx) * 4;
          const dIdx = (y * w + x) * 4;

          let r = src[sIdx];
          let g = src[sIdx + 1];
          let b = src[sIdx + 2];
          const a = src[sIdx + 3];

          if (
            a > 0 &&
            shimmerStep !== Infinity &&
            topHighlight &&
            secondHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b
          ) {
            const shimmerWave = Math.sin(phase + (x + y) * 0.7);
            if (shimmerWave > 0.75 && (x + y) % shimmerStep === 0) {
              r = topHighlight.r;
              g = topHighlight.g;
              b = topHighlight.b;
            }
          }

          out[dIdx] = r;
          out[dIdx + 1] = g;
          out[dIdx + 2] = b;
          out[dIdx + 3] = a;
        }
      }
    } else if (options.kind === 'lava') {
      // Smooth vertical undulation + gentle horizontal ripple
      const pulseY = Math.round(Math.sin(phase) * amp) * dirSign;
      for (let y = startY; y <= endY; y++) {
        const relY = y - startY;
        const sy = startY + ((((relY + pulseY) % bandH) + bandH) % bandH);
        const wobbleX = Math.round(
          Math.sin((relY / bandH) * Math.PI * 2 + phase) * Math.max(1, amp * 0.65)
        );
        for (let x = 0; x < w; x++) {
          const sx = (((x - wobbleX) % w) + w) % w;
          const sIdx = (sy * w + sx) * 4;
          const dIdx = (y * w + x) * 4;

          let r = src[sIdx];
          let g = src[sIdx + 1];
          let b = src[sIdx + 2];
          const a = src[sIdx + 3];

          if (
            a > 0 &&
            shimmerStep !== Infinity &&
            topHighlight &&
            secondHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b &&
            Math.sin(phase + (x * 0.5 + y * 0.5)) > 0.7 &&
            (x + y) % shimmerStep === 0
          ) {
            r = topHighlight.r;
            g = topHighlight.g;
            b = topHighlight.b;
          }

          out[dIdx] = r;
          out[dIdx + 1] = g;
          out[dIdx + 2] = b;
          out[dIdx + 3] = a;
        }
      }
    } else if (options.kind === 'wind' || options.kind === 'wind-unidir') {
      // Unidirectional breeze: smooth 0 -> +amp -> 0 using (1 - cos(t)) / 2
      const rawPhase = (f / count) * Math.PI * 2;
      const factor =
        options.kind === 'wind-unidir'
          ? ((1 - Math.cos(rawPhase)) * 0.5) * dirSign
          : Math.sin(phase);
      const sway = factor * amp;

      for (let y = startY; y <= endY; y++) {
        const heightRatio = 1 - (y - startY) / Math.max(1, bandH - 1);
        const curvedFactor = Math.pow(heightRatio, 1.3);
        const dx = Math.round(sway * curvedFactor);
        for (let x = 0; x < w; x++) {
          const sx = x - dx;
          const dIdx = (y * w + x) * 4;
          if (sx < 0 || sx >= w) {
            out[dIdx] = 0;
            out[dIdx + 1] = 0;
            out[dIdx + 2] = 0;
            out[dIdx + 3] = 0;
            continue;
          }
          const sIdx = (y * w + sx) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else if (options.kind === 'float') {
      const dy = Math.round(Math.sin(phase) * amp);
      for (let y = startY; y <= endY; y++) {
        const sy = y - dy;
        for (let x = 0; x < w; x++) {
          const dIdx = (y * w + x) * 4;
          if (sy < startY || sy > endY) {
            out[dIdx] = 0;
            out[dIdx + 1] = 0;
            out[dIdx + 2] = 0;
            out[dIdx + 3] = 0;
            continue;
          }
          const sIdx = (sy * w + x) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else if (options.kind === 'waterfall') {
      const scrollStep = Math.round((f / count) * bandH) * dirSign;
      for (let y = startY; y <= endY; y++) {
        const relY = y - startY;
        const sy = startY + ((((relY - scrollStep) % bandH) + bandH) % bandH);
        for (let x = 0; x < w; x++) {
          const sIdx = (sy * w + x) * 4;
          const dIdx = (y * w + x) * 4;
          let r = src[sIdx];
          let g = src[sIdx + 1];
          let b = src[sIdx + 2];
          const a = src[sIdx + 3];

          if (
            a > 0 &&
            shimmerStep !== Infinity &&
            topHighlight &&
            secondHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b &&
            (x + y + f) % shimmerStep === 0
          ) {
            r = topHighlight.r;
            g = topHighlight.g;
            b = topHighlight.b;
          }

          out[dIdx] = r;
          out[dIdx + 1] = g;
          out[dIdx + 2] = b;
          out[dIdx + 3] = a;
        }
      }
    } else if (options.kind === 'scroll-x') {
      const scrollStep = Math.round((f / count) * w) * dirSign;
      for (let y = startY; y <= endY; y++) {
        for (let x = 0; x < w; x++) {
          const sx = (((x - scrollStep) % w) + w) % w;
          const sIdx = (y * w + sx) * 4;
          const dIdx = (y * w + x) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else if (options.kind === 'breathe') {
      // Squash & stretch keeping endY anchored as base
      const stretchPx = Math.sin(phase) * amp;
      const newBandH = Math.max(2, bandH + stretchPx);
      for (let y = startY; y <= endY; y++) {
        const distFromBottom = endY - y;
        const mappedDist = (distFromBottom / newBandH) * bandH;
        const sy = Math.round(endY - mappedDist);
        for (let x = 0; x < w; x++) {
          const dIdx = (y * w + x) * 4;
          if (sy < startY || sy > endY) {
            out[dIdx] = 0;
            out[dIdx + 1] = 0;
            out[dIdx + 2] = 0;
            out[dIdx + 3] = 0;
            continue;
          }
          const sIdx = (sy * w + x) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else if (options.kind === 'wave-flag') {
      for (let x = 0; x < w; x++) {
        const colDy = Math.round(Math.sin((x / Math.max(1, w)) * Math.PI * 2 + phase) * amp);
        for (let y = startY; y <= endY; y++) {
          const sy = y - colDy;
          const dIdx = (y * w + x) * 4;
          if (sy < startY || sy > endY) {
            out[dIdx] = 0;
            out[dIdx + 1] = 0;
            out[dIdx + 2] = 0;
            out[dIdx + 3] = 0;
            continue;
          }
          const sIdx = (sy * w + x) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else if (options.kind === 'flicker') {
      const midHighlight = sortedColors[Math.max(0, sortedColors.length - 3)];
      const pulse = Math.sin(phase) + Math.cos(phase * 2) * 0.5;
      for (let y = startY; y <= endY; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const a = src[idx + 3];
          if (a === 0 || sortedColors.length < 3) continue;
          const r = src[idx];
          const g = src[idx + 1];
          const b = src[idx + 2];

          if (
            pulse > 0.4 &&
            secondHighlight &&
            topHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b
          ) {
            out[idx] = topHighlight.r;
            out[idx + 1] = topHighlight.g;
            out[idx + 2] = topHighlight.b;
          } else if (
            pulse < -0.4 &&
            midHighlight &&
            secondHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b
          ) {
            out[idx] = midHighlight.r;
            out[idx + 1] = midHighlight.g;
            out[idx + 2] = midHighlight.b;
          }
        }
      }
    } else if (options.kind === 'shake') {
      const shakeAmp = Math.max(1, Math.min(3, amp));
      const dx = Math.round(Math.sin(phase * 2) * shakeAmp);
      const dy = Math.round(Math.cos(phase * 3) * Math.max(0, shakeAmp - 1));
      for (let y = startY; y <= endY; y++) {
        const sy = y - dy;
        for (let x = 0; x < w; x++) {
          const sx = x - dx;
          const dIdx = (y * w + x) * 4;
          if (sx < 0 || sx >= w || sy < startY || sy > endY) {
            out[dIdx] = 0;
            out[dIdx + 1] = 0;
            out[dIdx + 2] = 0;
            out[dIdx + 3] = 0;
            continue;
          }
          const sIdx = (sy * w + sx) * 4;
          out[dIdx] = src[sIdx];
          out[dIdx + 1] = src[sIdx + 1];
          out[dIdx + 2] = src[sIdx + 2];
          out[dIdx + 3] = src[sIdx + 3];
        }
      }
    } else {
      // 'sparkle'
      for (let y = startY; y <= endY; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const a = src[idx + 3];
          if (a === 0 || shimmerStep === Infinity || sortedColors.length < 3) continue;
          const r = src[idx];
          const g = src[idx + 1];
          const b = src[idx + 2];
          if (
            secondHighlight &&
            topHighlight &&
            r === secondHighlight.r &&
            g === secondHighlight.g &&
            b === secondHighlight.b &&
            (x + y + f) % shimmerStep === 0
          ) {
            out[idx] = topHighlight.r;
            out[idx + 1] = topHighlight.g;
            out[idx + 2] = topHighlight.b;
          }
        }
      }
    }

    frames.push({ width: w, height: h, data: out });
  }

  return frames;
}
