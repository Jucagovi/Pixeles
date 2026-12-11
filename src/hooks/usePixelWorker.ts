import { useCallback, useEffect, useRef } from 'react';
import { useStudioStore } from '@/store/useStudioStore';
import type { AutoGridResult } from '@/pixel-engine/types';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@/workers/pixelWorker';

export function usePixelWorker() {
  const image = useStudioStore((s) => s.image);
  const pipeline = useStudioStore((s) => s.pipeline);
  const setProcessed = useStudioStore((s) => s.setProcessed);
  const setIsProcessing = useStudioStore((s) => s.setIsProcessing);
  const updatePipeline = useStudioStore((s) => s.updatePipeline);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const autoGridReqIdRef = useRef(0);
  const hasSourceRef = useRef(false);
  const autoGridResolverRef = useRef<((res: AutoGridResult) => void) | null>(null);

  // Initialize worker once
  useEffect(() => {
    const worker = new Worker(new URL('../workers/pixelWorker.ts', import.meta.url), {
      type: 'module'
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const msg = event.data;
      if (msg.type === 'processed') {
        if (msg.requestId !== requestIdRef.current) {
          return; // Discard stale frame
        }
        setProcessed({
          width: msg.width,
          height: msg.height,
          data: new Uint8ClampedArray(msg.data),
          palette: msg.palette,
          durationMs: msg.durationMs
        });
        setIsProcessing(false);
      } else if (msg.type === 'auto-grid-result') {
        if (msg.requestId === autoGridReqIdRef.current && autoGridResolverRef.current) {
          autoGridResolverRef.current(msg.result);
          autoGridResolverRef.current = null;
        }
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [setProcessed, setIsProcessing]);

  // Extract raw RGBA pixels and upload to worker when image changes
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;

    if (!image) {
      hasSourceRef.current = false;
      worker.postMessage({ type: 'clear-source' } satisfies WorkerInboundMessage);
      return;
    }

    let cancelled = false;
    const htmlImg = new Image();
    htmlImg.onload = () => {
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      canvas.width = htmlImg.naturalWidth;
      canvas.height = htmlImg.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(htmlImg, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const bytes = new Uint8ClampedArray(imageData.data);

      hasSourceRef.current = true;
      worker.postMessage(
        {
          type: 'set-source',
          width: canvas.width,
          height: canvas.height,
          data: bytes.buffer
        } satisfies WorkerInboundMessage,
        [bytes.buffer]
      );

      // Trigger immediate initial processing
      const nextId = ++requestIdRef.current;
      setIsProcessing(true);
      worker.postMessage({
        type: 'process',
        requestId: nextId,
        params: useStudioStore.getState().pipeline
      } satisfies WorkerInboundMessage);
    };
    htmlImg.src = image.objectUrl;

    return () => {
      cancelled = true;
    };
  }, [image?.objectUrl, setIsProcessing]);

  // Re-run pipeline whenever parameters change
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker || !image || !hasSourceRef.current) return;

    const nextId = ++requestIdRef.current;
    setIsProcessing(true);
    worker.postMessage({
      type: 'process',
      requestId: nextId,
      params: pipeline
    } satisfies WorkerInboundMessage);
  }, [pipeline, image, setIsProcessing]);

  const runAutoGrid = useCallback((): Promise<AutoGridResult | null> => {
    const worker = workerRef.current;
    if (!worker || !hasSourceRef.current) return Promise.resolve(null);

    return new Promise((resolve) => {
      const reqId = ++autoGridReqIdRef.current;
      autoGridResolverRef.current = (res) => {
        if (res.pixelSize >= 1) {
          updatePipeline({
            pixelSize: res.pixelSize,
            sampleOffsetX: res.offsetX,
            sampleOffsetY: res.offsetY
          });
        }
        resolve(res);
      };
      worker.postMessage({
        type: 'auto-grid',
        requestId: reqId
      } satisfies WorkerInboundMessage);
    });
  }, [updatePipeline]);

  return { runAutoGrid };
}
