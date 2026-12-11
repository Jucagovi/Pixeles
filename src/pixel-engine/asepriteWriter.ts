import { deflate } from 'pako';
import type { AnimationTag } from './animationSlicer';
import type { PixelBuffer, RGB } from './types';

export interface AsepriteLayerInput {
  name: string;
  frames: PixelBuffer[]; // Must have length === frameCount
}

export interface AsepriteExportOptions {
  width: number;
  height: number;
  frameDurationMs?: number;
  gridWidth?: number;
  gridHeight?: number;
  palette?: RGB[];
  tags?: AnimationTag[];
  layers: AsepriteLayerInput[];
}

class BinaryWriter {
  private chunks: Uint8Array[] = [];
  private length = 0;

  writeByte(v: number): void {
    const buf = new Uint8Array(1);
    buf[0] = v & 0xff;
    this.push(buf);
  }

  writeWord(v: number): void {
    const buf = new Uint8Array(2);
    new DataView(buf.buffer).setUint16(0, v & 0xffff, true);
    this.push(buf);
  }

  writeShort(v: number): void {
    const buf = new Uint8Array(2);
    new DataView(buf.buffer).setInt16(0, v, true);
    this.push(buf);
  }

  writeDword(v: number): void {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, v >>> 0, true);
    this.push(buf);
  }

  writeZeroes(count: number): void {
    if (count <= 0) return;
    this.push(new Uint8Array(count));
  }

  writeBytes(bytes: Uint8Array): void {
    this.push(bytes);
  }

  writeString(text: string): void {
    const encoded = new TextEncoder().encode(text);
    this.writeWord(encoded.length);
    this.push(encoded);
  }

  private push(arr: Uint8Array): void {
    this.chunks.push(arr);
    this.length += arr.length;
  }

  toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const c of this.chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
}

function buildChunk(type: number, payload: Uint8Array): Uint8Array {
  const chunkSize = 6 + payload.length;
  const w = new BinaryWriter();
  w.writeDword(chunkSize);
  w.writeWord(type);
  w.writeBytes(payload);
  return w.toUint8Array();
}

function buildPaletteChunk(palette: RGB[]): Uint8Array {
  const colors = palette.slice(0, 256);
  const w = new BinaryWriter();
  w.writeDword(colors.length); // New palette size
  w.writeDword(0); // First color index
  w.writeDword(Math.max(0, colors.length - 1)); // Last color index
  w.writeZeroes(8); // Reserved

  for (const c of colors) {
    w.writeWord(0); // Flags (0 = no name)
    w.writeByte(c.r);
    w.writeByte(c.g);
    w.writeByte(c.b);
    w.writeByte(255);
  }

  return buildChunk(0x2019, w.toUint8Array());
}

function buildLayerChunk(name: string): Uint8Array {
  const w = new BinaryWriter();
  w.writeWord(1); // Flags: 1 = Visible
  w.writeWord(0); // Layer type: 0 = Normal (image)
  w.writeWord(0); // Child level
  w.writeWord(0); // Default width (ignored)
  w.writeWord(0); // Default height (ignored)
  w.writeWord(0); // Blend mode: 0 = Normal
  w.writeByte(255); // Opacity
  w.writeZeroes(3); // Reserved
  w.writeString(name);
  return buildChunk(0x2004, w.toUint8Array());
}

function buildTagsChunk(tags: AnimationTag[], frameCount: number): Uint8Array {
  const w = new BinaryWriter();
  w.writeWord(tags.length);
  w.writeZeroes(8); // Reserved

  for (const tag of tags) {
    const from = Math.max(0, Math.min(frameCount - 1, tag.from));
    const to = Math.max(from, Math.min(frameCount - 1, tag.to));
    const dir = tag.direction === 'reverse' ? 1 : tag.direction === 'pingpong' ? 2 : 0;

    w.writeWord(from);
    w.writeWord(to);
    w.writeByte(dir);
    w.writeWord(0); // Repeat (0 = infinite)
    w.writeZeroes(6); // Reserved
    w.writeByte(56); // Tag RGB (sky blue)
    w.writeByte(189);
    w.writeByte(248);
    w.writeByte(0); // Extra zero
    w.writeString(tag.name || 'Anim');
  }

  return buildChunk(0x2018, w.toUint8Array());
}

