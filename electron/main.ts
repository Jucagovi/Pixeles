import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { basename, extname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { StudioPreset } from '../src/pixel-engine/presets';
import type { BatchWorkerResult, BatchWorkerTask } from './workers/batchWorker';

const SESSION_SUBDIRS = [
  '01_originales',
  '02_paletas',
  '03_tilesets',
  '04_props',
  '05_animaciones',
  '06_parallax',
  '07_presets'
];

const SESSION_FILE_NAME = 'sesion.pixeles.json';

function getUserLayoutsFilePath(): string {
  return join(app.getPath('userData'), 'pixeles-layouts.json');
}

async function ensureSessionFolders(folderPath: string): Promise<void> {
  await mkdir(folderPath, { recursive: true });
  for (const sub of SESSION_SUBDIRS) {
    await mkdir(join(folderPath, sub), { recursive: true });
  }
}

export interface OpenedImagePayload {
  filePath: string;
  fileName: string;
  mimeType: string;
  data: Uint8Array;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

function getMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

async function readImagePayload(filePath: string): Promise<OpenedImagePayload> {
  const buffer = await readFile(filePath);
  return {
    filePath,
    fileName: basename(filePath),
    mimeType: getMimeType(filePath),
    data: new Uint8Array(buffer)
  };
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#13161c',
    title: 'Pixeles',
    icon: join(__dirname, '../../resources/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  ipcMain.handle(
    'dialog:openImage',
    async (_event, defaultPath?: string): Promise<OpenedImagePayload | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Abrir imagen de referencia',
        defaultPath: defaultPath || undefined,
        properties: ['openFile'],
        filters: [
          {
            name: 'Imágenes soportadas',
            extensions: ['png', 'jpg', 'jpeg', 'webp']
          }
        ]
      });

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }

      return readImagePayload(result.filePaths[0]);
    }
  );

  ipcMain.handle('file:readImage', async (_event, filePath: string): Promise<OpenedImagePayload | null> => {
    if (!filePath) return null;
    const ext = extname(filePath).toLowerCase();
    if (!MIME_BY_EXT[ext]) {
      throw new Error(`Formato de imagen no soportado: ${ext}`);
    }
    return readImagePayload(filePath);
  });

  ipcMain.handle(
    'dialog:saveFile',
    async (
      _event,
      options: {
        title?: string;
        defaultName: string;
        filters?: Array<{ name: string; extensions: string[] }>;
        data: Uint8Array | string;
      }
    ): Promise<string | null> => {
      const result = await dialog.showSaveDialog({
        title: options.title ?? 'Guardar archivo',
        defaultPath: options.defaultName,
        filters: options.filters
      });
      if (result.canceled || !result.filePath) {
        return null;
      }
      await writeFile(result.filePath, options.data);
      return result.filePath;
    }
  );

  ipcMain.handle(
    'aseprite:openFile',
    async (
      _event,
      options: { filePath: string; executablePath?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!options.filePath) {
        return { ok: false, error: 'Ruta de archivo vacía.' };
      }

      const candidates = [
        options.executablePath,
        '/usr/bin/aseprite',
        '/usr/local/bin/aseprite',
        '/app/bin/aseprite'
      ].filter((p): p is string => Boolean(p && p.trim().length > 0));

      let resolvedExe: string | null = null;
      for (const candidate of candidates) {
        try {
          await access(candidate);
          resolvedExe = candidate;
          break;
        } catch {
          // continue checking
        }
      }

      if (resolvedExe) {
        try {
          const child = spawn(resolvedExe, [options.filePath], {
            detached: true,
            stdio: 'ignore'
          });
          child.unref();
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'No se pudo lanzar Aseprite.'
          };
        }
      }

      // Fallback: try system PATH 'aseprite' or default OS association
      try {
        const child = spawn('aseprite', [options.filePath], {
          detached: true,
          stdio: 'ignore'
        });
        child.on('error', async () => {
          await shell.openPath(options.filePath);
        });
        child.unref();
        return { ok: true };
      } catch {
        const openErr = await shell.openPath(options.filePath);
        if (openErr) {
          return { ok: false, error: openErr };
        }
        return { ok: true };
      }
    }
  );

  ipcMain.handle('dialog:selectExecutable', async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar ejecutable de Aseprite',
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:selectBatchFiles', async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar imágenes para lote',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (result.canceled) return [];
    return result.filePaths;
  });

  ipcMain.handle('dialog:selectBatchFolder', async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar carpeta de entrada',
      properties: ['openDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    const folder = result.filePaths[0];
    const entries = await readdir(folder, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (MIME_BY_EXT[ext]) {
        files.push(join(folder, entry.name));
      }
    }
    return files.sort();
  });

  ipcMain.handle(
    'dialog:selectOutputFolder',
    async (_event, defaultPath?: string): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Seleccionar carpeta de destino',
        defaultPath: defaultPath || undefined,
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      return result.filePaths[0];
    }
  );

  ipcMain.handle('layouts:readUser', async (): Promise<unknown | null> => {
    try {
      const raw = await readFile(getUserLayoutsFilePath(), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('layouts:writeUser', async (_event, payload: unknown): Promise<void> => {
    const target = getUserLayoutsFilePath();
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeFile(target, JSON.stringify(payload, null, 2), 'utf8');
  });

  ipcMain.handle(
    'session:create',
    async (
      _event,
      initialData: unknown
    ): Promise<{ sessionPath: string; sessionName: string; data: unknown } | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Seleccionar carpeta para Nueva Sesión',
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const folderPath = result.filePaths[0];
      await ensureSessionFolders(folderPath);
      await writeFile(
        join(folderPath, SESSION_FILE_NAME),
        JSON.stringify(initialData, null, 2),
        'utf8'
      );
      return {
        sessionPath: folderPath,
        sessionName: basename(folderPath),
        data: initialData
      };
    }
  );

  ipcMain.handle(
    'session:open',
    async (): Promise<{ sessionPath: string; sessionName: string; data: unknown | null } | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Abrir carpeta de Sesión',
        properties: ['openDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const folderPath = result.filePaths[0];
      await ensureSessionFolders(folderPath);
      let data: unknown | null = null;
      try {
        const raw = await readFile(join(folderPath, SESSION_FILE_NAME), 'utf8');
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
      return {
        sessionPath: folderPath,
        sessionName: basename(folderPath),
        data
      };
    }
  );

  ipcMain.handle(
    'session:save',
    async (_event, options: { sessionPath: string; data: unknown }): Promise<void> => {
      if (!options.sessionPath) return;
      await ensureSessionFolders(options.sessionPath);
      await writeFile(
        join(options.sessionPath, SESSION_FILE_NAME),
        JSON.stringify(options.data, null, 2),
        'utf8'
      );
    }
  );

  ipcMain.handle(
    'fs:saveFilesToFolder',
    async (
      _event,
      options: {
        folderPath: string;
        files: Array<{ fileName: string; data: Uint8Array | string }>;
      }
    ): Promise<string[]> => {
      await mkdir(options.folderPath, { recursive: true });
      const written: string[] = [];
      for (const f of options.files) {
        const target = join(options.folderPath, basename(f.fileName));
        await writeFile(target, f.data);
        written.push(target);
      }
      return written;
    }
  );

  let activeBatchCancel: (() => void) | null = null;

  ipcMain.handle('batch:cancel', async (): Promise<void> => {
    if (activeBatchCancel) {
      activeBatchCancel();
      activeBatchCancel = null;
    }
  });

  ipcMain.handle(
    'batch:start',
    async (
      event,
      options: {
        files: string[];
        outputDir: string;
        preset: StudioPreset;
        exportPng: boolean;
        exportAseprite: boolean;
        exportJson: boolean;
      }
    ): Promise<{ total: number; succeeded: number; failed: number; cancelled: boolean }> => {
      if (activeBatchCancel) {
        activeBatchCancel();
      }

      await mkdir(options.outputDir, { recursive: true });

      const files = options.files;
      const total = files.length;
      if (total === 0) {
        return { total: 0, succeeded: 0, failed: 0, cancelled: false };
      }

      let cancelled = false;
      let nextIndex = 0;
      let completed = 0;
      let succeeded = 0;
      let failed = 0;

      const workerCount = Math.min(total, Math.max(1, Math.min(4, cpus().length - 1 || 1)));
      const workerPath = join(__dirname, 'batchWorker.js');
      const workers: Worker[] = [];

      return new Promise((resolve) => {
        const finishAll = () => {
          activeBatchCancel = null;
          for (const w of workers) {
            w.terminate().catch(() => {});
          }
          resolve({ total, succeeded, failed, cancelled });
        };

        activeBatchCancel = () => {
          cancelled = true;
          finishAll();
        };

        const dispatchNext = (worker: Worker) => {
          if (cancelled) return;
          if (nextIndex >= total) {
            if (completed >= total) {
              finishAll();
            }
            return;
          }

          const idx = nextIndex++;
          const filePath = files[idx];
          const ext = extname(filePath).toLowerCase();

          let preDecodedRgba: BatchWorkerTask['preDecodedRgba'] | undefined;
          if (ext !== '.png') {
            const img = nativeImage.createFromPath(filePath);
            if (!img.isEmpty()) {
              const size = img.getSize();
              const bgra = img.toBitmap();
              // Electron nativeImage.toBitmap() returns BGRA on little-endian; convert to RGBA
              const rgba = new Uint8Array(bgra.length);
              for (let i = 0; i < bgra.length; i += 4) {
                rgba[i] = bgra[i + 2];
                rgba[i + 1] = bgra[i + 1];
                rgba[i + 2] = bgra[i];
                rgba[i + 3] = bgra[i + 3];
              }
              preDecodedRgba = { width: size.width, height: size.height, data: rgba };
            }
          }

          const task: BatchWorkerTask = {
            jobId: idx,
            filePath,
            outputDir: options.outputDir,
            preset: options.preset,
            exportPng: options.exportPng,
            exportAseprite: options.exportAseprite,
            exportJson: options.exportJson,
            preDecodedRgba
          };
          worker.postMessage(task);
        };

        for (let i = 0; i < workerCount; i++) {
          const worker = new Worker(workerPath);
          workers.push(worker);

          worker.on('message', (res: BatchWorkerResult) => {
            if (cancelled) return;
            completed++;
            if (res.ok) succeeded++;
            else failed++;

            event.sender.send('batch:progress', {
              completed,
              total,
              result: res
            });

            if (completed >= total) {
              finishAll();
            } else {
              dispatchNext(worker);
            }
          });

          worker.on('error', (err) => {
            if (cancelled) return;
            completed++;
            failed++;
            event.sender.send('batch:progress', {
              completed,
              total,
              result: {
                jobId: -1,
                filePath: 'Worker error',
                ok: false,
                outputs: [],
                durationMs: 0,
                error: err.message
              }
            });
            if (completed >= total) {
              finishAll();
            }
          });

          dispatchNext(worker);
        }
      });
    }
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      ipcMain.handle(
    'aseprite:openFile',
    async (
      _event,
      options: { filePath: string; executablePath?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!options.filePath) {
        return { ok: false, error: 'Ruta de archivo vacía.' };
      }

      const candidates = [
        options.executablePath,
        '/usr/bin/aseprite',
        '/usr/local/bin/aseprite',
        '/app/bin/aseprite'
      ].filter((p): p is string => Boolean(p && p.trim().length > 0));

      let resolvedExe: string | null = null;
      for (const candidate of candidates) {
        try {
          await access(candidate);
          resolvedExe = candidate;
          break;
        } catch {
          // continue checking
        }
      }

      if (resolvedExe) {
        try {
          const child = spawn(resolvedExe, [options.filePath], {
            detached: true,
            stdio: 'ignore'
          });
          child.unref();
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'No se pudo lanzar Aseprite.'
          };
        }
      }

      // Fallback: try system PATH 'aseprite' or default OS association
      try {
        const child = spawn('aseprite', [options.filePath], {
          detached: true,
          stdio: 'ignore'
        });
        child.on('error', async () => {
          await shell.openPath(options.filePath);
        });
        child.unref();
        return { ok: true };
      } catch {
        const openErr = await shell.openPath(options.filePath);
        if (openErr) {
          return { ok: false, error: openErr };
        }
        return { ok: true };
      }
    }
  );

  ipcMain.handle('dialog:selectExecutable', async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar ejecutable de Aseprite',
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:selectBatchFiles', async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar imágenes para lote',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (result.canceled) return [];
    return result.filePaths;
  });

  ipcMain.handle('dialog:selectBatchFolder', async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      title: 'Seleccionar carpeta de entrada',
      properties: ['openDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    const folder = result.filePaths[0];
    const entries = await readdir(folder, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (MIME_BY_EXT[ext]) {
        files.push(join(folder, entry.name));
      }
    }
    return files.sort();
  });

  ipcMain.handle(
    'dialog:selectOutputFolder',
    async (_event, defaultPath?: string): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Seleccionar carpeta de destino',
        defaultPath: defaultPath || undefined,
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      return result.filePaths[0];
    }
  );

  ipcMain.handle('layouts:readUser', async (): Promise<unknown | null> => {
    try {
      const raw = await readFile(getUserLayoutsFilePath(), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('layouts:writeUser', async (_event, payload: unknown): Promise<void> => {
    const target = getUserLayoutsFilePath();
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeFile(target, JSON.stringify(payload, null, 2), 'utf8');
  });

  ipcMain.handle(
    'session:create',
    async (
      _event,
      initialData: unknown
    ): Promise<{ sessionPath: string; sessionName: string; data: unknown } | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Seleccionar carpeta para Nueva Sesión',
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const folderPath = result.filePaths[0];
      await ensureSessionFolders(folderPath);
      await writeFile(
        join(folderPath, SESSION_FILE_NAME),
        JSON.stringify(initialData, null, 2),
        'utf8'
      );
      return {
        sessionPath: folderPath,
        sessionName: basename(folderPath),
        data: initialData
      };
    }
  );

  ipcMain.handle(
    'session:open',
    async (): Promise<{ sessionPath: string; sessionName: string; data: unknown | null } | null> => {
      const result = await dialog.showOpenDialog({
        title: 'Abrir carpeta de Sesión',
        properties: ['openDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const folderPath = result.filePaths[0];
      await ensureSessionFolders(folderPath);
      let data: unknown | null = null;
      try {
        const raw = await readFile(join(folderPath, SESSION_FILE_NAME), 'utf8');
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
      return {
        sessionPath: folderPath,
        sessionName: basename(folderPath),
        data
      };
    }
  );

  ipcMain.handle(
    'session:save',
    async (_event, options: { sessionPath: string; data: unknown }): Promise<void> => {
      if (!options.sessionPath) return;
      await ensureSessionFolders(options.sessionPath);
      await writeFile(
        join(options.sessionPath, SESSION_FILE_NAME),
        JSON.stringify(options.data, null, 2),
        'utf8'
      );
    }
  );

  ipcMain.handle(
    'fs:saveFilesToFolder',
    async (
      _event,
      options: {
        folderPath: string;
        files: Array<{ fileName: string; data: Uint8Array | string }>;
      }
    ): Promise<string[]> => {
      await mkdir(options.folderPath, { recursive: true });
      const written: string[] = [];
      for (const f of options.files) {
        const target = join(options.folderPath, basename(f.fileName));
        await writeFile(target, f.data);
        written.push(target);
      }
      return written;
    }
  );

  let activeBatchCancel: (() => void) | null = null;

  ipcMain.handle('batch:cancel', async (): Promise<void> => {
    if (activeBatchCancel) {
      activeBatchCancel();
      activeBatchCancel = null;
    }
  });

  ipcMain.handle(
    'batch:start',
    async (
      event,
      options: {
        files: string[];
        outputDir: string;
        preset: StudioPreset;
        exportPng: boolean;
        exportAseprite: boolean;
        exportJson: boolean;
      }
    ): Promise<{ total: number; succeeded: number; failed: number; cancelled: boolean }> => {
      if (activeBatchCancel) {
        activeBatchCancel();
      }

      await mkdir(options.outputDir, { recursive: true });

      const files = options.files;
      const total = files.length;
      if (total === 0) {
        return { total: 0, succeeded: 0, failed: 0, cancelled: false };
      }

      let cancelled = false;
      let nextIndex = 0;
      let completed = 0;
      let succeeded = 0;
      let failed = 0;

      const workerCount = Math.min(total, Math.max(1, Math.min(4, cpus().length - 1 || 1)));
      const workerPath = join(__dirname, 'batchWorker.js');
      const workers: Worker[] = [];

      return new Promise((resolve) => {
        const finishAll = () => {
          activeBatchCancel = null;
          for (const w of workers) {
            w.terminate().catch(() => {});
          }
          resolve({ total, succeeded, failed, cancelled });
        };

        activeBatchCancel = () => {
          cancelled = true;
          finishAll();
        };

        const dispatchNext = (worker: Worker) => {
          if (cancelled) return;
          if (nextIndex >= total) {
            if (completed >= total) {
              finishAll();
            }
            return;
          }

          const idx = nextIndex++;
          const filePath = files[idx];
          const ext = extname(filePath).toLowerCase();

          let preDecodedRgba: BatchWorkerTask['preDecodedRgba'] | undefined;
          if (ext !== '.png') {
            const img = nativeImage.createFromPath(filePath);
            if (!img.isEmpty()) {
              const size = img.getSize();
              const bgra = img.toBitmap();
              // Electron nativeImage.toBitmap() returns BGRA on little-endian; convert to RGBA
              const rgba = new Uint8Array(bgra.length);
              for (let i = 0; i < bgra.length; i += 4) {
                rgba[i] = bgra[i + 2];
                rgba[i + 1] = bgra[i + 1];
                rgba[i + 2] = bgra[i];
                rgba[i + 3] = bgra[i + 3];
              }
              preDecodedRgba = { width: size.width, height: size.height, data: rgba };
            }
          }

          const task: BatchWorkerTask = {
            jobId: idx,
            filePath,
            outputDir: options.outputDir,
            preset: options.preset,
            exportPng: options.exportPng,
            exportAseprite: options.exportAseprite,
            exportJson: options.exportJson,
            preDecodedRgba
          };
          worker.postMessage(task);
        };

        for (let i = 0; i < workerCount; i++) {
          const worker = new Worker(workerPath);
          workers.push(worker);

          worker.on('message', (res: BatchWorkerResult) => {
            if (cancelled) return;
            completed++;
            if (res.ok) succeeded++;
            else failed++;

            event.sender.send('batch:progress', {
              completed,
              total,
              result: res
            });

            if (completed >= total) {
              finishAll();
            } else {
              dispatchNext(worker);
            }
          });

          worker.on('error', (err) => {
            if (cancelled) return;
            completed++;
            failed++;
            event.sender.send('batch:progress', {
              completed,
              total,
              result: {
                jobId: -1,
                filePath: 'Worker error',
                ok: false,
                outputs: [],
                durationMs: 0,
                error: err.message
              }
            });
            if (completed >= total) {
              finishAll();
            }
          });

          dispatchNext(worker);
        }
      });
    }
  );

  createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
