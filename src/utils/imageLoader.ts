import { useSessionStore } from '@/store/useSessionStore';
import type { LoadedImage } from '@/types/studio';
import type { OpenedImagePayload } from '../../electron/preload';

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_EXT_REGEX = /\.(png|jpe?g|webp)$/i;

function measureImage(objectUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen seleccionada.'));
    img.src = objectUrl;
  });
}

export async function loadImageFromPayload(payload: OpenedImagePayload): Promise<LoadedImage> {
  const copy = new Uint8Array(payload.data);
  const blob = new Blob([copy], { type: payload.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const { width, height } = await measureImage(objectUrl);
    return {
      fileName: payload.fileName,
      filePath: payload.filePath,
      mimeType: payload.mimeType,
      width,
      height,
      objectUrl
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function loadImageFromFile(file: File): Promise<LoadedImage> {
  if (!ALLOWED_MIME_TYPES.has(file.type) && !ALLOWED_EXT_REGEX.test(file.name)) {
    throw new Error('Formato no soportado. Usa archivos PNG, JPG o WebP.');
  }

  const mimeType = file.type || 'image/png';
  const objectUrl = URL.createObjectURL(file);
  try {
    const { width, height } = await measureImage(objectUrl);
    return {
      fileName: file.name,
      mimeType,
      width,
      height,
      objectUrl
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function openImageViaDialog(defaultPath?: string): Promise<LoadedImage | null> {
  if (!window.pixelForgeAPI) {
    return null;
  }
  const targetDir = defaultPath ?? useSessionStore.getState().getSubdirPath('01_originales');
  const payload = await window.pixelForgeAPI.openImageDialog(targetDir);
  if (!payload) return null;
  return loadImageFromPayload(payload);
}
