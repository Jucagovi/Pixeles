import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parentPort } from 'node:worker_threads';
import { PNG } from 'pngjs';
import {
  buildAnimationMetadataJson,
  buildAnimationSpriteSheet,
  sliceAnimationFrames
} from '../../src/pixel-engine/animationSlicer';
import { buildAsepriteBinary } from '../../src/pixel-engine/asepriteWriter';
import { runPixelPipeline } from '../../src/pixel-engine/pipeline';
import type { StudioPreset } from '../../src/pixel-engine/presets';
import {
  buildTilesetMetadataJson,
  sliceAndPackTileset
} from '../../src/pixel-engine/tilesetSlicer';
import type { PixelBuffer } from '../../src/pixel-engine/types';

export interface BatchWorkerTask {
  jobId: number;
  filePath: string;
  outputDir: string;
  preset: StudioPreset;
  exportPng: boolean;
  exportAseprite: boolean;
  exportJson: boolean;
  preDecodedRgba?: {
    width: number;
    height: number;
    data: Uint8Array;
  };
}

export interface BatchWorkerResult {
  jobId: number;
  filePath: string;
  ok: boolean;
  outputs: string[];
  durationMs: number;
  error?: string;
}

function encodePng(buffer: PixelBuffer): Buffer {
  const png = new PNG({ width: buffer.width, height: buffer.height });
  png.data = Buffer.from(
    buffer.data.buffer,
    buffer.data.byteOffset,
    buffer.data.byteLength
  );
  return PNG.sync.write(png);
}

async function processTask(task: BatchWorkerTask): Promise<BatchWorkerResult> {
  const t0 = performance.now();
  const outputs: string[] = [];

  try {
    let source: PixelBuffer;
    if (task.preDecodedRgba) {
      source = {
        width: task.preDecodedRgba.width,
        height: task.preDecodedRgba.height,
        data: new Uint8ClampedArray(task.preDecodedRgba.data)
      };
    } else {
      const fileBytes = await readFile(task.filePath);
      const decoded = PNG.sync.read(fileBytes);
      source = {
        width: decoded.width,
        height: decoded.height,
        data: new Uint8ClampedArray(decoded.data)
      };
    }

    const result = runPixelPipeline(source, task.preset.pipeline);
    const fileName = basename(task.filePath);
    const baseName = fileName.slice(0, fileName.length - extname(fileName).length);

    if (task.preset.mode === 'tileset') {
      const sliced = sliceAndPackTileset(result.logicalBuffer, task.preset.tileset);

      if (task.exportPng) {
        const pngPath = join(task.outputDir, `${baseName}_tileset.png`);
        await writeFile(pngPath, encodePng(sliced.packedBuffer));
        outputs.push(pngPath);
      }

      if (task.exportAseprite) {
        const aseBytes = buildAsepriteBinary({
          width: sliced.packedBuffer.width,
          height: sliced.packedBuffer.height,
          gridWidth: task.preset.tileset.tileWidth,
          gridHeight: task.preset.tileset.tileHeight,
          palette: result.palette,
          layers: [{ name: 'Tileset', frames: [sliced.packedBuffer] }]
        });
        const asePath = join(task.outputDir, `${baseName}_tileset.aseprite`);
        await writeFile(asePath, aseBytes);
        outputs.push(asePath);
      }

      if (task.exportJson) {
        const json = buildTilesetMetadataJson(sliced, task.preset.tileset, fileName);
        const jsonPath = join(task.outputDir, `${baseName}_tileset.json`);
        await writeFile(jsonPath, json, 'utf8');
        outputs.push(jsonPath);
      }
    } else if (task.preset.mode === 'animation') {
      const sliced = sliceAnimationFrames(result.logicalBuffer, task.preset.animation);

      if (task.exportPng) {
        const sheet = buildAnimationSpriteSheet(
          sliced.frames,
          sliced.frameWidth,
          sliced.frameHeight
        );
        const pngPath = join(task.outputDir, `${baseName}_sheet.png`);
        await writeFile(pngPath, encodePng(sheet));
        outputs.push(pngPath);
      }

      if (task.exportAseprite) {
        const aseBytes = buildAsepriteBinary({
          width: sliced.frameWidth,
          height: sliced.frameHeight,
          frameDurationMs: Math.round(1000 / Math.max(1, task.preset.animation.fps)),
          gridWidth: task.preset.gridSize || 64,
          gridHeight: task.preset.gridSize || 64,
          palette: result.palette,
          tags: task.preset.animation.tags,
          layers: [{ name: 'Sprite', frames: sliced.frames }]
        });
        const asePath = join(task.outputDir, `${baseName}.aseprite`);
        await writeFile(asePath, aseBytes);
        outputs.push(asePath);
      }

      if (task.exportJson) {
        const json = buildAnimationMetadataJson({
          sourceName: baseName,
          frameWidth: sliced.frameWidth,
          frameHeight: sliced.frameHeight,
          frameCount: sliced.frames.length,
          fps: task.preset.animation.fps,
          tags: task.preset.animation.tags,
          alignment: task.preset.animation.alignment
        });
        const jsonPath = join(task.outputDir, `${baseName}_anim.json`);
        await writeFile(jsonPath, json, 'utf8');
        outputs.push(jsonPath);
      }
    } else {
      // 'image' mode
      if (task.exportPng) {
        const pngPath = join(task.outputDir, `${baseName}.png`);
        await writeFile(pngPath, encodePng(result.logicalBuffer));
        outputs.push(pngPath);
      }

      if (task.exportAseprite) {
        const aseBytes = buildAsepriteBinary({
          width: result.logicalBuffer.width,
          height: result.logicalBuffer.height,
          gridWidth: task.preset.gridSize || 64,
          gridHeight: task.preset.gridSize || 64,
          palette: result.palette,
          layers: [{ name: 'Layer 1', frames: [result.logicalBuffer] }]
        });
        const asePath = join(task.outputDir, `${baseName}.aseprite`);
        await writeFile(asePath, aseBytes);
        outputs.push(asePath);
      }
    }

    return {
      jobId: task.jobId,
      filePath: task.filePath,
      ok: true,
      outputs,
      durationMs: Math.round(performance.now() - t0)
    };
  } catch (err) {
    return {
      jobId: task.jobId,
      filePath: task.filePath,
      ok: false,
      outputs,
      durationMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : 'Error desconocido al procesar archivo.'
    };
  }
}

if (parentPort) {
  parentPort.on('message', async (task: BatchWorkerTask) => {
    const res = await processTask(task);
    parentPort?.postMessage(res);
  });
}
