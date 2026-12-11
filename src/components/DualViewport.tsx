import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Columns2, Download, FolderOpen, Grid3X3, Layers, Maximize2, SplitSquareHorizontal, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { buildAsepriteBinary } from '@/pixel-engine/asepriteWriter';
import { scalePixelArt } from '@/pixel-engine/effects';
import { clampZoom, useStudioStore, type TouchupDelta } from '@/store/useStudioStore';
import { useLayoutStore } from '@/store/useLayoutStore';
import { hexToRgb, rgbToHex } from '@/pixel-engine/palettes';
import type { GridConfig, ViewMode } from '@/types/studio';
import { mergeTouchupsIntoBuffer, saveBinaryFile, savePngBuffer } from '@/utils/exportFiles';
import { loadImageFromFile, openImageViaDialog } from '@/utils/imageLoader';

function createCheckerboardPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 16;
  tile.height = 16;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.fillStyle = '#1b2029';
  tctx.fillRect(0, 0, 16, 16);
  tctx.fillStyle = '#232936';
  tctx.fillRect(0, 0, 8, 8);
  tctx.fillRect(8, 8, 8, 8);

  return ctx.createPattern(tile, 'repeat');
}

function drawGridOverlay(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  imgW: number,
  imgH: number,
  zoom: number,
  grid: GridConfig,
  unitScaleX: number,
  unitScaleY: number
): void {
  if (!grid.enabled || grid.size <= 0) return;

  const drawW = imgW * zoom;
  const drawH = imgH * zoom;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, drawW, drawH);
  ctx.clip();

  ctx.strokeStyle = grid.color;
  ctx.globalAlpha = grid.opacity;
  ctx.lineWidth = 1;

  const stepX = grid.size * unitScaleX;
  const stepY = grid.size * unitScaleY;
  // Normalize offset into [0, step)
  const modOffsetX = (((grid.offsetX * unitScaleX) % stepX) + stepX) % stepX;
  const modOffsetY = (((grid.offsetY * unitScaleY) % stepY) + stepY) % stepY;

  ctx.beginPath();
  for (let gx = modOffsetX; gx <= imgW; gx += stepX) {
    const sx = Math.round(x0 + gx * zoom) + 0.5;
    ctx.moveTo(sx, y0);
    ctx.lineTo(sx, y0 + drawH);
  }
  for (let gy = modOffsetY; gy <= imgH; gy += stepY) {
    const sy = Math.round(y0 + gy * zoom) + 0.5;
    ctx.moveTo(x0, sy);
    ctx.lineTo(x0 + drawW, sy);
  }
  ctx.stroke();
  ctx.restore();
}

