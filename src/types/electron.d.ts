import type { PixelForgeAPI } from '../../electron/preload';

declare global {
  interface Window {
    pixelForgeAPI?: PixelForgeAPI;
  }
}

export {};
