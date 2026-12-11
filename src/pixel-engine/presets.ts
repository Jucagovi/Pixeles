import type { AnimationSliceParams, AnimationTag } from './animationSlicer';
import type { TilesetSliceParams } from './tilesetSlicer';
import type { PipelineParams } from './types';

export type BatchOutputMode = 'image' | 'tileset' | 'animation';

export interface StudioPreset {
  version: 1;
  name: string;
  mode: BatchOutputMode;
  pipeline: PipelineParams;
  lockedPaletteName: string | null;
  swapPaletteName: string | null;
  gridSize: number;
  tileset: TilesetSliceParams;
  animation: AnimationSliceParams & {
    fps: number;
    tags: AnimationTag[];
  };
}

export const DEFAULT_TILESET_PRESET: TilesetSliceParams = {
  tileWidth: 64,
  tileHeight: 64,
  marginX: 0,
  marginY: 0,
  spacingX: 0,
  spacingY: 0,
  removeEmpty: true,
  deduplicate: true,
  columns: 8,
  outSpacing: 0
};

export const DEFAULT_ANIMATION_PRESET: AnimationSliceParams & {
  fps: number;
  tags: AnimationTag[];
} = {
  rows: 1,
  columns: 8,
  maxFrames: 0,
  marginX: 0,
  marginY: 0,
  spacingX: 0,
  spacingY: 0,
  alignment: 'bottom-center',
  bottomPadding: 0,
  skipEmptyFrames: true,
  fps: 10,
  tags: [{ name: 'Idle', from: 0, to: 7, direction: 'forward' }]
};

export function serializePreset(preset: StudioPreset): string {
  return JSON.stringify(preset, null, 2);
}

export function parsePresetJson(raw: string): StudioPreset {
  const parsed = JSON.parse(raw) as Partial<StudioPreset>;
  if (!parsed || typeof parsed !== 'object' || !parsed.pipeline) {
    throw new Error('Archivo de preset JSON inválido: falta la configuración del pipeline.');
  }
  return {
    version: 1,
    name: parsed.name || 'Preset sin nombre',
    mode: parsed.mode || 'image',
    pipeline: parsed.pipeline,
    lockedPaletteName: parsed.lockedPaletteName ?? null,
    swapPaletteName: parsed.swapPaletteName ?? null,
    gridSize: parsed.gridSize ?? 64,
    tileset: { ...DEFAULT_TILESET_PRESET, ...(parsed.tileset ?? {}) },
    animation: { ...DEFAULT_ANIMATION_PRESET, ...(parsed.animation ?? {}) }
  };
}
