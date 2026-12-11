import React, { useEffect, useMemo, useState } from 'react';
import { AnimationModal } from '@/components/AnimationModal';
import { BatchModal } from '@/components/BatchModal';
import { DualViewport } from '@/components/DualViewport';
import { ParallaxModal } from '@/components/ParallaxModal';
import { PropsModal } from '@/components/PropsModal';
import { ShortcutsModal } from '@/components/ShortcutsModal';
import { TilesetModal } from '@/components/TilesetModal';
import { TopMenuBar } from '@/components/TopMenuBar';
import { DockColumn, FloatingPanelsLayer } from '@/components/panels/DockAndFloatingLayer';
import type { PanelActionCallbacks } from '@/components/panels/PanelContents';
import { usePixelWorker } from '@/hooks/usePixelWorker';
import { useLayoutStore } from '@/store/useLayoutStore';
import { useSessionStore } from '@/store/useSessionStore';

export function App(): React.ReactElement {
  const { runAutoGrid } = usePixelWorker();
  const [tilesetModalOpen, setTilesetModalOpen] = useState(false);
  const [propsModalOpen, setPropsModalOpen] = useState(false);
  const [animationModalOpen, setAnimationModalOpen] = useState(false);
  const [parallaxModalOpen, setParallaxModalOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  const autoSaveMinutes = useLayoutStore((s) => s.preferences.autoSaveMinutes);
  const sessionPath = useSessionStore((s) => s.sessionPath);

  useEffect(() => {
    void useLayoutStore.getState().initUserLayouts();

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (useSessionStore.getState().sessionPath) {
          e.preventDefault();
          void useSessionStore.getState().saveCurrentSession();
        }
      } else if (e.key === 'F1') {
        e.preventDefault();
        setShortcutsModalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Periodic session auto-save
  useEffect(() => {
    if (!sessionPath || autoSaveMinutes <= 0) return;
    const ms = autoSaveMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      void useSessionStore.getState().saveCurrentSession();
    }, ms);
    return () => window.clearInterval(timer);
  }, [sessionPath, autoSaveMinutes]);

  const panelActions: PanelActionCallbacks = useMemo(
    () => ({
      onAutoGrid: runAutoGrid,
      onOpenTilesetModal: () => setTilesetModalOpen(true),
      onOpenPropsModal: () => setPropsModalOpen(true),
      onOpenAnimationModal: () => setAnimationModalOpen(true),
      onOpenParallaxModal: () => setParallaxModalOpen(true),
      onOpenBatchModal: () => setBatchModalOpen(true)
    }),
    [runAutoGrid]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#13161c] text-slate-200">
      <TopMenuBar
        actions={panelActions}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
      />
      <main className="flex flex-1 overflow-hidden">
        <DockColumn side="dock-left" actions={panelActions} />
        <DualViewport />
        <DockColumn side="dock-right" actions={panelActions} />
      </main>
      <FloatingPanelsLayer actions={panelActions} />

      <TilesetModal
        isOpen={tilesetModalOpen}
        onClose={() => setTilesetModalOpen(false)}
      />
      <PropsModal
        isOpen={propsModalOpen}
        onClose={() => setPropsModalOpen(false)}
      />
      <AnimationModal
        isOpen={animationModalOpen}
        onClose={() => setAnimationModalOpen(false)}
      />
      <ParallaxModal
        isOpen={parallaxModalOpen}
        onClose={() => setParallaxModalOpen(false)}
      />
      <BatchModal
        isOpen={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
      />
      <ShortcutsModal
        isOpen={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
    </div>
  );
}

export default App;
