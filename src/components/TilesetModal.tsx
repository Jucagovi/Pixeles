import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileJson,
  Grid,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { buildAnimationSpriteSheet } from '@/pixel-engine/animationSlicer';
import { buildAsepriteBinary } from '@/pixel-engine/asepriteWriter';
import {
  analyzeTileForAnimation,
  generateTileAnimationFrames,
  type TileAnimKind,
  type TileAnimSuggestion
} from '@/pixel-engine/tileAnimator';
import {
  buildTilesetMetadataJson,
  extractManualTile,
  packManualTiles,
  sliceAndPackTileset,
  type ManualTileRect,
  type TilesetSliceParams
} from '@/pixel-engine/tilesetSlicer';
import type { PixelBuffer } from '@/pixel-engine/types';
import { useStudioStore } from '@/store/useStudioStore';
import {
  mergeTouchupsIntoBuffer,
  saveBinaryFile,
  savePngBuffer,
  saveTextFile
} from '@/utils/exportFiles';

interface TilesetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PixelBufferCanvas: React.FC<{
  buffer: PixelBuffer;
  scale?: number;
  className?: string;
}> = ({ buffer, scale = 1, className = '' }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imgData = new ImageData(new Uint8ClampedArray(buffer.data), buffer.width, buffer.height);
    ctx.putImageData(imgData, 0, 0);
  }, [buffer]);

  return (
    <canvas
      ref={ref}
      style={{
        width: buffer.width * scale,
        height: buffer.height * scale
      }}
      className={`pixelated-canvas ${className}`}
    />
  );
};

