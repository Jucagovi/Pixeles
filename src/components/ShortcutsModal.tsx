import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: 'Rueda del ratón', desc: 'Zoom centrado en el cursor (Visor, Tilesets, Props, Parallax)' },
  { keys: 'Clic central / Espacio + Arrastrar', desc: 'Mover el lienzo (Pan) sin cambiar de herramienta' },
  { keys: 'Ctrl + Z', desc: 'Deshacer último trazo de retoque o relleno' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: 'Rehacer retoque' },
  { keys: 'Shift + Clic (Varita / Por color)', desc: 'Sumar píxeles a la selección actual' },
  { keys: 'Supr / Backspace', desc: 'Borrar píxeles seleccionados' },
  { keys: 'Esc', desc: 'Limpiar selección activa / Cancelar captura flotante' },
  { keys: 'Enter (Tileset Manual)', desc: 'Confirmar y generar tile desde la selección flotante' },
  { keys: 'Flechas / Shift + Flechas', desc: 'Mover selección flotante de tile 1 px / salto rápido' },
  { keys: 'Ctrl + S', desc: 'Guardar sesión activa (sesion.pixeles.json)' },
  { keys: 'F1', desc: 'Abrir o cerrar esta guía de atajos' }
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-700 bg-[#181c24] shadow-2xl">
        <header className="flex h-12 items-center justify-between border-b border-slate-800 px-5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Guía rápida de atajos de teclado
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[70vh] overflow-y-auto p-5 space-y-2 text-xs">
          {SHORTCUTS.map((s) => (
            <div
              key={s.keys}
              className="flex items-center justify-between gap-4 rounded-md border border-slate-800 bg-[#13161c] px-3 py-2"
            >
              <span className="text-slate-300">{s.desc}</span>
              <kbd className="shrink-0 rounded border border-slate-700 bg-[#181c24] px-2 py-0.5 font-mono text-[0.78rem] font-semibold text-sky-300">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
