import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Boxes,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Droplets,
  Eraser,
  Film,
  FolderKanban,
  Grid3X3,
  Hand,
  Layers,
  Lock,
  Mountain,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Wand2
} from 'lucide-react';
import {
  BUILTIN_PALETTES,
  generateColorRamp,
  hexToRgb,
  parseGplPalette,
  parseHexPalette,
  rgbToHex,
  serializeGplPalette
} from '@/pixel-engine/palettes';
import { saveTextFile } from '@/utils/exportFiles';
import type {
  BackgroundRemovalMode,
  ColorSpace,
  DitherMethod,
  OutlineColorMode,
  QuantizeAlgorithm
} from '@/pixel-engine/types';
import { useStudioStore } from '@/store/useStudioStore';
import type { GridSize, GridUnit } from '@/types/studio';

interface ControlSidebarProps {
  onAutoGrid: () => Promise<{ pixelSize: number; offsetX: number; offsetY: number; confidence: number } | null>;
  onOpenTilesetModal: () => void;
  onOpenPropsModal: () => void;
  onOpenAnimationModal: () => void;
  onOpenParallaxModal: () => void;
  onOpenBatchModal: () => void;
}

const GRID_SIZES: GridSize[] = [16, 32, 64];
const COLOR_COUNTS = [4, 8, 16, 32, 64, 128];

