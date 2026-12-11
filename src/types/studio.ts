export interface LoadedImage {
  fileName: string;
  filePath?: string;
  mimeType: string;
  width: number;
  height: number;
  objectUrl: string;
}

export type ViewMode = 'side-by-side' | 'split';

export type GridSize = 16 | 32 | 64;

export type GridUnit = 'logical' | 'source';

export interface GridConfig {
  enabled: boolean;
  size: GridSize;
  unit: GridUnit;
  offsetX: number;
  offsetY: number;
  color: string;
  opacity: number;
}
