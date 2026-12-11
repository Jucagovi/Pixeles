import type { EffectsParams } from './effects';

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export type ColorSpace = 'oklab' | 'lab' | 'rgb';

export type QuantizeAlgorithm = 'median-cut' | 'kmeans';

export type DitherMethod = 'none' | 'bayer2x2' | 'bayer4x4' | 'floyd-steinberg';

export interface PaletteData {
  name: string;
  colors: RGB[];
}

export interface PreprocessParams {
  preScalePct: number; // 25 to 200 (100 = original)
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  sharpen: number; // 0 to 100
}

export type BackgroundRemovalMode = 'flood-fill' | 'global';

export interface BackgroundParams {
  enabled: boolean;
  keyColor: RGB | null;
  mode: BackgroundRemovalMode;
  tolerance: number; // 0 to 100
  defringePasses: number; // 0 to 2
  despeckle: boolean;
}

export type OutlineColorMode = 'black' | 'custom' | 'palette-dark';

export interface OutlineParams {
  enabled: boolean;
  connectivity: 4 | 8;
  mode: OutlineColorMode;
  customColor: RGB;
}

export interface PipelineParams {
  enabled: boolean;
  preprocess: PreprocessParams;
  pixelSize: number; // 1 to 32
  sampleOffsetX: number;
  sampleOffsetY: number;
  alphaCutoffEnabled: boolean;
  alphaCutoff: number; // 0 to 255
  background: BackgroundParams;
  outline: OutlineParams;
  effects?: EffectsParams;
  colorSpace: ColorSpace;
  quantizeAlgorithm: QuantizeAlgorithm;
  maxColors: number; // 2 to 128
  preserveOriginalPalette: boolean;
  lockedPalette: RGB[] | null;
  swapPalette: RGB[] | null;
  ditherMethod: DitherMethod;
  ditherIntensity: number; // 0 to 100
}

export interface PipelineResult {
  logicalBuffer: PixelBuffer;
  palette: RGB[];
  durationMs: number;
}

export interface AutoGridResult {
  pixelSize: number;
  offsetX: number;
  offsetY: number;
  confidence: number;
}