const Section: React.FC<{
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, icon, defaultOpen = false, rightSlot, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-slate-800/80 pb-3">
      <div className="flex items-center justify-between py-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300 hover:text-white cursor-pointer"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5 text-slate-500" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-500" />}
          {icon}
          <span>{title}</span>
        </button>
        {rightSlot}
      </div>
      {open && <div className="mt-2 space-y-2.5">{children}</div>}
    </section>
  );
};

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  onAutoGrid,
  onOpenTilesetModal,
  onOpenPropsModal,
  onOpenAnimationModal,
  onOpenParallaxModal,
  onOpenBatchModal
}) => {
  const image = useStudioStore((s) => s.image);
  const grid = useStudioStore((s) => s.grid);
  const showCheckerboard = useStudioStore((s) => s.showCheckerboard);
  const pipeline = useStudioStore((s) => s.pipeline);
  const lockedPaletteName = useStudioStore((s) => s.lockedPaletteName);
  const swapPaletteName = useStudioStore((s) => s.swapPaletteName);
  const processed = useStudioStore((s) => s.processed);
  const snapshots = useStudioStore((s) => s.snapshots);

  const resetView = useStudioStore((s) => s.resetView);
  const setShowCheckerboard = useStudioStore((s) => s.setShowCheckerboard);
  const updateGrid = useStudioStore((s) => s.updateGrid);
  const updatePipeline = useStudioStore((s) => s.updatePipeline);
  const updatePreprocess = useStudioStore((s) => s.updatePreprocess);
  const resetPreprocess = useStudioStore((s) => s.resetPreprocess);
  const updateBackground = useStudioStore((s) => s.updateBackground);
  const updateOutline = useStudioStore((s) => s.updateOutline);
  const updateEffects = useStudioStore((s) => s.updateEffects);
  const activeTool = useStudioStore((s) => s.activeTool);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const brushColor = useStudioStore((s) => s.brushColor);
  const setBrushColor = useStudioStore((s) => s.setBrushColor);
  const brushSize = useStudioStore((s) => s.brushSize);
  const setBrushSize = useStudioStore((s) => s.setBrushSize);
  const selection = useStudioStore((s) => s.selection);
  const selectionTolerance = useStudioStore((s) => s.selectionTolerance);
  const setSelectionTolerance = useStudioStore((s) => s.setSelectionTolerance);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const invertSelection = useStudioStore((s) => s.invertSelection);
  const deleteSelection = useStudioStore((s) => s.deleteSelection);
  const fillSelectionWithBrush = useStudioStore((s) => s.fillSelectionWithBrush);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const undoTouchup = useStudioStore((s) => s.undoTouchup);
  const redoTouchup = useStudioStore((s) => s.redoTouchup);
  const clearTouchups = useStudioStore((s) => s.clearTouchups);
  const setLockedPalette = useStudioStore((s) => s.setLockedPalette);
  const setSwapPalette = useStudioStore((s) => s.setSwapPalette);
  const saveSnapshot = useStudioStore((s) => s.saveSnapshot);
  const applySnapshot = useStudioStore((s) => s.applySnapshot);

  const gplLockInputRef = useRef<HTMLInputElement>(null);
  const gplSwapInputRef = useRef<HTMLInputElement>(null);
  const [hexInput, setHexInput] = useState('');
  const [showHexBox, setShowHexBox] = useState(false);
  const [editingSwatchIdx, setEditingSwatchIdx] = useState<number | null>(null);
  const [autoGridStatus, setAutoGridStatus] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const resizeRef = useRef<{ active: boolean; startX: number; startW: number }>({
    active: false,
    startX: 0,
    startW: 320
  });

  const handleGplUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'lock' | 'swap'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseGplPalette(text, file.name.replace(/\.gpl$/i, ''));
    if (parsed.colors.length === 0) return;

    if (target === 'lock') {
      setLockedPalette(parsed.colors, parsed.name);
    } else {
      setSwapPalette(parsed.colors, parsed.name);
    }
  };

  const handleApplyHex = () => {
    const colors = parseHexPalette(hexInput);
    if (colors.length > 0) {
      setLockedPalette(colors, `HEX (${colors.length})`);
      setShowHexBox(false);
    }
  };

  const handleAutoGrid = async () => {
    const res = await onAutoGrid();
    if (!res) return;
    setAutoGridStatus(
      `Detectado: ${res.pixelSize}px (offset ${res.offsetX},${res.offsetY} · ${Math.round(res.confidence * 100)}%)`
    );
  };

  const activePalette = processed?.palette ?? [];

  return (
    <aside
      style={{ width: `${sidebarWidth}px` }}
      className="relative flex shrink-0 flex-col border-l border-slate-800/90 bg-[#181c24] text-xs"
    >
      {/* Left Resize Handle */}
      <div
        title="Arrastra para ajustar el ancho de la barra"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          resizeRef.current = {
            active: true,
            startX: e.clientX,
            startW: sidebarWidth
          };
        }}
        onPointerMove={(e) => {
          if (!resizeRef.current.active) return;
          const dx = resizeRef.current.startX - e.clientX;
          setSidebarWidth(Math.max(260, Math.min(560, resizeRef.current.startW + dx)));
        }}
        onPointerUp={(e) => {
          resizeRef.current.active = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        className="absolute top-0 bottom-0 left-0 z-20 w-1.5 -ml-0.5 cursor-ew-resize hover:bg-sky-500/40 transition-colors"
      />
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800/90 px-4">
        <div className="flex items-center gap-2 font-semibold text-slate-200">
          <Sliders className="h-4 w-4 text-sky-400" />
          <span>Inspector</span>
        </div>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <span className="text-[0.78rem] text-slate-400">Motor</span>
          <input
            type="checkbox"
            checked={pipeline.enabled}
            onChange={(e) => updatePipeline({ enabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-sky-500"
          />
        </label>
      </div>

      {/* Snapshots Bar */}
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#14171f] px-4 py-2">
        <span className="flex items-center gap-1 text-[0.78rem] text-slate-400">
          <Bookmark className="h-3 w-3 text-sky-400" />
          Variantes:
        </span>
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((slot) => {
            const exists = Boolean(snapshots[slot]);
            return (
              <div key={slot} className="flex items-center rounded border border-slate-700/80 bg-[#181c24] overflow-hidden">
                <button
                  type="button"
                  disabled={!exists}
                  onClick={() => applySnapshot(slot)}
                  title={exists ? `Cargar Variante ${slot + 1}` : 'Vacío'}
                  className="px-2 py-0.5 font-mono text-[0.78rem] text-slate-200 hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                >
                  V{slot + 1}
                </button>
                <button
                  type="button"
                  disabled={!image}
                  onClick={() => saveSnapshot(slot)}
                  title={`Guardar estado actual en V${slot + 1}`}
                  className="border-l border-slate-700/80 px-1.5 py-0.5 text-[0.72rem] text-sky-400 hover:bg-sky-500/20 disabled:opacity-35 cursor-pointer"
                >
                  +
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {/* 1. Pre-processing */}
        <Section
          title="Pre-procesamiento"
          icon={<Sun className="h-3.5 w-3.5 text-amber-400" />}
          defaultOpen={false}
          rightSlot={
            <button
              type="button"
              onClick={resetPreprocess}
              className="text-[0.78rem] text-slate-400 hover:text-slate-200 cursor-pointer"
              title="Restablecer ajustes de color"
            >
              Reset
            </button>
          }
        >
          <div className="space-y-2 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <label className="block space-y-0.5 pb-1 border-b border-slate-800/80">
              <div className="flex justify-between text-[0.78rem] text-slate-300">
                <span>Escala previa (antes de pixelar)</span>
                <span className="font-mono text-sky-300">
                  {pipeline.preprocess.preScalePct}%
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={200}
                step={1}
                value={pipeline.preprocess.preScalePct}
                onChange={(e) =>
                  updatePreprocess({ preScalePct: Number(e.target.value) })
                }
                className="w-full accent-sky-500"
              />
            </label>
            {(
              [
                { key: 'brightness', label: 'Brillo', min: -100, max: 100 },
                { key: 'contrast', label: 'Contraste', min: -100, max: 100 },
                { key: 'saturation', label: 'Saturación', min: -100, max: 100 },
                { key: 'sharpen', label: 'Nitidez (Sharpen)', min: 0, max: 100 }
              ] as const
            ).map((ctrl) => (
              <label key={ctrl.key} className="block space-y-0.5">
                <div className="flex justify-between text-[0.78rem] text-slate-400">
                  <span>{ctrl.label}</span>
                  <span className="font-mono text-slate-300">{pipeline.preprocess[ctrl.key]}</span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  value={pipeline.preprocess[ctrl.key]}
                  onChange={(e) => updatePreprocess({ [ctrl.key]: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
              </label>
            ))}
          </div>
        </Section>

        {/* 2. Pixel Size & Snap */}
        <Section
          title="Pixelación y Rejilla Lógica"
          icon={<Cpu className="h-3.5 w-3.5 text-sky-400" />}
        >
          <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-[0.78rem] text-slate-400">
                <span>Tamaño de píxel lógico</span>
                <span className="font-mono text-sky-300 font-semibold">{pipeline.pixelSize} px</span>
              </div>
              <input
                type="range"
                min={1}
                max={24}
                step={1}
                value={pipeline.pixelSize}
                onChange={(e) => updatePipeline({ pixelSize: Number(e.target.value) })}
                className="w-full accent-sky-500"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="block text-[0.78rem] text-slate-400">Offset X</span>
                <input
                  type="number"
                  min={-16}
                  max={16}
                  value={pipeline.sampleOffsetX}
                  onChange={(e) => updatePipeline({ sampleOffsetX: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                />
              </label>
              <label className="space-y-0.5">
                <span className="block text-[0.78rem] text-slate-400">Offset Y</span>
                <input
                  type="number"
                  min={-16}
                  max={16}
                  value={pipeline.sampleOffsetY}
                  onChange={(e) => updatePipeline({ sampleOffsetY: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={!image}
              onClick={handleAutoGrid}
              className="flex w-full items-center justify-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 py-1.5 text-[0.78rem] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Auto-Detectar Rejilla (Pixel Snap)
            </button>
            {autoGridStatus && (
              <p className="text-[0.72rem] text-slate-400 text-center">{autoGridStatus}</p>
            )}

            <div className="border-t border-slate-800 pt-2 space-y-1.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[0.78rem] text-slate-300">Alfa duro (Alpha Cutoff)</span>
                <input
                  type="checkbox"
                  checked={pipeline.alphaCutoffEnabled}
                  onChange={(e) => updatePipeline({ alphaCutoffEnabled: e.target.checked })}
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
              {pipeline.alphaCutoffEnabled && (
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[0.72rem] text-slate-400">
                    <span>Umbral</span>
                    <span className="font-mono text-slate-300">{pipeline.alphaCutoff}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={254}
                    value={pipeline.alphaCutoff}
                    onChange={(e) => updatePipeline({ alphaCutoff: Number(e.target.value) })}
                    className="w-full accent-sky-500"
                  />
                </label>
              )}
            </div>
          </div>
        </Section>

        {/* 3. Color Quantization & Palettes */}
        <Section
          title="Color y Paletas"
          icon={<Palette className="h-3.5 w-3.5 text-emerald-400" />}
        >
          <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            {/* Algorithm & Color Space */}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[0.78rem] text-slate-400">Cuantización</span>
                <select
                  value={pipeline.quantizeAlgorithm}
                  onChange={(e) =>
                    updatePipeline({ quantizeAlgorithm: e.target.value as QuantizeAlgorithm })
                  }
                  disabled={Boolean(pipeline.lockedPalette) || pipeline.preserveOriginalPalette}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-1 text-[0.78rem] text-slate-200 disabled:opacity-50"
                >
                  <option value="median-cut">Median Cut</option>
                  <option value="kmeans">K-Means</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[0.78rem] text-slate-400">Espacio</span>
                <select
                  value={pipeline.colorSpace}
                  onChange={(e) => updatePipeline({ colorSpace: e.target.value as ColorSpace })}
                  disabled={pipeline.preserveOriginalPalette}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-1 text-[0.78rem] text-slate-200 disabled:opacity-50"
                >
                  <option value="oklab">Oklab (Perceptual)</option>
                  <option value="lab">CIELAB</option>
                  <option value="rgb">RGB</option>
                </select>
              </label>
            </div>

            {/* Preserve Original Palette Toggle */}
            <label className="flex items-center justify-between rounded border border-slate-800 bg-[#181c24] px-2.5 py-1.5 cursor-pointer">
              <span className="text-[0.78rem] text-slate-200">Mantener paleta original</span>
              <input
                type="checkbox"
                checked={pipeline.preserveOriginalPalette}
                onChange={(e) =>
                  updatePipeline({
                    preserveOriginalPalette: e.target.checked,
                    ...(e.target.checked ? { lockedPalette: null } : {})
                  })
                }
                className="h-3.5 w-3.5 accent-sky-500"
              />
            </label>

            {/* Max Colors */}
            <div className="space-y-1">
              <span className="block text-[0.78rem] text-slate-400">Máximo de colores</span>
              <div className="grid grid-cols-6 gap-1">
                {COLOR_COUNTS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={Boolean(pipeline.lockedPalette) || pipeline.preserveOriginalPalette}
                    onClick={() => updatePipeline({ maxColors: count })}
                    className={`rounded border py-1 font-mono text-[0.72rem] transition cursor-pointer disabled:opacity-40 ${
                      pipeline.maxColors === count &&
                      !pipeline.lockedPalette &&
                      !pipeline.preserveOriginalPalette
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-300 font-semibold'
                        : 'border-slate-800 bg-[#181c24] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            {/* Locked Palette */}
            <div className="border-t border-slate-800 pt-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[0.78rem] text-slate-300">
                  <Lock className="h-3 w-3 text-amber-400" />
                  Bloqueo de paleta
                </span>
                {pipeline.lockedPalette && (
                  <button
                    type="button"
                    onClick={() => setLockedPalette(null, null)}
                    className="text-[0.72rem] text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Desbloquear
                  </button>
                )}
              </div>

              <select
                value={lockedPaletteName ?? ''}
                onChange={(e) => {
                  const found = BUILTIN_PALETTES.find((p) => p.name === e.target.value);
                  if (found) setLockedPalette(found.colors, found.name);
                  else setLockedPalette(null, null);
                }}
                className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-[0.78rem] text-slate-200"
              >
                <option value="">-- Automática (sin bloqueo) --</option>
                {BUILTIN_PALETTES.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
                {lockedPaletteName &&
                  !BUILTIN_PALETTES.some((p) => p.name === lockedPaletteName) && (
                    <option value={lockedPaletteName}>{lockedPaletteName}</option>
                  )}
              </select>

              <div className="flex gap-1.5">
                <input
                  ref={gplLockInputRef}
                  type="file"
                  accept=".gpl,.pal,.txt"
                  className="hidden"
                  onChange={(e) => handleGplUpload(e, 'lock')}
                />
                <button
                  type="button"
                  onClick={() => gplLockInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700 bg-[#181c24] py-1 text-[0.78rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-3 w-3" />
                  Importar .gpl
                </button>
                <button
                  type="button"
                  onClick={() => setShowHexBox((v) => !v)}
                  className="flex-1 rounded border border-slate-700 bg-[#181c24] py-1 text-[0.78rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Pegar HEX
                </button>
              </div>

              {showHexBox && (
                <div className="space-y-1.5 pt-1">
                  <textarea
                    rows={2}
                    placeholder="#182329, #306230, #8BAC0F..."
                    value={hexInput}
                    onChange={(e) => setHexInput(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-[#181c24] p-1.5 font-mono text-[0.72rem] text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={handleApplyHex}
                    className="w-full rounded bg-sky-600 py-1 text-[0.78rem] font-medium text-white hover:bg-sky-500 cursor-pointer"
                  >
                    Aplicar HEX
                  </button>
                </div>
              )}
            </div>

            {/* Palette Swap */}
            <div className="border-t border-slate-800 pt-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[0.78rem] text-slate-300">
                  <RefreshCw className="h-3 w-3 text-purple-400" />
                  Palette Swap (por índice)
                </span>
                {pipeline.swapPalette && (
                  <button
                    type="button"
                    onClick={() => setSwapPalette(null, null)}
                    className="text-[0.72rem] text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>

              <div className="flex gap-1.5">
                <select
                  value={swapPaletteName ?? ''}
                  onChange={(e) => {
                    const found = BUILTIN_PALETTES.find((p) => p.name === e.target.value);
                    if (found) setSwapPalette(found.colors, found.name);
                    else setSwapPalette(null, null);
                  }}
                  className="flex-1 rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-[0.78rem] text-slate-200"
                >
                  <option value="">Sin intercambio</option>
                  {BUILTIN_PALETTES.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                  {swapPaletteName &&
                    !BUILTIN_PALETTES.some((p) => p.name === swapPaletteName) && (
                      <option value={swapPaletteName}>{swapPaletteName}</option>
                    )}
                </select>
                <input
                  ref={gplSwapInputRef}
                  type="file"
                  accept=".gpl,.pal,.txt"
                  className="hidden"
                  onChange={(e) => handleGplUpload(e, 'swap')}
                />
                <button
                  type="button"
                  onClick={() => gplSwapInputRef.current?.click()}
                  title="Cargar .gpl para swap"
                  className="rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-[0.78rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  .gpl
                </button>
              </div>
            </div>

            {/* Active Palette Swatches + GPL Exporter & Editor */}
            {activePalette.length > 0 && (
              <div className="border-t border-slate-800 pt-2 space-y-2">
                <div className="flex items-center justify-between text-[0.72rem] text-slate-400">
                  <span>Paleta activa ({activePalette.length})</span>
                  <div className="flex items-center gap-1.5">
                    {!pipeline.lockedPalette && (
                      <button
                        type="button"
                        onClick={() => setLockedPalette([...activePalette], 'Paleta editada')}
                        className="text-sky-400 hover:text-sky-300 cursor-pointer"
                        title="Bloquear esta paleta para editar sus colores"
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const name = lockedPaletteName || (image?.fileName ?? 'palette').replace(/\.[^.]+$/, '');
                        const gpl = serializeGplPalette(name, activePalette);
                        await saveTextFile(gpl, `${name}.gpl`, 'gpl', 'Paleta GIMP/Aseprite', 'Exportar paleta .gpl');
                      }}
                      className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      title="Exportar paleta a .gpl (Aseprite/GIMP)"
                    >
                      <Download className="h-3 w-3" />
                      .gpl
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1">
                  {activePalette.slice(0, 128).map((c, idx) => {
                    const hex = rgbToHex(c);
                    return (
                      <button
                        key={`${hex}-${idx}`}
                        type="button"
                        title={pipeline.lockedPalette ? `${hex} (clic para editar)` : hex}
                        onClick={() => {
                          if (!pipeline.lockedPalette) return;
                          setEditingSwatchIdx((cur) => (cur === idx ? null : idx));
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-3.5 w-3.5 rounded-[2px] border ${
                          editingSwatchIdx === idx
                            ? 'border-white ring-1 ring-sky-400 scale-110'
                            : 'border-white/15'
                        } ${pipeline.lockedPalette ? 'cursor-pointer' : 'cursor-default'}`}
                      />
                    );
                  })}
                </div>

                {pipeline.lockedPalette && editingSwatchIdx !== null && pipeline.lockedPalette[editingSwatchIdx] && (
                  <div className="flex items-center justify-between gap-1.5 rounded border border-slate-700 bg-[#181c24] p-1.5">
                    <input
                      type="color"
                      value={rgbToHex(pipeline.lockedPalette[editingSwatchIdx])}
                      onChange={(e) => {
                        const rgb = hexToRgb(e.target.value);
                        if (!rgb || !pipeline.lockedPalette) return;
                        const next = [...pipeline.lockedPalette];
                        next[editingSwatchIdx] = rgb;
                        setLockedPalette(next, lockedPaletteName || 'Paleta editada');
                      }}
                      className="h-6 w-8 cursor-pointer rounded border border-slate-700 bg-[#14171f] p-0.5"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!pipeline.lockedPalette) return;
                        const ramp = generateColorRamp(pipeline.lockedPalette[editingSwatchIdx]);
                        setLockedPalette(
                          [...pipeline.lockedPalette, ...ramp],
                          lockedPaletteName || 'Paleta editada'
                        );
                      }}
                      title="Añadir rampa de 5 tonos (sombras y luces)"
                      className="inline-flex items-center gap-0.5 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-[0.72rem] text-amber-300 hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      Rampa
                    </button>
                    <button
                      type="button"
                      disabled={pipeline.lockedPalette.length <= 1}
                      onClick={() => {
                        if (!pipeline.lockedPalette) return;
                        const next = pipeline.lockedPalette.filter((_, i) => i !== editingSwatchIdx);
                        setLockedPalette(next, lockedPaletteName || 'Paleta editada');
                        setEditingSwatchIdx(null);
                      }}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Section>

        {/* 4. Dithering */}
        <Section
          title="Dithering"
          icon={<Sparkles className="h-3.5 w-3.5 text-pink-400" />}
        >
          <div className="space-y-2 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <select
              value={pipeline.ditherMethod}
              onChange={(e) => updatePipeline({ ditherMethod: e.target.value as DitherMethod })}
              className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1.5 text-[0.78rem] text-slate-200"
            >
              <option value="none">Ninguno (Sólido)</option>
              <option value="bayer2x2">Bayer 2×2 (Ordenado)</option>
              <option value="bayer4x4">Bayer 4×4 (Ordenado)</option>
              <option value="floyd-steinberg">Floyd-Steinberg (Difusión)</option>
            </select>

            {pipeline.ditherMethod !== 'none' && (
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[0.78rem] text-slate-400">
                  <span>Intensidad</span>
                  <span className="font-mono text-slate-300">{pipeline.ditherIntensity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pipeline.ditherIntensity}
                  onChange={(e) => updatePipeline({ ditherIntensity: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
              </label>
            )}
          </div>
        </Section>

        {/* 5. Background Removal & Edge Cleanup */}
        <Section
          title="Fondo y Bordes"
          icon={<Scissors className="h-3.5 w-3.5 text-cyan-400" />}
          rightSlot={
            <input
              type="checkbox"
              checked={pipeline.background.enabled}
              onChange={(e) => updateBackground({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 accent-sky-500 cursor-pointer"
              title="Activar eliminación de fondo"
            />
          }
        >
          <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!image}
                onClick={() =>
                  setActiveTool(activeTool === 'eyedropper-bg' ? 'pan' : 'eyedropper-bg')
                }
                className={`flex flex-1 items-center justify-center gap-1.5 rounded border py-1.5 text-[0.78rem] font-medium transition cursor-pointer disabled:opacity-40 ${
                  activeTool === 'eyedropper-bg'
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#181c24] text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Pipette className="h-3.5 w-3.5" />
                {activeTool === 'eyedropper-bg' ? 'Haz clic en Original...' : 'Capturar fondo'}
              </button>

              <input
                type="color"
                value={
                  pipeline.background.keyColor
                    ? rgbToHex(pipeline.background.keyColor)
                    : '#182329'
                }
                onChange={(e) => {
                  const rgb = hexToRgb(e.target.value);
                  if (rgb) updateBackground({ enabled: true, keyColor: rgb });
                }}
                title="Color clave de fondo"
                className="h-7 w-9 cursor-pointer rounded border border-slate-700 bg-[#181c24] p-0.5"
              />
            </div>

            {pipeline.background.keyColor && (
              <div className="flex justify-between text-[0.72rem] text-slate-400">
                <span>Color clave:</span>
                <span className="font-mono text-slate-200">
                  {rgbToHex(pipeline.background.keyColor)}
                </span>
              </div>
            )}

            <label className="block space-y-1">
              <span className="block text-[0.78rem] text-slate-400">Modo de eliminación</span>
              <select
                value={pipeline.background.mode}
                onChange={(e) =>
                  updateBackground({ mode: e.target.value as BackgroundRemovalMode })
                }
                className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-[0.78rem] text-slate-200"
              >
                <option value="flood-fill">Flood-Fill desde bordes (seguro)</option>
                <option value="global">Global (Chroma Key completo)</option>
              </select>
            </label>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[0.78rem] text-slate-400">
                <span>Tolerancia cromática</span>
                <span className="font-mono text-slate-300">
                  {Math.min(20, pipeline.background.tolerance)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={0.5}
                value={Math.min(20, pipeline.background.tolerance)}
                onChange={(e) => updateBackground({ tolerance: Number(e.target.value) })}
                className="w-full accent-sky-500"
              />
            </label>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[0.78rem] text-slate-400">
                <span>Limpieza de halos (De-fringe)</span>
                <span className="font-mono text-slate-300">
                  {pipeline.background.defringePasses}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={1}
                value={pipeline.background.defringePasses}
                onChange={(e) => updateBackground({ defringePasses: Number(e.target.value) })}
                className="w-full accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[0.78rem] text-slate-300">Eliminar píxeles sueltos (Despeckle)</span>
              <input
                type="checkbox"
                checked={pipeline.background.despeckle}
                onChange={(e) => updateBackground({ despeckle: e.target.checked })}
                className="h-3.5 w-3.5 accent-sky-500"
              />
            </label>
          </div>
        </Section>

        {/* 6. Auto-Outline */}
        <Section
          title="Contorno Automático"
          icon={<Square className="h-3.5 w-3.5 text-orange-400" />}
          defaultOpen={false}
          rightSlot={
            <input
              type="checkbox"
              checked={pipeline.outline.enabled}
              onChange={(e) => updateOutline({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 accent-sky-500 cursor-pointer"
              title="Activar contorno de 1px"
            />
          }
        >
          <div className="space-y-2 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[0.78rem] text-slate-400">Conectividad</span>
                <select
                  value={pipeline.outline.connectivity}
                  onChange={(e) =>
                    updateOutline({ connectivity: Number(e.target.value) as 4 | 8 })
                  }
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-1 text-[0.78rem] text-slate-200"
                >
                  <option value={4}>4 direcciones</option>
                  <option value={8}>8 direcciones</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[0.78rem] text-slate-400">Color</span>
                <select
                  value={pipeline.outline.mode}
                  onChange={(e) =>
                    updateOutline({ mode: e.target.value as OutlineColorMode })
                  }
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-1 text-[0.78rem] text-slate-200"
                >
                  <option value="black">Negro (#000)</option>
                  <option value="palette-dark">Oscuro paleta</option>
                  <option value="custom">Personalizado</option>
                </select>
              </label>
            </div>

            {pipeline.outline.mode === 'custom' && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[0.78rem] text-slate-400">Color personalizado</span>
                <input
                  type="color"
                  value={rgbToHex(pipeline.outline.customColor)}
                  onChange={(e) => {
                    const rgb = hexToRgb(e.target.value);
                    if (rgb) updateOutline({ customColor: rgb });
                  }}
                  className="h-6 w-10 cursor-pointer rounded border border-slate-700 bg-[#181c24] p-0.5"
                />
              </div>
            )}
          </div>
        </Section>

        {/* 6.5 Shadows & Water Reflections */}
        <Section
          title="Sombras y Reflejos"
          icon={<Droplets className="h-3.5 w-3.5 text-indigo-400" />}
        >
          <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <div className="space-y-1.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[0.78rem] font-medium text-slate-200">Sombra de suelo</span>
                <input
                  type="checkbox"
                  checked={pipeline.effects?.shadow.enabled ?? false}
                  onChange={(e) =>
                    updateEffects({
                      shadow: {
                        ...(pipeline.effects?.shadow ?? {
                          opacity: 45,
                          offsetY: 0,
                          widthScale: 80,
                          heightPx: 4
                        }),
                        enabled: e.target.checked
                      }
                    })
                  }
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
              {pipeline.effects?.shadow.enabled && (
                <div className="space-y-1.5 pl-1 border-l-2 border-slate-800">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Opacidad</span>
                      <span className="font-mono">{pipeline.effects.shadow.opacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={pipeline.effects.shadow.opacity}
                      onChange={(e) =>
                        updateEffects({
                          shadow: { ...pipeline.effects!.shadow, opacity: Number(e.target.value) }
                        })
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Ancho (%)</span>
                      <input
                        type="number"
                        min={20}
                        max={140}
                        value={pipeline.effects.shadow.widthScale}
                        onChange={(e) =>
                          updateEffects({
                            shadow: {
                              ...pipeline.effects!.shadow,
                              widthScale: Number(e.target.value) || 80
                            }
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-0.5 font-mono text-[0.78rem] text-slate-200"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Offset Y</span>
                      <input
                        type="number"
                        min={-8}
                        max={16}
                        value={pipeline.effects.shadow.offsetY}
                        onChange={(e) =>
                          updateEffects({
                            shadow: {
                              ...pipeline.effects!.shadow,
                              offsetY: Number(e.target.value) || 0
                            }
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-[#181c24] px-1.5 py-0.5 font-mono text-[0.78rem] text-slate-200"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5 border-t border-slate-800 pt-2">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[0.78rem] font-medium text-slate-200">Reflejo agua/hielo</span>
                <input
                  type="checkbox"
                  checked={pipeline.effects?.reflection.enabled ?? false}
                  onChange={(e) =>
                    updateEffects({
                      reflection: {
                        ...(pipeline.effects?.reflection ?? {
                          opacity: 40,
                          gapY: 1,
                          ripple: true
                        }),
                        enabled: e.target.checked
                      }
                    })
                  }
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
              {pipeline.effects?.reflection.enabled && (
                <div className="space-y-1.5 pl-1 border-l-2 border-slate-800">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Opacidad</span>
                      <span className="font-mono">{pipeline.effects.reflection.opacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={pipeline.effects.reflection.opacity}
                      onChange={(e) =>
                        updateEffects({
                          reflection: {
                            ...pipeline.effects!.reflection,
                            opacity: Number(e.target.value)
                          }
                        })
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-[0.72rem] text-slate-300">Ondulación (Ripple)</span>
                    <input
                      type="checkbox"
                      checked={pipeline.effects.reflection.ripple}
                      onChange={(e) =>
                        updateEffects({
                          reflection: { ...pipeline.effects!.reflection, ripple: e.target.checked }
                        })
                      }
                      className="h-3 w-3 accent-sky-500"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </Section>

        {/* 7. Quick Touch-up */}
        <Section
          title="Retoque Rápido"
          icon={<Pencil className="h-3.5 w-3.5 text-lime-400" />}
        >
          <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'pan', label: 'Mover', icon: <Hand className="h-3.5 w-3.5" /> },
                  { id: 'pencil', label: 'Lápiz', icon: <Pencil className="h-3.5 w-3.5" /> },
                  { id: 'eraser', label: 'Goma', icon: <Eraser className="h-3.5 w-3.5" /> },
                  { id: 'bucket', label: 'Relleno', icon: <PaintBucket className="h-3.5 w-3.5" /> },
                  { id: 'wand', label: 'Varita', icon: <Wand2 className="h-3.5 w-3.5" /> },
                  {
                    id: 'select-color',
                    label: 'Por color',
                    icon: <Sparkles className="h-3.5 w-3.5" />
                  },
                  {
                    id: 'eyedropper-paint',
                    label: 'Color',
                    icon: <Pipette className="h-3.5 w-3.5" />
                  }
                ] as const
              ).map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded border py-1.5 text-[0.72rem] transition cursor-pointer ${
                    activeTool === tool.id
                      ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-[#181c24] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tool.icon}
                  <span>{tool.label}</span>
                </button>
              ))}
            </div>

            {/* Selection Tolerance & Actions */}
            {(activeTool === 'wand' || activeTool === 'select-color' || selection.size > 0) && (
              <div className="space-y-2 rounded border border-sky-500/30 bg-sky-950/20 p-2">
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[0.72rem] text-slate-300">
                    <span>Tolerancia selección</span>
                    <span className="font-mono text-sky-300">{selectionTolerance}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={0.5}
                    value={selectionTolerance}
                    onChange={(e) => setSelectionTolerance(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </label>

                {selection.size > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[0.72rem] text-sky-300">
                      <span>{selection.size} px seleccionados</span>
                      <span className="text-slate-400">Shift+clic suma</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      <button
                        type="button"
                        onClick={deleteSelection}
                        title="Borrar píxeles seleccionados (Supr)"
                        className="rounded border border-rose-500/40 bg-rose-500/15 py-1 text-[0.72rem] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                      >
                        Borrar
                      </button>
                      <button
                        type="button"
                        onClick={fillSelectionWithBrush}
                        title="Rellenar selección con el color activo"
                        className="rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[0.72rem] text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                      >
                        Rellenar
                      </button>
                      <button
                        type="button"
                        onClick={invertSelection}
                        title="Invertir selección"
                        className="rounded border border-slate-700 bg-[#181c24] py-1 text-[0.72rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                      >
                        Invertir
                      </button>
                      <button
                        type="button"
                        onClick={clearSelection}
                        title="Deseleccionar (Esc)"
                        className="rounded border border-slate-700 bg-[#181c24] py-1 text-[0.72rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[0.72rem] text-slate-400">
                    Haz clic en el lienzo derecho (Shift+clic añade a la selección).
                  </p>
                )}
              </div>
            )}

            {/* Brush Size Selector */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.78rem] text-slate-400">Tamaño:</span>
              <div className="grid flex-1 grid-cols-4 gap-1">
                {[1, 2, 3, 4].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setBrushSize(sz)}
                    className={`rounded border py-0.5 font-mono text-[0.72rem] cursor-pointer ${
                      brushSize === sz
                        ? 'border-sky-500 bg-sky-500/20 text-sky-200 font-semibold'
                        : 'border-slate-800 bg-[#181c24] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sz}px
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={brushColor}
                  onChange={(e) => setBrushColor(e.target.value)}
                  className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-[#181c24] p-0.5"
                />
                <span className="font-mono text-[0.72rem] text-slate-300 uppercase">
                  {brushColor}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={undoTouchup}
                  title="Deshacer (Ctrl+Z)"
                  className="rounded border border-slate-700 bg-[#181c24] p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={redoTouchup}
                  title="Rehacer (Ctrl+Y)"
                  className="rounded border border-slate-700 bg-[#181c24] p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={Object.keys(touchupEdits).length === 0}
                  onClick={clearTouchups}
                  title="Borrar todos los retoques manuales"
                  className="rounded border border-slate-700 bg-[#181c24] p-1 text-rose-400 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Quick Palette Swatches for Instant Selection */}
            {activePalette.length > 0 && (
              <div className="border-t border-slate-800 pt-2">
                <span className="mb-1 block text-[0.72rem] text-slate-400">
                  Paleta rápida (1 clic):
                </span>
                <div className="flex flex-wrap gap-1">
                  {activePalette.slice(0, 32).map((c, idx) => {
                    const hex = rgbToHex(c);
                    const isSelected = brushColor.toUpperCase() === hex;
                    return (
                      <button
                        key={`quick-${hex}-${idx}`}
                        type="button"
                        title={hex}
                        onClick={() => {
                          setBrushColor(hex);
                          if (activeTool === 'pan' || activeTool === 'eraser') {
                            setActiveTool('pencil');
                          }
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-4 w-4 rounded-[2px] border cursor-pointer ${
                          isSelected
                            ? 'border-white ring-1 ring-sky-400 scale-110'
                            : 'border-white/20 hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[0.72rem] text-slate-500">
              Consejo: mantén <kbd className="rounded bg-slate-800 px-1 text-slate-300">Espacio</kbd> o usa clic central para mover el lienzo.
            </p>
          </div>
        </Section>

        {/* 5. Visual Grid & Viewport */}
        <Section
          title="Rejilla Visual y Vista"
          icon={<Grid3X3 className="h-3.5 w-3.5 text-slate-400" />}
          defaultOpen={false}
          rightSlot={
            <button
              type="button"
              disabled={!image}
              onClick={resetView}
              className="inline-flex items-center gap-1 text-[0.78rem] text-slate-400 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Centrar
            </button>
          }
        >
          <div className="space-y-2 rounded-md border border-slate-800 bg-[#13161c] p-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[0.78rem] text-slate-300">Damero transparente</span>
              <input
                type="checkbox"
                checked={showCheckerboard}
                onChange={(e) => setShowCheckerboard(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[0.78rem] text-slate-300">Mostrar rejilla</span>
              <input
                type="checkbox"
                checked={grid.enabled}
                onChange={(e) => updateGrid({ enabled: e.target.checked })}
                className="h-3.5 w-3.5 accent-sky-500"
              />
            </label>

            <div className="grid grid-cols-3 gap-1">
              {GRID_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => updateGrid({ size, enabled: true })}
                  className={`rounded border py-1 font-mono text-[0.78rem] cursor-pointer ${
                    grid.size === size
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                      : 'border-slate-800 bg-[#181c24] text-slate-400'
                  }`}
                >
                  {size}×{size}
                </button>
              ))}
            </div>

            <label className="block space-y-1">
              <span className="block text-[0.72rem] text-slate-400">Escala de rejilla</span>
              <select
                value={grid.unit}
                onChange={(e) => updateGrid({ unit: e.target.value as GridUnit })}
                className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-[0.78rem] text-slate-200"
              >
                <option value="logical">Píxeles lógicos (Pixel Art)</option>
                <option value="source">Píxeles imagen fuente (1:1)</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="block text-[0.72rem] text-slate-400">Grid Offset X</span>
                <input
                  type="number"
                  min={-grid.size}
                  max={grid.size}
                  value={grid.offsetX}
                  onChange={(e) => updateGrid({ offsetX: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                />
              </label>
              <label className="space-y-0.5">
                <span className="block text-[0.72rem] text-slate-400">Grid Offset Y</span>
                <input
                  type="number"
                  min={-grid.size}
                  max={grid.size}
                  value={grid.offsetY}
                  onChange={(e) => updateGrid({ offsetY: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                />
              </label>
            </div>
          </div>
        </Section>
      </div>

      {/* Production Tools Footer */}
      <div className="shrink-0 border-t border-slate-800 bg-[#14171f] p-3 space-y-2">
        <button
          type="button"
          disabled={!processed}
          onClick={onOpenTilesetModal}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 py-2 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
        >
          <Layers className="h-4 w-4" />
          Extraer Tileset Modular
        </button>
        <button
          type="button"
          disabled={!processed}
          onClick={onOpenPropsModal}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-amber-600 py-2 text-xs font-medium text-white transition hover:bg-amber-500 disabled:opacity-40 cursor-pointer"
        >
          <Boxes className="h-4 w-4" />
          Detectar Props (Islas)
        </button>
        <button
          type="button"
          disabled={!processed}
          onClick={onOpenAnimationModal}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-sky-600 py-2 text-xs font-medium text-white transition hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
        >
          <Film className="h-4 w-4" />
          Animaciones y .aseprite
        </button>
        <button
          type="button"
          disabled={!processed}
          onClick={onOpenParallaxModal}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
        >
          <Mountain className="h-4 w-4" />
          Generador Parallax
        </button>
        <button
          type="button"
          onClick={onOpenBatchModal}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-700 bg-[#181c24] py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 cursor-pointer"
        >
          <FolderKanban className="h-4 w-4 text-amber-400" />
          Procesamiento por Lotes (Batch)
        </button>
      </div>
    </aside>
  );
};
