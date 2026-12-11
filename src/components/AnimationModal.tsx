import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileJson,
  Film,
  Layers,
  Pause,
  Play,
  Plus,
  Settings,
  Trash2,
  X
} from 'lucide-react';
import {
  buildAnimationMetadataJson,
  buildAnimationSpriteSheet,
  sliceAnimationFrames,
  type AnimationAlignment,
  type AnimationSliceParams,
  type AnimationTag
} from '@/pixel-engine/animationSlicer';
import { buildAsepriteBinary } from '@/pixel-engine/asepriteWriter';
import type { PixelBuffer } from '@/pixel-engine/types';
import { useStudioStore } from '@/store/useStudioStore';
import {
  mergeTouchupsIntoBuffer,
  saveBinaryFile,
  savePngBuffer,
  saveTextFile
} from '@/utils/exportFiles';

interface AnimationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ASEPRITE_EXE_STORAGE_KEY = 'pixelforge:asepritePath';

function drawBufferToCanvas(
  ctx: CanvasRenderingContext2D,
  buf: PixelBuffer,
  alpha = 1
): void {
  const tmp = document.createElement('canvas');
  tmp.width = buf.width;
  tmp.height = buf.height;
  const tctx = tmp.getContext('2d');
  if (!tctx) return;
  tctx.putImageData(
    new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height),
    0,
    0
  );
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0);
  ctx.restore();
}

