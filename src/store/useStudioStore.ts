import { create } from 'zustand';
import type { EffectsParams } from '@/pixel-engine/effects';
import { hexToRgb } from '@/pixel-engine/palettes';
import type {
  BackgroundParams,
  OutlineParams,
  PipelineParams,
  PreprocessParams,
  RGB
} from '@/pixel-engine/types';
import type { GridConfig, LoadedImage, ViewMode } from '@/types/studio';

export type StudioTool =
  | 'pan'
  | 'eyedropper-bg'
  | 'pencil'
  | 'eraser'
  | 'bucket'
  | 'wand'
  | 'select-color'
  | 'eyedropper-paint';

export interface TouchupPixel {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface TouchupDelta {
  index: number;
  prev: TouchupPixel | undefined;
  next: TouchupPixel | undefined;
}

export interface ProcessedOutput {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  palette: RGB[];
  durationMs: number;
}

export interface PipelineSnapshot {
  id: string;
  label: string;
  params: PipelineParams;
  lockedPaletteName: string | null;
  swapPaletteName: string | null;
}

const DEFAULT_PREPROCESS: PreprocessParams = {
  preScalePct: 100,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpen: 0
};

const DEFAULT_BACKGROUND: BackgroundParams = {
  enabled: false,
  keyColor: null,
  mode: 'flood-fill',
  tolerance: 14,
  defringePasses: 1,
  despeckle: true
};

const DEFAULT_OUTLINE: OutlineParams = {
  enabled: false,
  connectivity: 4,
  mode: 'black',
  customColor: { r: 0, g: 0, b: 0 }
};

const DEFAULT_EFFECTS: EffectsParams = {
  shadow: {
    enabled: false,
    opacity: 45,
    offsetY: 0,
    widthScale: 80,
    heightPx: 4
  },
  reflection: {
    enabled: false,
    opacity: 40,
    gapY: 1,
    ripple: true
  }
};

export const DEFAULT_PIPELINE: PipelineParams = {
  enabled: true,
  preprocess: { ...DEFAULT_PREPROCESS },
  pixelSize: 4,
  sampleOffsetX: 0,
  sampleOffsetY: 0,
  alphaCutoffEnabled: true,
  alphaCutoff: 128,
  background: { ...DEFAULT_BACKGROUND },
  outline: { ...DEFAULT_OUTLINE },
  effects: {
    shadow: { ...DEFAULT_EFFECTS.shadow },
    reflection: { ...DEFAULT_EFFECTS.reflection }
  },
  colorSpace: 'oklab',
  quantizeAlgorithm: 'median-cut',
  maxColors: 16,
  preserveOriginalPalette: false,
  lockedPalette: null,
  swapPalette: null,
  ditherMethod: 'none',
  ditherIntensity: 60
};

function clonePipeline(p: PipelineParams): PipelineParams {
  return {
    ...p,
    preprocess: { ...p.preprocess },
    background: {
      ...p.background,
      keyColor: p.background.keyColor ? { ...p.background.keyColor } : null
    },
    outline: {
      ...p.outline,
      customColor: { ...p.outline.customColor }
    },
    effects: p.effects
      ? {
          shadow: { ...p.effects.shadow },
          reflection: { ...p.effects.reflection }
        }
      : {
          shadow: { ...DEFAULT_EFFECTS.shadow },
          reflection: { ...DEFAULT_EFFECTS.reflection }
        },
    lockedPalette: p.lockedPalette ? [...p.lockedPalette] : null,
    swapPalette: p.swapPalette ? [...p.swapPalette] : null
  };
}

interface StudioState {
  image: LoadedImage | null;
  zoom: number;
  pan: { x: number; y: number };
  viewMode: ViewMode;
  splitPosition: number;
  showCheckerboard: boolean;
  grid: GridConfig;

  activeTool: StudioTool;
  brushColor: string;
  brushSize: number;
  selection: Set<number>;
  selectionTolerance: number;
  touchupEdits: Record<number, TouchupPixel>;
  touchupDimensions: { width: number; height: number } | null;
  undoStack: TouchupDelta[][];
  redoStack: TouchupDelta[][];

