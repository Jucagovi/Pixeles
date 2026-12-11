import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  FileJson,
  FolderOutput,
  Layers,
  Maximize2,
  Minimize2,
  Mountain,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  X
} from 'lucide-react';
import { buildAsepriteBinary } from '@/pixel-engine/asepriteWriter';
import { hexToRgb } from '@/pixel-engine/palettes';
import {
  applyAtmosphereTint,
  buildParallaxMetadataJson,
  createDefaultParallaxLayers,
  extractBandLayer,
  makeHorizontalSeamless,
  type BuiltParallaxLayer,
  type ParallaxLayerConfig,
  type SeamlessMode
} from '@/pixel-engine/parallaxBuilder';
import { runPixelPipeline } from '@/pixel-engine/pipeline';
import type { PixelBuffer } from '@/pixel-engine/types';
import { useSessionStore } from '@/store/useSessionStore';
import { useStudioStore } from '@/store/useStudioStore';
import {
  mergeTouchupsIntoBuffer,
  pixelBufferToPngBytes,
  saveBinaryFile,
  saveTextFile
} from '@/utils/exportFiles';

interface ParallaxModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const LAYER_COLORS = [
  { border: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', badge: 'bg-sky-500 text-slate-950' },
  { border: '#34d399', bg: 'rgba(52, 211, 153, 0.18)', badge: 'bg-emerald-400 text-slate-950' },
  { border: '#fbbf24', bg: 'rgba(251, 191, 36, 0.18)', badge: 'bg-amber-400 text-slate-950' },
  { border: '#a78bfa', bg: 'rgba(167, 139, 250, 0.18)', badge: 'bg-violet-400 text-slate-950' },
  { border: '#f472b6', bg: 'rgba(244, 114, 182, 0.18)', badge: 'bg-pink-400 text-slate-950' }
];

export const ParallaxModal: React.FC<ParallaxModalProps> = ({ isOpen, onClose }) => {
  const image = useStudioStore((s) => s.image);
  const processed = useStudioStore((s) => s.processed);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const pipeline = useStudioStore((s) => s.pipeline);
  const grid = useStudioStore((s) => s.grid);

  const [layers, setLayers] = useState<ParallaxLayerConfig[]>(() =>
    createDefaultParallaxLayers(4)
  );
  const [customBuffers, setCustomBuffers] = useState<Record<string, PixelBuffer>>({});
  const [selectedLayerId, setSelectedLayerId] = useState<string>('layer-0');

  const [viewTab, setViewTab] = useState<'editor' | 'simulator'>('editor');
  const [skyColorHex, setSkyColorHex] = useState('#182329');
  const [playing, setPlaying] = useState(true);
  const [cameraSpeed, setCameraSpeed] = useState(40); // logical px / s
  const [manualCameraX, setManualCameraX] = useState(0);
  const cameraXRef = useRef(0);
  const [previewScale, setPreviewScale] = useState(2);
  const [editorZoom, setEditorZoom] = useState(2);
  const [editorPan, setEditorPan] = useState<{ x: number; y: number }>({ x: 16, y: 16 });
  const editorPanRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0
  });
  const bandDragRef = useRef<{
    active: boolean;
    layerId: string;
    mode: 'move' | 'n' | 's' | 'w' | 'e' | 'nw' | 'ne' | 'sw' | 'se';
    startClientX: number;
    startClientY: number;
    origStartXPct: number;
    origEndXPct: number;
    origStartYPct: number;
    origEndYPct: number;
  } | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Window sizing & resizable right panel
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

  const [rightWidth, setRightWidth] = useState(320);
  const rightResizeRef = useRef<{ active: boolean; startX: number; startW: number }>({
    active: false,
    startX: 0,
    startW: 320
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement>(null);
  const layerFileInputRef = useRef<HTMLInputElement>(null);

  const mergedSource = useMemo(() => {
    if (!processed) return null;
    return mergeTouchupsIntoBuffer(processed, touchupEdits);
  }, [processed, touchupEdits]);

  const skyColorRgb = useMemo(
    () => hexToRgb(skyColorHex) ?? { r: 24, g: 35, b: 41 },
    [skyColorHex]
  );

  const buildAllLayers = React.useCallback((): BuiltParallaxLayer[] => {
    if (!mergedSource) return [];
    const activePalette = processed?.palette;

    return layers.map((cfg) => {
      let buf =
        cfg.sourceType === 'custom' && customBuffers[cfg.id]
          ? customBuffers[cfg.id]
          : extractBandLayer(
              mergedSource,
              cfg.startXPct ?? 0,
              cfg.endXPct ?? 100,
              cfg.startYPct,
              cfg.endYPct
            );

      if (cfg.makeSeamless) {
        buf = makeHorizontalSeamless(buf, cfg.seamlessMode, cfg.seamlessOverlapPct);
      }
      if (cfg.atmosphereTintPct > 0) {
        buf = applyAtmosphereTint(buf, skyColorRgb, cfg.atmosphereTintPct, activePalette);
      }
      return { config: cfg, buffer: buf };
    });
  }, [layers, mergedSource, customBuffers, skyColorRgb, processed?.palette]);

  // Only build offscreen canvases when Simulator tab is active (keeps Editor dragging 60fps!)
  const layerCanvases = useMemo(() => {
    if (viewTab !== 'simulator') return [];
    return buildAllLayers().map((bl) => {
      const c = document.createElement('canvas');
      c.width = bl.buffer.width;
      c.height = bl.buffer.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(bl.buffer.data), bl.buffer.width, bl.buffer.height),
          0,
          0
        );
      }
      return { config: bl.config, canvas: c };
    });
  }, [viewTab, buildAllLayers]);

  const drawSimulatorFrame = React.useCallback(() => {
    if (!mergedSource || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const w = mergedSource.width;
    const h = mergedSource.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = skyColorHex;
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    const camX = cameraXRef.current;
    for (const item of layerCanvases) {
      if (!item.config.visible) continue;
      const lw = item.canvas.width;
      if (lw <= 0) continue;

      const shift = Math.round(camX * item.config.scrollFactorX);
      const offsetX = ((-shift % lw) + lw) % lw;
      const oy = Math.round(item.config.offsetY);

      for (let drawX = offsetX - lw; drawX < w; drawX += lw) {
        ctx.drawImage(item.canvas, drawX, oy);
      }
    }
  }, [mergedSource, layerCanvases, skyColorHex]);

  // Auto-scroll animation loop (direct canvas draw without React re-renders)
  useEffect(() => {
    if (!isOpen || viewTab !== 'simulator') return;
    drawSimulatorFrame();
    if (!playing) return;

    let raf = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      cameraXRef.current = (cameraXRef.current + cameraSpeed * dt) % 100000;
      drawSimulatorFrame();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isOpen, playing, cameraSpeed, viewTab, drawSimulatorFrame]);

  // Draw source image in graphical layer editor
  useEffect(() => {
    if (!isOpen || viewTab !== 'editor' || !mergedSource || !editorCanvasRef.current) return;
    const canvas = editorCanvasRef.current;
    canvas.width = mergedSource.width;
    canvas.height = mergedSource.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(mergedSource.data), mergedSource.width, mergedSource.height),
      0,
      0
    );
  }, [isOpen, viewTab, mergedSource]);

  if (!isOpen || !mergedSource) return null;

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0] ?? null;
  const baseName = (image?.fileName ?? 'parallax').replace(/\.[^.]+$/, '');

  const updateLayer = (id: string, patch: Partial<ParallaxLayerConfig>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= layers.length) return;
    setLayers((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleAddCustomLayer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('No se pudo cargar la imagen de capa.'));
        el.src = url;
      });
      const tmp = document.createElement('canvas');
      tmp.width = img.naturalWidth;
      tmp.height = img.naturalHeight;
      const tctx = tmp.getContext('2d');
      if (!tctx) return;
      tctx.drawImage(img, 0, 0);
      const rawData = tctx.getImageData(0, 0, tmp.width, tmp.height);

      const processedLayer = runPixelPipeline(
        { width: tmp.width, height: tmp.height, data: rawData.data },
        pipeline
      );

      const id = `custom-${Date.now()}`;
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      setCustomBuffers((prev) => ({ ...prev, [id]: processedLayer.logicalBuffer }));
      setLayers((prev) => [
        ...prev,
        {
          id,
          name: cleanName,
          visible: true,
          sourceType: 'custom',
          startXPct: 0,
          endXPct: 100,
          startYPct: 0,
          endYPct: 100,
          scrollFactorX: 0.5,
          offsetY: 0,
          makeSeamless: true,
          seamlessMode: 'blend',
          seamlessOverlapPct: 10,
          atmosphereTintPct: 0
        }
      ]);
      setSelectedLayerId(id);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleExportAseprite = async () => {
    const visibleLayers = buildAllLayers().filter((l) => l.config.visible);
    if (visibleLayers.length === 0) return;

    const bytes = buildAsepriteBinary({
      width: mergedSource.width,
      height: mergedSource.height,
      gridWidth: grid.size || 64,
      gridHeight: grid.size || 64,
      palette: processed?.palette,
      layers: visibleLayers.map((l) => ({
        name: l.config.name,
        frames: [l.buffer]
      }))
    });

    const saved = await saveBinaryFile(
      bytes,
      `${baseName}_parallax.aseprite`,
      'aseprite',
      'Archivo Aseprite multicapa',
      'Exportar Parallax .aseprite',
      '06_parallax'
    );
    if (saved) setExportStatus(`.aseprite multicapa guardado: ${saved}`);
  };

  const handleExportJson = async () => {
    const visibleLayers = buildAllLayers().filter((l) => l.config.visible);
    const json = buildParallaxMetadataJson(visibleLayers, image?.fileName ?? 'parallax.png');
    const saved = await saveTextFile(
      json,
      `${baseName}_parallax.json`,
      'json',
      'Metadatos Parallax JSON',
      'Exportar Metadatos Parallax',
      '06_parallax'
    );
    if (saved) setExportStatus(`JSON guardado: ${saved}`);
  };

  const handleExportFolder = async () => {
    if (!window.pixelForgeAPI) return;
    const defaultDir = useSessionStore.getState().getSubdirPath('06_parallax');
    const folder = await window.pixelForgeAPI.selectOutputFolder(defaultDir);
    if (!folder) return;

    const visibleLayers = buildAllLayers().filter((l) => l.config.visible);
    const filesToWrite: Array<{ fileName: string; data: Uint8Array | string }> = [];

    for (const layer of visibleLayers) {
      const pngBytes = await pixelBufferToPngBytes(layer.buffer);
      filesToWrite.push({
        fileName: `${layer.config.name}.png`,
        data: pngBytes
      });
    }
    filesToWrite.push({
      fileName: `${baseName}_parallax.json`,
      data: buildParallaxMetadataJson(visibleLayers, image?.fileName ?? 'parallax.png')
    });

    const written = await window.pixelForgeAPI.saveFilesToFolder({
      folderPath: folder,
      files: filesToWrite
    });
    setExportStatus(`${written.length} archivo(s) exportados en ${folder}`);
  };

  const boxStyle: React.CSSProperties = isMaximized
    ? { width: '100vw', height: '100vh' }
    : {
        width: `${Math.max(820, Math.min(window.innerWidth - 16, modalSize.w))}px`,
        height: `${Math.max(560, Math.min(window.innerHeight - 16, modalSize.h))}px`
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
            <Mountain className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Generador de Fondos Parallax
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
          {/* Left: Layer Stack & Presets */}
          <aside className="w-72 shrink-0 flex flex-col border-r border-slate-800 bg-[#14171f] p-4 text-xs space-y-4 overflow-y-auto">
            <div className="space-y-1.5">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                Dividir imagen en capas
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([3, 4, 5] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => {
                      const next = createDefaultParallaxLayers(cnt);
                      setLayers(next);
                      setSelectedLayerId(next[0].id);
                    }}
                    className="rounded border border-slate-700 bg-[#181c24] py-1.5 font-mono text-[0.78rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    {cnt} capas
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                  Capas ({layers.length})
                </span>
                <input
                  ref={layerFileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={handleAddCustomLayer}
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const id = `band-${Date.now()}`;
                      setLayers((prev) => [
                        ...prev,
                        {
                          id,
                          name: `0${prev.length + 1}_Banda`,
                          visible: true,
                          sourceType: 'band',
                          startXPct: 10,
                          endXPct: 90,
                          startYPct: 25,
                          endYPct: 75,
                          scrollFactorX: 0.5,
                          offsetY: 0,
                          makeSeamless: true,
                          seamlessMode: 'blend',
                          seamlessOverlapPct: 10,
                          atmosphereTintPct: 0
                        }
                      ]);
                      setSelectedLayerId(id);
                      setViewTab('editor');
                    }}
                    title="Añadir nueva franja sobre la imagen"
                    className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[0.72rem] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Franja
                  </button>
                  <button
                    type="button"
                    onClick={() => layerFileInputRef.current?.click()}
                    title="Añadir capa desde archivo de imagen"
                    className="inline-flex items-center gap-0.5 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[0.72rem] text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Imagen
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {layers.map((layer, idx) => (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedLayerId(layer.id)}
                    className={`flex items-center justify-between rounded border px-2 py-1.5 cursor-pointer transition ${
                      selectedLayer?.id === layer.id
                        ? 'border-sky-500 bg-sky-500/15'
                        : 'border-slate-800 bg-[#181c24] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateLayer(layer.id, { visible: !layer.visible });
                        }}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
                      </button>
                      <span className="truncate text-[0.78rem] text-slate-200">{layer.name}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 ml-1">
                      <span className="font-mono text-[0.72rem] text-sky-300">
                        {layer.scrollFactorX.toFixed(2)}×
                      </span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(idx, -1);
                        }}
                        className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layers.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(idx, 1);
                        }}
                        className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={layers.length <= 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLayers((prev) => prev.filter((item) => item.id !== layer.id));
                        }}
                        className="p-0.5 text-rose-400 hover:text-rose-300 disabled:opacity-25 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          {/* Center: Graphical Layer Editor OR Live Parallax Simulator */}
          <div className="flex flex-1 flex-col overflow-hidden bg-[#111419] p-4 space-y-3 min-w-0">
            {/* View Tab Switcher */}
            <div className="flex items-center justify-between">
              <div className="inline-flex rounded-md border border-slate-700 bg-[#14171f] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewTab('editor')}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1 font-medium cursor-pointer transition ${
                    viewTab === 'editor'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  1. Seleccionar Capas (Gráfico)
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('simulator')}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1 font-medium cursor-pointer transition ${
                    viewTab === 'simulator'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  2. Simular Parallax
                </button>
              </div>

              {viewTab === 'editor' && (
                <div className="flex items-center gap-1 text-[0.78rem]">
                  <span className="font-mono text-[0.72rem] text-slate-400 mr-1">
                    {Math.round(editorZoom * 100)}%
                  </span>
                  {[1, 2, 3, 4].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setEditorZoom(z)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[0.72rem] cursor-pointer ${
                        Math.abs(editorZoom - z) < 0.05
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
                      setEditorZoom(2);
                      setEditorPan({ x: 16, y: 16 });
                    }}
                    className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[0.72rem] text-slate-300 hover:text-white cursor-pointer"
                  >
                    Centrar
                  </button>
                </div>
              )}
            </div>

            {viewTab === 'editor' ? (
              <>
                <div
                  className="relative flex-1 overflow-hidden rounded-lg border border-slate-800 bg-[#0d1015] select-none"
                  onWheel={(e) => {
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const mx = e.clientX - rect.left;
                    const my = e.clientY - rect.top;
                    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
                    const nextZoom = Math.min(12, Math.max(0.5, editorZoom * factor));
                    if (nextZoom === editorZoom) return;
                    const ratio = nextZoom / editorZoom;
                    setEditorZoom(nextZoom);
                    setEditorPan({
                      x: mx - (mx - editorPan.x) * ratio,
                      y: my - (my - editorPan.y) * ratio
                    });
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 1) return;
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    editorPanRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
                  }}
                  onPointerMove={(e) => {
                    if (editorPanRef.current.active) {
                      const dx = e.clientX - editorPanRef.current.lastX;
                      const dy = e.clientY - editorPanRef.current.lastY;
                      editorPanRef.current.lastX = e.clientX;
                      editorPanRef.current.lastY = e.clientY;
                      setEditorPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                      return;
                    }
                    if (bandDragRef.current?.active) {
                      const drag = bandDragRef.current;
                      const imgW = mergedSource.width * editorZoom;
                      const imgH = mergedSource.height * editorZoom;
                      const dxPct = Math.round(((e.clientX - drag.startClientX) / Math.max(1, imgW)) * 100);
                      const dyPct = Math.round(((e.clientY - drag.startClientY) / Math.max(1, imgH)) * 100);

                      if (drag.mode === 'move') {
                        const spanX = drag.origEndXPct - drag.origStartXPct;
                        const spanY = drag.origEndYPct - drag.origStartYPct;
                        const nextX0 = Math.max(0, Math.min(100 - spanX, drag.origStartXPct + dxPct));
                        const nextY0 = Math.max(0, Math.min(100 - spanY, drag.origStartYPct + dyPct));
                        updateLayer(drag.layerId, {
                          startXPct: nextX0,
                          endXPct: nextX0 + spanX,
                          startYPct: nextY0,
                          endYPct: nextY0 + spanY
                        });
                      } else {
                        let left = drag.origStartXPct;
                        let right = drag.origEndXPct;
                        let top = drag.origStartYPct;
                        let bottom = drag.origEndYPct;

                        if (drag.mode.includes('w')) {
                          left = Math.max(0, Math.min(right - 2, drag.origStartXPct + dxPct));
                        }
                        if (drag.mode.includes('e')) {
                          right = Math.min(100, Math.max(left + 2, drag.origEndXPct + dxPct));
                        }
                        if (drag.mode.includes('n')) {
                          top = Math.max(0, Math.min(bottom - 2, drag.origStartYPct + dyPct));
                        }
                        if (drag.mode.includes('s')) {
                          bottom = Math.min(100, Math.max(top + 2, drag.origEndYPct + dyPct));
                        }

                        updateLayer(drag.layerId, {
                          startXPct: left,
                          endXPct: right,
                          startYPct: top,
                          endYPct: bottom
                        });
                      }
                    }
                  }}
                  onPointerUp={(e) => {
                    editorPanRef.current.active = false;
                    bandDragRef.current = null;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                >
                  <div
                    style={{ transform: `translate(${editorPan.x}px, ${editorPan.y}px)` }}
                    className="relative inline-block rounded border border-slate-700 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]"
                  >
                    <canvas
                      ref={editorCanvasRef}
                      style={{
                        width: mergedSource.width * editorZoom,
                        height: mergedSource.height * editorZoom
                      }}
                      className="pixelated-canvas block"
                    />

                    {/* Graphical 2D Band Overlays */}
                    {layers.map((layer, idx) => {
                      if (!layer.visible || layer.sourceType !== 'band') return null;
                      const palette = LAYER_COLORS[idx % LAYER_COLORS.length];
                      const isSelected = selectedLayer?.id === layer.id;
                      const leftPct = Math.min(layer.startXPct ?? 0, layer.endXPct ?? 100);
                      const rightPct = Math.max(layer.startXPct ?? 0, layer.endXPct ?? 100);
                      const topPct = Math.min(layer.startYPct, layer.endYPct);
                      const botPct = Math.max(layer.startYPct, layer.endYPct);

                      return (
                        <div
                          key={layer.id}
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.max(1, rightPct - leftPct)}%`,
                            top: `${topPct}%`,
                            height: `${Math.max(1, botPct - topPct)}%`,
                            borderColor: palette.border,
                            backgroundColor: isSelected ? palette.bg : 'transparent'
                          }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            setSelectedLayerId(layer.id);
                            (e.currentTarget.parentElement?.parentElement as HTMLElement)?.setPointerCapture(
                              e.pointerId
                            );
                            bandDragRef.current = {
                              active: true,
                              layerId: layer.id,
                              mode: 'move',
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origStartXPct: leftPct,
                              origEndXPct: rightPct,
                              origStartYPct: topPct,
                              origEndYPct: botPct
                            };
                          }}
                          className={`absolute cursor-move border-2 transition-colors ${
                            isSelected ? 'z-20 border-solid' : 'z-10 border-dashed opacity-75 hover:opacity-100'
                          }`}
                        >
                          <span
                            className={`pointer-events-none absolute top-1 left-2 whitespace-nowrap rounded px-1.5 py-0.5 text-[0.72rem] font-semibold shadow ${palette.badge}`}
                          >
                            {layer.name} (X:{leftPct}–{rightPct}% · Y:{topPct}–{botPct}%)
                          </span>

                          {isSelected && (
                            <>
                              {(
                                [
                                  { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                                  { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-n-resize' },
                                  { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                                  { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-e-resize' },
                                  { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                                  { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-s-resize' },
                                  { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                                  { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-w-resize' }
                                ] as const
                              ).map((h) => (
                                <div
                                  key={h.id}
                                  onPointerDown={(e) => {
                                    if (e.button !== 0) return;
                                    e.stopPropagation();
                                    (e.currentTarget.parentElement?.parentElement?.parentElement as HTMLElement)?.setPointerCapture(
                                      e.pointerId
                                    );
                                    bandDragRef.current = {
                                      active: true,
                                      layerId: layer.id,
                                      mode: h.id,
                                      startClientX: e.clientX,
                                      startClientY: e.clientY,
                                      origStartXPct: leftPct,
                                      origEndXPct: rightPct,
                                      origStartYPct: topPct,
                                      origEndYPct: botPct
                                    };
                                  }}
                                  className={`absolute h-3 w-3 rounded-[2px] border border-black bg-white shadow hover:bg-amber-300 ${h.cls}`}
                                />
                              ))}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <p className="text-[0.78rem] text-slate-400">
                  Haz clic en cualquier banda para seleccionarla, arrastra sus tiradores superior/inferior para definir el recorte de cada capa (rueda = zoom, botón central = mover) y luego pulsa <strong className="text-emerald-300">2. Simular Parallax</strong>.
                </p>
              </>
            ) : (
              <>
                <div className="flex flex-1 items-center justify-center overflow-auto rounded-lg border border-slate-800 bg-[#0d1015] p-4">
                  <canvas
                    ref={canvasRef}
                    style={{
                      width: mergedSource.width * previewScale,
                      height: mergedSource.height * previewScale
                    }}
                    className="pixelated-canvas rounded border border-slate-700 shadow-lg"
                  />
                </div>

                {/* Simulator Playback Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#14171f] px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (playing) {
                          setManualCameraX(Math.round(cameraXRef.current % (mergedSource.width * 2)));
                        }
                        setPlaying((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500 cursor-pointer"
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? 'Pausa' : 'Scroll'}
                    </button>

                    <label className="flex items-center gap-1.5 text-[0.78rem] text-slate-400">
                      <span>Vel:</span>
                      <input
                        type="range"
                        min={-150}
                        max={150}
                        step={5}
                        value={cameraSpeed}
                        onChange={(e) => setCameraSpeed(Number(e.target.value))}
                        className="w-24 accent-sky-500"
                      />
                      <span className="w-12 font-mono text-slate-200">{cameraSpeed}px/s</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[0.78rem] text-slate-400">
                      <span>Cámara X:</span>
                      <input
                        type="range"
                        min={0}
                        max={mergedSource.width * 2}
                        value={manualCameraX}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setPlaying(false);
                          setManualCameraX(val);
                          cameraXRef.current = val;
                          drawSimulatorFrame();
                        }}
                        className="w-24 accent-emerald-400"
                      />
                    </label>

                    <label className="flex items-center gap-1.5 text-[0.78rem] text-slate-400">
                      <span>Cielo:</span>
                      <input
                        type="color"
                        value={skyColorHex}
                        onChange={(e) => setSkyColorHex(e.target.value)}
                        className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-[#181c24] p-0.5"
                      />
                    </label>

                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4].map((z) => (
                        <button
                          key={z}
                          type="button"
                          onClick={() => setPreviewScale(z)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[0.72rem] cursor-pointer ${
                            previewScale === z
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {z}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right: Selected Layer Properties (Resizable) */}
          <aside
            style={{ width: `${rightWidth}px` }}
            className="relative flex shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#14171f] p-4 text-xs space-y-4"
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
                setRightWidth(Math.max(260, Math.min(540, rightResizeRef.current.startW + dx)));
              }}
              onPointerUp={(e) => {
                rightResizeRef.current.active = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="absolute top-0 bottom-0 left-0 z-20 w-1.5 -ml-0.5 cursor-ew-resize hover:bg-sky-500/40 transition-colors"
            />

            {selectedLayer ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-400">
                    Propiedades de Capa
                  </span>
                  <input
                    type="text"
                    value={selectedLayer.name}
                    onChange={(e) => updateLayer(selectedLayer.id, { name: e.target.value })}
                    className="w-full rounded border border-slate-700 bg-[#181c24] px-2 py-1 text-slate-200"
                  />
                </div>

                {selectedLayer.sourceType === 'band' && (
                  <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-2.5">
                    <span className="block text-[0.72rem] font-semibold uppercase text-slate-400">
                      Área de recorte (X e Y)
                    </span>
                    <div className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Inicio X (%)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={99}
                          step={1}
                          value={selectedLayer.startXPct ?? 0}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { startXPct: Number(e.target.value) })
                          }
                          className="flex-1 accent-sky-500"
                        />
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={selectedLayer.startXPct ?? 0}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              startXPct: Math.max(0, Math.min(99, Number(e.target.value) || 0))
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Fin X (%)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={1}
                          max={100}
                          step={1}
                          value={selectedLayer.endXPct ?? 100}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { endXPct: Number(e.target.value) })
                          }
                          className="flex-1 accent-sky-500"
                        />
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={selectedLayer.endXPct ?? 100}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              endXPct: Math.max(1, Math.min(100, Number(e.target.value) || 1))
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>

                    <div className="space-y-0.5 border-t border-slate-800/80 pt-1.5">
                      <span className="text-[0.72rem] text-slate-400">Inicio Y (%)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={99}
                          step={1}
                          value={selectedLayer.startYPct}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { startYPct: Number(e.target.value) })
                          }
                          className="flex-1 accent-sky-500"
                        />
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={selectedLayer.startYPct}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              startYPct: Math.max(0, Math.min(99, Number(e.target.value) || 0))
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[0.72rem] text-slate-400">Fin Y (%)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={1}
                          max={100}
                          step={1}
                          value={selectedLayer.endYPct}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { endYPct: Number(e.target.value) })
                          }
                          className="flex-1 accent-sky-500"
                        />
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={selectedLayer.endYPct}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              endYPct: Math.max(1, Math.min(100, Number(e.target.value) || 1))
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-[#14171f] px-1.5 py-0.5 text-right font-mono text-[0.78rem] text-slate-200"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-2.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Velocidad Parallax (X)</span>
                      <span className="font-mono text-sky-300">
                        {selectedLayer.scrollFactorX.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={selectedLayer.scrollFactorX}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { scrollFactorX: Number(e.target.value) })
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Desplazamiento vertical (Offset Y)</span>
                      <span className="font-mono text-slate-200">{selectedLayer.offsetY} px</span>
                    </div>
                    <input
                      type="range"
                      min={-128}
                      max={128}
                      step={1}
                      value={selectedLayer.offsetY}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { offsetY: Number(e.target.value) })
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>
                </div>

                <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-[0.78rem] text-slate-200">Seamless Horizontal</span>
                    <input
                      type="checkbox"
                      checked={selectedLayer.makeSeamless}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { makeSeamless: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                  </label>

                  {selectedLayer.makeSeamless && (
                    <>
                      <label className="block space-y-1">
                        <span className="text-[0.72rem] text-slate-400">Método de empalme</span>
                        <select
                          value={selectedLayer.seamlessMode}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              seamlessMode: e.target.value as SeamlessMode
                            })
                          }
                          className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                        >
                          <option value="blend">Crossfade en bordes</option>
                          <option value="mirror">Simetría / Espejo en bordes</option>
                        </select>
                      </label>

                      <label className="block space-y-0.5">
                        <div className="flex justify-between text-[0.72rem] text-slate-400">
                          <span>Solapamiento</span>
                          <span className="font-mono text-slate-200">
                            {selectedLayer.seamlessOverlapPct}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={35}
                          step={1}
                          value={selectedLayer.seamlessOverlapPct}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, {
                              seamlessOverlapPct: Number(e.target.value)
                            })
                          }
                          className="w-full accent-sky-500"
                        />
                      </label>
                    </>
                  )}
                </div>

                <div className="space-y-1.5 rounded-md border border-slate-800 bg-[#181c24] p-2.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[0.72rem] text-slate-400">
                      <span>Tinte atmosférico (profundidad)</span>
                      <span className="font-mono text-slate-200">
                        {selectedLayer.atmosphereTintPct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={5}
                      value={selectedLayer.atmosphereTintPct}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          atmosphereTintPct: Number(e.target.value)
                        })
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">Selecciona una capa para editarla.</p>
            )}
          </aside>
        </div>

        {/* Footer */}
        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-slate-800 bg-[#14171f] px-5 text-xs">
          <span className="truncate max-w-md text-[0.78rem] text-emerald-400">
            {exportStatus ?? ''}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5 text-amber-400" />
              Exportar JSON
            </button>
            <button
              type="button"
              onClick={handleExportAseprite}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/50 bg-sky-600/20 px-3 py-1.5 font-medium text-sky-200 hover:bg-sky-600/30 cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              .aseprite multicapa
            </button>
            <button
              type="button"
              onClick={handleExportFolder}
              className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500 cursor-pointer"
            >
              <FolderOutput className="h-3.5 w-3.5" />
              Exportar PNGs a carpeta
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
                w: Math.max(820, Math.min(window.innerWidth - 16, resizeDragRef.current.startW + dx * 2)),
                h: Math.max(560, Math.min(window.innerHeight - 16, resizeDragRef.current.startH + dy * 2))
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
