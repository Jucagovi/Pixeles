import { runPixelPipeline } from '../pixel-engine/pipeline';
import { detectAutoPixelGrid } from '../pixel-engine/resampler';
import type { AutoGridResult, PipelineParams, PixelBuffer, RGB } from '../pixel-engine/types';

export type WorkerInboundMessage =
  | {
      type: 'set-source';
      width: number;
      height: number;
      data: ArrayBuffer;
    }
  | {
      type: 'clear-source';
    }
  | {
      type: 'process';
      requestId: number;
      params: PipelineParams;
    }
  | {
      type: 'auto-grid';
      requestId: number;
    };

export type WorkerOutboundMessage =
  | {
      type: 'processed';
      requestId: number;
      width: number;
      height: number;
      data: ArrayBuffer;
      palette: RGB[];
      durationMs: number;
    }
  | {
      type: 'auto-grid-result';
      requestId: number;
      result: AutoGridResult;
    };

let cachedSource: PixelBuffer | null = null;

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  if (msg.type === 'set-source') {
    cachedSource = {
      width: msg.width,
      height: msg.height,
      data: new Uint8ClampedArray(msg.data)
    };
    return;
  }

  if (msg.type === 'clear-source') {
    cachedSource = null;
    return;
  }

  if (msg.type === 'auto-grid') {
    if (!cachedSource) return;
    const result = detectAutoPixelGrid(cachedSource);
    const out: WorkerOutboundMessage = {
      type: 'auto-grid-result',
      requestId: msg.requestId,
      result
    };
    self.postMessage(out);
    return;
  }

  if (msg.type === 'process') {
    if (!cachedSource) return;
    const result = runPixelPipeline(cachedSource, msg.params);

    // Copy to transferable ArrayBuffer if result points to cachedSource.data
    const outBytes = new Uint8ClampedArray(result.logicalBuffer.data);
    const out: WorkerOutboundMessage = {
      type: 'processed',
      requestId: msg.requestId,
      width: result.logicalBuffer.width,
      height: result.logicalBuffer.height,
      data: outBytes.buffer,
      palette: result.palette,
      durationMs: result.durationMs
    };

    self.postMessage(out, { transfer: [outBytes.buffer] });
  }
};
