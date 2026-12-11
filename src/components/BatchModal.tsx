import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderInput,
  FolderOutput,
  Layers,
  Play,
  Save,
  Square,
  Trash2,
  Upload,
  X,
  XCircle
} from 'lucide-react';
import {
  DEFAULT_ANIMATION_PRESET,
  DEFAULT_TILESET_PRESET,
  parsePresetJson,
  serializePreset,
  type BatchOutputMode,
  type StudioPreset
} from '@/pixel-engine/presets';
import { useStudioStore } from '@/store/useStudioStore';
import { saveTextFile } from '@/utils/exportFiles';
import type { BatchProgressPayload } from '../../electron/preload';

interface BatchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface LogEntry {
  fileName: string;
  ok: boolean;
  message: string;
}

export const BatchModal: React.FC<BatchModalProps> = ({ isOpen, onClose }) => {
  const pipeline = useStudioStore((s) => s.pipeline);
  const lockedPaletteName = useStudioStore((s) => s.lockedPaletteName);
  const swapPaletteName = useStudioStore((s) => s.swapPaletteName);
  const grid = useStudioStore((s) => s.grid);
  const updatePipeline = useStudioStore((s) => s.updatePipeline);
  const setLockedPalette = useStudioStore((s) => s.setLockedPalette);
  const setSwapPalette = useStudioStore((s) => s.setSwapPalette);

  const [files, setFiles] = useState<string[]>([]);
  const [outputDir, setOutputDir] = useState<string>('');
  const [mode, setMode] = useState<BatchOutputMode>('tileset');
  const [presetName, setPresetName] = useState<string>('Configuración_Actual');
  const [tilesetCfg, setTilesetCfg] = useState(() => ({
    ...DEFAULT_TILESET_PRESET,
    tileWidth: grid.size || 64,
    tileHeight: grid.size || 64
  }));
  const [animCfg, setAnimCfg] = useState(() => ({ ...DEFAULT_ANIMATION_PRESET }));

  const [exportPng, setExportPng] = useState(true);
  const [exportAseprite, setExportAseprite] = useState(true);
  const [exportJson, setExportJson] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ completed: number; total: number }>({
    completed: 0,
    total: 0
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [summary, setSummary] = useState<string | null>(null);

  const presetInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!window.pixelForgeAPI) return;
    const unsubscribe = window.pixelForgeAPI.onBatchProgress((payload: BatchProgressPayload) => {
      setProgress({ completed: payload.completed, total: payload.total });
      const shortName = payload.result.filePath.split(/[/\\]/).pop() ?? payload.result.filePath;
      setLogs((prev) => [
        ...prev,
        {
          fileName: shortName,
          ok: payload.result.ok,
          message: payload.result.ok
            ? `${payload.result.outputs.length} archivo(s) · ${payload.result.durationMs}ms`
            : payload.result.error ?? 'Error'
        }
      ]);
    });
    return unsubscribe;
  }, []);

  if (!isOpen) return null;

  const buildCurrentPreset = (): StudioPreset => ({
    version: 1,
    name: presetName,
    mode,
    pipeline,
    lockedPaletteName,
    swapPaletteName,
    gridSize: grid.size || 64,
    tileset: tilesetCfg,
    animation: animCfg
  });

  const handleSelectFiles = async () => {
    if (!window.pixelForgeAPI) return;
    const picked = await window.pixelForgeAPI.selectBatchFiles();
    if (picked.length > 0) {
      setFiles((prev) => Array.from(new Set([...prev, ...picked])));
    }
  };

  const handleSelectFolder = async () => {
    if (!window.pixelForgeAPI) return;
    const picked = await window.pixelForgeAPI.selectBatchFolder();
    if (picked.length > 0) {
      setFiles((prev) => Array.from(new Set([...prev, ...picked])));
    }
  };

  const handleSelectOutput = async () => {
    if (!window.pixelForgeAPI) return;
    const dir = await window.pixelForgeAPI.selectOutputFolder();
    if (dir) setOutputDir(dir);
  };

  const handleSavePreset = async () => {
    const preset = buildCurrentPreset();
    const json = serializePreset(preset);
    const saved = await saveTextFile(
      json,
      `${presetName.replace(/\s+/g, '_')}.json`,
      'json',
      'Preset JSON',
      'Guardar Preset JSON',
      '07_presets'
    );
    if (saved) setSummary(`Preset guardado: ${saved}`);
  };

  const handleLoadPreset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = parsePresetJson(text);
      setPresetName(loaded.name);
      setMode(loaded.mode);
      setTilesetCfg(loaded.tileset);
      setAnimCfg(loaded.animation);
      updatePipeline(loaded.pipeline);
      setLockedPalette(loaded.pipeline.lockedPalette, loaded.lockedPaletteName);
      setSwapPalette(loaded.pipeline.swapPalette, loaded.swapPaletteName);
      setSummary(`Preset cargado: ${loaded.name}`);
    } catch (err) {
      setSummary(err instanceof Error ? err.message : 'Error al leer el preset JSON.');
    }
  };

  const handleStartBatch = async () => {
    if (!window.pixelForgeAPI || files.length === 0 || !outputDir) return;
    setRunning(true);
    setLogs([]);
    setSummary(null);
    setProgress({ completed: 0, total: files.length });

    try {
      const res = await window.pixelForgeAPI.startBatch({
        files,
        outputDir,
        preset: buildCurrentPreset(),
        exportPng,
        exportAseprite,
        exportJson
      });
      setSummary(
        res.cancelled
          ? `Lote cancelado (${res.succeeded}/${res.total} completados).`
          : `Lote finalizado: ${res.succeeded} exitosos, ${res.failed} con error.`
      );
    } finally {
      setRunning(false);
    }
  };

  const handleCancelBatch = async () => {
    if (!window.pixelForgeAPI) return;
    await window.pixelForgeAPI.cancelBatch();
  };

  const pct = progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex h-[88vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#181c24] shadow-2xl">
        {/* Header */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 px-5">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Procesamiento por Lotes (Batch) y Presets JSON
            </h2>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Preset & Output Config */}
          <aside className="w-80 shrink-0 space-y-4 overflow-y-auto border-r border-slate-800 bg-[#14171f] p-4 text-xs">
            {/* Presets JSON */}
            <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-3">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                Preset JSON
              </span>
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Nombre del preset"
                className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-slate-200"
              />
              <div className="flex gap-1.5">
                <input
                  ref={presetInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={handleLoadPreset}
                />
                <button
                  type="button"
                  onClick={() => presetInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700 bg-[#14171f] py-1.5 text-[0.78rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Cargar JSON
                </button>
                <button
                  type="button"
                  onClick={handleSavePreset}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700 bg-[#14171f] py-1.5 text-[0.78rem] text-sky-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  Guardar JSON
                </button>
              </div>
            </div>

            {/* Batch Mode */}
            <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-3">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                Modo de Procesamiento
              </span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as BatchOutputMode)}
                className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1.5 text-[0.78rem] text-slate-200"
              >
                <option value="image">Imagen Pixel Art limpia</option>
                <option value="tileset">Tileset Modular (corte + deduplicación)</option>
                <option value="animation">Animación (tira de fotogramas)</option>
              </select>

              {mode === 'tileset' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Tile Ancho</span>
                    <input
                      type="number"
                      min={4}
                      value={tilesetCfg.tileWidth}
                      onChange={(e) =>
                        setTilesetCfg((t) => ({ ...t, tileWidth: Number(e.target.value) || 64 }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Tile Alto</span>
                    <input
                      type="number"
                      min={4}
                      value={tilesetCfg.tileHeight}
                      onChange={(e) =>
                        setTilesetCfg((t) => ({ ...t, tileHeight: Number(e.target.value) || 64 }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 font-mono text-slate-200"
                    />
                  </label>
                </div>
              )}

              {mode === 'animation' && (
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Filas</span>
                    <input
                      type="number"
                      min={1}
                      value={animCfg.rows}
                      onChange={(e) =>
                        setAnimCfg((a) => ({ ...a, rows: Number(e.target.value) || 1 }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-1.5 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">Cols</span>
                    <input
                      type="number"
                      min={1}
                      value={animCfg.columns}
                      onChange={(e) =>
                        setAnimCfg((a) => ({ ...a, columns: Number(e.target.value) || 8 }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-1.5 py-1 font-mono text-slate-200"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[0.72rem] text-slate-400">FPS</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={animCfg.fps}
                      onChange={(e) =>
                        setAnimCfg((a) => ({ ...a, fps: Number(e.target.value) || 10 }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#14171f] px-1.5 py-1 font-mono text-slate-200"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Output Formats */}
            <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-3">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                Formatos de Salida
              </span>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-slate-300">Exportar .png</span>
                <input
                  type="checkbox"
                  checked={exportPng}
                  onChange={(e) => setExportPng(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-slate-300">Exportar .aseprite</span>
                <input
                  type="checkbox"
                  checked={exportAseprite}
                  onChange={(e) => setExportAseprite(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-500"
                />
              </label>
              {mode !== 'image' && (
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-300">Metadatos .json</span>
                  <input
                    type="checkbox"
                    checked={exportJson}
                    onChange={(e) => setExportJson(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-500"
                  />
                </label>
              )}
            </div>

            {/* Output Folder */}
            <div className="space-y-2 rounded-md border border-slate-800 bg-[#181c24] p-3">
              <span className="block text-[0.78rem] font-semibold uppercase tracking-wider text-slate-300">
                Carpeta de Destino
              </span>
              <button
                type="button"
                onClick={handleSelectOutput}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-slate-700 bg-[#14171f] py-1.5 text-[0.78rem] text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <FolderOutput className="h-3.5 w-3.5 text-amber-400" />
                Elegir carpeta destino
              </button>
              <p className="truncate text-[0.72rem] text-slate-400" title={outputDir}>
                {outputDir || 'Ninguna carpeta seleccionada'}
              </p>
            </div>
          </aside>

          {/* Right: File Queue & Progress Logs */}
          <div className="flex flex-1 flex-col overflow-hidden bg-[#111419] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={running}
                  onClick={handleSelectFiles}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Añadir archivos
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={handleSelectFolder}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#181c24] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <FolderInput className="h-3.5 w-3.5 text-sky-400" />
                  Añadir carpeta
                </button>
              </div>
              <button
                type="button"
                disabled={running || files.length === 0}
                onClick={() => setFiles([])}
                className="inline-flex items-center gap-1 text-[0.78rem] text-rose-400 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Vaciar cola ({files.length})
              </button>
            </div>

            {/* File list */}
            <div className="h-44 overflow-y-auto rounded-lg border border-slate-800 bg-[#0d1015] p-2.5 space-y-1">
              {files.length === 0 ? (
                <p className="py-12 text-center text-slate-500">
                  Añade imágenes PNG/JPG/WebP o una carpeta entera para procesar en paralelo.
                </p>
              ) : (
                files.map((fp) => (
                  <div
                    key={fp}
                    className="flex items-center justify-between rounded bg-[#14171f] px-2.5 py-1 text-[0.78rem]"
                  >
                    <span className="truncate text-slate-300" title={fp}>
                      {fp}
                    </span>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setFiles((prev) => prev.filter((item) => item !== fp))}
                      className="ml-2 text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Progress Bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-[0.78rem] text-slate-400">
                <span>Progreso</span>
                <span className="font-mono">
                  {progress.completed} / {progress.total} ({pct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  style={{ width: `${pct}%` }}
                  className="h-full bg-sky-500 transition-all duration-150"
                />
              </div>
            </div>

            {/* Execution Logs */}
            <div className="flex-1 overflow-y-auto rounded-lg border border-slate-800 bg-[#0d1015] p-2.5 space-y-1">
              {logs.length === 0 ? (
                <p className="text-[0.78rem] text-slate-500">
                  Registro de procesamiento por lotes...
                </p>
              ) : (
                logs.map((log, i) => (
                  <div key={i} className="flex items-center justify-between text-[0.78rem]">
                    <span className="flex items-center gap-1.5 truncate text-slate-300">
                      {log.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className="truncate">{log.fileName}</span>
                    </span>
                    <span className={`ml-2 shrink-0 font-mono text-[0.72rem] ${log.ok ? 'text-slate-400' : 'text-rose-400'}`}>
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-slate-800 bg-[#14171f] px-5 text-xs">
          <span className="truncate max-w-md text-[0.78rem] text-emerald-400">{summary ?? ''}</span>
          <div className="flex items-center gap-2.5">
            {running ? (
              <button
                type="button"
                onClick={handleCancelBatch}
                className="inline-flex items-center gap-1.5 rounded bg-rose-600 px-4 py-1.5 font-medium text-white hover:bg-rose-500 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                Cancelar Lote
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  files.length === 0 ||
                  !outputDir ||
                  (!exportPng && !exportAseprite && !exportJson)
                }
                onClick={handleStartBatch}
                className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                Procesar Lote ({files.length})
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
