import React, { useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  PanelLeft,
  PanelRight,
  X
} from 'lucide-react';
import {
  PANEL_CATALOG,
  useLayoutStore,
  type PanelId
} from '@/store/useLayoutStore';
import { PanelContent, type PanelActionCallbacks } from './PanelContents';

const PanelHeaderControls: React.FC<{
  panelId: PanelId;
  placement: 'dock-left' | 'dock-right' | 'floating';
}> = ({ panelId, placement }) => {
  const setPanelPlacement = useLayoutStore((s) => s.setPanelPlacement);

  return (
    <div
      className="flex items-center gap-0.5"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {placement !== 'dock-left' && (
        <button
          type="button"
          title="Acoplar a la izquierda"
          onClick={() => setPanelPlacement(panelId, 'dock-left')}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/70 hover:text-white cursor-pointer"
        >
          <PanelLeft className="h-3 w-3" />
        </button>
      )}
      {placement !== 'dock-right' && (
        <button
          type="button"
          title="Acoplar a la derecha"
          onClick={() => setPanelPlacement(panelId, 'dock-right')}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/70 hover:text-white cursor-pointer"
        >
          <PanelRight className="h-3 w-3" />
        </button>
      )}
      {placement !== 'floating' && (
        <button
          type="button"
          title="Desacoplar como ventana flotante"
          onClick={() => setPanelPlacement(panelId, 'floating')}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/70 hover:text-white cursor-pointer"
        >
          <ExternalLink className="h-3 w-3" />
        </button>
      )}
      <button
        type="button"
        title="Ocultar panel"
        onClick={() => setPanelPlacement(panelId, 'hidden')}
        className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};

export const DockColumn: React.FC<{
  side: 'dock-left' | 'dock-right';
  actions: PanelActionCallbacks;
}> = ({ side, actions }) => {
  const panels = useLayoutStore((s) => s.panels);
  const leftDockWidth = useLayoutStore((s) => s.leftDockWidth);
  const rightDockWidth = useLayoutStore((s) => s.rightDockWidth);
  const setLeftDockWidth = useLayoutStore((s) => s.setLeftDockWidth);
  const setRightDockWidth = useLayoutStore((s) => s.setRightDockWidth);
  const togglePanelCollapsed = useLayoutStore((s) => s.togglePanelCollapsed);

  const resizeRef = useRef<{ active: boolean; startX: number; startW: number }>({
    active: false,
    startX: 0,
    startW: 320
  });

  const dockedPanels = PANEL_CATALOG.filter((m) => panels[m.id]?.placement === side);
  if (dockedPanels.length === 0) return null;

  const width = side === 'dock-left' ? leftDockWidth : rightDockWidth;
  const setWidth = side === 'dock-left' ? setLeftDockWidth : setRightDockWidth;

  return (
    <aside
      style={{ width: `${width}px` }}
      className={`relative flex shrink-0 flex-col bg-[#181c24] text-xs ${
        side === 'dock-left'
          ? 'border-r border-slate-800/90'
          : 'border-l border-slate-800/90'
      }`}
    >
      {/* Resize handle */}
      <div
        title="Arrastra para ajustar el ancho de la barra"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          resizeRef.current = { active: true, startX: e.clientX, startW: width };
        }}
        onPointerMove={(e) => {
          if (!resizeRef.current.active) return;
          const dx =
            side === 'dock-left'
              ? e.clientX - resizeRef.current.startX
              : resizeRef.current.startX - e.clientX;
          setWidth(resizeRef.current.startW + dx);
        }}
        onPointerUp={(e) => {
          resizeRef.current.active = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        className={`absolute top-0 bottom-0 z-20 w-1.5 cursor-ew-resize hover:bg-sky-500/40 transition-colors ${
          side === 'dock-left' ? 'right-0 -mr-0.5' : 'left-0 -ml-0.5'
        }`}
      />

      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {dockedPanels.map((meta) => {
          const st = panels[meta.id];
          return (
            <div key={meta.id} className="bg-[#181c24]">
              <div className="flex items-center justify-between px-3 py-2 bg-[#151921]">
                <button
                  type="button"
                  onClick={() => togglePanelCollapsed(meta.id)}
                  className="flex items-center gap-1.5 text-[0.78rem] font-semibold uppercase tracking-wider text-slate-200 hover:text-white cursor-pointer truncate"
                >
                  {st.collapsed ? (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  )}
                  <span className="truncate">{meta.title}</span>
                </button>
                <PanelHeaderControls panelId={meta.id} placement={side} />
              </div>

              {!st.collapsed && (
                <div className="p-3 bg-[#13161c]/60">
                  <PanelContent panelId={meta.id} actions={actions} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};

export const FloatingPanelsLayer: React.FC<{
  actions: PanelActionCallbacks;
}> = ({ actions }) => {
  const panels = useLayoutStore((s) => s.panels);
  const updateFloatingRect = useLayoutStore((s) => s.updateFloatingRect);
  const bringToFront = useLayoutStore((s) => s.bringToFront);

  const dragRef = useRef<{
    id: PanelId;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const floatingPanels = PANEL_CATALOG.filter(
    (m) => panels[m.id]?.placement === 'floating'
  );
  if (floatingPanels.length === 0) return null;

  return (
    <>
      {floatingPanels.map((meta) => {
        const st = panels[meta.id];
        return (
          <div
            key={meta.id}
            style={{
              left: `${st.x}px`,
              top: `${st.y}px`,
              width: `${st.width}px`,
              height: `${st.height}px`,
              zIndex: st.zIndex
            }}
            onPointerDown={() => bringToFront(meta.id)}
            className="fixed flex flex-col overflow-hidden rounded-lg border border-slate-700 bg-[#181c24] shadow-2xl text-xs"
          >
            {/* Draggable Title Bar */}
            <div
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                bringToFront(meta.id);
                dragRef.current = {
                  id: meta.id,
                  mode: 'move',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: st.x,
                  origY: st.y,
                  origW: st.width,
                  origH: st.height
                };
              }}
              onPointerMove={(e) => {
                if (!dragRef.current || dragRef.current.id !== meta.id || dragRef.current.mode !== 'move') return;
                const dx = e.clientX - dragRef.current.startX;
                const dy = e.clientY - dragRef.current.startY;
                updateFloatingRect(meta.id, {
                  x: Math.max(0, Math.min(window.innerWidth - 120, dragRef.current.origX + dx)),
                  y: Math.max(32, Math.min(window.innerHeight - 60, dragRef.current.origY + dy))
                });
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.id === meta.id) dragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="flex h-8 shrink-0 cursor-move items-center justify-between border-b border-slate-800 bg-[#14171f] px-3 select-none"
            >
              <span className="truncate text-[0.78rem] font-semibold uppercase tracking-wider text-slate-200">
                {meta.title}
              </span>
              <PanelHeaderControls panelId={meta.id} placement="floating" />
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3 bg-[#13161c]/80">
              <PanelContent panelId={meta.id} actions={actions} />
            </div>

            {/* Bottom-right resize grip */}
            <div
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                bringToFront(meta.id);
                dragRef.current = {
                  id: meta.id,
                  mode: 'resize',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: st.x,
                  origY: st.y,
                  origW: st.width,
                  origH: st.height
                };
              }}
              onPointerMove={(e) => {
                if (!dragRef.current || dragRef.current.id !== meta.id || dragRef.current.mode !== 'resize') return;
                const dx = e.clientX - dragRef.current.startX;
                const dy = e.clientY - dragRef.current.startY;
                updateFloatingRect(meta.id, {
                  width: Math.max(250, Math.min(560, dragRef.current.origW + dx)),
                  height: Math.max(180, Math.min(window.innerHeight - 60, dragRef.current.origH + dy))
                });
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.id === meta.id) dragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="absolute right-0 bottom-0 h-3.5 w-3.5 cursor-nwse-resize"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-slate-500">
                <path d="M14 6L6 14M14 10L10 14" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </div>
          </div>
        );
      })}
    </>
  );
};
