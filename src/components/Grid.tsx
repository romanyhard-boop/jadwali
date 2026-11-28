// Virtualised spreadsheet grid. Only the cells inside the viewport (+ overscan) are mounted,
// so 500 rows x 50 columns stay smooth. Geometry comes from `computeLayout` (auto-sized
// columns / rows). Header row and row-number column are frozen with CSS `position: sticky`.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
  type RefObject,
} from 'react';
import { Lock } from 'lucide-react';
import type { SheetTable } from '../domain/types';
import { HEADER_H, ROW_NUM_W, findIndex, type GridLayout } from '../lib/measure';
import { useStore } from '../store';
import { cn } from '../utils/cn';

export interface Range {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}
export type SelMode = 'cell' | 'row' | 'col';

export interface GridProps {
  table: SheetTable;
  layout: GridLayout;
  scrollerRef: RefObject<HTMLDivElement | null>;
  range: Range | null;
  mode: SelMode | null;
  active: { r: number; c: number } | null;
  editing: { r: number; c: number; text: string } | null;
  onEditChange: (text: string) => void;
  onEditKey: (action: 'down' | 'right' | 'left' | 'cancel' | 'blur', r: number, c: number) => void;
  /** Mouse/touch pressed a cell: select it (or extend when `extend`). */
  onCellSelect: (r: number, c: number, extend: boolean) => void;
  /** A press-and-release without movement. */
  onCellTap: (r: number, c: number, shift: boolean) => void;
  onCellMenu: (r: number, c: number, x: number, y: number) => void;
  onHeaderTap: (kind: 'row' | 'col', index: number, shift: boolean) => void;
  onHeaderMenu: (kind: 'row' | 'col', index: number, x: number, y: number) => void;
  onResizing: (r: { colId: string; width: number } | null) => void;
  onResizeEnd: (colId: string, width: number | undefined) => void;
}

const OVERSCAN_PX = 240;

/** Scrolls the grid so that cell (r, c) is fully inside the visible (unfrozen) area. */
export function ensureVisible(el: HTMLDivElement | null, layout: GridLayout, r: number, c: number) {
  if (!el || r < 0 || c < 0 || r >= layout.rowH.length || c >= layout.colW.length) return;
  const left = layout.colX[c];
  const right = layout.colX[c + 1];
  if (left < el.scrollLeft) el.scrollLeft = left;
  else if (right + ROW_NUM_W > el.scrollLeft + el.clientWidth) el.scrollLeft = right + ROW_NUM_W - el.clientWidth;
  const top = layout.rowY[r];
  const bottom = layout.rowY[r + 1];
  if (top < el.scrollTop) el.scrollTop = top;
  else if (bottom + HEADER_H > el.scrollTop + el.clientHeight) el.scrollTop = bottom + HEADER_H - el.clientHeight;
}