function renderViewportCanvas(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource | null,
  imageWidth: number,
  imageHeight: number,
  options: {
    zoom: number;
    pan: { x: number; y: number };
    grid: GridConfig;
    unitScaleX: number;
    unitScaleY: number;
    showCheckerboard: boolean;
    smoothing: boolean;
    selection?: Set<number>;
    logicalW?: number;
    logicalH?: number;
  }
): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  if (!source || imageWidth === 0 || imageHeight === 0) return;

  const drawW = imageWidth * options.zoom;
  const drawH = imageHeight * options.zoom;
  const x0 = Math.round(rect.width / 2 + options.pan.x - drawW / 2);
  const y0 = Math.round(rect.height / 2 + options.pan.y - drawH / 2);

  if (options.showCheckerboard) {
    const pattern = createCheckerboardPattern(ctx);
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(x0, y0, drawW, drawH);
    }
  }

  ctx.imageSmoothingEnabled = options.smoothing;
  ctx.drawImage(source, x0, y0, drawW, drawH);

  // Crisp 1px border around image bounds
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, drawW, drawH);

  drawGridOverlay(
    ctx,
    x0,
    y0,
    imageWidth,
    imageHeight,
    options.zoom,
    options.grid,
    options.unitScaleX,
    options.unitScaleY
  );

  if (options.selection && options.logicalW && options.logicalH) {
    drawSelectionOverlay(
      ctx,
      x0,
      y0,
      drawW,
      drawH,
      options.logicalW,
      options.logicalH,
      options.selection
    );
  }
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  drawW: number,
  drawH: number,
  logicalW: number,
  logicalH: number,
  selection: Set<number>
): void {
  if (selection.size === 0 || logicalW === 0 || logicalH === 0) return;
  const pxW = drawW / logicalW;
  const pxH = drawH / logicalH;

  ctx.save();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
  ctx.lineWidth = 1;

  for (const idx of selection) {
    const lx = idx % logicalW;
    const ly = (idx - lx) / logicalW;
    const rx = x0 + lx * pxW;
    const ry = y0 + ly * pxH;
    ctx.fillRect(rx, ry, pxW, pxH);

    ctx.beginPath();
    if (lx === 0 || !selection.has(idx - 1)) {
      ctx.moveTo(rx + 0.5, ry);
      ctx.lineTo(rx + 0.5, ry + pxH);
    }
    if (lx === logicalW - 1 || !selection.has(idx + 1)) {
      ctx.moveTo(rx + pxW - 0.5, ry);
      ctx.lineTo(rx + pxW - 0.5, ry + pxH);
    }
    if (ly === 0 || !selection.has(idx - logicalW)) {
      ctx.moveTo(rx, ry + 0.5);
      ctx.lineTo(rx + pxW, ry + 0.5);
    }
    if (ly === logicalH - 1 || !selection.has(idx + logicalW)) {
      ctx.moveTo(rx, ry + pxH - 0.5);
      ctx.lineTo(rx + pxW, ry + pxH - 0.5);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function renderSplitCanvas(
  canvas: HTMLCanvasElement,
  leftSource: CanvasImageSource | null,
  rightSource: CanvasImageSource | null,
  imageWidth: number,
  imageHeight: number,
  options: {
    zoom: number;
    pan: { x: number; y: number };
    grid: GridConfig;
    unitScaleX: number;
    unitScaleY: number;
    showCheckerboard: boolean;
    splitPosition: number;
  }
): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  if (!leftSource || imageWidth === 0 || imageHeight === 0) return;

  const drawW = imageWidth * options.zoom;
  const drawH = imageHeight * options.zoom;
  const x0 = Math.round(rect.width / 2 + options.pan.x - drawW / 2);
  const y0 = Math.round(rect.height / 2 + options.pan.y - drawH / 2);
  const splitX = Math.round(rect.width * options.splitPosition);

  const drawSide = (
    clipX: number,
    clipW: number,
    source: CanvasImageSource,
    smoothing: boolean
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX, 0, clipW, rect.height);
    ctx.clip();

    if (options.showCheckerboard) {
      const pattern = createCheckerboardPattern(ctx);
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(x0, y0, drawW, drawH);
      }
    }

    ctx.imageSmoothingEnabled = smoothing;
    ctx.drawImage(source, x0, y0, drawW, drawH);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, drawW, drawH);

    drawGridOverlay(
      ctx,
      x0,
      y0,
      imageWidth,
      imageHeight,
      options.zoom,
      options.grid,
      options.unitScaleX,
      options.unitScaleY
    );
    ctx.restore();
  };

  drawSide(0, splitX, leftSource, false);
  drawSide(splitX, rect.width - splitX, rightSource ?? leftSource, false);
}

const ZOOM_PRESETS = [1, 2, 4, 8, 16];