  pipeline: PipelineParams;
  lockedPaletteName: string | null;
  swapPaletteName: string | null;
  processed: ProcessedOutput | null;
  isProcessing: boolean;
  snapshots: PipelineSnapshot[];

  setImage: (image: LoadedImage) => void;
  clearImage: () => void;
  setZoom: (zoom: number) => void;
  setPan: (pan: { x: number; y: number }) => void;
  panBy: (dx: number, dy: number) => void;
  resetView: () => void;
  setViewMode: (mode: ViewMode) => void;
  setSplitPosition: (pos: number) => void;
  setShowCheckerboard: (show: boolean) => void;
  updateGrid: (patch: Partial<GridConfig>) => void;

  setActiveTool: (tool: StudioTool) => void;
  setBrushColor: (hex: string) => void;
  setBrushSize: (size: number) => void;
  setSelection: (indices: Set<number>) => void;
  clearSelection: () => void;
  invertSelection: () => void;
  setSelectionTolerance: (tol: number) => void;
  deleteSelection: () => void;
  fillSelectionWithBrush: () => void;
  applyTouchupPixel: (index: number, pixel: TouchupPixel) => void;
  applyTouchupBatch: (entries: Array<{ index: number; pixel: TouchupPixel }>) => void;
  commitTouchupStroke: (deltas: TouchupDelta[]) => void;
  undoTouchup: () => void;
  redoTouchup: () => void;
  clearTouchups: () => void;