/** Long-press (touch) + right-click (mouse) helper. */
function useLongPress() {
  const timer = useRef<number | undefined>(undefined);
  const fired = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const clear = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  return (onLong: (x: number, y: number) => void, onTap: (e: React.MouseEvent) => void) => ({
    onPointerDown: (e: RPointerEvent) => {
      if (e.pointerType === 'mouse') return;
      fired.current = false;
      origin.current = { x: e.clientX, y: e.clientY };
      clear();
      timer.current = window.setTimeout(() => {
        fired.current = true;
        onLong(origin.current.x, origin.current.y);
      }, 450);
    },
    onPointerMove: (e: RPointerEvent) => {
      if (timer.current && Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clear();
      onLong(e.clientX, e.clientY);
    },
    onClick: (e: React.MouseEvent) => {
      if (fired.current) {
        fired.current = false;
        return;
      }
      onTap(e);
    },
  });
}

export function Grid(props: GridProps) {
  const {
    table,
    layout,
    scrollerRef,
    range,
    mode,
    active,
    editing,
    onCellSelect,
    onCellTap,
    onCellMenu,
    onHeaderTap,
    onHeaderMenu,
    onResizing,
    onResizeEnd,
  } = props;
  const { t, fmtNum, fmtDateTime } = useStore();
  const longPress = useLongPress();

  // ── viewport tracking ──
  const [view, setView] = useState({ top: 0, left: 0, w: 800, h: 600 });
  const raf = useRef(0);
  const syncScroll = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = scrollerRef.current;
      if (el) setView((v) => (v.top === el.scrollTop && v.left === el.scrollLeft ? v : { ...v, top: el.scrollTop, left: el.scrollLeft }));
    });
  }, [scrollerRef]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () =>
      setView({ top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, [scrollerRef]);

  // ── visible window ──
  const nR = table.rows.length;
  const nC = table.columns.length;
  const vis = useMemo(() => {
    if (nR === 0 || nC === 0) return { r0: 0, r1: -1, c0: 0, c1: -1 };
    const xMin = Math.max(0, view.left - OVERSCAN_PX);
    const xMax = view.left + view.w - ROW_NUM_W + OVERSCAN_PX;
    const yMin = Math.max(0, view.top - OVERSCAN_PX);
    const yMax = view.top + view.h - HEADER_H + OVERSCAN_PX;
    return {
      c0: findIndex(layout.colX, xMin),
      c1: findIndex(layout.colX, Math.min(xMax, layout.totalW - 1)),
      r0: findIndex(layout.rowY, yMin),
      r1: findIndex(layout.rowY, Math.min(yMax, layout.totalH - 1)),
    };
  }, [view, layout, nR, nC]);

  // ── pointer handling on the cell layer ──
  const press = useRef<{
    x: number;
    y: number;
    r: number;
    c: number;
    type: string;
    moved: boolean;
    long: boolean;
    timer?: number;
    shift: boolean;
  } | null>(null);

  const hit = (e: RPointerEvent<HTMLDivElement>, clampInside: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    if (!clampInside && (x < 0 || y < 0 || x >= layout.totalW || y >= layout.totalH)) return null;
    x = Math.min(Math.max(x, 0), layout.totalW - 1);
    y = Math.min(Math.max(y, 0), layout.totalH - 1);
    return { r: findIndex(layout.rowY, y), c: findIndex(layout.colX, x) };
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const h = hit(e, false);
    if (!h) return;
    const st = {
      x: e.clientX,
      y: e.clientY,
      r: h.r,
      c: h.c,
      type: e.pointerType,
      moved: false,
      long: false,
      shift: e.shiftKey,
      timer: undefined as number | undefined,
    };
    press.current = st;
    if (e.pointerType === 'mouse') {
      e.currentTarget.setPointerCapture(e.pointerId);
      onCellSelect(h.r, h.c, e.shiftKey);
    } else {
      st.timer = window.setTimeout(() => {
        st.long = true;
        onCellMenu(st.r, st.c, st.x, st.y);
      }, 450);
    }
  };

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const st = press.current;
    if (!st) return;
    if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) {
      st.moved = true;
      window.clearTimeout(st.timer);
    }
    if (st.type === 'mouse' && st.moved) {
      const h = hit(e, true);
      if (h) onCellSelect(h.r, h.c, true);
    }
  };

  const onUp = () => {
    const st = press.current;
    press.current = null;
    if (!st) return;
    window.clearTimeout(st.timer);
    if (st.moved || st.long) return;
    onCellTap(st.r, st.c, st.shift);
  };

  const onCancel = () => {
    window.clearTimeout(press.current?.timer);
    press.current = null;
  };

  // ── column resize ──
  const resizeStart = useRef<{ x: number; w: number; colId: string } | null>(null);
  const clampW = (w: number) => Math.min(600, Math.max(48, Math.round(w)));

  // ── render ──
  const headerCells = [];
  for (let c = vis.c0; c <= vis.c1; c++) {
    const col = table.columns[c];
    const selected = !!range && c >= range.c1 && c <= range.c2 && mode !== 'row';
    headerCells.push(
      <div
        key={col.id}
        role="columnheader"
        {...longPress(
          (x, y) => onHeaderMenu('col', c, x, y),
          (e) => onHeaderTap('col', c, e.shiftKey),
        )}
        className={cn(
          'absolute top-0 flex items-center gap-1 overflow-hidden border-b border-r border-grid px-[10px] text-sm font-semibold',
          selected ? 'bg-pc text-on-pc' : col.isDate ? 'bg-sysbg text-muted' : 'bg-head text-ink',
        )}
        style={{ left: ROW_NUM_W + layout.colX[c], width: layout.colW[c], height: HEADER_H }}
      >
        {col.isDate && <Lock size={12} className="shrink-0 opacity-70" />}
        <span dir="auto" className="min-w-0 flex-1 truncate text-start">
          {col.isDate ? t('dateTime') : col.title}
        </span>
        {!col.isDate && (
          <div
            role="separator"
            aria-label={t('resetWidth')}
            title={t('resetWidth')}
            className="absolute -right-2.5 top-0 z-10 flex h-full w-5 cursor-col-resize touch-none justify-center"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onResizeEnd(col.id, undefined);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              resizeStart.current = { x: e.clientX, w: layout.colW[c], colId: col.id };
            }}
            onPointerMove={(e) => {
              const s = resizeStart.current;
              if (s) onResizing({ colId: s.colId, width: clampW(s.w + e.clientX - s.x) });
            }}
            onPointerUp={(e) => {
              const s = resizeStart.current;
              resizeStart.current = null;
              if (s) {
                onResizeEnd(s.colId, clampW(s.w + e.clientX - s.x));
                onResizing(null);
              }
            }}
            onPointerCancel={() => {
              resizeStart.current = null;
              onResizing(null);
            }}
          >
            <div className="h-full w-[3px] rounded bg-transparent transition-colors hover:bg-primary" />
          </div>
        )}
      </div>,
    );
  }

  const rowNumbers = [];
  const cells = [];
  for (let r = vis.r0; r <= vis.r1; r++) {
    const row = table.rows[r];
    const selected = !!range && r >= range.r1 && r <= range.r2 && mode !== 'col';
    rowNumbers.push(
      <div
        key={row.id}
        role="rowheader"
        {...longPress(
          (x, y) => onHeaderMenu('row', r, x, y),
          (e) => onHeaderTap('row', r, e.shiftKey),
        )}
        className={cn(
          'absolute left-0 flex items-center justify-center border-b border-r border-grid text-xs font-medium',
          selected ? 'bg-pc text-on-pc' : 'bg-head text-muted',
        )}
        style={{ top: layout.rowY[r], width: ROW_NUM_W, height: layout.rowH[r] }}
      >
        {fmtNum(r + 1)}
      </div>,
    );

    for (let c = vis.c0; c <= vis.c1; c++) {
      const col = table.columns[c];
      const isEditing = !!editing && editing.r === r && editing.c === c;
      cells.push(
        <div
          key={`${row.id}:${col.id}`}
          role="gridcell"
          className={cn(
            'absolute overflow-hidden border-b border-r border-grid text-sm leading-5',
            col.isDate ? 'bg-sysbg text-muted' : 'bg-surface',
            isEditing && 'z-10',
          )}
          style={{ left: layout.colX[c], top: layout.rowY[r], width: layout.colW[c], height: layout.rowH[r] }}
        >
          {isEditing ? (
            <CellEditor text={editing.text} onChange={props.onEditChange} onKey={(a) => props.onEditKey(a, r, c)} />
          ) : col.isDate ? (
            <div dir="ltr" className="whitespace-nowrap px-[10px] py-[12px] text-start tabular-nums">
              {fmtDateTime(row.updatedAt)}
            </div>
          ) : (
            <div dir="auto" className="whitespace-pre-wrap px-[10px] py-[10px] text-start [overflow-wrap:anywhere]">
              {row.cells[col.id]}
            </div>
          )}
        </div>,
      );
    }
  }

  const showRange = range && !(editing && mode === 'cell' && range.r1 === range.r2 && range.c1 === range.c2);
  const multi = !!range && (range.r1 !== range.r2 || range.c1 !== range.c2);

  return (
    <div
      ref={scrollerRef}
      dir="ltr"
      onScroll={syncScroll}
      className="grid-surface thin-scroll relative h-full w-full overflow-auto bg-surface"
      role="grid"
      aria-rowcount={nR}
      aria-colcount={nC}
    >
      <div style={{ width: ROW_NUM_W + layout.totalW, height: HEADER_H + layout.totalH, position: 'relative' }}>
        {/* frozen header row */}
        <div
          className="bg-head"
          style={{ position: 'sticky', top: 0, zIndex: 30, height: HEADER_H, width: ROW_NUM_W + layout.totalW }}
        >
          <div
            className="border-b border-r border-grid bg-head"
            style={{ position: 'sticky', left: 0, zIndex: 3, width: ROW_NUM_W, height: HEADER_H }}
          />
          {headerCells}
        </div>

        <div style={{ position: 'relative', height: layout.totalH }}>
          {/* frozen row-number column */}
          <div style={{ position: 'sticky', left: 0, zIndex: 20, width: ROW_NUM_W, height: layout.totalH }}>
            {rowNumbers}
          </div>
          {/* cells */}
          <div
            style={{ position: 'absolute', left: ROW_NUM_W, top: 0, width: layout.totalW, height: layout.totalH }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onCancel}
            onContextMenu={(e) => {
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const y = e.clientY - rect.top;
              if (x < 0 || y < 0 || x >= layout.totalW || y >= layout.totalH) return;
              onCellMenu(findIndex(layout.rowY, y), findIndex(layout.colX, x), e.clientX, e.clientY);
            }}
          >
            {cells}
            {showRange && (
              <div
                className="pointer-events-none absolute z-[5] rounded-[2px] border-2 border-primary bg-primary/10"
                style={{
                  left: layout.colX[range.c1] - 1,
                  top: layout.rowY[range.r1] - 1,
                  width: layout.colX[range.c2 + 1] - layout.colX[range.c1] + 1,
                  height: layout.rowY[range.r2 + 1] - layout.rowY[range.r1] + 1,
                }}
              />
            )}
            {showRange && multi && active && (
              <div
                className="pointer-events-none absolute z-[6] border-2 border-primary bg-surface/40"
                style={{
                  left: layout.colX[active.c] - 1,
                  top: layout.rowY[active.r] - 1,
                  width: layout.colW[active.c] + 1,
                  height: layout.rowH[active.r] + 1,
                }}
              />
            )}
            {editing && (
              <div
                className="pointer-events-none absolute z-[11] border-2 border-primary"
                style={{
                  left: layout.colX[editing.c] - 1,
                  top: layout.rowY[editing.r] - 1,
                  width: layout.colW[editing.c] + 1,
                  height: layout.rowH[editing.r] + 1,
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** In-place multiline editor. Enter = commit & move down, Shift+Enter = newline. */
function CellEditor({
  text,
  onChange,
  onKey,
}: {
  text: string;
  onChange: (t: string) => void;
  onKey: (action: 'down' | 'right' | 'left' | 'cancel' | 'blur') => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      dir="auto"
      value={text}
      rows={1}
      spellCheck={false}
      aria-label="cell"
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => onKey('blur')}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onKey('down');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onKey('cancel');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          onKey(e.shiftKey ? 'left' : 'right');
        }
      }}
      className="absolute inset-0 block h-full w-full resize-none overflow-hidden bg-surface px-[10px] py-[10px] text-start text-sm leading-5 text-ink outline-none [overflow-wrap:anywhere]"
    />
  );
}
