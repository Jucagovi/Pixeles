import type { PaletteData, RGB } from './types';

export function rgbToHex(c: RGB): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`.toUpperCase();
}

export function hexToRgb(hex: string): RGB | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16)
    };
  }
  return null;
}

/**
 * Parses a GIMP / Aseprite (.gpl) palette file.
 */
export function parseGplPalette(content: string, fallbackName = 'Custom GPL'): PaletteData {
  const lines = content.split(/\r?\n/);
  let name = fallbackName;
  const colors: RGB[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line === 'GIMP Palette') continue;
    if (line.startsWith('Name:')) {
      name = line.slice(5).trim() || fallbackName;
      continue;
    }
    if (line.startsWith('Columns:')) continue;

    const match = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
    if (match) {
      colors.push({
        r: Math.min(255, Number(match[1])),
        g: Math.min(255, Number(match[2])),
        b: Math.min(255, Number(match[3]))
      });
    }
  }

  return { name, colors };
}

/**
 * Serializes a list of RGB colors into standard GIMP / Aseprite (.gpl) format.
 */
export function serializeGplPalette(name: string, colors: RGB[]): string {
  const lines = [
    'GIMP Palette',
    `Name: ${name || 'Pixeles Palette'}`,
    'Columns: 8',
    '#'
  ];
  for (const c of colors) {
    const r = Math.max(0, Math.min(255, Math.round(c.r))).toString().padStart(3, ' ');
    const g = Math.max(0, Math.min(255, Math.round(c.g))).toString().padStart(3, ' ');
    const b = Math.max(0, Math.min(255, Math.round(c.b))).toString().padStart(3, ' ');
    lines.push(`${r} ${g} ${b}\t${rgbToHex(c)}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Generates a 5-tone shading ramp (2 shadows, base, 2 highlights) with slight hue shifting.
 */
export function generateColorRamp(base: RGB): RGB[] {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return [
    { r: clamp(base.r * 0.45), g: clamp(base.g * 0.42), b: clamp(base.b * 0.52) },
    { r: clamp(base.r * 0.72), g: clamp(base.g * 0.7), b: clamp(base.b * 0.78) },
    { ...base },
    {
      r: clamp(base.r + (255 - base.r) * 0.35),
      g: clamp(base.g + (255 - base.g) * 0.35),
      b: clamp(base.b + (255 - base.b) * 0.25)
    },
    {
      r: clamp(base.r + (255 - base.r) * 0.72),
      g: clamp(base.g + (255 - base.g) * 0.72),
      b: clamp(base.b + (255 - base.b) * 0.55)
    }
  ];
}

/**
 * Parses a text list of HEX colors (comma, space or newline separated).
 */
export function parseHexPalette(text: string): RGB[] {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const colors: RGB[] = [];
  for (const token of tokens) {
    const rgb = hexToRgb(token);
    if (rgb) colors.push(rgb);
  }
  return colors;
}

function fromHexList(name: string, hexes: string[]): PaletteData {
  const colors: RGB[] = [];
  for (const h of hexes) {
    const c = hexToRgb(h);
    if (c) colors.push(c);
  }
  return { name, colors };
}

export const BUILTIN_PALETTES: PaletteData[] = [
  fromHexList('PICO-8 (16)', [
    '#000000', '#1D2B53', '#7E2553', '#008751',
    '#AB5236', '#5F574F', '#C2C3C7', '#FFF1E8',
    '#FF004D', '#FFA300', '#FFEC27', '#00E436',
    '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA'
  ]),
  fromHexList('Endesga 32', [
    '#BE4A2F', '#D77643', '#EAD4AA', '#E4A672', '#B86F50', '#733E39', '#3E2731', '#A22633',
    '#E43B44', '#F77622', '#FEAE34', '#FEE761', '#63C74D', '#3E8948', '#265C42', '#193C3E',
    '#124E89', '#0099DB', '#2CE8F5', '#FFFFFF', '#C0CBDC', '#8B9BB4', '#5A6988', '#3A4466',
    '#262B44', '#181425', '#FF0044', '#68386C', '#B55088', '#F6757A', '#E8B796', '#C28569'
  ]),
  fromHexList('GameBoy DMG (4)', [
    '#0F380F', '#306230', '#8BAC0F', '#9BBC0F'
  ]),
  fromHexList('Resurrect 64 (Top 16)', [
    '#2E222F', '#3E3546', '#625565', '#966C6C',
    '#AB947A', '#694F62', '#7F708A', '#9BABB2',
    '#C7DCD0', '#FFFFFF', '#6E2727', '#B33831',
    '#EA4F36', '#F57D4A', '#AE2334', '#E83B3B'
  ])
];
