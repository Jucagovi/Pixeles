import React, { useState } from 'react';
import { AnimationModal } from '@/components/AnimationModal';
import { BatchModal } from '@/components/BatchModal';
import { DualViewport } from '@/components/DualViewport';
import { ControlSidebar } from '@/components/ControlSidebar';
import { ParallaxModal } from '@/components/ParallaxModal';
import { PropsModal } from '@/components/PropsModal';
import { TilesetModal } from '@/components/TilesetModal';
import { usePixelWorker } from '@/hooks/usePixelWorker';

export function App(): React.ReactElement {
  const { runAutoGrid } = usePixelWorker();
  const [tilesetModalOpen, setTilesetModalOpen] = useState(false);
  const [propsModalOpen, setPropsModalOpen] = useState(false);
  const [animationModalOpen, setAnimationModalOpen] = useState(false);
  const [parallaxModalOpen, setParallaxModalOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#13161c] text-slate-200">
      <main className="flex flex-1 overflow-hidden">
        <DualViewport />
        <ControlSidebar
          onAutoGrid={runAutoGrid}
          onOpenTilesetModal={() => setTilesetModalOpen(true)}
          onOpenPropsModal={() => setPropsModalOpen(true)}
          onOpenAnimationModal={() => setAnimationModalOpen(true)}
          onOpenParallaxModal={() => setParallaxModalOpen(true)}
          onOpenBatchModal={() => setBatchModalOpen(true)}
        />
      </main>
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
    </div>
  );
}

export default App;