export const DualViewport: React.FC = () => {
  const image = useStudioStore((s) => s.image);
  const zoom = useStudioStore((s) => s.zoom);
  const pan = useStudioStore((s) => s.pan);
  const viewMode = useStudioStore((s) => s.viewMode);
  const splitPosition = useStudioStore((s) => s.splitPosition);
  const showCheckerboard = useStudioStore((s) => s.showCheckerboard);
  const grid = useStudioStore((s) => s.grid);
  const processed = useStudioStore((s) => s.processed);
  const isProcessing = useStudioStore((s) => s.isProcessing);
  const activeTool = useStudioStore((s) => s.activeTool);
  const brushColor = useStudioStore((s) => s.brushColor);
  const brushSize = useStudioStore((s) => s.brushSize);
  const selection = useStudioStore((s) => s.selection);
  const selectionTolerance = useStudioStore((s) => s.selectionTolerance);
  const touchupEdits = useStudioStore((s) => s.touchupEdits);
  const canvasBg = useLayoutStore((s) => s.preferences.canvasBg);

  const canvasBgColor =
    canvasBg === 'light' ? '#cbd5e1' : canvasBg === 'neutral' ? '#475569' : '#111419';

  const setImage = useStudioStore((s) => s.setImage);
  const setZoom = useStudioStore((s) => s.setZoom);
  const setPan = useStudioStore((s) => s.setPan);
  const panBy = useStudioStore((s) => s.panBy);
  const setViewMode = useStudioStore((s) => s.setViewMode);
  const setSplitPosition = useStudioStore((s) => s.setSplitPosition);
  const updateGrid = useStudioStore((s) => s.updateGrid);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const setBrushColor = useStudioStore((s) => s.setBrushColor);
  const setSelection = useStudioStore((s) => s.setSelection);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const deleteSelection = useStudioStore((s) => s.deleteSelection);
  const updateBackground = useStudioStore((s) => s.updateBackground);
  const applyTouchupBatch = useStudioStore((s) => s.applyTouchupBatch);
  const commitTouchupStroke = useStudioStore((s) => s.commitTouchupStroke);
  const undoTouchup = useStudioStore((s) => s.undoTouchup);
  const redoTouchup = useStudioStore((s) => s.redoTouchup);

  const containerRef = useRef<HTMLDivElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const splitCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedHtmlImgRef = useRef<HTMLImageElement | null>(null);
  const sourcePixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [imgVersion, setImgVersion] = useState(0);
  const [processedVersion, setProcessedVersion] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [quickScale, setQuickScale] = useState<'1' | '2' | '4' | '2epx' | '4epx'>('1');

  const dragStateRef = useRef<{
    active: boolean;
    mode: 'pan' | 'split' | 'paint';
    lastX: number;
    lastY: number;
    strokeDeltas: TouchupDelta[];
    visitedInStroke: Set<number>;
  }>({
    active: false,
    mode: 'pan',
    lastX: 0,
    lastY: 0,
    strokeDeltas: [],
    visitedInStroke: new Set()
  });

  // Decode HTMLImageElement whenever image.objectUrl changes
  useEffect(() => {
    if (!image) {
      loadedHtmlImgRef.current = null;
      sourcePixelCanvasRef.current = null;
      setImgVersion((v) => v + 1);
      return;
    }
    const htmlImg = new Image();
    htmlImg.onload = () => {
      loadedHtmlImgRef.current = htmlImg;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = htmlImg.naturalWidth;
      srcCanvas.height = htmlImg.naturalHeight;
      const sctx = srcCanvas.getContext('2d');
      if (sctx) {
        sctx.drawImage(htmlImg, 0, 0);
        sourcePixelCanvasRef.current = srcCanvas;
      }
      setImgVersion((v) => v + 1);
    };
    htmlImg.src = image.objectUrl;
  }, [image?.objectUrl]);

  // Keyboard shortcuts: Space for temporary pan, Ctrl+Z / Ctrl+Y for undo/redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          setSpacePressed(true);
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoTouchup();
        else undoTouchup();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoTouchup();
      } else if (e.key === 'Escape') {
        clearSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && useStudioStore.getState().selection.size > 0) {
          e.preventDefault();
          deleteSelection();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [undoTouchup, redoTouchup, clearSelection, deleteSelection]);

  // Sync offscreen canvas whenever processed pixel buffer or touchup edits update
  useEffect(() => {
    if (!processed) {
      processedCanvasRef.current = null;
      setProcessedVersion((v) => v + 1);
      return;
    }

    let offscreen = processedCanvasRef.current;
    if (!offscreen) {
      offscreen = document.createElement('canvas');
      processedCanvasRef.current = offscreen;
    }
    if (offscreen.width !== processed.width || offscreen.height !== processed.height) {
      offscreen.width = processed.width;
      offscreen.height = processed.height;
    }
    const ctx = offscreen.getContext('2d');
    if (ctx) {
      const merged = new Uint8ClampedArray(processed.data);
      for (const [keyStr, px] of Object.entries(touchupEdits)) {
        const idx = Number(keyStr) * 4;
        if (idx >= 0 && idx + 3 < merged.length) {
          merged[idx] = px.r;
          merged[idx + 1] = px.g;
          merged[idx + 2] = px.b;
          merged[idx + 3] = px.a;
        }
      }
      const imgData = new ImageData(merged, processed.width, processed.height);
      ctx.putImageData(imgData, 0, 0);
    }
    setProcessedVersion((v) => v + 1);
  }, [processed, touchupEdits]);

  const redrawAll = useCallback(() => {
    const htmlImg = loadedHtmlImgRef.current;
    const procCanvas = processedCanvasRef.current;
    const imgW = htmlImg?.naturalWidth ?? 0;
    const imgH = htmlImg?.naturalHeight ?? 0;

    const useLogicalUnit =
      grid.unit === 'logical' && processed && processed.width > 0 && processed.height > 0 && imgW > 0;
    const unitScaleX = useLogicalUnit ? imgW / processed.width : 1;
    const unitScaleY = useLogicalUnit ? imgH / processed.height : 1;

    if (viewMode === 'side-by-side') {
      if (leftCanvasRef.current) {
        renderViewportCanvas(leftCanvasRef.current, htmlImg, imgW, imgH, {
          zoom,
          pan,
          grid,
          unitScaleX,
          unitScaleY,
          showCheckerboard,
          smoothing: false
        });
      }
      if (rightCanvasRef.current) {
        renderViewportCanvas(
          rightCanvasRef.current,
          procCanvas ?? htmlImg,
          imgW,
          imgH,
          {
            zoom,
            pan,
            grid,
            unitScaleX,
            unitScaleY,
            showCheckerboard,
            smoothing: false,
            selection,
            logicalW: processed?.width,
            logicalH: processed?.height
          }
        );
      }
    } else if (splitCanvasRef.current) {
      renderSplitCanvas(
        splitCanvasRef.current,
        htmlImg,
        procCanvas ?? htmlImg,
        imgW,
        imgH,
        {
          zoom,
          pan,
          grid,
          unitScaleX,
          unitScaleY,
          showCheckerboard,
          splitPosition
        }
      );
    }
  }, [
    zoom,
    pan,
    grid,
    processed,
    selection,
    showCheckerboard,
    viewMode,
    splitPosition,
    imgVersion,
    processedVersion
  ]);

  useEffect(() => {
    const raf = requestAnimationFrame(redrawAll);
    return () => cancelAnimationFrame(raf);
  }, [redrawAll]);

  // Redraw on container resize (with size guard to prevent resize loops)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let lastW = -1;
    let lastH = -1;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      requestAnimationFrame(redrawAll);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [redrawAll]);

  const handleFitToView = useCallback(() => {
    if (!image) return;
    const targetCanvas =
      viewMode === 'side-by-side' ? leftCanvasRef.current : splitCanvasRef.current;
    if (!targetCanvas) return;
    const rect = targetCanvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const padding = 48;
    const fitZoom = Math.min(
      (rect.width - padding) / image.width,
      (rect.height - padding) / image.height
    );
    setZoom(clampZoom(fitZoom));
    setPan({ x: 0, y: 0 });
  }, [image, viewMode, setZoom, setPan]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      if (!image) return;
      e.preventDefault();

      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nextZoom = clampZoom(zoom * factor);
      if (nextZoom === zoom) return;

      const ratio = nextZoom / zoom;
      const dx = mx - rect.width / 2 - pan.x;
      const dy = my - rect.height / 2 - pan.y;

      setZoom(nextZoom);
      setPan({
        x: mx - rect.width / 2 - dx * ratio,
        y: my - rect.height / 2 - dy * ratio
      });
    },
    [image, zoom, pan, setZoom, setPan]
  );

  const pickSourceBgColor = useCallback(
    (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
      if (!image || !sourcePixelCanvasRef.current) return;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const drawW = image.width * zoom;
      const drawH = image.height * zoom;
      const x0 = Math.round(rect.width / 2 + pan.x - drawW / 2);
      const y0 = Math.round(rect.height / 2 + pan.y - drawH / 2);

      const ix = Math.floor((mx - x0) / zoom);
      const iy = Math.floor((my - y0) / zoom);
      if (ix < 0 || ix >= image.width || iy < 0 || iy >= image.height) return;

      const sctx = sourcePixelCanvasRef.current.getContext('2d');
      if (!sctx) return;
      const px = sctx.getImageData(ix, iy, 1, 1).data;
      updateBackground({
        enabled: true,
        keyColor: { r: px[0], g: px[1], b: px[2] }
      });
      setActiveTool('pan');
    },
    [image, zoom, pan, updateBackground, setActiveTool]
  );

  const getLogicalPixelCoords = useCallback(
    (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
      if (!image || !processed) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const drawW = image.width * zoom;
      const drawH = image.height * zoom;
      const x0 = Math.round(rect.width / 2 + pan.x - drawW / 2);
      const y0 = Math.round(rect.height / 2 + pan.y - drawH / 2);

      const relX = (mx - x0) / drawW;
      const relY = (my - y0) / drawH;
      if (relX < 0 || relX >= 1 || relY < 0 || relY >= 1) return null;

      const lx = Math.floor(relX * processed.width);
      const ly = Math.floor(relY * processed.height);
      return { lx, ly, index: ly * processed.width + lx };
    },
    [image, processed, zoom, pan]
  );

  const runSelectionAt = useCallback(
    (canvas: HTMLCanvasElement, clientX: number, clientY: number, additive: boolean) => {
      const coords = getLogicalPixelCoords(canvas, clientX, clientY);
      if (!coords || !processed) return;

      const edits = useStudioStore.getState().touchupEdits;
      const w = processed.width;
      const h = processed.height;
      const tolDist = (selectionTolerance / 100) * 441.67;
      const tolSq = tolDist * tolDist;

      const getPx = (idx: number) => {
        const ov = edits[idx];
        if (ov) return ov;
        const b = idx * 4;
        return {
          r: processed.data[b],
          g: processed.data[b + 1],
          b: processed.data[b + 2],
          a: processed.data[b + 3]
        };
      };

      const seed = getPx(coords.index);
      const matches = (px: { r: number; g: number; b: number; a: number }) => {
        if (seed.a === 0 && px.a === 0) return true;
        if ((seed.a === 0) !== (px.a === 0)) return false;
        const dr = px.r - seed.r;
        const dg = px.g - seed.g;
        const db = px.b - seed.b;
        return dr * dr + dg * dg + db * db <= tolSq;
      };

      const nextSelection = additive
        ? new Set<number>(useStudioStore.getState().selection)
        : new Set<number>();

      if (activeTool === 'select-color') {
        const total = w * h;
        for (let i = 0; i < total; i++) {
          if (matches(getPx(i))) {
            nextSelection.add(i);
          }
        }
      } else {
        const visited = new Uint8Array(w * h);
        const queue: number[] = [coords.index];
        visited[coords.index] = 1;

        while (queue.length > 0) {
          const p = queue.pop()!;
          if (!matches(getPx(p))) continue;
          nextSelection.add(p);

          const x = p % w;
          const y = (p - x) / w;
          const tryPush = (nx: number, ny: number) => {
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
            const np = ny * w + nx;
            if (!visited[np]) {
              visited[np] = 1;
              queue.push(np);
            }
          };
          tryPush(x - 1, y);
          tryPush(x + 1, y);
          tryPush(x, y - 1);
          tryPush(x, y + 1);
        }
      }

      setSelection(nextSelection);
    },
    [getLogicalPixelCoords, processed, selectionTolerance, activeTool, setSelection]
  );

  const paintLogicalPixelAt = useCallback(
    (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
      const coords = getLogicalPixelCoords(canvas, clientX, clientY);
      if (!coords || !processed) return;

      if (activeTool === 'eyedropper-paint') {
        const existing = useStudioStore.getState().touchupEdits[coords.index];
        if (existing) {
          if (existing.a > 0) setBrushColor(rgbToHex(existing));
        } else {
          const i = coords.index * 4;
          if (processed.data[i + 3] > 0) {
            setBrushColor(
              rgbToHex({
                r: processed.data[i],
                g: processed.data[i + 1],
                b: processed.data[i + 2]
              })
            );
          }
        }
        setActiveTool('pencil');
        return;
      }

      if (activeTool === 'bucket') {
        const edits = useStudioStore.getState().touchupEdits;
        const w = processed.width;
        const h = processed.height;
        const getPixelAt = (idx: number) => {
          const ov = edits[idx];
          if (ov) return ov;
          const b = idx * 4;
          return {
            r: processed.data[b],
            g: processed.data[b + 1],
            b: processed.data[b + 2],
            a: processed.data[b + 3]
          };
        };
        const target = getPixelAt(coords.index);
        const rgb = hexToRgb(brushColor) ?? { r: 255, g: 255, b: 255 };
        const fillPixel = { r: rgb.r, g: rgb.g, b: rgb.b, a: 255 };
        if (
          target.r === fillPixel.r &&
          target.g === fillPixel.g &&
          target.b === fillPixel.b &&
          target.a === fillPixel.a
        ) {
          return;
        }

        const activeSelection = useStudioStore.getState().selection;
        const hasSelection = activeSelection.size > 0;
        const visited = new Uint8Array(w * h);
        const queue: number[] = [coords.index];
        visited[coords.index] = 1;
        const batch: Array<{ index: number; pixel: typeof fillPixel }> = [];
        const deltas: TouchupDelta[] = [];

        while (queue.length > 0) {
          const p = queue.pop()!;
          if (hasSelection && !activeSelection.has(p)) continue;
          const cur = getPixelAt(p);
          if (
            cur.r !== target.r ||
            cur.g !== target.g ||
            cur.b !== target.b ||
            cur.a !== target.a
          ) {
            continue;
          }
          deltas.push({ index: p, prev: edits[p], next: fillPixel });
          batch.push({ index: p, pixel: fillPixel });

          const x = p % w;
          const y = (p - x) / w;
          const tryPush = (nx: number, ny: number) => {
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
            const np = ny * w + nx;
            if (!visited[np]) {
              visited[np] = 1;
              queue.push(np);
            }
          };
          tryPush(x - 1, y);
          tryPush(x + 1, y);
          tryPush(x, y - 1);
          tryPush(x, y + 1);
        }

        applyTouchupBatch(batch);
        commitTouchupStroke(deltas);
        return;
      }

      const edits = useStudioStore.getState().touchupEdits;
      let nextPixel = { r: 0, g: 0, b: 0, a: 0 };
      if (activeTool === 'pencil') {
        const rgb = hexToRgb(brushColor) ?? { r: 255, g: 255, b: 255 };
        nextPixel = { r: rgb.r, g: rgb.g, b: rgb.b, a: 255 };
      }

      const activeSelection = useStudioStore.getState().selection;
      const hasSelection = activeSelection.size > 0;
      const half = Math.floor((brushSize - 1) / 2);
      const batch: Array<{ index: number; pixel: typeof nextPixel }> = [];

      for (let dy = 0; dy < brushSize; dy++) {
        const py = coords.ly + dy - half;
        if (py < 0 || py >= processed.height) continue;
        for (let dx = 0; dx < brushSize; dx++) {
          const px = coords.lx + dx - half;
          if (px < 0 || px >= processed.width) continue;
          const pIdx = py * processed.width + px;
          if (hasSelection && !activeSelection.has(pIdx)) continue;
          if (dragStateRef.current.visitedInStroke.has(pIdx)) continue;
          dragStateRef.current.visitedInStroke.add(pIdx);

          const prev = edits[pIdx];
          dragStateRef.current.strokeDeltas.push({
            index: pIdx,
            prev,
            next: nextPixel
          });
          batch.push({ index: pIdx, pixel: nextPixel });
        }
      }

      if (batch.length > 0) {
        applyTouchupBatch(batch);
      }
    },
    [
      getLogicalPixelCoords,
      processed,
      activeTool,
      brushColor,
      brushSize,
      setBrushColor,
      setActiveTool,
      applyTouchupBatch,
      commitTouchupStroke
    ]
  );

  const handlePointerDown = useCallback(
    (
      e: React.PointerEvent<HTMLCanvasElement>,
      side: 'left' | 'right' | 'split'
    ) => {
      if (!image) return;
      if (e.button !== 0 && e.button !== 1) return;

      // Middle click or Space held always pans
      const forcePan = e.button === 1 || spacePressed;

      if (!forcePan && activeTool === 'eyedropper-bg' && (side === 'left' || side === 'split')) {
        pickSourceBgColor(e.currentTarget, e.clientX, e.clientY);
        return;
      }

      if (
        !forcePan &&
        (side === 'right' || side === 'split') &&
        (activeTool === 'wand' || activeTool === 'select-color')
      ) {
        runSelectionAt(e.currentTarget, e.clientX, e.clientY, e.shiftKey);
        return;
      }

      if (
        !forcePan &&
        (side === 'right' || side === 'split') &&
        (activeTool === 'pencil' ||
          activeTool === 'eraser' ||
          activeTool === 'bucket' ||
          activeTool === 'eyedropper-paint')
      ) {
        if (activeTool === 'bucket' || activeTool === 'eyedropper-paint') {
          paintLogicalPixelAt(e.currentTarget, e.clientX, e.clientY);
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStateRef.current = {
          active: true,
          mode: 'paint',
          lastX: e.clientX,
          lastY: e.clientY,
          strokeDeltas: [],
          visitedInStroke: new Set()
        };
        paintLogicalPixelAt(e.currentTarget, e.clientX, e.clientY);
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        active: true,
        mode: 'pan',
        lastX: e.clientX,
        lastY: e.clientY,
        strokeDeltas: [],
        visitedInStroke: new Set()
      };
    },
    [image, spacePressed, activeTool, pickSourceBgColor, paintLogicalPixelAt, runSelectionAt]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!dragStateRef.current.active) return;

      if (dragStateRef.current.mode === 'paint') {
        paintLogicalPixelAt(e.currentTarget, e.clientX, e.clientY);
        return;
      }

      if (dragStateRef.current.mode === 'split' && splitCanvasRef.current) {
        const rect = splitCanvasRef.current.getBoundingClientRect();
        const nextPos = (e.clientX - rect.left) / rect.width;
        setSplitPosition(nextPos);
        return;
      }

      const dx = e.clientX - dragStateRef.current.lastX;
      const dy = e.clientY - dragStateRef.current.lastY;
      dragStateRef.current.lastX = e.clientX;
      dragStateRef.current.lastY = e.clientY;
      panBy(dx, dy);
    },
    [panBy, setSplitPosition, paintLogicalPixelAt]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragStateRef.current.active) {
        if (dragStateRef.current.mode === 'paint') {
          commitTouchupStroke(dragStateRef.current.strokeDeltas);
          dragStateRef.current.strokeDeltas = [];
          dragStateRef.current.visitedInStroke.clear();
        }
        dragStateRef.current.active = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }
    },
    [commitTouchupStroke]
  );

  const handleOpenDialog = async () => {
    try {
      setDropError(null);
      const loaded = await openImageViaDialog();
      if (loaded) {
        setImage(loaded);
      }
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Error al abrir la imagen.');
    }
  };

  const getQuickExportBuffer = () => {
    if (!processed) return null;
    const merged = mergeTouchupsIntoBuffer(processed, touchupEdits);
    if (quickScale === '2') return scalePixelArt(merged, 2, 'nearest');
    if (quickScale === '4') return scalePixelArt(merged, 4, 'nearest');
    if (quickScale === '2epx') return scalePixelArt(merged, 2, 'epx');
    if (quickScale === '4epx') return scalePixelArt(merged, 4, 'epx');
    return merged;
  };

  const handleQuickExportPng = async () => {
    const buf = getQuickExportBuffer();
    if (!buf) return;
    const baseName = (image?.fileName ?? 'pixelart').replace(/\.[^.]+$/, '');
    await savePngBuffer(buf, `${baseName}_pixel.png`, 'Exportar Pixel Art PNG');
  };

  const handleQuickExportAseprite = async () => {
    const buf = getQuickExportBuffer();
    if (!buf || !processed) return;
    const baseName = (image?.fileName ?? 'pixelart').replace(/\.[^.]+$/, '');
    const bytes = buildAsepriteBinary({
      width: buf.width,
      height: buf.height,
      gridWidth: grid.size || 64,
      gridHeight: grid.size || 64,
      palette: processed.palette,
      layers: [{ name: 'Layer 1', frames: [buf] }]
    });
    await saveBinaryFile(bytes, `${baseName}.aseprite`, 'aseprite', 'Archivo Aseprite', 'Exportar .aseprite');
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    setDropError(null);

    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    try {
      const loaded = await loadImageFromFile(file);
      setImage(loaded);
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Error al cargar la imagen.');
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex flex-1 flex-col bg-[#13161c] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Viewport Toolbar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#181c24] px-3 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenDialog}
            className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-2.5 py-1 font-medium text-white transition hover:bg-sky-500 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Abrir imagen
          </button>

          {image && (
            <span className="ml-1 truncate max-w-[260px] text-slate-300" title={image.fileName}>
              {image.fileName}{' '}
              <span className="text-slate-500">
                ({image.width}×{image.height} px)
              </span>
            </span>
          )}
        </div>

        {/* Center / Right Controls */}
        <div className="flex items-center gap-2">
          {/* View Mode Toggle */}
          <div className="flex items-center rounded border border-slate-700/80 bg-[#13161c] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('side-by-side' as ViewMode)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition cursor-pointer ${
                viewMode === 'side-by-side'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Vista lado a lado"
            >
              <Columns2 className="h-3.5 w-3.5" />
              Lado a lado
            </button>
            <button
              type="button"
              onClick={() => setViewMode('split' as ViewMode)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Comparador tipo cortina"
            >
              <SplitSquareHorizontal className="h-3.5 w-3.5" />
              Cortina
            </button>
          </div>

          {/* Quick Grid Toggle */}
          <button
            type="button"
            onClick={() => updateGrid({ enabled: !grid.enabled })}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 transition cursor-pointer ${
              grid.enabled
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                : 'border-slate-700/80 bg-[#13161c] text-slate-400 hover:text-slate-200'
            }`}
            title="Activar/desactivar rejilla"
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            {grid.size}×{grid.size}
          </button>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 rounded border border-slate-700/80 bg-[#13161c] px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => setZoom(zoom / 1.25)}
              disabled={!image}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
              title="Alejar"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[46px] text-center font-mono text-slate-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom(zoom * 1.25)}
              disabled={!image}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
              title="Acercar"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            <div className="mx-1 h-3.5 w-px bg-slate-700" />

            {ZOOM_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={!image}
                onClick={() => setZoom(preset)}
                className={`rounded px-1.5 py-0.5 font-mono text-[0.78rem] transition disabled:opacity-40 cursor-pointer ${
                  Math.abs(zoom - preset) < 0.01
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {preset * 100}%
              </button>
            ))}

            <button
              type="button"
              disabled={!image}
              onClick={handleFitToView}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
              title="Ajustar a la pantalla"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Quick Export (PNG / .aseprite) */}
          <div className="flex items-center gap-1 rounded border border-slate-700/80 bg-[#13161c] px-1.5 py-0.5">
            <select
              value={quickScale}
              onChange={(e) => setQuickScale(e.target.value as typeof quickScale)}
              disabled={!processed}
              title="Escala de exportación rápida"
              className="bg-transparent font-mono text-[0.78rem] text-slate-300 focus:outline-none disabled:opacity-40"
            >
              <option value="1" className="bg-[#181c24]">1×</option>
              <option value="2" className="bg-[#181c24]">2×</option>
              <option value="4" className="bg-[#181c24]">4×</option>
              <option value="2epx" className="bg-[#181c24]">2× EPX</option>
              <option value="4epx" className="bg-[#181c24]">4× EPX</option>
            </select>
            <button
              type="button"
              disabled={!processed}
              onClick={handleQuickExportPng}
              title="Exportar imagen actual como PNG"
              className="inline-flex items-center gap-1 rounded bg-sky-600/80 px-1.5 py-0.5 text-[0.78rem] font-medium text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              PNG
            </button>
            <button
              type="button"
              disabled={!processed}
              onClick={handleQuickExportAseprite}
              title="Exportar imagen actual como .aseprite"
              className="inline-flex items-center gap-1 rounded border border-sky-500/50 bg-sky-500/15 px-1.5 py-0.5 text-[0.78rem] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
            >
              <Layers className="h-3 w-3" />
              .ase
            </button>
          </div>
        </div>
      </header>

      {/* Main Canvas Area */}
      <div className="relative flex flex-1 overflow-hidden">
        {!image ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="flex max-w-md flex-col items-center rounded-xl border border-dashed border-slate-700 bg-[#181c24]/70 px-10 py-12">
              <Upload className="mb-3 h-10 w-10 text-sky-400" />
              <h2 className="text-base font-semibold text-slate-200">
                Arrastra una imagen o lámina de sprites aquí
              </h2>
              <p className="mt-1.5 text-xs text-slate-400">
                Formatos soportados: PNG, JPG, WebP. Usa la rueda del ratón para hacer zoom hasta
                3200% y arrastra para desplazarte de forma sincronizada.
              </p>
              <button
                type="button"
                onClick={handleOpenDialog}
                className="mt-5 inline-flex items-center gap-2 rounded-md bg-sky-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-sky-500 cursor-pointer"
              >
                <FolderOpen className="h-4 w-4" />
                Seleccionar archivo
              </button>
              {dropError && (
                <p className="mt-3 text-xs text-rose-400">{dropError}</p>
              )}
            </div>
          </div>
        ) : viewMode === 'side-by-side' ? (
          <div className="grid flex-1 grid-cols-2 divide-x divide-slate-800 overflow-hidden">
            {/* Left Viewport: Original */}
            <div
              style={{ backgroundColor: canvasBgColor }}
              className="relative flex flex-col overflow-hidden"
            >
              <div className="pointer-events-none absolute top-2.5 left-3 z-10 rounded bg-black/60 px-2 py-0.5 text-[0.78rem] font-medium text-slate-300 backdrop-blur-sm">
                Original
              </div>
              <canvas
                ref={leftCanvasRef}
                onWheel={handleWheel}
                onPointerDown={(e) => handlePointerDown(e, 'left')}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`pixelated-canvas h-full w-full ${
                  activeTool === 'eyedropper-bg' && !spacePressed
                    ? 'cursor-crosshair'
                    : 'cursor-grab active:cursor-grabbing'
                }`}
              />
            </div>

            {/* Right Viewport: Pixel Art Preview */}
            <div
              style={{ backgroundColor: canvasBgColor }}
              className="relative flex flex-col overflow-hidden"
            >
              <div className="pointer-events-none absolute top-2.5 left-3 z-10 flex items-center gap-2 rounded bg-sky-950/80 px-2 py-0.5 text-[0.78rem] font-medium text-sky-300 border border-sky-500/30 backdrop-blur-sm">
                <span>Pixel Art</span>
                {processed && (
                  <span className="font-mono text-[0.72rem] text-sky-200/80">
                    {processed.width}×{processed.height} · {processed.durationMs}ms
                  </span>
                )}
                {isProcessing && (
                  <span className="text-[0.72rem] text-amber-300">...</span>
                )}
              </div>
              <canvas
                ref={rightCanvasRef}
                onWheel={handleWheel}
                onPointerDown={(e) => handlePointerDown(e, 'right')}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`pixelated-canvas h-full w-full ${
                  (activeTool === 'pencil' ||
                    activeTool === 'eraser' ||
                    activeTool === 'bucket' ||
                    activeTool === 'wand' ||
                    activeTool === 'select-color' ||
                    activeTool === 'eyedropper-paint') &&
                  !spacePressed
                    ? 'cursor-crosshair'
                    : 'cursor-grab active:cursor-grabbing'
                }`}
              />
            </div>
          </div>
        ) : (
          /* Split-View Curtain Mode */
          <div
            style={{ backgroundColor: canvasBgColor }}
            className="relative flex flex-1 overflow-hidden"
          >
            <div className="pointer-events-none absolute top-2.5 left-3 z-10 rounded bg-black/60 px-2 py-0.5 text-[0.78rem] font-medium text-slate-300 backdrop-blur-sm">
              Original
            </div>
            <div className="pointer-events-none absolute top-2.5 right-3 z-10 rounded bg-sky-950/75 px-2 py-0.5 text-[0.78rem] font-medium text-sky-300 border border-sky-500/30 backdrop-blur-sm">
              Pixel Art (Preview)
            </div>

            <canvas
              ref={splitCanvasRef}
              onWheel={handleWheel}
              onPointerDown={(e) => handlePointerDown(e, 'split')}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="pixelated-canvas h-full w-full cursor-grab active:cursor-grabbing"
            />

            {/* Draggable Split Divider */}
            <div
              style={{ left: `${splitPosition * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (!image) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                dragStateRef.current = {
                  active: true,
                  mode: 'split',
                  lastX: e.clientX,
                  lastY: e.clientY,
                  strokeDeltas: [],
                  visitedInStroke: new Set()
                };
              }}
              onPointerMove={(e) => {
                if (!dragStateRef.current.active || dragStateRef.current.mode !== 'split') return;
                if (!splitCanvasRef.current) return;
                const rect = splitCanvasRef.current.getBoundingClientRect();
                setSplitPosition((e.clientX - rect.left) / rect.width);
              }}
              onPointerUp={(e) => {
                dragStateRef.current.active = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="absolute top-0 bottom-0 z-20 -ml-1.5 w-3 cursor-ew-resize flex items-center justify-center group"
            >
              <div className="h-full w-0.5 bg-sky-400/80 group-hover:bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.6)]" />
              <div className="absolute flex h-7 w-5 items-center justify-center rounded border border-sky-400 bg-[#181c24] text-[0.72rem] text-sky-300 shadow">
                ↔
              </div>
            </div>
          </div>
        )}

        {/* Drag & Drop Overlay */}
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-sky-950/60 backdrop-blur-[2px] border-2 border-dashed border-sky-400 m-2 rounded-lg">
            <div className="rounded-lg bg-[#181c24] px-6 py-4 text-center shadow-xl border border-sky-500/40">
              <Upload className="mx-auto mb-2 h-8 w-8 text-sky-400" />
              <p className="text-sm font-medium text-slate-100">Suelta la imagen para cargarla</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