  updatePipeline: (patch: Partial<PipelineParams>) => void;
  updatePreprocess: (patch: Partial<PreprocessParams>) => void;
  resetPreprocess: () => void;
  updateBackground: (patch: Partial<BackgroundParams>) => void;
  updateOutline: (patch: Partial<OutlineParams>) => void;
  updateEffects: (patch: Partial<EffectsParams>) => void;
  setLockedPalette: (colors: RGB[] | null, name: string | null) => void;
  setSwapPalette: (colors: RGB[] | null, name: string | null) => void;
  setProcessed: (output: ProcessedOutput | null) => void;
  setIsProcessing: (processing: boolean) => void;
  saveSnapshot: (slotIndex: number) => void;
  applySnapshot: (slotIndex: number) => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 32;

export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export const useStudioStore = create<StudioState>((set, get) => ({
  image: null,
  zoom: 1,
  pan: { x: 0, y: 0 },
  viewMode: 'side-by-side',
  splitPosition: 0.5,
  showCheckerboard: true,
  grid: {
    enabled: false,
    size: 64,
    unit: 'logical',
    offsetX: 0,
    offsetY: 0,
    color: '#38bdf8',
    opacity: 0.55
  },

  activeTool: 'pan',
  brushColor: '#ffffff',
  brushSize: 1,
  selection: new Set<number>(),
  selectionTolerance: 5,
  touchupEdits: {},
  touchupDimensions: null,
  undoStack: [],
  redoStack: [],

  pipeline: clonePipeline(DEFAULT_PIPELINE),
  lockedPaletteName: null,
  swapPaletteName: null,
  processed: null,
  isProcessing: false,
  snapshots: [],

  setImage: (nextImage) => {
    const prev = get().image;
    if (prev?.objectUrl && prev.objectUrl !== nextImage.objectUrl) {
      URL.revokeObjectURL(prev.objectUrl);
    }
    set({
      image: nextImage,
      processed: null,
      pan: { x: 0, y: 0 },
      zoom: 1,
      touchupEdits: {},
      touchupDimensions: null,
      undoStack: [],
      redoStack: []
    });
  },

  clearImage: () => {
    const prev = get().image;
    if (prev?.objectUrl) {
      URL.revokeObjectURL(prev.objectUrl);
    }
    set({
      image: null,
      processed: null,
      pan: { x: 0, y: 0 },
      zoom: 1,
      touchupEdits: {},
      touchupDimensions: null,
      undoStack: [],
      redoStack: []
    });
  },

  setZoom: (zoom) => set({ zoom: clampZoom(zoom) }),

  setPan: (pan) => set({ pan }),

  panBy: (dx, dy) =>
    set((state) => ({
      pan: { x: state.pan.x + dx, y: state.pan.y + dy }
    })),

  resetView: () => set({ zoom: 1, pan: { x: 0, y: 0 } }),

  setViewMode: (viewMode) => set({ viewMode }),

  setSplitPosition: (pos) =>
    set({ splitPosition: Math.min(0.98, Math.max(0.02, pos)) }),

  setShowCheckerboard: (showCheckerboard) => set({ showCheckerboard }),

  updateGrid: (patch) =>
    set((state) => ({
      grid: { ...state.grid, ...patch }
    })),

  setActiveTool: (activeTool) => set({ activeTool }),

  setBrushColor: (brushColor) => set({ brushColor }),

  setBrushSize: (brushSize) => set({ brushSize: Math.max(1, Math.min(4, brushSize)) }),

  setSelection: (selection) => set({ selection }),

  clearSelection: () => set({ selection: new Set<number>() }),

  invertSelection: () => {
    const { processed, selection } = get();
    if (!processed) return;
    const total = processed.width * processed.height;
    const next = new Set<number>();
    for (let i = 0; i < total; i++) {
      if (!selection.has(i)) next.add(i);
    }
    set({ selection: next });
  },

  setSelectionTolerance: (tol) =>
    set({ selectionTolerance: Math.max(0, Math.min(20, tol)) }),

  deleteSelection: () => {
    const { selection, touchupEdits, undoStack } = get();
    if (selection.size === 0) return;
    const nextEdits = { ...touchupEdits };
    const deltas: TouchupDelta[] = [];
    const clearPx: TouchupPixel = { r: 0, g: 0, b: 0, a: 0 };
    for (const idx of selection) {
      deltas.push({ index: idx, prev: touchupEdits[idx], next: clearPx });
      nextEdits[idx] = clearPx;
    }
    set({
      touchupEdits: nextEdits,
      undoStack: [...undoStack.slice(-49), deltas],
      redoStack: []
    });
  },

  fillSelectionWithBrush: () => {
    const { selection, brushColor, touchupEdits, undoStack } = get();
    if (selection.size === 0) return;
    const rgb = hexToRgb(brushColor) ?? { r: 255, g: 255, b: 255 };
    const fillPx: TouchupPixel = { r: rgb.r, g: rgb.g, b: rgb.b, a: 255 };
    const nextEdits = { ...touchupEdits };
    const deltas: TouchupDelta[] = [];
    for (const idx of selection) {
      deltas.push({ index: idx, prev: touchupEdits[idx], next: fillPx });
      nextEdits[idx] = fillPx;
    }
    set({
      touchupEdits: nextEdits,
      undoStack: [...undoStack.slice(-49), deltas],
      redoStack: []
    });
  },

  applyTouchupPixel: (index, pixel) =>
    set((state) => ({
      touchupEdits: { ...state.touchupEdits, [index]: pixel }
    })),

  applyTouchupBatch: (entries) =>
    set((state) => {
      if (entries.length === 0) return state;
      const next = { ...state.touchupEdits };
      for (const e of entries) {
        next[e.index] = e.pixel;
      }
      return { touchupEdits: next };
    }),

  commitTouchupStroke: (deltas) => {
    if (deltas.length === 0) return;
    set((state) => ({
      undoStack: [...state.undoStack.slice(-49), deltas],
      redoStack: []
    }));
  },

  undoTouchup: () => {
    const { undoStack, redoStack, touchupEdits } = get();
    if (undoStack.length === 0) return;
    const stroke = undoStack[undoStack.length - 1];
    const nextEdits = { ...touchupEdits };
    for (let i = stroke.length - 1; i >= 0; i--) {
      const d = stroke[i];
      if (d.prev === undefined) {
        delete nextEdits[d.index];
      } else {
        nextEdits[d.index] = d.prev;
      }
    }
    set({
      touchupEdits: nextEdits,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, stroke]
    });
  },

  redoTouchup: () => {
    const { undoStack, redoStack, touchupEdits } = get();
    if (redoStack.length === 0) return;
    const stroke = redoStack[redoStack.length - 1];
    const nextEdits = { ...touchupEdits };
    for (let i = 0; i < stroke.length; i++) {
      const d = stroke[i];
      if (d.next === undefined) {
        delete nextEdits[d.index];
      } else {
        nextEdits[d.index] = d.next;
      }
    }
    set({
      touchupEdits: nextEdits,
      redoStack: redoStack.slice(0, -1),
      undoStack: [...undoStack, stroke]
    });
  },

  clearTouchups: () =>
    set({
      touchupEdits: {},
      undoStack: [],
      redoStack: []
    }),

  updatePipeline: (patch) =>
    set((state) => ({
      pipeline: { ...state.pipeline, ...patch }
    })),

  updatePreprocess: (patch) =>
    set((state) => ({
      pipeline: {
        ...state.pipeline,
        preprocess: { ...state.pipeline.preprocess, ...patch }
      }
    })),

  resetPreprocess: () =>
    set((state) => ({
      pipeline: {
        ...state.pipeline,
        preprocess: { ...DEFAULT_PREPROCESS }
      }
    })),

  updateBackground: (patch) =>
    set((state) => ({
      pipeline: {
        ...state.pipeline,
        background: { ...state.pipeline.background, ...patch }
      }
    })),

  updateOutline: (patch) =>
    set((state) => ({
      pipeline: {
        ...state.pipeline,
        outline: { ...state.pipeline.outline, ...patch }
      }
    })),

  updateEffects: (patch) =>
    set((state) => {
      const cur = state.pipeline.effects ?? DEFAULT_EFFECTS;
      return {
        pipeline: {
          ...state.pipeline,
          effects: {
            shadow: patch.shadow ? { ...cur.shadow, ...patch.shadow } : cur.shadow,
            reflection: patch.reflection
              ? { ...cur.reflection, ...patch.reflection }
              : cur.reflection
          }
        }
      };
    }),

  setLockedPalette: (colors, name) =>
    set((state) => ({
      pipeline: {
        ...state.pipeline,
        lockedPalette: colors,
        ...(colors ? { preserveOriginalPalette: false } : {})
      },
      lockedPaletteName: name
    })),

  setSwapPalette: (colors, name) =>
    set((state) => ({
      pipeline: { ...state.pipeline, swapPalette: colors },
      swapPaletteName: name
    })),

  setProcessed: (processed) => {
    const prevDims = get().touchupDimensions;
    if (
      processed &&
      prevDims &&
      (prevDims.width !== processed.width || prevDims.height !== processed.height)
    ) {
      set({
        processed,
        touchupDimensions: { width: processed.width, height: processed.height },
        touchupEdits: {},
        selection: new Set<number>(),
        undoStack: [],
        redoStack: []
      });
    } else {
      set({
        processed,
        touchupDimensions: processed
          ? { width: processed.width, height: processed.height }
          : null
      });
    }
  },

  setIsProcessing: (isProcessing) => set({ isProcessing }),

  saveSnapshot: (slotIndex) => {
    const { pipeline, lockedPaletteName, swapPaletteName, snapshots } = get();
    const next = [...snapshots];
    next[slotIndex] = {
      id: `snap-${slotIndex}`,
      label: `V${slotIndex + 1}`,
      params: clonePipeline(pipeline),
      lockedPaletteName,
      swapPaletteName
    };
    set({ snapshots: next });
  },

  applySnapshot: (slotIndex) => {
    const snap = get().snapshots[slotIndex];
    if (!snap) return;
    set({
      pipeline: clonePipeline(snap.params),
      lockedPaletteName: snap.lockedPaletteName,
      swapPaletteName: snap.swapPaletteName
    });
  }
}));
