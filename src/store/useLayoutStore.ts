import { create } from 'zustand';

export type PanelId =
  | 'preprocess'
  | 'pixelation'
  | 'palette'
  | 'dithering'
  | 'background'
  | 'outline'
  | 'effects'
  | 'touchup'
  | 'grid'
  | 'production';

export type PanelPlacement = 'hidden' | 'dock-left' | 'dock-right' | 'floating';

export interface PanelState {
  placement: PanelPlacement;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  collapsed: boolean;
}

export type LayoutPresetId = 'basic' | 'cleanup' | 'full' | 'minimal';

export interface PanelMeta {
  id: PanelId;
  title: string;
  category: 'pixelation' | 'palette' | 'background' | 'touchup' | 'production';
}

export const PANEL_CATALOG: PanelMeta[] = [
  { id: 'preprocess', title: 'Pre-procesamiento', category: 'pixelation' },
  { id: 'pixelation', title: 'Pixelación y Rejilla Lógica', category: 'pixelation' },
  { id: 'dithering', title: 'Dithering', category: 'pixelation' },
  { id: 'palette', title: 'Color y Paletas', category: 'palette' },
  { id: 'background', title: 'Fondo y Bordes', category: 'background' },
  { id: 'outline', title: 'Contorno Automático', category: 'background' },
  { id: 'effects', title: 'Sombras y Reflejos', category: 'background' },
  { id: 'touchup', title: 'Retoque Rápido', category: 'touchup' },
  { id: 'grid', title: 'Rejilla Visual y Vista', category: 'touchup' },
  { id: 'production', title: 'Producción y Exportación', category: 'production' }
];

export interface UserPreferences {
  theme: 'dark' | 'light';
  fontSizePx: number; // 14..24
  canvasBg: 'dark' | 'neutral' | 'light';
  autoSaveMinutes: number; // 0 = off, 1, 3, 5
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  fontSizePx: 18,
  canvasBg: 'dark',
  autoSaveMinutes: 3
};

export function applyPreferencesToDom(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = `${prefs.fontSizePx}px`;
  if (prefs.theme === 'light') {
    root.classList.add('theme-light');
    root.classList.remove('dark');
  } else {
    root.classList.remove('theme-light');
    root.classList.add('dark');
  }
}

export interface PersistedLayoutsPayload {
  activeLayoutName?: string;
  activePanels?: Record<PanelId, PanelState>;
  customLayouts?: Record<string, Record<PanelId, PanelState>>;
  preferences?: UserPreferences;
}

function makeDefaultPanels(
  overrides: Partial<Record<PanelId, PanelPlacement>>
): Record<PanelId, PanelState> {
  const result = {} as Record<PanelId, PanelState>;
  PANEL_CATALOG.forEach((meta, idx) => {
    result[meta.id] = {
      placement: overrides[meta.id] ?? 'hidden',
      x: 80 + (idx % 4) * 40,
      y: 80 + (idx % 4) * 35,
      width: 310,
      height: 360,
      zIndex: 30 + idx,
      collapsed: false
    };
  });
  return result;
}

export function buildPresetPanels(preset: LayoutPresetId): Record<PanelId, PanelState> {
  if (preset === 'basic') {
    return makeDefaultPanels({
      pixelation: 'dock-right',
      palette: 'dock-right',
      production: 'dock-right'
    });
  }
  if (preset === 'cleanup') {
    return makeDefaultPanels({
      background: 'dock-right',
      outline: 'dock-right',
      touchup: 'dock-right',
      grid: 'dock-right',
      effects: 'dock-left',
      production: 'dock-left'
    });
  }
  if (preset === 'full') {
    return makeDefaultPanels({
      preprocess: 'dock-left',
      pixelation: 'dock-left',
      palette: 'dock-left',
      dithering: 'dock-left',
      background: 'dock-right',
      outline: 'dock-right',
      effects: 'dock-right',
      touchup: 'dock-right',
      grid: 'dock-right',
      production: 'dock-right'
    });
  }
  return makeDefaultPanels({});
}

const PRESET_NAMES: Record<LayoutPresetId, string> = {
  basic: 'Básico',
  cleanup: 'Limpieza y Retoque',
  full: 'Estudio Completo',
  minimal: 'Solo Visor'
};

interface LayoutStoreState {
  panels: Record<PanelId, PanelState>;
  leftDockWidth: number;
  rightDockWidth: number;
  topZIndex: number;
  activeLayoutName: string;
  customLayouts: Record<string, Record<PanelId, PanelState>>;
  userLayoutsCache: PersistedLayoutsPayload | null;
  preferences: UserPreferences;

