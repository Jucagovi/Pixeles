import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Download,
  FileJson,
  FolderOutput,
  Maximize2,
  Minimize2,
  X
} from 'lucide-react';
import {
  buildPropsAtlasJson,
  detectPropIslands,
  packPropsAtlas,
  type PropDetectParams
} from '@/pixel-engine/propSlicer';
import type { PixelBuffer } from '@/pixel-engine/types';
import { useSessionStore } from '@/store/useSessionStore';
import { useStudioStore } from '@/store/useStudioStore';
import {
  mergeTouchupsIntoBuffer,
  pixelBufferToPngBytes,
  savePngBuffer,
  saveTextFile
} from '@/utils/exportFiles';

interface PropsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PropCanvas: React.FC<{ buffer: PixelBuffer; scale?: number; className?: string }> = ({
  buffer,
  scale = 1,
  className = ''
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = buffer.width;
    c.height = buffer.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(buffer.data), buffer.width, buffer.height),
      0,
      0
    );
  }, [buffer]);
  return (
    <canvas
      ref={ref}
      style={{ width: buffer.width * scale, height: buffer.height * scale }}
      className={`pixelated-canvas ${className}`}
    />
  );
};

export const PropsModal: React.FC<PropsModalProps> = ({ isOpen, onClose }) => {
  const image = useStudioStore((s) => s.image);
  const processed = useStudioStore((s) => s.processed);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);

  const [params, setParams] = useState<PropDetectParams>({
    minArea: 12,
    padding: 1,
    mergeDistance: 1
  });
  const [excludedIds, setExcludedIds] = useState<Set<number>>(new Set());
  const [zoom, setZoom] = useState(2);
  const [pan, setPan] = useState({ x: 16, y: 16 });
  const panRef = useRef({ active: false, lastX: 0, lastY: 0 });
  const [isMaximized, setIsMaximized] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const mergedSource = useMemo(() => {
    if (!processed) return null;
    return mergeTouchupsIntoBuffer(processed, touchupEdits);
  }, [processed, touchupEdits]);

  const detected = useMemo(() => {
    if (!mergedSource) return [];
    return detectPropIslands(mergedSource, params);
  }, [mergedSource, params]);

  useEffect(() => {
    setExcludedIds(new Set());
  }, [detected.length]);

  const activeProps = useMemo(
    () => detected.filter((p) => !excludedIds.has(p.id)),
    [detected, excludedIds]
  );

  const atlas = useMemo(() => packPropsAtlas(activeProps, 2, 512), [activeProps]);

  if (!isOpen || !mergedSource) return null;

  const baseName = (image?.fileName ?? 'props').replace(/\.[^.]+$/, '');

  const handleExportFolder = async () => {
    if (!window.pixelForgeAPI || activeProps.length === 0) return;
    const defaultDir = useSessionStore.getState().getSubdirPath('04_props');
    const folder = await window.pixelForgeAPI.selectOutputFolder(defaultDir);
    if (!folder) return;

    const filesToWrite: Array<{ fileName: string; data: Uint8Array | string }> = [];
    for (let i = 0; i < activeProps.length; i++) {
      const p = activeProps[i];
      const pngBytes = await pixelBufferToPngBytes(p.buffer);
      filesToWrite.push({
        fileName: `${baseName}_prop_${String(i + 1).padStart(2, '0')}.png`,
        data: pngBytes
      });
    }
    const written = await window.pixelForgeAPI.saveFilesToFolder({
      folderPath: folder,
      files: filesToWrite
    });
    setExportStatus(`${written.length} prop(s) exportados en ${folder}`);
  };

  const handleExportAtlasPng = async () => {
    const saved = await savePngBuffer(
      atlas.atlasBuffer,
      `${baseName}_props_atlas.png`,
      'Exportar Atlas de Props PNG',
      '04_props'
    );
    if (saved) setExportStatus(`Atlas PNG guardado: ${saved}`);
  };

  const handleExportAtlasJson = async () => {
    const json = buildPropsAtlasJson(atlas, image?.fileName ?? 'props.png');
    const saved = await saveTextFile(
      json,
      `${baseName}_props_atlas.json`,
      'json',
      'Atlas JSON',
      'Exportar Metadatos Atlas',
      '04_props'
    );
    if (saved) setExportStatus(`JSON guardado: ${saved}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
      <div
        className={`flex flex-col overflow-hidden border border-slate-700 bg-[#181c24] shadow-2xl ${
          isMaximized ? 'h-screen w-screen rounded-none' : 'h-[90vh] w-[92vw] rounded-xl'
        }`}
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 px-5">
          <div className="flex items-center gap-2.5">
            <Boxes className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Detector Automático de Props Sueltos (Islas)
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsMaximized((m) => !m)}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* Left Controls */}
          <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-r border-slate-800 bg-[#14171f] p-4 text-xs">
            <div className="space-y-3 rounded-md border border-slate-800 bg-[#181c24] p-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-[0.78rem] text-slate-300">
                  <span>Área mínima (píxeles)</span>
                  <span className="font-mono text-sky-300">{params.minArea} px</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={params.minArea}
                  onChange={(e) => setParams((p) => ({ ...p, minArea: Number(e.target.value) }))}
                  className="w-full accent-sky-500"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[0.78rem] text-slate-300">
                  <span>Distancia de fusión</span>
                  <span className="font-mono text-sky-300">{params.mergeDistance} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={6}
                  step={1}
                  value={params.mergeDistance}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, mergeDistance: Number(e.target.value) }))
                  }
                  className="w-full accent-sky-500"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[0.78rem] text-slate-300">
                  <span>Margen por prop (Padding)</span>
                  <span className="font-mono text-sky-300">{params.padding} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={1}
                  value={params.padding}
                  onChange={(e) => setParams((p) => ({ ...p, padding: Number(e.target.value) }))}
                  className="w-full accent-sky-500"
                />
              </label>
            </div>

            <div className="rounded-md border border-slate-800 bg-[#181c24] p-3 space-y-1 text-[0.78rem]">
              <div className="flex justify-between text-slate-400">
                <span>Props detectados:</span>
                <span className="font-mono text-slate-200">{detected.length}</span>
              </div>
              <div className="flex justify-between text-sky-300 font-medium">
                <span>Seleccionados para exportar:</span>
                <span className="font-mono">{activeProps.length}</span>
              </div>
              <div className="flex justify-between text-[0.72rem] text-slate-400">
                <span>Tamaño del Atlas:</span>
                <span className="font-mono">
                  {atlas.atlasBuffer.width}×{atlas.atlasBuffer.height} px
                </span>
              </div>
            </div>

            <p className="text-[0.72rem] text-slate-400">
              Haz clic en cualquier recuadro sobre la imagen o en la galería inferior para incluir o excluir un prop.
            </p>
          </aside>

          {/* Center: Bounding boxes preview + Prop Gallery */}
          <div className="flex flex-1 flex-col overflow-hidden bg-[#111419] p-4 space-y-3 min-w-0">
            <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#0d1015]">
              <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2 text-[0.78rem]">
                <span className="text-slate-400">
                  Vista de detección (rueda = zoom · botón central = mover)
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoom(z)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[0.72rem] cursor-pointer ${
                        Math.abs(zoom - z) < 0.05
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {z}×
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(2);
                      setPan({ x: 16, y: 16 });
                    }}
                    className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[0.72rem] text-slate-300 cursor-pointer"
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
                  const nextZoom = Math.min(12, Math.max(0.5, zoom * factor));
                  const ratio = nextZoom / zoom;
                  setZoom(nextZoom);
                  setPan({ x: mx - (mx - pan.x) * ratio, y: my - (my - pan.y) * ratio });
                }}
                onPointerDown={(e) => {
                  if (e.button !== 1) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  panRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
                }}
                onPointerMove={(e) => {
                  if (!panRef.current.active) return;
                  const dx = e.clientX - panRef.current.lastX;
                  const dy = e.clientY - panRef.current.lastY;
                  panRef.current.lastX = e.clientX;
                  panRef.current.lastY = e.clientY;
                  setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                }}
                onPointerUp={(e) => {
                  panRef.current.active = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
              >
                <div
                  style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
                  className="relative inline-block rounded border border-slate-700 bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:16px_16px]"
                >
                  <PropCanvas buffer={mergedSource} scale={zoom} />
                  {detected.map((prop) => {
                    const isExcluded = excludedIds.has(prop.id);
                    return (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => {
                          setExcludedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(prop.id)) next.delete(prop.id);
                            else next.add(prop.id);
                            return next;
                          });
                        }}
                        style={{
                          left: prop.x * zoom,
                          top: prop.y * zoom,
                          width: (prop.width - params.padding * 2) * zoom,
                          height: (prop.height - params.padding * 2) * zoom
                        }}
                        className={`absolute border transition cursor-pointer ${
                          isExcluded
                            ? 'border-rose-500/50 bg-rose-500/10 opacity-45'
                            : 'border-emerald-400 bg-emerald-400/10 hover:bg-emerald-400/20'
                        }`}
                      >
                        <span className="absolute -top-4 left-0 rounded bg-black/80 px-1 font-mono text-[0.65rem] text-emerald-300">
                          #{prop.id + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Gallery */}
            <div className="h-40 shrink-0 overflow-y-auto rounded-lg border border-slate-800 bg-[#14171f] p-3">
              <div className="flex flex-wrap gap-2">
                {detected.map((prop) => {
                  const isExcluded = excludedIds.has(prop.id);
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => {
                        setExcludedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(prop.id)) next.delete(prop.id);
                          else next.add(prop.id);
                          return next;
                        });
                      }}
                      className={`relative rounded border p-1.5 transition cursor-pointer bg-[repeating-conic-gradient(#1b2029_0%_25%,#232936_0%_50%)] bg-[length:12px_12px] ${
                        isExcluded
                          ? 'border-rose-500/40 opacity-35'
                          : 'border-slate-700 hover:border-emerald-400'
                      }`}
                      title={`${prop.name} (${prop.width}×${prop.height} px)`}
                    >
                      <PropCanvas buffer={prop.buffer} scale={1} className="max-h-14 max-w-14" />
                      <span className="absolute right-0.5 bottom-0.5 rounded bg-black/80 px-1 font-mono text-[0.65rem] text-slate-200">
                        {prop.width}×{prop.height}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-slate-800 bg-[#14171f] px-5 text-xs">
          <span className="truncate max-w-md text-[0.78rem] text-emerald-400">{exportStatus ?? ''}</span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={activeProps.length === 0}
              onClick={handleExportAtlasJson}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5 text-amber-400" />
              Atlas JSON
            </button>
            <button
              type="button"
              disabled={activeProps.length === 0}
              onClick={handleExportAtlasPng}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/50 bg-sky-600/20 px-3 py-1.5 font-medium text-sky-200 hover:bg-sky-600/30 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Atlas PNG
            </button>
            <button
              type="button"
              disabled={activeProps.length === 0}
              onClick={handleExportFolder}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3.5 py-1.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
            >
              <FolderOutput className="h-3.5 w-3.5" />
              Exportar PNGs sueltos
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
