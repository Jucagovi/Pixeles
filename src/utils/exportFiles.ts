import type { PixelBuffer } from '@/pixel-engine/types';
import { useSessionStore, type SessionSubdir } from '@/store/useSessionStore';
import type { TouchupPixel } from '@/store/useStudioStore';

function resolveDefaultPath(defaultName: string, subdir?: SessionSubdir): string {
  if (!subdir) return defaultName;
  const dir = useSessionStore.getState().getSubdirPath(subdir);
  return dir ? `${dir}/${defaultName}` : defaultName;
}

export function mergeTouchupsIntoBuffer(
  base: { width: number; height: number; data: Uint8ClampedArray },
  touchupEdits: Record<number, TouchupPixel>
): PixelBuffer {
  const merged = new Uint8ClampedArray(base.data);
  for (const [keyStr, px] of Object.entries(touchupEdits)) {
    const idx = Number(keyStr) * 4;
    if (idx >= 0 && idx + 3 < merged.length) {
      merged[idx] = px.r;
      merged[idx + 1] = px.g;
      merged[idx + 2] = px.b;
      merged[idx + 3] = px.a;
    }
  }
  return { width: base.width, height: base.height, data: merged };
}

export async function pixelBufferToPngBytes(buffer: PixelBuffer): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el contexto 2D para exportar PNG.');

  const imgData = new ImageData(new Uint8ClampedArray(buffer.data), buffer.width, buffer.height);
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Error al codificar el PNG.'));
    }, 'image/png');
  });

  return new Uint8Array(await blob.arrayBuffer());
}

export async function savePngBuffer(
  buffer: PixelBuffer,
  defaultName: string,
  title = 'Exportar PNG',
  sessionSubdir?: SessionSubdir
): Promise<string | null> {
  const bytes = await pixelBufferToPngBytes(buffer);
  if (window.pixelForgeAPI) {
    return window.pixelForgeAPI.saveFileDialog({
      title,
      defaultName: resolveDefaultPath(defaultName, sessionSubdir),
      filters: [{ name: 'Imagen PNG', extensions: ['png'] }],
      data: bytes
    });
  }

  const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function saveTextFile(
  content: string,
  defaultName: string,
  ext: string,
  filterName: string,
  title = 'Guardar archivo',
  sessionSubdir?: SessionSubdir
): Promise<string | null> {
  if (window.pixelForgeAPI) {
    return window.pixelForgeAPI.saveFileDialog({
      title,
      defaultName: resolveDefaultPath(defaultName, sessionSubdir),
      filters: [{ name: filterName, extensions: [ext] }],
      data: content
    });
  }

  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function saveBinaryFile(
  bytes: Uint8Array,
  defaultName: string,
  ext: string,
  filterName: string,
  title = 'Exportar archivo',
  sessionSubdir?: SessionSubdir
): Promise<string | null> {
  if (window.pixelForgeAPI) {
    return window.pixelForgeAPI.saveFileDialog({
      title,
      defaultName: resolveDefaultPath(defaultName, sessionSubdir),
      filters: [{ name: filterName, extensions: [ext] }],
      data: bytes
    });
  }

  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}