  setLeftDockWidth: (w: number) => void;
  setRightDockWidth: (w: number) => void;
  setPanelPlacement: (id: PanelId, placement: PanelPlacement) => void;
  togglePanelVisibility: (id: PanelId) => void;
  togglePanelCollapsed: (id: PanelId) => void;
  updateFloatingRect: (
    id: PanelId,
    patch: Partial<Pick<PanelState, 'x' | 'y' | 'width' | 'height'>>
  ) => void;
  bringToFront: (id: PanelId) => void;
  applyPreset: (preset: LayoutPresetId) => void;
  saveCustomLayout: (name: string) => Promise<void>;
  loadCustomLayout: (name: string) => void;
  deleteCustomLayout: (name: string) => Promise<void>;
  initUserLayouts: () => Promise<void>;
  persistToUserFile: () => Promise<void>;
  hydrateFromSessionOrUser: (sessionPayload?: PersistedLayoutsPayload | null) => void;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

export const useLayoutStore = create<LayoutStoreState>((set, get) => ({
  panels: buildPresetPanels('basic'),
  leftDockWidth: 300,
  rightDockWidth: 320,
  topZIndex: 45,
  activeLayoutName: 'Básico',
  customLayouts: {},
  userLayoutsCache: null,
  preferences: { ...DEFAULT_PREFERENCES },

  setLeftDockWidth: (w) => set({ leftDockWidth: Math.max(240, Math.min(520, w)) }),

  setRightDockWidth: (w) => set({ rightDockWidth: Math.max(240, Math.min(540, w)) }),

  setPanelPlacement: (id, placement) => {
    const nextZ = get().topZIndex + 1;
    set((state) => ({
      topZIndex: nextZ,
      panels: {
        ...state.panels,
        [id]: {
          ...state.panels[id],
          placement,
          collapsed: false,
          zIndex: placement === 'floating' ? nextZ : state.panels[id].zIndex
        }
      }
    }));
  },

  togglePanelVisibility: (id) => {
    const cur = get().panels[id];
    if (cur.placement === 'hidden') {
      get().setPanelPlacement(id, 'dock-right');
    } else {
      get().setPanelPlacement(id, 'hidden');
    }
  },

  togglePanelCollapsed: (id) =>
    set((state) => ({
      panels: {
        ...state.panels,
        [id]: {
          ...state.panels[id],
          collapsed: !state.panels[id].collapsed
        }
      }
    })),

  updateFloatingRect: (id, patch) =>
    set((state) => ({
      panels: {
        ...state.panels,
        [id]: {
          ...state.panels[id],
          ...patch
        }
      }
    })),

  bringToFront: (id) => {
    const nextZ = get().topZIndex + 1;
    set((state) => ({
      topZIndex: nextZ,
      panels: {
        ...state.panels,
        [id]: {
          ...state.panels[id],
          zIndex: nextZ
        }
      }
    }));
  },

  applyPreset: (preset) => {
    set({
      panels: buildPresetPanels(preset),
      activeLayoutName: PRESET_NAMES[preset]
    });
    void get().persistToUserFile();
  },

  saveCustomLayout: async (name) => {
    const clean = name.trim();
    if (!clean) return;
    const cloned = JSON.parse(JSON.stringify(get().panels)) as Record<PanelId, PanelState>;
    const next = { ...get().customLayouts, [clean]: cloned };
    set({ customLayouts: next, activeLayoutName: clean });
    await get().persistToUserFile();
  },

  loadCustomLayout: (name) => {
    const target = get().customLayouts[name];
    if (!target) return;
    const cloned = JSON.parse(JSON.stringify(target)) as Record<PanelId, PanelState>;
    set({ panels: cloned, activeLayoutName: name });
    void get().persistToUserFile();
  },

  deleteCustomLayout: async (name) => {
    const next = { ...get().customLayouts };
    delete next[name];
    set({ customLayouts: next });
    await get().persistToUserFile();
  },

  initUserLayouts: async () => {
    if (!window.pixelForgeAPI) {
      applyPreferencesToDom(get().preferences);
      return;
    }
    const raw = (await window.pixelForgeAPI.readUserLayouts()) as PersistedLayoutsPayload | null;
    if (!raw) {
      applyPreferencesToDom(get().preferences);
      return;
    }

    const prefs: UserPreferences = {
      ...DEFAULT_PREFERENCES,
      ...(raw.preferences ?? {})
    };
    applyPreferencesToDom(prefs);

    set({
      userLayoutsCache: raw,
      customLayouts: raw.customLayouts ?? {},
      activeLayoutName: raw.activeLayoutName ?? 'Básico',
      panels: raw.activePanels ?? buildPresetPanels('basic'),
      preferences: prefs
    });
  },

  persistToUserFile: async () => {
    if (!window.pixelForgeAPI) return;
    const payload: PersistedLayoutsPayload = {
      activeLayoutName: get().activeLayoutName,
      activePanels: get().panels,
      customLayouts: get().customLayouts,
      preferences: get().preferences
    };
    set({ userLayoutsCache: payload });
    await window.pixelForgeAPI.writeUserLayouts(payload);
  },

  updatePreferences: (patch) => {
    const next: UserPreferences = {
      ...get().preferences,
      ...patch
    };
    next.fontSizePx = Math.max(14, Math.min(24, Math.round(next.fontSizePx)));
    applyPreferencesToDom(next);
    set({ preferences: next });

    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void get().persistToUserFile();
    }, 300);
  },

  hydrateFromSessionOrUser: (sessionPayload) => {
    const hasSessionLayouts =
      Boolean(sessionPayload?.activePanels) ||
      Boolean(sessionPayload?.customLayouts && Object.keys(sessionPayload.customLayouts).length > 0);

    if (hasSessionLayouts && sessionPayload) {
      set({
        activeLayoutName: sessionPayload.activeLayoutName ?? 'Sesión',
        panels: sessionPayload.activePanels ?? buildPresetPanels('basic'),
        customLayouts: sessionPayload.customLayouts ?? {}
      });
      return;
    }

    // Fallback to user's JSON file layouts when session has none
    const user = get().userLayoutsCache;
    if (user) {
      set({
        activeLayoutName: user.activeLayoutName ?? 'Básico',
        panels: user.activePanels ?? buildPresetPanels('basic'),
        customLayouts: user.customLayouts ?? {}
      });
    } else {
      set({
        activeLayoutName: 'Básico',
        panels: buildPresetPanels('basic'),
        customLayouts: {}
      });
    }
  }
}));
