import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  FolderOpen,
  HelpCircle,
  Layout,
  Moon,
  Save,
  Sun,
  Trash2
} from 'lucide-react';
import appIcon from '@/assets/icon.png';
import { buildAsepriteBinary } from '@/pixel-engine/asepriteWriter';
import { serializeGplPalette } from '@/pixel-engine/palettes';
import {
  PANEL_CATALOG,
  useLayoutStore,
  type LayoutPresetId,
  type PanelId
} from '@/store/useLayoutStore';
import { useSessionStore } from '@/store/useSessionStore';
import { useStudioStore } from '@/store/useStudioStore';
import {
  mergeTouchupsIntoBuffer,
  saveBinaryFile,
  savePngBuffer,
  saveTextFile
} from '@/utils/exportFiles';
import { openImageViaDialog } from '@/utils/imageLoader';
import type { PanelActionCallbacks } from './panels/PanelContents';

type MenuKey =
  | 'file'
  | 'session'
  | 'pixelation'
  | 'palette'
  | 'background'
  | 'touchup'
  | 'production'
  | 'layouts'
  | 'preferences';

export const TopMenuBar: React.FC<{
  actions: PanelActionCallbacks;
  onOpenShortcuts: () => void;
}> = ({ actions, onOpenShortcuts }) => {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const [newLayoutName, setNewLayoutName] = useState('');
  const [draftFontSize, setDraftFontSize] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const image = useStudioStore((s) => s.image);
  const processed = useStudioStore((s) => s.processed);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const pipeline = useStudioStore((s) => s.pipeline);
  const grid = useStudioStore((s) => s.grid);
  const lockedPaletteName = useStudioStore((s) => s.lockedPaletteName);

  const setImage = useStudioStore((s) => s.setImage);
  const updatePipeline = useStudioStore((s) => s.updatePipeline);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const undoTouchup = useStudioStore((s) => s.undoTouchup);
  const redoTouchup = useStudioStore((s) => s.redoTouchup);

  const panels = useLayoutStore((s) => s.panels);
  const activeLayoutName = useLayoutStore((s) => s.activeLayoutName);
  const customLayouts = useLayoutStore((s) => s.customLayouts);
  const togglePanelVisibility = useLayoutStore((s) => s.togglePanelVisibility);
  const setPanelPlacement = useLayoutStore((s) => s.setPanelPlacement);
  const applyPreset = useLayoutStore((s) => s.applyPreset);
  const saveCustomLayout = useLayoutStore((s) => s.saveCustomLayout);
  const loadCustomLayout = useLayoutStore((s) => s.loadCustomLayout);
  const deleteCustomLayout = useLayoutStore((s) => s.deleteCustomLayout);
  const preferences = useLayoutStore((s) => s.preferences);
  const updatePreferences = useLayoutStore((s) => s.updatePreferences);

  const sessionPath = useSessionStore((s) => s.sessionPath);
  const sessionName = useSessionStore((s) => s.sessionName);
  const createNewSession = useSessionStore((s) => s.createNewSession);
  const openExistingSession = useSessionStore((s) => s.openExistingSession);
  const saveCurrentSession = useSessionStore((s) => s.saveCurrentSession);
  const closeSession = useSessionStore((s) => s.closeSession);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  const renderPanelToggleRow = (id: PanelId) => {
    const meta = PANEL_CATALOG.find((m) => m.id === id)!;
    const st = panels[id];
    const isVisible = st.placement !== 'hidden';

    return (
      <div
        key={id}
        className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-800/90"
      >
        <button
          type="button"
          onClick={() => togglePanelVisibility(id)}
          className="flex flex-1 items-center gap-2 text-left text-slate-200 cursor-pointer"
        >
          <span className="flex h-3.5 w-3.5 items-center justify-center text-sky-400">
            {isVisible && <Check className="h-3 w-3" />}
          </span>
          <span>{meta.title}</span>
        </button>
        <button
          type="button"
          title="Abrir como ventana flotante"
          onClick={() => {
            setPanelPlacement(id, 'floating');
            setOpenMenu(null);
          }}
          className="rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white cursor-pointer"
        >
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
    );
  };

  const menuBtn = (key: MenuKey, label: string) => (
    <button
      type="button"
      onClick={() => setOpenMenu((cur) => (cur === key ? null : key))}
      onMouseEnter={() => {
        if (openMenu !== null) setOpenMenu(key);
      }}
      className={`rounded px-2.5 py-1 text-[0.78rem] font-medium transition cursor-pointer ${
        openMenu === key
          ? 'bg-sky-600/25 text-sky-200'
          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
      }`}
    >
      {label}
    </button>
  );

  return (
    <nav
      ref={barRef}
      className="relative z-40 flex min-h-8 shrink-0 flex-wrap items-center justify-between border-b border-slate-800 bg-[#14171f] px-3 py-0.5 text-xs select-none"
    >
      <div className="flex items-center gap-1">
        <div className="mr-2 flex items-center gap-1.5">
          <img
            src={appIcon}
            alt="Pixeles"
            className="h-5 w-5 shrink-0 rounded-[2px] object-contain"
          />
          <span className="font-bold tracking-tight text-sky-400 text-xs">Pixeles</span>
        </div>

        {/* 1. Archivo */}
        <div className="relative">
          {menuBtn('file', 'Archivo')}
          {openMenu === 'file' && (
            <div className="absolute top-full left-0 mt-0.5 w-56 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <button
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  const origDir = useSessionStore.getState().getSubdirPath('01_originales');
                  const loaded = await openImageViaDialog(origDir);
                  if (loaded) setImage(loaded);
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <span>Abrir imagen...</span>
              </button>
              <button
                type="button"
                disabled={!processed}
                onClick={async () => {
                  setOpenMenu(null);
                  if (!processed) return;
                  const buf = mergeTouchupsIntoBuffer(processed, touchupEdits);
                  const base = (image?.fileName ?? 'pixelart').replace(/\.[^.]+$/, '');
                  await savePngBuffer(buf, `${base}_pixel.png`, 'Exportar PNG');
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <span>Exportar PNG (1×)</span>
              </button>
              <button
                type="button"
                disabled={!processed}
                onClick={async () => {
                  setOpenMenu(null);
                  if (!processed) return;
                  const buf = mergeTouchupsIntoBuffer(processed, touchupEdits);
                  const base = (image?.fileName ?? 'pixelart').replace(/\.[^.]+$/, '');
                  const bytes = buildAsepriteBinary({
                    width: buf.width,
                    height: buf.height,
                    gridWidth: grid.size || 64,
                    gridHeight: grid.size || 64,
                    palette: processed.palette,
                    layers: [{ name: 'Layer 1', frames: [buf] }]
                  });
                  await saveBinaryFile(bytes, `${base}.aseprite`, 'aseprite', 'Aseprite', 'Exportar .aseprite');
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <span>Exportar .aseprite (1×)</span>
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  updatePipeline({ enabled: !pipeline.enabled });
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <span className="flex h-3.5 w-3.5 items-center justify-center text-sky-400">
                  {pipeline.enabled && <Check className="h-3 w-3" />}
                </span>
                <span>Motor de pixelación activo</span>
              </button>
            </div>
          )}
        </div>

        {/* 1.5 Sesión */}
        <div className="relative">
          {menuBtn('session', 'Sesión')}
          {openMenu === 'session' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <button
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  await createNewSession();
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-emerald-300 hover:bg-slate-800 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Nueva Sesión (crear estructura)...</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  await openExistingSession();
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-sky-300 hover:bg-slate-800 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Abrir Sesión existente...</span>
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                disabled={!sessionPath}
                onClick={async () => {
                  setOpenMenu(null);
                  await saveCurrentSession();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <span>Guardar Sesión</span>
                <span className="font-mono text-[0.72rem] text-slate-500">Ctrl+S</span>
              </button>
              <button
                type="button"
                disabled={!sessionPath}
                onClick={async () => {
                  setOpenMenu(null);
                  await closeSession();
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-rose-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Cerrar Sesión
              </button>
            </div>
          )}
        </div>

        {/* 2. Pixelación */}
        <div className="relative">
          {menuBtn('pixelation', 'Pixelación')}
          {openMenu === 'pixelation' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <div className="px-2 py-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Paneles
              </div>
              {renderPanelToggleRow('preprocess')}
              {renderPanelToggleRow('pixelation')}
              {renderPanelToggleRow('dithering')}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                disabled={!image}
                onClick={() => {
                  actions.onAutoGrid();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-sky-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Auto-Detectar Rejilla (Pixel Snap)
              </button>
            </div>
          )}
        </div>

        {/* 3. Color y Paletas */}
        <div className="relative">
          {menuBtn('palette', 'Color y Paletas')}
          {openMenu === 'palette' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <div className="px-2 py-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Panel
              </div>
              {renderPanelToggleRow('palette')}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  updatePipeline({
                    preserveOriginalPalette: !pipeline.preserveOriginalPalette,
                    ...(!pipeline.preserveOriginalPalette ? { lockedPalette: null } : {})
                  });
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <span className="flex h-3.5 w-3.5 items-center justify-center text-sky-400">
                  {pipeline.preserveOriginalPalette && <Check className="h-3 w-3" />}
                </span>
                <span>Mantener paleta original</span>
              </button>
              <button
                type="button"
                disabled={!processed || processed.palette.length === 0}
                onClick={async () => {
                  setOpenMenu(null);
                  if (!processed) return;
                  const name =
                    lockedPaletteName ||
                    (image?.fileName ?? 'palette').replace(/\.[^.]+$/, '');
                  const gpl = serializeGplPalette(name, processed.palette);
                  await saveTextFile(
                    gpl,
                    `${name}.gpl`,
                    'gpl',
                    'Paleta .gpl',
                    'Exportar paleta .gpl',
                    '02_paletas'
                  );
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-emerald-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Exportar paleta actual (.gpl)
              </button>
            </div>
          )}
        </div>

        {/* 4. Fondo y Efectos */}
        <div className="relative">
          {menuBtn('background', 'Fondo y Efectos')}
          {openMenu === 'background' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <div className="px-2 py-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Paneles
              </div>
              {renderPanelToggleRow('background')}
              {renderPanelToggleRow('outline')}
              {renderPanelToggleRow('effects')}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                disabled={!image}
                onClick={() => {
                  setActiveTool('eyedropper-bg');
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-cyan-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Capturar color de fondo (Cuentagotas)
              </button>
            </div>
          )}
        </div>

        {/* 5. Retoque */}
        <div className="relative">
          {menuBtn('touchup', 'Retoque')}
          {openMenu === 'touchup' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              <div className="px-2 py-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Paneles
              </div>
              {renderPanelToggleRow('touchup')}
              {renderPanelToggleRow('grid')}
              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Herramientas rápidas
              </div>
              {(
                [
                  ['pan', 'Mover (Pan)'],
                  ['pencil', 'Lápiz'],
                  ['eraser', 'Goma'],
                  ['bucket', 'Bote de pintura (Relleno)'],
                  ['wand', 'Varita mágica'],
                  ['select-color', 'Selector por color']
                ] as const
              ).map(([toolId, label]) => (
                <button
                  key={toolId}
                  type="button"
                  onClick={() => {
                    setActiveTool(toolId);
                    setOpenMenu(null);
                  }}
                  className="flex w-full rounded px-2.5 py-1 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  {label}
                </button>
              ))}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  undoTouchup();
                  setOpenMenu(null);
                }}
                className="flex w-full justify-between rounded px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <span>Deshacer retoque</span>
                <span className="font-mono text-[0.72rem] text-slate-500">Ctrl+Z</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  redoTouchup();
                  setOpenMenu(null);
                }}
                className="flex w-full justify-between rounded px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <span>Rehacer retoque</span>
                <span className="font-mono text-[0.72rem] text-slate-500">Ctrl+Y</span>
              </button>
            </div>
          )}
        </div>

        {/* 6. Producción */}
        <div className="relative">
          {menuBtn('production', 'Producción')}
          {openMenu === 'production' && (
            <div className="absolute top-full left-0 mt-0.5 w-64 rounded-md border border-slate-700 bg-[#181c24] p-1 shadow-2xl">
              {renderPanelToggleRow('production')}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                disabled={!processed}
                onClick={() => {
                  actions.onOpenTilesetModal();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-emerald-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Extraer Tileset Modular...
              </button>
              <button
                type="button"
                disabled={!processed}
                onClick={() => {
                  actions.onOpenPropsModal();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-amber-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Detectar Props (Islas)...
              </button>
              <button
                type="button"
                disabled={!processed}
                onClick={() => {
                  actions.onOpenAnimationModal();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-sky-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Cortador de Animaciones y .aseprite...
              </button>
              <button
                type="button"
                disabled={!processed}
                onClick={() => {
                  actions.onOpenParallaxModal();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-indigo-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Generador de Fondos Parallax...
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  actions.onOpenBatchModal();
                  setOpenMenu(null);
                }}
                className="flex w-full rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                Procesamiento por Lotes (Batch)...
              </button>
            </div>
          )}
        </div>

        {/* 7. Layouts / Espacio de trabajo */}
        <div className="relative">
          {menuBtn('layouts', 'Layouts')}
          {openMenu === 'layouts' && (
            <div className="absolute top-full left-0 mt-0.5 w-72 rounded-md border border-slate-700 bg-[#181c24] p-2 shadow-2xl space-y-2">
              <div className="px-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                Distribuciones predefinidas
              </div>
              <div className="space-y-0.5">
                {(
                  [
                    ['basic', 'Básico (Inicio)'],
                    ['cleanup', 'Limpieza y Retoque'],
                    ['full', 'Estudio Completo'],
                    ['minimal', 'Solo Visor (Minimalista)']
                  ] as Array<[LayoutPresetId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      applyPreset(id);
                      if (sessionPath) void saveCurrentSession();
                      setOpenMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    <Layout className="h-3.5 w-3.5 text-sky-400" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="border-t border-slate-800 pt-2 space-y-1.5">
                <div className="px-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                  Guardar layout actual
                </div>
                <div className="flex gap-1">
                  <input
                    type="text"
                    placeholder="Nombre del layout..."
                    value={newLayoutName}
                    onChange={(e) => setNewLayoutName(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && newLayoutName.trim()) {
                        await saveCustomLayout(newLayoutName);
                        if (sessionPath) await saveCurrentSession();
                        setNewLayoutName('');
                      }
                    }}
                    className="flex-1 rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                  />
                  <button
                    type="button"
                    disabled={!newLayoutName.trim()}
                    onClick={async () => {
                      await saveCustomLayout(newLayoutName);
                      if (sessionPath) await saveCurrentSession();
                      setNewLayoutName('');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-1 text-[0.78rem] font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
                  >
                    <Save className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {Object.keys(customLayouts).length > 0 && (
                <div className="border-t border-slate-800 pt-2 space-y-1">
                  <div className="px-1 text-[0.72rem] font-semibold uppercase text-slate-500">
                    Layouts guardados
                  </div>
                  {Object.keys(customLayouts).map((name) => (
                    <div
                      key={name}
                      className="flex items-center justify-between rounded px-2 py-1 hover:bg-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          loadCustomLayout(name);
                          setOpenMenu(null);
                        }}
                        className="flex-1 text-left text-slate-200 cursor-pointer truncate"
                      >
                        {name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCustomLayout(name)}
                        className="p-0.5 text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 8. Preferencias */}
        <div className="relative">
          {menuBtn('preferences', 'Preferencias')}
          {openMenu === 'preferences' && (
            <div className="absolute top-full left-0 mt-0.5 max-h-[85vh] w-76 overflow-y-auto rounded-md border border-slate-700 bg-[#181c24] p-3 shadow-2xl space-y-3 text-xs">
              {/* Theme Dark / Light */}
              <div className="space-y-1.5">
                <span className="block text-[0.72rem] font-semibold uppercase text-slate-400">
                  Tema de la interfaz
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updatePreferences({ theme: 'dark' })}
                    className={`flex items-center justify-center gap-1.5 rounded border py-1.5 cursor-pointer ${
                      preferences.theme === 'dark'
                        ? 'border-sky-500 bg-sky-600/20 text-sky-300 font-medium'
                        : 'border-slate-700 bg-[#14171f] text-slate-300'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    Oscuro
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePreferences({ theme: 'light' })}
                    className={`flex items-center justify-center gap-1.5 rounded border py-1.5 cursor-pointer ${
                      preferences.theme === 'light'
                        ? 'border-sky-500 bg-sky-600/20 text-sky-300 font-medium'
                        : 'border-slate-700 bg-[#14171f] text-slate-300'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    Claro
                  </button>
                </div>
              </div>

              {/* Font Size (in px, numeric) */}
              <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[0.72rem] font-semibold uppercase text-slate-400">
                    Tamaño de fuente
                  </span>
                  <span className="font-mono font-semibold text-sky-300">
                    {draftFontSize ?? preferences.fontSizePx} px
                  </span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={24}
                  step={1}
                  value={draftFontSize ?? preferences.fontSizePx}
                  onChange={(e) => setDraftFontSize(Number(e.target.value))}
                  onPointerUp={() => {
                    if (draftFontSize !== null) {
                      updatePreferences({ fontSizePx: draftFontSize });
                      setDraftFontSize(null);
                    }
                  }}
                  onKeyUp={() => {
                    if (draftFontSize !== null) {
                      updatePreferences({ fontSizePx: draftFontSize });
                      setDraftFontSize(null);
                    }
                  }}
                  className="w-full accent-sky-500"
                />
                <div className="grid grid-cols-6 gap-1">
                  {[14, 16, 18, 20, 22, 24].map((px) => (
                    <button
                      key={px}
                      type="button"
                      onClick={() => {
                        setDraftFontSize(null);
                        updatePreferences({ fontSizePx: px });
                      }}
                      className={`rounded border py-1 font-mono text-[0.72rem] cursor-pointer ${
                        preferences.fontSizePx === px
                          ? 'border-sky-500 bg-sky-600/25 text-sky-300 font-semibold'
                          : 'border-slate-700 bg-[#14171f] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {px}px
                    </button>
                  ))}
                </div>
              </div>

              {/* Canvas Background */}
              <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                <span className="block text-[0.72rem] font-semibold uppercase text-slate-400">
                  Fondo del lienzo
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['dark', 'Oscuro'],
                      ['neutral', 'Gris'],
                      ['light', 'Claro']
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updatePreferences({ canvasBg: val })}
                      className={`rounded border py-1 text-[0.78rem] cursor-pointer ${
                        preferences.canvasBg === val
                          ? 'border-sky-500 bg-sky-600/25 text-sky-300 font-medium'
                          : 'border-slate-700 bg-[#14171f] text-slate-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Auto-save Session */}
              <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                <span className="block text-[0.72rem] font-semibold uppercase text-slate-400">
                  Auto-guardado de sesión
                </span>
                <select
                  value={preferences.autoSaveMinutes}
                  onChange={(e) =>
                    updatePreferences({ autoSaveMinutes: Number(e.target.value) })
                  }
                  className="w-full rounded border border-slate-700 bg-[#14171f] px-2 py-1 text-[0.78rem] text-slate-200"
                >
                  <option value={0}>Desactivado</option>
                  <option value={1}>Cada 1 minuto</option>
                  <option value={3}>Cada 3 minutos</option>
                  <option value={5}>Cada 5 minutos</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* 9. Ayuda / Atajos */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onOpenShortcuts();
          }}
          title="Guía de atajos de teclado (F1)"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[0.78rem] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
          <span>Atajos</span>
        </button>
      </div>

      {/* Right badges showing active Session and Layout */}
      <div className="flex items-center gap-3 text-[0.72rem] text-slate-400">
        {sessionName ? (
          <div className="flex items-center gap-1.5" title={sessionPath ?? ''}>
            <span>Sesión:</span>
            <span className="rounded bg-emerald-950/70 border border-emerald-500/30 px-1.5 py-0.5 font-medium text-emerald-300">
              {sessionName}
            </span>
          </div>
        ) : (
          <span className="text-slate-500">Sin sesión</span>
        )}
        <div className="flex items-center gap-1.5">
          <span>Layout:</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-medium text-sky-300">
            {activeLayoutName}
          </span>
        </div>
      </div>
    </nav>
  );
};
