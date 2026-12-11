import { create } from 'zustand';
import type { PipelineParams } from '@/pixel-engine/types';
import {
  useLayoutStore,
  type PersistedLayoutsPayload
} from '@/store/useLayoutStore';
import { useStudioStore } from '@/store/useStudioStore';
import type { GridConfig } from '@/types/studio';
import { loadImageFromPayload } from '@/utils/imageLoader';

export type SessionSubdir =
  | '01_originales'
  | '02_paletas'
  | '03_tilesets'
  | '04_props'
  | '05_animaciones'
  | '06_parallax'
  | '07_presets';

export interface SessionFileData {
  version: 1;
  sessionName: string;
  updatedAt: string;
  lastImagePath?: string;
  pipeline: PipelineParams;
  lockedPaletteName: string | null;
  swapPaletteName: string | null;
  grid: GridConfig;
  layouts: PersistedLayoutsPayload;
}

interface SessionState {
  sessionPath: string | null;
  sessionName: string | null;
  lastSavedAt: string | null;

  createNewSession: () => Promise<boolean>;
  openExistingSession: () => Promise<boolean>;
  saveCurrentSession: () => Promise<boolean>;
  closeSession: () => Promise<void>;
  getSubdirPath: (subdir: SessionSubdir) => string | undefined;
}

function buildSessionPayload(sessionName: string): SessionFileData {
  const studio = useStudioStore.getState();
  const layout = useLayoutStore.getState();

  return {
    version: 1,
    sessionName,
    updatedAt: new Date().toISOString(),
    lastImagePath: studio.image?.filePath,
    pipeline: studio.pipeline,
    lockedPaletteName: studio.lockedPaletteName,
    swapPaletteName: studio.swapPaletteName,
    grid: studio.grid,
    layouts: {
      activeLayoutName: layout.activeLayoutName,
      activePanels: layout.panels,
      customLayouts: layout.customLayouts
    }
  };
}

export const useSessionStore = create<SessionState>((set, get) => ({
  sessionPath: null,
  sessionName: null,
  lastSavedAt: null,

  createNewSession: async () => {
    if (!window.pixelForgeAPI) return false;
    const initial = buildSessionPayload('Nueva_Sesion');
    const res = await window.pixelForgeAPI.createSession(initial);
    if (!res) return false;

    const updated = buildSessionPayload(res.sessionName);
    await window.pixelForgeAPI.saveSession({
      sessionPath: res.sessionPath,
      data: updated
    });

    set({
      sessionPath: res.sessionPath,
      sessionName: res.sessionName,
      lastSavedAt: updated.updatedAt
    });
    return true;
  },

  openExistingSession: async () => {
    if (!window.pixelForgeAPI) return false;
    const res = await window.pixelForgeAPI.openSession();
    if (!res) return false;

    const data = res.data as Partial<SessionFileData> | null;
    const studio = useStudioStore.getState();
    const layout = useLayoutStore.getState();

    if (data?.pipeline) {
      studio.updatePipeline(data.pipeline);
      studio.setLockedPalette(
        data.pipeline.lockedPalette ?? null,
        data.lockedPaletteName ?? null
      );
      studio.setSwapPalette(
        data.pipeline.swapPalette ?? null,
        data.swapPaletteName ?? null
      );
    }
    if (data?.grid) {
      studio.updateGrid(data.grid);
    }

    // Apply session layouts if present; otherwise fallback to user JSON layouts
    layout.hydrateFromSessionOrUser(data?.layouts ?? null);

    // Reopen last image if available on disk
    if (data?.lastImagePath) {
      try {
        const imgPayload = await window.pixelForgeAPI.readImageFromPath(data.lastImagePath);
        if (imgPayload) {
          const loaded = await loadImageFromPayload(imgPayload);
          studio.setImage(loaded);
        }
      } catch {
        // Ignore if file moved/deleted
      }
    }

    set({
      sessionPath: res.sessionPath,
      sessionName: res.sessionName,
      lastSavedAt: data?.updatedAt ?? null
    });
    return true;
  },

  saveCurrentSession: async () => {
    const { sessionPath, sessionName } = get();
    if (!sessionPath || !sessionName || !window.pixelForgeAPI) return false;
    const payload = buildSessionPayload(sessionName);
    await window.pixelForgeAPI.saveSession({ sessionPath, data: payload });
    set({ lastSavedAt: payload.updatedAt });
    return true;
  },

  closeSession: async () => {
    set({ sessionPath: null, sessionName: null, lastSavedAt: null });
    await useLayoutStore.getState().initUserLayouts();
  },

  getSubdirPath: (subdir) => {
    const sp = get().sessionPath;
    if (!sp) return undefined;
    return `${sp}/${subdir}`;
  }
}));
