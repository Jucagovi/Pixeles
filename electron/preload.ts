import { contextBridge, ipcRenderer } from 'electron';
import type { StudioPreset } from '../src/pixel-engine/presets';
import type { BatchWorkerResult } from './workers/batchWorker';

export interface OpenedImagePayload {
  filePath: string;
  fileName: string;
  mimeType: string;
  data: Uint8Array;
}

export interface SaveFileOptions {
  title?: string;
  defaultName: string;
  filters?: Array<{ name: string; extensions: string[] }>;
  data: Uint8Array | string;
}

export interface BatchStartOptions {
  files: string[];
  outputDir: string;
  preset: StudioPreset;
  exportPng: boolean;
  exportAseprite: boolean;
  exportJson: boolean;
}

export interface BatchProgressPayload {
  completed: number;
  total: number;
  result: BatchWorkerResult;
}

export interface PixelForgeAPI {
  openImageDialog: () => Promise<OpenedImagePayload | null>;
  readImageFromPath: (filePath: string) => Promise<OpenedImagePayload | null>;
  saveFileDialog: (options: SaveFileOptions) => Promise<string | null>;
  openInAseprite: (
    filePath: string,
    executablePath?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  selectExecutableDialog: () => Promise<string | null>;
  selectBatchFiles: () => Promise<string[]>;
  selectBatchFolder: () => Promise<string[]>;
  selectOutputFolder: () => Promise<string | null>;
  saveFilesToFolder: (options: {
    folderPath: string;
    files: Array<{ fileName: string; data: Uint8Array | string }>;
  }) => Promise<string[]>;
  startBatch: (
    options: BatchStartOptions
  ) => Promise<{ total: number; succeeded: number; failed: number; cancelled: boolean }>;
  cancelBatch: () => Promise<void>;
  onBatchProgress: (cb: (payload: BatchProgressPayload) => void) => () => void;
}

const api: PixelForgeAPI = {
  openImageDialog: () => ipcRenderer.invoke('dialog:openImage'),
  readImageFromPath: (filePath: string) => ipcRenderer.invoke('file:readImage', filePath),
  saveFileDialog: (options) => ipcRenderer.invoke('dialog:saveFile', options),
  openInAseprite: (filePath, executablePath) =>
    ipcRenderer.invoke('aseprite:openFile', { filePath, executablePath }),
  selectExecutableDialog: () => ipcRenderer.invoke('dialog:selectExecutable'),
  selectBatchFiles: () => ipcRenderer.invoke('dialog:selectBatchFiles'),
  selectBatchFolder: () => ipcRenderer.invoke('dialog:selectBatchFolder'),
  selectOutputFolder: () => ipcRenderer.invoke('dialog:selectOutputFolder'),
  saveFilesToFolder: (options) => ipcRenderer.invoke('fs:saveFilesToFolder', options),
  startBatch: (options) => ipcRenderer.invoke('batch:start', options),
  cancelBatch: () => ipcRenderer.invoke('batch:cancel'),
  onBatchProgress: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: BatchProgressPayload) => {
      cb(payload);
    };
    ipcRenderer.on('batch:progress', handler);
    return () => ipcRenderer.removeListener('batch:progress', handler);
  }
};

contextBridge.exposeInMainWorld('pixelForgeAPI', api);