export const TilesetModal: React.FC<TilesetModalProps> = ({ isOpen, onClose }) => {
  const image = useStudioStore((s) => s.image);
  const processed = useStudioStore((s) => s.processed);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const grid = useStudioStore((s) => s.grid);

  const [params, setParams] = useState<TilesetSliceParams>(() => ({
    tileWidth: grid.size || 64,
    tileHeight: grid.size || 64,
    marginX: 0,
    marginY: 0,
    spacingX: 0,
    spacingY: 0,
    removeEmpty: true,
    deduplicate: true,
    columns: 8,
    outSpacing: 0
  }));

  const [sheetZoom, setSheetZoom] = useState<number>(2);
  const [sheetPan, setSheetPan] = useState<{ x: number; y: number }>({ x: 16, y: 16 });
  const panDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0
  });
  const [selectedTileId, setSelectedTileId] = useState<number>(0);
  const [previewGrid, setPreviewGrid] = useState<number[]>(() => Array(9).fill(0));
  const [previewMode, setPreviewMode] = useState<'3x3' | 'map8x8'>('3x3');
  const [testMap, setTestMap] = useState<Array<number | null>>(() => Array(64).fill(null));
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Manual tile capture mode
  const [sliceMode, setSliceMode] = useState<'auto' | 'manual'>('auto');
  const [manualTool, setManualTool] = useState<'fixed' | 'free'>('fixed');
  const [manualSnap, setManualSnap] = useState<number>(1);
  const [manualCaptures, setManualCaptures] = useState<
    Array<{ id: string; rect: ManualTileRect; buffer: PixelBuffer }>
  >([]);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [freeDragRect, setFreeDragRect] = useState<ManualTileRect | null>(null);
  const freeDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [pendingRect, setPendingRect] = useState<ManualTileRect | null>(null);
  const pendingDragRef = useRef<{
    active: boolean;
    handle: 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    startClientX: number;
    startClientY: number;
    origRect: ManualTileRect;
  } | null>(null);

  // Window sizing & resize state
  const [isMaximized, setIsMaximized] = useState(false);
  const [modalSize, setModalSize] = useState<{ w: number; h: number }>(() => ({
    w: Math.round(window.innerWidth * 0.94),
    h: Math.round(window.innerHeight * 0.92)
  }));
  const resizeDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  }>({ active: false, startX: 0, startY: 0, startW: 0, startH: 0 });

  // Tile animation suggester state
  const [animEnabled, setAnimEnabled] = useState(false);
  const [animKind, setAnimKind] = useState<TileAnimKind>('water');
  const [animFrameCount, setAnimFrameCount] = useState(8);
  const [animFps, setAnimFps] = useState(8);
  const [animAmplitude, setAnimAmplitude] = useState(2);
  const [animStartPct, setAnimStartPct] = useState(0);
  const [animEndPct, setAnimEndPct] = useState(100);
  const [animDirection, setAnimDirection] = useState<'normal' | 'reverse'>('normal');
  const [animShimmer, setAnimShimmer] = useState(50);
  const [animPlaying, setAnimPlaying] = useState(true);
  const [animFrameIdx, setAnimFrameIdx] = useState(0);
  const [animSuggestion, setAnimSuggestion] = useState<TileAnimSuggestion | null>(null);

  // Resizable right panel
  const [rightWidth, setRightWidth] = useState(340);
  const rightResizeRef = useRef<{ active: boolean; startX: number; startW: number }>({
    active: false,
    startX: 0,
    startW: 340
  });

  const mergedSource = useMemo(() => {
    if (!processed) return null;
    return mergeTouchupsIntoBuffer(processed, touchupEdits);
  }, [processed, touchupEdits]);

  const result = useMemo(() => {
    if (!mergedSource) return null;
    if (sliceMode === 'manual') {
      return packManualTiles(
        manualCaptures,
        params.tileWidth,
        params.tileHeight,
        params.columns,
        params.outSpacing
      );
    }
    return sliceAndPackTileset(mergedSource, params);
  }, [mergedSource, params, sliceMode, manualCaptures]);

  useEffect(() => {
    if (!isOpen) return;
    const step = grid.size || 64;
    const normX = ((grid.offsetX % step) + step) % step;
    const normY = ((grid.offsetY % step) + step) % step;
    setParams((p) => ({
      ...p,
      tileWidth: step,
      tileHeight: step,
      marginX: normX,
      marginY: normY
    }));
  }, [isOpen, grid.size, grid.offsetX, grid.offsetY]);

  useEffect(() => {
    if (!result || result.tiles.length === 0) return;
    if (selectedTileId >= result.tiles.length) {
      setSelectedTileId(0);
    }
    setPreviewGrid((prev) => prev.map((id) => (id < result.tiles.length ? id : 0)));
  }, [result, selectedTileId]);

  const selectedTile = result?.tiles[selectedTileId] ?? null;

  const animFrames = useMemo(() => {
    if (!animEnabled || !selectedTile) return [];
    return generateTileAnimationFrames(selectedTile.buffer, {
      kind: animKind,
      frameCount: animFrameCount,
      amplitude: animAmplitude,
      startRowPct: animStartPct,
      endRowPct: animEndPct,
      direction: animDirection,
      shimmerDensity: animShimmer
    });
  }, [
    animEnabled,
    selectedTile,
    animKind,
    animFrameCount,
    animAmplitude,
    animStartPct,
    animEndPct,
    animDirection,
    animShimmer
  ]);

  useEffect(() => {
    if (!isOpen || !animEnabled || !animPlaying || animFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setAnimFrameIdx((idx) => (idx + 1) % animFrames.length);
    }, Math.max(40, Math.round(1000 / Math.max(1, animFps))));
    return () => window.clearInterval(timer);
  }, [isOpen, animEnabled, animPlaying, animFrames.length, animFps]);

  useEffect(() => {
    setAnimFrameIdx(0);
  }, [selectedTileId, animKind, animFrameCount]);

  const confirmPendingCapture = React.useCallback(() => {
    if (!pendingRect || !mergedSource) return;
    const buf = extractManualTile(
      mergedSource,
      pendingRect,
      params.tileWidth,
      params.tileHeight
    );
    const nextIdx = manualCaptures.length;
    setManualCaptures((prev) => [
      ...prev,
      { id: `${Date.now()}-${nextIdx}`, rect: pendingRect, buffer: buf }
    ]);
    setSelectedTileId(nextIdx);
    setPendingRect(null);
  }, [pendingRect, mergedSource, params.tileWidth, params.tileHeight, manualCaptures.length]);

  useEffect(() => {
    if (!isOpen || sliceMode !== 'manual' || !pendingRect || !mergedSource) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Enter') {
        e.preventDefault();
        confirmPendingCapture();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPendingRect(null);
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? Math.max(4, manualSnap) : 1;
        setPendingRect((prev) => {
          if (!prev) return null;
          let nx = prev.x;
          let ny = prev.y;
          if (e.key === 'ArrowLeft') nx -= step;
          if (e.key === 'ArrowRight') nx += step;
          if (e.key === 'ArrowUp') ny -= step;
          if (e.key === 'ArrowDown') ny += step;
          nx = Math.max(0, Math.min(mergedSource.width - prev.width, nx));
          ny = Math.max(0, Math.min(mergedSource.height - prev.height, ny));
          return { ...prev, x: nx, y: ny };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, sliceMode, pendingRect, mergedSource, manualSnap, confirmPendingCapture]);

  if (!isOpen || !result) return null;

  const baseName = (image?.fileName ?? 'tileset').replace(/\.[^.]+$/, '');
  const tileScale = Math.max(
    1,
    Math.min(4, Math.floor(210 / Math.max(params.tileWidth, params.tileHeight)))
  );

  const handleSuggestAnimation = () => {
    if (!selectedTile) return;
    const suggestion = analyzeTileForAnimation(selectedTile.buffer);
    setAnimSuggestion(suggestion);
    setAnimKind(suggestion.kind);
    setAnimFrameCount(suggestion.recommendedFrames);
    setAnimFps(suggestion.recommendedFps);
    setAnimAmplitude(suggestion.recommendedAmplitude);
    setAnimStartPct(suggestion.recommendedStartPct);
    setAnimEndPct(suggestion.recommendedEndPct);
    setAnimEnabled(true);
    setAnimPlaying(true);
    setAnimFrameIdx(0);
  };

  const handleExportPng = async () => {
    const saved = await savePngBuffer(
      result.packedBuffer,
      `${baseName}_tileset.png`,
      'Exportar Tileset PNG',
      '03_tilesets'
    );
    if (saved) setExportStatus(`PNG guardado: ${saved}`);
  };

  const handleExportJson = async () => {
    const json = buildTilesetMetadataJson(result, params, image?.fileName ?? 'image.png');
    const saved = await saveTextFile(
      json,
      `${baseName}_tileset.json`,
      'json',
      'Metadatos JSON',
      'Exportar Metadatos Tileset',
      '03_tilesets'
    );
    if (saved) setExportStatus(`JSON guardado: ${saved}`);
  };

  const handleExportAseprite = async () => {
    const bytes = buildAsepriteBinary({
      width: result.packedBuffer.width,
      height: result.packedBuffer.height,
      gridWidth: params.tileWidth,
      gridHeight: params.tileHeight,
      palette: processed?.palette,
      layers: [{ name: 'Tileset', frames: [result.packedBuffer] }]
    });
    const saved = await saveBinaryFile(
      bytes,
      `${baseName}_tileset.aseprite`,
      'aseprite',
      'Archivo Aseprite',
      'Exportar Tileset .aseprite',
      '03_tilesets'
    );
    if (saved) setExportStatus(`.aseprite guardado: ${saved}`);
  };

  const handleExportTileAnimAseprite = async () => {
    if (!selectedTile || animFrames.length === 0) return;
    const bytes = buildAsepriteBinary({
      width: selectedTile.buffer.width,
      height: selectedTile.buffer.height,
      frameDurationMs: Math.round(1000 / Math.max(1, animFps)),
      gridWidth: selectedTile.buffer.width,
      gridHeight: selectedTile.buffer.height,
      palette: processed?.palette,
      tags: [
        {
          name: animKind,
          from: 0,
          to: animFrames.length - 1,
          direction: 'forward'
        }
      ],
      layers: [{ name: `Tile_${selectedTile.id}`, frames: animFrames }]
    });
    const saved = await saveBinaryFile(
      bytes,
      `${baseName}_tile${selectedTile.id}_${animKind}.aseprite`,
      'aseprite',
      'Animación de Tile .aseprite',
      'Exportar animación del tile .aseprite'
    );
    if (saved) setExportStatus(`Animación .aseprite guardada: ${saved}`);
  };

  const handleExportTestMapPng = async () => {
    if (result.tiles.length === 0) return;
    const tw = params.tileWidth;
    const th = params.tileHeight;
    const mapW = tw * 8;
    const mapH = th * 8;
    const mapData = new Uint8ClampedArray(mapW * mapH * 4);

    for (let cellIdx = 0; cellIdx < 64; cellIdx++) {
      const tileId = testMap[cellIdx];
      if (tileId === null || !result.tiles[tileId]) continue;
      const tileBuf = result.tiles[tileId].buffer;
      const col = cellIdx % 8;
      const row = Math.floor(cellIdx / 8);
      const dstX = col * tw;
      const dstY = row * th;

      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
          const sIdx = (y * tw + x) * 4;
          const dIdx = ((dstY + y) * mapW + (dstX + x)) * 4;
          mapData[dIdx] = tileBuf.data[sIdx];
          mapData[dIdx + 1] = tileBuf.data[sIdx + 1];
          mapData[dIdx + 2] = tileBuf.data[sIdx + 2];
          mapData[dIdx + 3] = tileBuf.data[sIdx + 3];
        }
      }
    }

    const saved = await savePngBuffer(
      { width: mapW, height: mapH, data: mapData },
      `${baseName}_mapa8x8.png`,
      'Exportar Mapa de Prueba PNG'
    );
    if (saved) setExportStatus(`Mapa 8×8 guardado: ${saved}`);
  };

  const handleExportTileAnimPng = async () => {
    if (!selectedTile || animFrames.length === 0) return;
    const sheet = buildAnimationSpriteSheet(
      animFrames,
      selectedTile.buffer.width,
      selectedTile.buffer.height
    );
    const saved = await savePngBuffer(
      sheet,
      `${baseName}_tile${selectedTile.id}_${animKind}.png`,
      'Exportar tira animada del tile'
    );
    if (saved) setExportStatus(`Tira PNG guardada: ${saved}`);
  };

  const boxStyle: React.CSSProperties = isMaximized
    ? { width: '100vw', height: '100vh' }
    : {
        width: `${Math.max(780, Math.min(window.innerWidth - 16, modalSize.w))}px`,
        height: `${Math.max(540, Math.min(window.innerHeight - 16, modalSize.h))}px`
      };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
      <div
        style={boxStyle}
        className={`relative flex flex-col overflow-hidden border border-slate-700 bg-[#181c24] shadow-2xl ${
          isMaximized ? 'rounded-none' : 'rounded-xl'
        }`}
      >
        {/* Header */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 px-5">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Generador de Tilesets Modulares y Deduplicación
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsMaximized((m) => !m)}
              title={isMaximized ? 'Restaurar tamaño' : 'Maximizar ventana'}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Cerrar"
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Controls */}
          <aside className="w-68 shrink-0 space-y-4 overflow-y-auto border-r border-slate-800 bg-[#14171f] p-4 text-xs">
            {/* Mode Switch: Auto Grid vs Manual Selection */}
            <div className="space-y-1.5">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                Modo de extracción
              </span>
              <div className="grid grid-cols-2 gap-1 rounded border border-slate-800 bg-[#181c24] p-0.5">
                <button
                  type="button"
                  onClick={() => setSliceMode('auto')}
                  className={`rounded py-1.5 text-[0.78rem] font-medium cursor-pointer transition ${
                    sliceMode === 'auto'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Cuadrícula (Auto)
                </button>
                <button
                  type="button"
                  onClick={() => setSliceMode('manual')}
                  className={`rounded py-1.5 text-[0.78rem] font-medium cursor-pointer transition ${
                    sliceMode === 'manual'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Manual (A mano)
                </button>
              </div>
            </div>

            {sliceMode === 'manual' && (
              <div className="space-y-2.5 rounded-md border border-sky-500/30 bg-sky-950/20 p-2.5">
                <span className="block text-[0.78rem] font-semibold text-sky-300">
                  Captura Manual
                </span>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => setManualTool('fixed')}
                    className={`rounded border py-1 text-[0.72rem] cursor-pointer ${
                      manualTool === 'fixed'
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-[#181c24] text-slate-400'
                    }`}
                  >
                    Marco fijo ({params.tileWidth}×{params.tileHeight})
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualTool('free')}
                    className={`rounded border py-1 text-[0.72rem] cursor-pointer ${
                      manualTool === 'free'
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-[#181c24] text-slate-400'
                    }`}
                  >
                    Rectángulo libre
                  </button>
                </div>

                <label className="flex items-center justify-between">
                  <span className="text-[0.72rem] text-slate-300">Ajuste (Snap)</span>
                  <select
                    value={manualSnap}
                    onChange={(e) => setManualSnap(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-[#181c24] px-2 py-0.5 font-mono text-[0.72rem] text-slate-200"
                  >
                    {[1, 4, 8, 16].map((s) => (
                      <option key={s} value={s}>
                        {s} px
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  disabled={manualCaptures.length === 0}
                  onClick={() => setManualCaptures([])}
                  className="flex w-full items-center justify-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 py-1 text-[0.72rem] text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Vaciar capturas ({manualCaptures.length})
                </button>

                {pendingRect ? (
                  <div className="space-y-1.5 border-t border-sky-500/30 pt-2">
                    <div className="flex justify-between font-mono text-[0.72rem] text-amber-300">
                      <span>Flotante: {pendingRect.x},{pendingRect.y}</span>
                      <span>{pendingRect.width}×{pendingRect.height}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={confirmPendingCapture}
                        className="flex items-center justify-center gap-1 rounded bg-emerald-600 py-1 text-[0.72rem] font-medium text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        Confirmar (Enter)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingRect(null)}
                        className="rounded border border-slate-700 bg-[#181c24] py-1 text-[0.72rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                      >
                        Cancelar (Esc)
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[0.72rem] text-slate-400">
                    Haz clic o arrastra para crear la selección, ajústala con sus 8 vértices y pulsa <kbd className="rounded bg-slate-800 px-1 text-slate-200">Enter</kbd>.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                Tamaño de celda (px)
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {[16, 32, 64].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, tileWidth: sz, tileHeight: sz }))}
                    className={`rounded border py-1 font-mono cursor-pointer ${
                      params.tileWidth === sz && params.tileHeight === sz
                        ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                        : 'border-slate-700 bg-[#181c24] text-slate-400'
                    }`}
                  >
                    {sz}×{sz}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Ancho</span>
                  <input
                    type="number"
                    min={4}
                    max={512}
                    value={params.tileWidth}
                    onChange={(e) => setParams((p) => ({ ...p, tileWidth: Number(e.target.value) || 16 }))}
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Alto</span>
                  <input
                    type="number"
                    min={4}
                    max={512}
                    value={params.tileHeight}
                    onChange={(e) => setParams((p) => ({ ...p, tileHeight: Number(e.target.value) || 16 }))}
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
              </div>
            </div>

            {sliceMode === 'auto' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Margen X</span>
                    <input
                      type="number"
                      min={0}
                      value={params.marginX}
                      onChange={(e) => setParams((p) => ({ ...p, marginX: Number(e.target.value) || 0 }))}
                      className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Margen Y</span>
                    <input
                      type="number"
                      min={0}
                      value={params.marginY}
                      onChange={(e) => setParams((p) => ({ ...p, marginY: Number(e.target.value) || 0 }))}
                      className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Espaciado X</span>
                    <input
                      type="number"
                      min={0}
                      value={params.spacingX}
                      onChange={(e) => setParams((p) => ({ ...p, spacingX: Number(e.target.value) || 0 }))}
                      className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Espaciado Y</span>
                    <input
                      type="number"
                      min={0}
                      value={params.spacingY}
                      onChange={(e) => setParams((p) => ({ ...p, spacingY: Number(e.target.value) || 0 }))}
                      className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                </div>

                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-slate-300">Descartar celdas vacías</span>
                    <input
                      type="checkbox"
                      checked={params.removeEmpty}
                      onChange={(e) => setParams((p) => ({ ...p, removeEmpty: e.target.checked }))}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-slate-300">Deduplicar por hash</span>
                    <input
                      type="checkbox"
                      checked={params.deduplicate}
                      onChange={(e) => setParams((p) => ({ ...p, deduplicate: e.target.checked }))}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                  </label>
                </div>
              </>
            )}

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Columnas salida</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={params.columns}
                    onChange={(e) => setParams((p) => ({ ...p, columns: Number(e.target.value) || 1 }))}
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[0.72rem] text-slate-400">Padding salida</span>
                  <input
                    type="number"
                    min={0}
                    max={16}
                    value={params.outSpacing}
                    onChange={(e) => setParams((p) => ({ ...p, outSpacing: Number(e.target.value) || 0 }))}
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 font-mono text-slate-200"
                  />
                </label>
              </div>
            </div>

            {/* Stats */}
            <div className="rounded-md border border-slate-800 bg-[#181c24] p-3 space-y-1.5 text-[0.78rem]">
              <div className="flex justify-between text-slate-400">
                <span>Celdas escaneadas:</span>
                <span className="font-mono text-slate-200">{result.totalCellsScanned}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Vacías descartadas:</span>
                <span className="font-mono text-slate-300">{result.emptyCellsDiscarded}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Duplicados eliminados:</span>
                <span className="font-mono text-amber-300">{result.duplicatesRemoved}</span>
              </div>
              <div className="flex justify-between border-t border-slate-700/70 pt-1.5 font-medium text-sky-300">
                <span>Tiles únicos:</span>
                <span className="font-mono">{result.tiles.length}</span>
              </div>
              <div className="flex justify-between text-[0.72rem] text-slate-400">
                <span>Hoja final:</span>
                <span className="font-mono">
                  {result.packedBuffer.width}×{result.packedBuffer.height} px
                </span>
              </div>
            </div>
          </aside>

          {/* Center: Packed Sheet & Tile Picker */}
          <div className="flex flex-1 flex-col overflow-hidden bg-[#111419] p-4 space-y-3 min-w-0">
            <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#0d1015]">
              <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2 text-[0.78rem]">
                <span className="font-medium text-slate-400">
                  {sliceMode === 'manual' && mergedSource
                    ? `Selección manual (${mergedSource.width}×${mergedSource.height} px)`
                    : `Hoja empaquetada (${result.columns}×${result.rows} celdas)`}
                </span>
                <div className="flex items-center gap-1">
                  <span className="font-mono text-[0.72rem] text-slate-300 mr-1">
                    {Math.round(sheetZoom * 100)}%
                  </span>
                  {[1, 2, 3, 4].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setSheetZoom(z)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[0.72rem] cursor-pointer ${
                        Math.abs(sheetZoom - z) < 0.05
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {z}×
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSheetZoom(2);
                      setSheetPan({ x: 16, y: 16 });
                    }}
                    className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[0.72rem] text-slate-300 hover:text-white cursor-pointer"
                    title="Centrar vista"
                  >
                    Centrar
                  </button>
                </div>
              </div>
              <div
                className="relative flex-1 overflow-hidden select-none"
                onWheel={(e) => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const mx = e.clientX - rect.left;
                  const my = e.clientY - rect.top;
                  const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
                  const nextZoom = Math.min(16, Math.max(0.5, sheetZoom * factor));
                  if (nextZoom === sheetZoom) return;
                  const ratio = nextZoom / sheetZoom;
                  setSheetZoom(nextZoom);
                  setSheetPan({
                    x: mx - (mx - sheetPan.x) * ratio,
                    y: my - (my - sheetPan.y) * ratio
                  });
                }}
                onPointerDown={(e) => {
                  if (e.button !== 1) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  panDragRef.current = {
                    active: true,
                    lastX: e.clientX,
                    lastY: e.clientY
                  };
                }}
                onPointerMove={(e) => {
                  if (!panDragRef.current.active) return;
                  const dx = e.clientX - panDragRef.current.lastX;
                  const dy = e.clientY - panDragRef.current.lastY;
                  panDragRef.current.lastX = e.clientX;
                  panDragRef.current.lastY = e.clientY;
                  setSheetPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                }}
                onPointerUp={(e) => {
                  if (panDragRef.current.active) {
                    panDragRef.current.active = false;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }
                }}
                onPointerCancel={(e) => {
                  panDragRef.current.active = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
              >
                <div
                  style={{
                    transform: `translate(${sheetPan.x}px, ${sheetPan.y}px)`
                  }}
                  className="inline-block"
                >
                  {sliceMode === 'manual' && mergedSource ? (
                    <div
                      className="relative inline-block cursor-crosshair select-none rounded border border-slate-700 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]"
                      onPointerMove={(e) => {
                        if (panDragRef.current.active) return;

                        if (pendingDragRef.current?.active && pendingRect) {
                          const { handle, startClientX, startClientY, origRect } = pendingDragRef.current;
                          const rawDx = Math.round((e.clientX - startClientX) / sheetZoom);
                          const rawDy = Math.round((e.clientY - startClientY) / sheetZoom);
                          const snap = Math.max(1, manualSnap);
                          const dx = Math.round(rawDx / snap) * snap;
                          const dy = Math.round(rawDy / snap) * snap;

                          let { x, y, width, height } = origRect;
                          const maxW = mergedSource.width;
                          const maxH = mergedSource.height;

                          if (handle === 'move') {
                            x = Math.max(0, Math.min(maxW - width, origRect.x + dx));
                            y = Math.max(0, Math.min(maxH - height, origRect.y + dy));
                          } else {
                            let left = origRect.x;
                            let top = origRect.y;
                            let right = origRect.x + origRect.width;
                            let bottom = origRect.y + origRect.height;

                            if (handle.includes('w')) {
                              left = Math.max(0, Math.min(right - 1, origRect.x + dx));
                            }
                            if (handle.includes('e')) {
                              right = Math.min(maxW, Math.max(left + 1, origRect.x + origRect.width + dx));
                            }
                            if (handle.includes('n')) {
                              top = Math.max(0, Math.min(bottom - 1, origRect.y + dy));
                            }
                            if (handle.includes('s')) {
                              bottom = Math.min(maxH, Math.max(top + 1, origRect.y + origRect.height + dy));
                            }

                            x = left;
                            y = top;
                            width = right - left;
                            height = bottom - top;
                          }

                          setPendingRect({ x, y, width, height });
                          return;
                        }

                        const rect = e.currentTarget.getBoundingClientRect();
                        const rawX = Math.floor((e.clientX - rect.left) / sheetZoom);
                        const rawY = Math.floor((e.clientY - rect.top) / sheetZoom);
                        const snap = Math.max(1, manualSnap);
                        const sx = Math.max(0, Math.min(mergedSource.width - 1, Math.floor(rawX / snap) * snap));
                        const sy = Math.max(0, Math.min(mergedSource.height - 1, Math.floor(rawY / snap) * snap));
                        setHoverPos({ x: sx, y: sy });

                        if (manualTool === 'free' && freeDragStartRef.current) {
                          const start = freeDragStartRef.current;
                          const x0 = Math.min(start.x, sx);
                          const y0 = Math.min(start.y, sy);
                          const w = Math.max(1, Math.abs(sx - start.x) + snap);
                          const h = Math.max(1, Math.abs(sy - start.y) + snap);
                          setFreeDragRect({ x: x0, y: y0, width: w, height: h });
                        }
                      }}
                      onPointerLeave={() => setHoverPos(null)}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !hoverPos) return;
                        if (manualTool === 'fixed') {
                          setPendingRect({
                            x: Math.min(hoverPos.x, Math.max(0, mergedSource.width - params.tileWidth)),
                            y: Math.min(hoverPos.y, Math.max(0, mergedSource.height - params.tileHeight)),
                            width: Math.min(params.tileWidth, mergedSource.width),
                            height: Math.min(params.tileHeight, mergedSource.height)
                          });
                        } else {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          freeDragStartRef.current = { x: hoverPos.x, y: hoverPos.y };
                          setFreeDragRect({
                            x: hoverPos.x,
                            y: hoverPos.y,
                            width: manualSnap,
                            height: manualSnap
                          });
                        }
                      }}
                      onPointerUp={(e) => {
                        if (pendingDragRef.current?.active) {
                          pendingDragRef.current = null;
                        }
                        if (manualTool === 'free' && freeDragStartRef.current && freeDragRect) {
                          setPendingRect(freeDragRect);
                        }
                        freeDragStartRef.current = null;
                        setFreeDragRect(null);
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                      }}
                    >
                      <PixelBufferCanvas buffer={mergedSource} scale={sheetZoom} />

                      {/* Existing manual captures */}
                      {manualCaptures.map((cap, idx) => (
                        <div
                          key={cap.id}
                          style={{
                            left: cap.rect.x * sheetZoom,
                            top: cap.rect.y * sheetZoom,
                            width: cap.rect.width * sheetZoom,
                            height: cap.rect.height * sheetZoom
                          }}
                          className={`pointer-events-none absolute border ${
                            selectedTileId === idx
                              ? 'border-emerald-400 bg-emerald-400/15'
                              : 'border-sky-400/80 bg-sky-400/10'
                          }`}
                        >
                          <span className="bg-black/75 px-1 font-mono text-[0.65rem] text-sky-200">
                            #{idx}
                          </span>
                        </div>
                      ))}

                      {/* Floating adjustable selection with 8 handles */}
                      {pendingRect && (
                        <div
                          style={{
                            left: pendingRect.x * sheetZoom,
                            top: pendingRect.y * sheetZoom,
                            width: pendingRect.width * sheetZoom,
                            height: pendingRect.height * sheetZoom
                          }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            (e.currentTarget.parentElement as HTMLElement)?.setPointerCapture(e.pointerId);
                            pendingDragRef.current = {
                              active: true,
                              handle: 'move',
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origRect: { ...pendingRect }
                            };
                          }}
                          className="absolute z-10 cursor-move border-2 border-amber-400 bg-amber-400/15 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
                        >
                          <span className="pointer-events-none absolute -top-5 left-0 whitespace-nowrap rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[0.65rem] font-semibold text-black shadow">
                            {pendingRect.x},{pendingRect.y} · {pendingRect.width}×{pendingRect.height} (Enter)
                          </span>

                          {(
                            [
                              { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                              { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                              { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                              { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
                              { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                              { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                              { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                              { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' }
                            ] as const
                          ).map((h) => (
                            <div
                              key={h.id}
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                (e.currentTarget.parentElement?.parentElement as HTMLElement)?.setPointerCapture(
                                  e.pointerId
                                );
                                pendingDragRef.current = {
                                  active: true,
                                  handle: h.id,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  origRect: { ...pendingRect }
                                };
                              }}
                              className={`absolute h-3 w-3 rounded-[2px] border border-black bg-white hover:bg-amber-300 ${h.cls}`}
                            />
                          ))}
                        </div>
                      )}

                      {/* Live capture cursor preview when no pending drag */}
                      {!pendingRect && manualTool === 'fixed' && hoverPos && (
                        <div
                          style={{
                            left: hoverPos.x * sheetZoom,
                            top: hoverPos.y * sheetZoom,
                            width: params.tileWidth * sheetZoom,
                            height: params.tileHeight * sheetZoom
                          }}
                          className="pointer-events-none absolute border border-dashed border-amber-300/80 bg-amber-300/5"
                        >
                          <span className="absolute -top-4 left-0 rounded bg-slate-900/90 px-1 font-mono text-[0.65rem] text-amber-200">
                            {hoverPos.x},{hoverPos.y}
                          </span>
                        </div>
                      )}

                      {manualTool === 'free' && freeDragRect && (
                        <div
                          style={{
                            left: freeDragRect.x * sheetZoom,
                            top: freeDragRect.y * sheetZoom,
                            width: freeDragRect.width * sheetZoom,
                            height: freeDragRect.height * sheetZoom
                          }}
                          className="pointer-events-none absolute border-2 border-amber-400 bg-amber-400/15"
                        >
                          <span className="absolute -top-4 left-0 rounded bg-amber-500 px-1 font-mono text-[0.65rem] font-semibold text-black">
                            {freeDragRect.width}×{freeDragRect.height}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : result.tiles.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No se encontraron tiles con las dimensiones actuales.
                    </p>
                  ) : (
                    <div className="inline-block rounded border border-slate-700 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]">
                      <PixelBufferCanvas buffer={result.packedBuffer} scale={sheetZoom} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Individual Unique Tiles Selector */}
            <div className="h-44 shrink-0 overflow-y-auto rounded-lg border border-slate-800 bg-[#14171f] p-3">
              <div className="mb-2 text-[0.78rem] font-medium text-slate-400">
                Tiles únicos (clic para seleccionar y probar encaje o animación)
              </div>
              <div className="flex flex-wrap gap-2">
                {result.tiles.map((tile) => (
                  <div
                    key={tile.id}
                    className={`relative rounded border p-1 transition bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:12px_12px] ${
                      selectedTileId === tile.id
                        ? 'border-sky-400 ring-2 ring-sky-500/40'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTileId(tile.id)}
                      title={`Tile #${tile.id} (${tile.occurrences.length} apariciones)`}
                      className="block cursor-pointer"
                    >
                      <PixelBufferCanvas buffer={tile.buffer} scale={1} className="max-h-12 max-w-12" />
                    </button>
                    {sliceMode === 'manual' && (
                      <button
                        type="button"
                        title="Eliminar captura"
                        onClick={() =>
                          setManualCaptures((prev) => prev.filter((_, idx) => idx !== tile.id))
                        }
                        className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[0.72rem] text-white hover:bg-rose-500 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                    <span className="pointer-events-none absolute right-0.5 bottom-0.5 rounded bg-black/75 px-1 font-mono text-[0.65rem] text-slate-200">
                      #{tile.id}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: 3x3 Tileable Preview + Tile Animation Suggester */}
          <aside
            style={{ width: `${rightWidth}px` }}
            className="relative flex shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#14171f] p-4 text-xs space-y-4"
          >
            {/* Left Resize Handle */}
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
                setRightWidth(Math.max(260, Math.min(560, rightResizeRef.current.startW + dx)));
              }}
              onPointerUp={(e) => {
                rightResizeRef.current.active = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="absolute top-0 bottom-0 left-0 z-20 w-1.5 -ml-0.5 cursor-ew-resize hover:bg-sky-500/40 transition-colors"
            />
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                  <Grid className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{previewMode === '3x3' ? 'Encaje 3×3' : 'Mapa 8×8'}</span>
                </span>
                <div className="inline-flex rounded border border-slate-700 bg-[#181c24] p-0.5 text-[0.72rem]">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('3x3')}
                    className={`rounded px-1.5 py-0.5 cursor-pointer ${
                      previewMode === '3x3' ? 'bg-emerald-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    3×3
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('map8x8')}
                    className={`rounded px-1.5 py-0.5 cursor-pointer ${
                      previewMode === 'map8x8' ? 'bg-emerald-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    Mapa 8×8
                  </button>
                </div>
              </div>

              {previewMode === '3x3' ? (
                <>
                  <p className="mb-3 text-[0.78rem] text-slate-400">
                    Haz clic en cualquier celda para colocar el tile activo (<span className="font-mono text-sky-300">#{selectedTileId}</span>).
                  </p>

                  <div className="flex justify-center">
                    <div className="inline-grid grid-cols-3 gap-0 border border-slate-600 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]">
                      {previewGrid.map((tileId, cellIdx) => {
                        const tile = result.tiles[tileId];
                        const useAnimatedFrame =
                          animEnabled &&
                          tileId === selectedTileId &&
                          animFrames.length > 0;
                        const displayBuffer = useAnimatedFrame
                          ? animFrames[animFrameIdx % animFrames.length]
                          : tile?.buffer;

                        return (
                          <button
                            key={cellIdx}
                            type="button"
                            onClick={() => {
                              setPreviewGrid((prev) => {
                                const next = [...prev];
                                next[cellIdx] = selectedTileId;
                                return next;
                              });
                            }}
                            className="block border border-white/5 hover:border-sky-400/60 cursor-pointer"
                          >
                            {displayBuffer && (
                              <PixelBufferCanvas buffer={displayBuffer} scale={tileScale} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewGrid(Array(9).fill(selectedTileId))}
                    className="mt-3 w-full rounded border border-slate-700 bg-[#181c24] py-1.5 text-[0.78rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    Rellenar 3×3 con tile #{selectedTileId}
                  </button>
                </>
              ) : (
                <>
                  <p className="mb-2 text-[0.72rem] text-slate-400">
                    Clic izq: pintar <span className="font-mono text-sky-300">#{selectedTileId}</span> · Clic der: borrar celda.
                  </p>
                  <div className="flex justify-center">
                    <div
                      onContextMenu={(e) => e.preventDefault()}
                      className="inline-grid grid-cols-8 gap-0 border border-slate-600 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:12px_12px]"
                    >
                      {testMap.map((tileId, cellIdx) => {
                        const tile = tileId !== null ? result.tiles[tileId] : null;
                        const cellPx = Math.max(20, Math.min(34, Math.floor(240 / 8)));
                        return (
                          <button
                            key={cellIdx}
                            type="button"
                            onClick={() => {
                              setTestMap((prev) => {
                                const next = [...prev];
                                next[cellIdx] = selectedTileId;
                                return next;
                              });
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setTestMap((prev) => {
                                const next = [...prev];
                                next[cellIdx] = null;
                                return next;
                              });
                            }}
                            style={{ width: cellPx, height: cellPx }}
                            className="flex items-center justify-center border border-white/5 hover:border-sky-400/70 cursor-pointer overflow-hidden"
                          >
                            {tile && (
                              <PixelBufferCanvas
                                buffer={tile.buffer}
                                scale={cellPx / Math.max(1, tile.buffer.width)}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTestMap(Array(64).fill(null))}
                      className="rounded border border-slate-700 bg-[#181c24] py-1 text-[0.72rem] text-slate-300 hover:bg-slate-800 cursor-pointer"
                    >
                      Limpiar mapa
                    </button>
                    <button
                      type="button"
                      onClick={handleExportTestMapPng}
                      className="rounded bg-emerald-600/80 py-1 text-[0.72rem] font-medium text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      Exportar mapa PNG
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Tile Animation Suggester */}
            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Animar Tile #{selectedTileId}
                </span>
                {animEnabled && (
                  <button
                    type="button"
                    onClick={() => setAnimEnabled(false)}
                    className="text-[0.72rem] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Detener
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={!selectedTile}
                onClick={handleSuggestAnimation}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 py-1.5 text-[0.78rem] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Sugerir animación automática
              </button>

              {animSuggestion && animEnabled && (
                <p className="rounded bg-[#181c24] px-2.5 py-1.5 text-[0.72rem] text-slate-300 border border-slate-800">
                  <strong className="text-amber-300">{animSuggestion.label}:</strong>{' '}
                  {animSuggestion.reason}
                </p>
              )}

              {animEnabled && (
                <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-2.5">
                  <label className="block space-y-1">
                    <span className="text-[0.72rem] text-slate-400">Efecto</span>
                    <select
                      value={animKind}
                      onChange={(e) => setAnimKind(e.target.value as TileAnimKind)}
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                    >
                      <option value="water">Agua / Oleaje suave</option>
                      <option value="waterfall">Cascada / Flujo vertical</option>
                      <option value="scroll-x">Corriente horizontal (Scroll X)</option>
                      <option value="lava">Lava / Fuego suave</option>
                      <option value="wind-unidir">Brisa (una dirección → centro)</option>
                      <option value="wind">Brisa / Balanceo (izq ↔ der)</option>
                      <option value="wave-flag">Ondulación bandera / Algas</option>
                      <option value="breathe">Respiración / Latido (base fija)</option>
                      <option value="flicker">Parpadeo de antorcha / Luz</option>
                      <option value="shake">Vibración / Temblor</option>
                      <option value="sparkle">Destello / Ciclo de luminancia</option>
                      <option value="float">Flotación vertical (±1 px)</option>
                    </select>
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Frames</span>
                      <select
                        value={animFrameCount}
                        onChange={(e) => setAnimFrameCount(Number(e.target.value))}
                        className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 font-mono text-[0.78rem] text-slate-200"
                      >
                        {[4, 6, 8, 12, 16].map((n) => (
                          <option key={n} value={n}>
                            {n} frames
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Dirección</span>
                      <select
                        value={animDirection}
                        onChange={(e) =>
                          setAnimDirection(e.target.value as 'normal' | 'reverse')
                        }
                        className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                      >
                        <option value="normal">Normal</option>
                        <option value="reverse">Invertida</option>
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Amplitud (píxeles afectados)</span>
                      <span className="font-mono text-slate-200">{animAmplitude} px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      value={animAmplitude}
                      onChange={(e) => setAnimAmplitude(Number(e.target.value))}
                      className="w-full accent-amber-400"
                    />
                  </label>

                  <div className="space-y-2">
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[0.72rem] text-slate-400">
                        <span>Inicio Y (%)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={99}
                          step={1}
                          value={animStartPct}
                          onChange={(e) => setAnimStartPct(Number(e.target.value))}
                          className="flex-1 accent-amber-400"
                        />
                        <input
                          type="number"
                          min={0}
                          max={99}
                          step={1}
                          value={animStartPct}
                          onChange={(e) =>
                            setAnimStartPct(
                              Math.max(0, Math.min(99, Number(e.target.value) || 0))
                            )
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[0.72rem] text-slate-400">
                        <span>Fin Y (%)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={1}
                          max={100}
                          step={1}
                          value={animEndPct}
                          onChange={(e) => setAnimEndPct(Number(e.target.value))}
                          className="flex-1 accent-amber-400"
                        />
                        <input
                          type="number"
                          min={1}
                          max={100}
                          step={1}
                          value={animEndPct}
                          onChange={(e) =>
                            setAnimEndPct(
                              Math.max(1, Math.min(100, Number(e.target.value) || 1))
                            )
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[0.72rem] text-slate-400">
                        <span>Destellos</span>
                        <span className="font-mono text-slate-200">{animShimmer}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={10}
                        value={animShimmer}
                        onChange={(e) => setAnimShimmer(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[0.72rem] text-slate-400">
                        <span>Velocidad</span>
                        <span className="font-mono text-slate-200">{animFps} FPS</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={16}
                        value={animFps}
                        onChange={(e) => setAnimFps(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setAnimPlaying((p) => !p)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#14171f] px-2.5 py-1 text-[0.78rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      {animPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      {animPlaying ? 'Pausa' : 'Play'}
                    </button>
                    <span className="font-mono text-[0.72rem] text-slate-400">
                      F {animFrameIdx + 1}/{animFrames.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={handleExportTileAnimPng}
                      className="inline-flex items-center justify-center gap-1 rounded border border-slate-700 bg-[#14171f] py-1 text-[0.72rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      Tira PNG
                    </button>
                    <button
                      type="button"
                      onClick={handleExportTileAnimAseprite}
                      className="inline-flex items-center justify-center gap-1 rounded bg-amber-600/80 py-1 text-[0.72rem] font-medium text-white hover:bg-amber-500 cursor-pointer"
                    >
                      <Layers className="h-3 w-3" />
                      .aseprite
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Footer */}
        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-slate-800 bg-[#14171f] px-5 text-xs">
          <span className="truncate max-w-md text-[0.78rem] text-emerald-400">{exportStatus ?? ''}</span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={result.tiles.length === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5 text-amber-400" />
              Exportar JSON
            </button>
            <button
              type="button"
              disabled={result.tiles.length === 0}
              onClick={handleExportAseprite}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/50 bg-sky-600/20 px-3 py-1.5 font-medium text-sky-200 hover:bg-sky-600/30 disabled:opacity-40 cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              Exportar .aseprite
            </button>
            <button
              type="button"
              disabled={result.tiles.length === 0}
              onClick={handleExportPng}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar PNG
            </button>
          </div>
        </footer>

        {/* Bottom-right resize grip */}
        {!isMaximized && (
          <div
            title="Arrastra para redimensionar la ventana"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              resizeDragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                startW: modalSize.w,
                startH: modalSize.h
              };
            }}
            onPointerMove={(e) => {
              if (!resizeDragRef.current.active) return;
              const dx = e.clientX - resizeDragRef.current.startX;
              const dy = e.clientY - resizeDragRef.current.startY;
              setModalSize({
                w: Math.max(780, Math.min(window.innerWidth - 16, resizeDragRef.current.startW + dx * 2)),
                h: Math.max(540, Math.min(window.innerHeight - 16, resizeDragRef.current.startH + dy * 2))
              });
            }}
            onPointerUp={(e) => {
              resizeDragRef.current.active = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            className="absolute right-0 bottom-0 z-30 h-4 w-4 cursor-nwse-resize"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-slate-500">
              <path d="M14 6L6 14M14 10L10 14" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
};