export const AnimationModal: React.FC<AnimationModalProps> = ({ isOpen, onClose }) => {
  const image = useStudioStore((s) => s.image);
  const processed = useStudioStore((s) => s.processed);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const grid = useStudioStore((s) => s.grid);

  const [params, setParams] = useState<AnimationSliceParams>({
    rows: 1,
    columns: 8,
    maxFrames: 0,
    marginX: 0,
    marginY: 0,
    spacingX: 0,
    spacingY: 0,
    alignment: 'bottom-center',
    bottomPadding: 0,
    skipEmptyFrames: true
  });

  const [fps, setFps] = useState(10);
  const [playing, setPlaying] = useState(true);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [onionSkin, setOnionSkin] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [previewScale, setPreviewScale] = useState(4);

  const [tags, setTags] = useState<AnimationTag[]>([
    { name: 'Idle', from: 0, to: 7, direction: 'forward' }
  ]);

  const [lastSavedAsepritePath, setLastSavedAsepritePath] = useState<string | null>(null);
  const [asepritePath, setAsepritePath] = useState<string>(() => {
    try {
      return localStorage.getItem(ASEPRITE_EXE_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [rightWidth, setRightWidth] = useState(300);
  const rightResizeRef = useRef<{ active: boolean; startX: number; startW: number }>({
    active: false,
    startX: 0,
    startW: 300
  });

  const mergedSource = useMemo(() => {
    if (!processed) return null;
    return mergeTouchupsIntoBuffer(processed, touchupEdits);
  }, [processed, touchupEdits]);

  const sliced = useMemo(() => {
    if (!mergedSource) return null;
    return sliceAnimationFrames(mergedSource, params);
  }, [mergedSource, params]);

  const frameCount = sliced?.frames.length ?? 0;

  useEffect(() => {
    if (frameCount > 0 && currentFrame >= frameCount) {
      setCurrentFrame(0);
    }
  }, [frameCount, currentFrame]);

  // Playback loop
  useEffect(() => {
    if (!isOpen || !playing || frameCount <= 1) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, fps)));
    const timer = window.setInterval(() => {
      setCurrentFrame((f) => (f + 1) % frameCount);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isOpen, playing, fps, frameCount]);

  // Render preview canvas with onion skinning & floor guide
  useEffect(() => {
    if (!isOpen || !sliced || sliced.frames.length === 0) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const { frames, frameWidth, frameHeight } = sliced;
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, frameWidth, frameHeight);

    if (onionSkin && frames.length > 1) {
      const prevIdx = (currentFrame - 1 + frames.length) % frames.length;
      drawBufferToCanvas(ctx, frames[prevIdx], 0.28);
    }

    const active = frames[currentFrame];
    if (active) {
      drawBufferToCanvas(ctx, active, 1);
    }
  }, [isOpen, sliced, currentFrame, onionSkin]);

  if (!isOpen || !sliced || !processed) return null;

  const baseName = (image?.fileName ?? 'animation').replace(/\.[^.]+$/, '');

  const handleExportAseprite = async () => {
    if (sliced.frames.length === 0) return;
    const bytes = buildAsepriteBinary({
      width: sliced.frameWidth,
      height: sliced.frameHeight,
      frameDurationMs: Math.round(1000 / Math.max(1, fps)),
      gridWidth: grid.size || 64,
      gridHeight: grid.size || 64,
      palette: processed.palette,
      tags,
      layers: [{ name: 'Sprite', frames: sliced.frames }]
    });
    const saved = await saveBinaryFile(
      bytes,
      `${baseName}.aseprite`,
      'aseprite',
      'Archivo Aseprite',
      'Exportar animación .aseprite',
      '05_animaciones'
    );
    if (saved) {
      setLastSavedAsepritePath(saved);
      setStatusMsg(`Exportado .aseprite: ${saved}`);
    }
  };

  const handleExportJson = async () => {
    const json = buildAnimationMetadataJson({
      sourceName: baseName,
      frameWidth: sliced.frameWidth,
      frameHeight: sliced.frameHeight,
      frameCount: sliced.frames.length,
      fps,
      tags,
      alignment: params.alignment
    });
    const saved = await saveTextFile(
      json,
      `${baseName}_anim.json`,
      'json',
      'Metadatos JSON',
      'Exportar metadatos de animación',
      '05_animaciones'
    );
    if (saved) setStatusMsg(`JSON guardado: ${saved}`);
  };

  const handleExportSheetPng = async () => {
    const sheet = buildAnimationSpriteSheet(
      sliced.frames,
      sliced.frameWidth,
      sliced.frameHeight
    );
    const saved = await savePngBuffer(
      sheet,
      `${baseName}_sheet.png`,
      'Exportar Sprite Sheet PNG',
      '05_animaciones'
    );
    if (saved) setStatusMsg(`Sprite sheet guardado: ${saved}`);
  };

  const handleOpenInAseprite = async () => {
    if (!lastSavedAsepritePath || !window.pixelForgeAPI) return;
    const res = await window.pixelForgeAPI.openInAseprite(
      lastSavedAsepritePath,
      asepritePath || undefined
    );
    if (!res.ok) {
      setStatusMsg(`No se pudo abrir Aseprite: ${res.error ?? 'Error desconocido'}`);
    } else {
      setStatusMsg('Abriendo archivo en Aseprite...');
    }
  };

  const handleSelectAsepriteExe = async () => {
    if (!window.pixelForgeAPI) return;
    const selected = await window.pixelForgeAPI.selectExecutableDialog();
    if (selected) {
      setAsepritePath(selected);
      try {
        localStorage.setItem(ASEPRITE_EXE_STORAGE_KEY, selected);
      } catch {
        // ignore
      }
      setStatusMsg(`Ejecutable configurado: ${selected}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex h-[88vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#181c24] shadow-2xl">
        {/* Header */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 px-5">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Cortador de Animaciones y Exportador .aseprite
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Slice & Alignment Settings */}
          <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-r border-slate-800 bg-[#14171f] p-4 text-xs">
            <div className="space-y-2">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                Rejilla de Tira (Filas × Columnas)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Filas</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={params.rows}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, rows: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Columnas</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={params.columns}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        columns: Math.max(1, Number(e.target.value) || 1)
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
              </div>

              <label className="block space-y-0.5">
                <span className="text-[0.72rem] text-slate-400">
                  Límite de frames (0 = todos)
                </span>
                <input
                  type="number"
                  min={0}
                  value={params.maxFrames}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, maxFrames: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Margen X</span>
                  <input
                    type="number"
                    min={0}
                    value={params.marginX}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, marginX: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Margen Y</span>
                  <input
                    type="number"
                    min={0}
                    value={params.marginY}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, marginY: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Espaciado X</span>
                  <input
                    type="number"
                    min={0}
                    value={params.spacingX}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        spacingX: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Espaciado Y</span>
                  <input
                    type="number"
                    min={0}
                    value={params.spacingY}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        spacingY: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                Alineación y Pivote
              </span>
              <select
                value={params.alignment}
                onChange={(e) =>
                  setParams((p) => ({ ...p, alignment: e.target.value as AnimationAlignment }))
                }
                className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1.5 text-[0.78rem] text-slate-200"
              >
                <option value="bottom-center">Suelo (Bottom-Center / Centro de masa)</option>
                <option value="center">Centro geométrico</option>
                <option value="none">Sin realinear (Original)</option>
              </select>

              {params.alignment === 'bottom-center' && (
                <label className="block space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Margen inferior (px)</span>
                  <input
                    type="number"
                    min={0}
                    max={32}
                    value={params.bottomPadding}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        bottomPadding: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
              )}

              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-slate-300">Omitir frames vacíos</span>
                <input
                  type="checkbox"
                  checked={params.skipEmptyFrames}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, skipEmptyFrames: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
            </div>

            {/* Info Box */}
            <div className="rounded-md border border-slate-800 bg-[#181c24] p-3 space-y-1 text-[0.78rem]">
              <div className="flex justify-between text-slate-400">
                <span>Tamaño de frame:</span>
                <span className="font-mono text-sky-300">
                  {sliced.frameWidth}×{sliced.frameHeight} px
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Frames detectados:</span>
                <span className="font-mono text-slate-200">{sliced.frames.length}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Rejilla .aseprite:</span>
                <span className="font-mono text-slate-200">
                  {grid.size || 64}×{grid.size || 64}
                </span>
              </div>
            </div>
          </aside>

          {/* Center: Live Player & Frame Strip */}
          <div className="flex flex-1 flex-col overflow-hidden bg-[#111419] p-4 space-y-4">
            {/* Player Viewport */}
            <div className="relative flex flex-1 flex-col items-center justify-center rounded-lg border border-slate-800 bg-[#0d1015] p-4 overflow-auto">
              <div className="relative inline-block border border-slate-700 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]">
                <canvas
                  ref={previewCanvasRef}
                  style={{
                    width: sliced.frameWidth * previewScale,
                    height: sliced.frameHeight * previewScale
                  }}
                  className="pixelated-canvas block"
                />

                {showGuides && (
                  <>
                    {/* Horizontal floor guide */}
                    <div
                      style={{ bottom: params.bottomPadding * previewScale }}
                      className="pointer-events-none absolute left-0 right-0 h-px bg-emerald-400/75"
                    />
                    {/* Vertical center guide */}
                    <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-sky-400/50" />
                  </>
                )}
              </div>

              <div className="mt-3 text-[0.78rem] font-mono text-slate-400">
                Frame {frameCount === 0 ? 0 : currentFrame + 1} / {frameCount}
              </div>
            </div>

            {/* Playback Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#14171f] px-4 py-2.5 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={frameCount <= 1}
                  onClick={() => {
                    setPlaying(false);
                    setCurrentFrame((f) => (f - 1 + frameCount) % frameCount);
                  }}
                  className="rounded border border-slate-700 bg-[#181c24] p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={frameCount <= 1}
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pausa' : 'Play'}
                </button>
                <button
                  type="button"
                  disabled={frameCount <= 1}
                  onClick={() => {
                    setPlaying(false);
                    setCurrentFrame((f) => (f + 1) % frameCount);
                  }}
                  className="rounded border border-slate-700 bg-[#181c24] p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <label className="flex items-center gap-2">
                <span className="text-[0.78rem] text-slate-400">FPS:</span>
                <input
                  type="range"
                  min={1}
                  max={30}
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="w-24 accent-sky-500"
                />
                <span className="w-6 font-mono text-slate-200">{fps}</span>
              </label>

              <label className="flex items-center gap-2">
                <span className="text-[0.78rem] text-slate-400">Zoom:</span>
                <select
                  value={previewScale}
                  onChange={(e) => setPreviewScale(Number(e.target.value))}
                  className="rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-[0.78rem] text-slate-200"
                >
                  {[1, 2, 3, 4, 6, 8].map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer text-[0.78rem] text-slate-300">
                  <input
                    type="checkbox"
                    checked={onionSkin}
                    onChange={(e) => setOnionSkin(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-500"
                  />
                  Onion Skin
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-[0.78rem] text-slate-300">
                  <input
                    type="checkbox"
                    checked={showGuides}
                    onChange={(e) => setShowGuides(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  Guía suelo
                </label>
              </div>
            </div>
          </div>

          {/* Right: Animation Tags & Aseprite Settings */}
          <aside
            style={{ width: `${rightWidth}px` }}
            className="relative flex shrink-0 flex-col border-l border-slate-800 bg-[#14171f] p-4 text-xs overflow-y-auto space-y-4"
          >
            <div
              title="Arrastra para ajustar el ancho del panel"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                rightResizeRef.current = {
                  active: true,
                  startX: e.clientX,
                  startW: rightWidth
                };
              }}
              onPointerMove={(e) => {
                if (!rightResizeRef.current.active) return;
                const dx = rightResizeRef.current.startX - e.clientX;
                setRightWidth(Math.max(240, Math.min(520, rightResizeRef.current.startW + dx)));
              }}
              onPointerUp={(e) => {
                rightResizeRef.current.active = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="absolute top-0 bottom-0 left-0 z-20 w-1.5 -ml-0.5 cursor-ew-resize hover:bg-sky-500/40 transition-colors"
            />
            <div className="flex items-center justify-between">
              <span className="text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                Etiquetas (Tags)
              </span>
              <button
                type="button"
                onClick={() =>
                  setTags((t) => [
                    ...t,
                    {
                      name: `Tag${t.length + 1}`,
                      from: 0,
                      to: Math.max(0, frameCount - 1),
                      direction: 'forward'
                    }
                  ])
                }
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#181c24] px-2 py-0.5 text-[0.78rem] text-sky-300 hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Añadir
              </button>
            </div>

            <div className="space-y-2">
              {tags.map((tag, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-slate-800 bg-[#181c24] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <input
                      type="text"
                      value={tag.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTags((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                        );
                      }}
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setTags((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Inicio</span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, frameCount - 1)}
                        value={tag.from}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setTags((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, from: val } : item))
                          );
                        }}
                        className="w-full rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 font-mono text-[0.78rem] text-slate-200"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Fin</span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, frameCount - 1)}
                        value={tag.to}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setTags((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, to: val } : item))
                          );
                        }}
                        className="w-full rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 font-mono text-[0.78rem] text-slate-200"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Loop</span>
                      <select
                        value={tag.direction}
                        onChange={(e) => {
                          const val = e.target.value as AnimationTag['direction'];
                          setTags((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, direction: val } : item))
                          );
                        }}
                        className="w-full rounded border border-slate-700 bg-[#14171f] px-1 py-0.5 text-[0.72rem] text-slate-200"
                      >
                        <option value="forward">Fwd</option>
                        <option value="reverse">Rev</option>
                        <option value="pingpong">Ping</option>
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                  Ejecutable Aseprite
                </span>
                <button
                  type="button"
                  onClick={handleSelectAsepriteExe}
                  className="inline-flex items-center gap-1 text-[0.78rem] text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <Settings className="h-3 w-3" />
                  Configurar
                </button>
              </div>
              <p className="truncate text-[0.72rem] text-slate-500" title={asepritePath || 'Detección automática (PATH)'}>
                {asepritePath || 'Detección automática (PATH / sistema)'}
              </p>
            </div>
          </aside>
        </div>

        {/* Footer */}
        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-slate-800 bg-[#14171f] px-5 text-xs">
          <span className="truncate max-w-md text-[0.78rem] text-emerald-400">{statusMsg ?? ''}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={frameCount === 0}
              onClick={handleExportSheetPng}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Sheet PNG
            </button>
            <button
              type="button"
              disabled={frameCount === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5 text-amber-400" />
              JSON
            </button>
            <button
              type="button"
              disabled={frameCount === 0}
              onClick={handleExportAseprite}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5" />
              Exportar .aseprite
            </button>
            {lastSavedAsepritePath && (
              <button
                type="button"
                onClick={handleOpenInAseprite}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500 cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir en Aseprite
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
