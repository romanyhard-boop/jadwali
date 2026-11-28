// Text measurement + grid layout. All text measurement goes through a canvas context with
// aggressive caching, so auto-sizing 500 x 50 cells stays cheap. Works for Arabic, Latin and
// mixed text because the browser's shaping engine does the measuring.

import type { SheetTable } from '../domain/types';

export const FONT_SIZE = 14;
export const LINE_HEIGHT = 20;
export const PAD_X = 10;
export const PAD_Y = 10;
export const MIN_COL_W = 80;
export const MAX_COL_W = 320;
export const MIN_ROW_H = 44;
export const HEADER_H = 48;
export const ROW_NUM_W = 52;

const FONT_FAMILY = `Inter, Cairo, ui-sans-serif, system-ui, sans-serif`;
const CELL_FONT = `400 ${FONT_SIZE}px ${FONT_FAMILY}`;
const HEADER_FONT = `600 ${FONT_SIZE}px ${FONT_FAMILY}`;

let ctx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();
const linesCache = new Map<string, number>();

function getCtx(): CanvasRenderingContext2D | null {
  if (!ctx && typeof document !== 'undefined') {
    ctx = document.createElement('canvas').getContext('2d');
  }
  return ctx;
}

/** Drop caches (call after web fonts finish loading – glyph widths change). */
export function resetMeasureCache() {
  widthCache.clear();
  linesCache.clear();
}

function textWidth(s: string, font: string): number {
  const key = font === HEADER_FONT ? `h|${s}` : `c|${s}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  const c = getCtx();
  let w: number;
  if (c) {
    c.font = font;
    w = c.measureText(s).width;
  } else {
    w = s.length * FONT_SIZE * 0.6; // test / SSR fallback
  }
  if (widthCache.size > 60000) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

/** Width of the longest explicit line (no wrapping). */
function naturalWidth(text: string, font: string): number {
  let max = 0;
  for (const line of text.split('\n')) max = Math.max(max, textWidth(line, font));
  return max;
}

/** Number of visual lines after word-wrapping to `maxWidth` px. */
export function countLines(text: string, maxWidth: number): number {
  if (!text) return 1;
  const key = `${Math.round(maxWidth)}|${text}`;
  const hit = linesCache.get(key);
  if (hit !== undefined) return hit;
  let total = 0;
  for (const para of text.split('\n')) {
    if (para === '' || textWidth(para, CELL_FONT) <= maxWidth) {
      total += 1;
      continue;
    }
    let lines = 1;
    let cur = 0;
    const space = textWidth(' ', CELL_FONT);
    for (const word of para.split(' ')) {
      const w = textWidth(word, CELL_FONT);
      if (w > maxWidth) {
        // very long word: break by characters
        if (cur > 0) lines++;
        cur = 0;
        for (const ch of Array.from(word)) {
          const cw = textWidth(ch, CELL_FONT);
          if (cur + cw > maxWidth && cur > 0) {
            lines++;
            cur = 0;
          }
          cur += cw;
        }
        cur += space;
        continue;
      }
      if (cur === 0) cur = w + space;
      else if (cur + w > maxWidth) {
        lines++;
        cur = w + space;
      } else cur += w + space;
    }
    total += lines;
  }
  if (linesCache.size > 60000) linesCache.clear();
  linesCache.set(key, total);
  return total;
}

export interface Draft {
  rowId: string;
  colId: string;
  text: string;
}

export interface GridLayout {
  /** Cumulative x offsets, length cols+1 (without the row-number gutter). */
  colX: number[];
  /** Cumulative y offsets, length rows+1 (without the header). */
  rowY: number[];
  colW: number[];
  rowH: number[];
  totalW: number;
  totalH: number;
}

export interface LayoutOptions {
  /** Pixel width of the formatted date for the system column. */
  dateWidth: number;
  /** Live column resize in progress. */
  resizing?: { colId: string; width: number } | null;
  /** Text currently being typed – layout grows as the user types. */
  draft?: Draft | null;
}

/** Computes auto-sized column widths and row heights for a table. */
export function computeLayout(table: SheetTable, opts: LayoutOptions): GridLayout {
  const { columns, rows } = table;
  const nC = columns.length;
  const nR = rows.length;
  const colW: number[] = new Array(nC);
  const innerPad = PAD_X * 2 + 2;

  for (let c = 0; c < nC; c++) {
    const col = columns[c];
    if (opts.resizing && opts.resizing.colId === col.id) {
      colW[c] = opts.resizing.width;
      continue;
    }
    if (col.isDate) {
      colW[c] = Math.ceil(opts.dateWidth + innerPad);
      continue;
    }
    if (col.width) {
      colW[c] = col.width;
      continue;
    }
    // header: icon-free, so title + padding (+ resize handle room)
    let w = naturalWidth(col.title, HEADER_FONT) + innerPad + 8;
    for (let r = 0; r < nR; r++) {
      const row = rows[r];
      const text = opts.draft && opts.draft.rowId === row.id && opts.draft.colId === col.id
        ? opts.draft.text
        : row.cells[col.id];
      if (text) w = Math.max(w, naturalWidth(text, CELL_FONT) + innerPad);
    }
    colW[c] = Math.min(MAX_COL_W, Math.max(MIN_COL_W, Math.ceil(w)));
  }

  const rowH: number[] = new Array(nR);
  for (let r = 0; r < nR; r++) {
    const row = rows[r];
    let lines = 1;
    for (let c = 0; c < nC; c++) {
      if (columns[c].isDate) continue;
      const text = opts.draft && opts.draft.rowId === row.id && opts.draft.colId === columns[c].id
        ? opts.draft.text
        : row.cells[columns[c].id];
      if (text) lines = Math.max(lines, countLines(text, colW[c] - innerPad));
    }
    rowH[r] = Math.max(MIN_ROW_H, lines * LINE_HEIGHT + PAD_Y * 2);
  }

  const colX: number[] = new Array(nC + 1);
  colX[0] = 0;
  for (let c = 0; c < nC; c++) colX[c + 1] = colX[c] + colW[c];
  const rowY: number[] = new Array(nR + 1);
  rowY[0] = 0;
  for (let r = 0; r < nR; r++) rowY[r + 1] = rowY[r] + rowH[r];

  return { colX, rowY, colW, rowH, totalW: colX[nC], totalH: rowY[nR] };
}

/** Measures a plain string with the cell font (used for the date column's width). */
export const measureCellText = (s: string) => naturalWidth(s, CELL_FONT);

/** Binary search: largest i such that offsets[i] <= pos (clamped to [0, len-2]). */
export function findIndex(offsets: number[], pos: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