function buildCompressedCelChunk(layerIndex: number, buffer: PixelBuffer): Uint8Array {
  const w = new BinaryWriter();
  w.writeWord(layerIndex);
  w.writeShort(0); // X position
  w.writeShort(0); // Y position
  w.writeByte(255); // Opacity
  w.writeWord(2); // Cel type: 2 = Compressed Image
  w.writeShort(0); // Z-index
  w.writeZeroes(5); // Reserved

  w.writeWord(buffer.width);
  w.writeWord(buffer.height);

  // Aseprite expects standard zlib DEFLATE stream
  const compressed = deflate(new Uint8Array(buffer.data.buffer, buffer.data.byteOffset, buffer.data.byteLength));
  w.writeBytes(compressed);

  return buildChunk(0x2005, w.toUint8Array());
}

function buildFrameBytes(durationMs: number, chunks: Uint8Array[]): Uint8Array {
  let chunksTotalLen = 0;
  for (const c of chunks) chunksTotalLen += c.length;

  const frameTotalBytes = 16 + chunksTotalLen;
  const w = new BinaryWriter();
  w.writeDword(frameTotalBytes);
  w.writeWord(0xf1fa); // Frame magic number
  w.writeWord(chunks.length < 0xffff ? chunks.length : 0xffff);
  w.writeWord(durationMs);
  w.writeZeroes(2);
  w.writeDword(chunks.length);
  for (const c of chunks) {
    w.writeBytes(c);
  }
  return w.toUint8Array();
}

/**
 * Serializes frames, layers, palette, tags and 64x64 grid metadata into a
 * valid binary `.aseprite` file following the official Aseprite specification.
 */
export function buildAsepriteBinary(options: AsepriteExportOptions): Uint8Array {
  const frameCount = Math.max(1, options.layers[0]?.frames.length ?? 1);
  const frameDurationMs = Math.max(10, Math.round(options.frameDurationMs ?? 100));
  const gridW = Math.max(1, Math.round(options.gridWidth ?? 64));
  const gridH = Math.max(1, Math.round(options.gridHeight ?? 64));
  const palette = options.palette && options.palette.length > 0
    ? options.palette.slice(0, 256)
    : [{ r: 0, g: 0, b: 0 }];

  const framePayloads: Uint8Array[] = [];

  for (let f = 0; f < frameCount; f++) {
    const chunks: Uint8Array[] = [];

    if (f === 0) {
      chunks.push(buildPaletteChunk(palette));
      for (const layer of options.layers) {
        chunks.push(buildLayerChunk(layer.name));
      }
      if (options.tags && options.tags.length > 0) {
        chunks.push(buildTagsChunk(options.tags, frameCount));
      }
    }

    for (let l = 0; l < options.layers.length; l++) {
      const celBuffer = options.layers[l].frames[f];
      if (celBuffer) {
        chunks.push(buildCompressedCelChunk(l, celBuffer));
      }
    }

    framePayloads.push(buildFrameBytes(frameDurationMs, chunks));
  }

  let allFramesLen = 0;
  for (const fp of framePayloads) allFramesLen += fp.length;
  const totalFileSize = 128 + allFramesLen;

  // 128-byte Aseprite Header
  const header = new BinaryWriter();
  header.writeDword(totalFileSize); // File size
  header.writeWord(0xa5e0); // Magic number
  header.writeWord(frameCount); // Frames
  header.writeWord(options.width); // Width
  header.writeWord(options.height); // Height
  header.writeWord(32); // Color depth: 32 bpp RGBA
  header.writeDword(1); // Flags: 1 = Layer opacity has valid value
  header.writeWord(frameDurationMs); // Speed (deprecated, still written)
  header.writeDword(0);
  header.writeDword(0);
  header.writeByte(0); // Transparent color index
  header.writeZeroes(3);
  header.writeWord(palette.length); // Number of colors
  header.writeByte(1); // Pixel width
  header.writeByte(1); // Pixel height
  header.writeShort(0); // Grid X
  header.writeShort(0); // Grid Y
  header.writeWord(gridW); // Grid width (64)
  header.writeWord(gridH); // Grid height (64)
  header.writeZeroes(84); // Reserved zeroes to complete 128 bytes

  const finalWriter = new BinaryWriter();
  finalWriter.writeBytes(header.toUint8Array());
  for (const fp of framePayloads) {
    finalWriter.writeBytes(fp);
  }
  return finalWriter.toUint8Array();
}
