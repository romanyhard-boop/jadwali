import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Columns3,
  Copy,
  Eraser,
  Loader2,
  MoreVertical,
  MousePointerSquareDashed,
  Pencil,
  Plus,
  Redo2,
  Rows3,
  Trash2,
  Undo2,
  X,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
} from 'lucide-react';
import { useStore } from '../store';
import { Grid, ensureVisible, type Range, type SelMode } from '../components/Grid';
import { ContextMenu, type MenuItem } from '../components/Menu';
import { IconButton, PromptDialog, Snackbar } from '../components/ui';
import {
  LIMITS,
  clearCells,
  deleteColumns,
  deleteRows,
  insertColumn,
  insertRow,
  renameColumn,
  renameTable,
  resizeColumn,
  setCell,
  setCells,
} from '../domain/ops';
import type { SheetTable } from '../domain/types';
import { parseTsv, toTsv } from '../domain/tsv';
import { computeLayout, measureCellText, resetMeasureCache } from '../lib/measure';
import { cn } from '../utils/cn';

interface Sel {
  mode: SelMode;
  ar: number;
  ac: number;
  fr: number;
  fc: number;
}

function toRange(sel: Sel, nR: number, nC: number): Range {
  const cl = (v: number, max: number) => Math.min(Math.max(v, 0), max);
  const ar = cl(sel.ar, nR - 1);
  const fr = cl(sel.fr, nR - 1);
  const ac = cl(sel.ac, nC - 1);
  const fc = cl(sel.fc, nC - 1);
  if (sel.mode === 'row') return { r1: Math.min(ar, fr), r2: Math.max(ar, fr), c1: 0, c2: nC - 1 };
  if (sel.mode === 'col') return { r1: 0, r2: nR - 1, c1: Math.min(ac, fc), c2: Math.max(ac, fc) };
  return { r1: Math.min(ar, fr), r2: Math.max(ar, fr), c1: Math.min(ac, fc), c2: Math.max(ac, fc) };
}

/** Finds the table and renders the editor (or a friendly "not found" state). */
export function TableScreen({ id, back }: { id: string; back: () => void }) {
  const { data, t } = useStore();
  const table = data.tables.find((x) => x.id === id && x.deletedAt === null);
  if (!table) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-muted">{t('tableNotFound')}</p>
        <button onClick={back} className="h-12 rounded-full bg-primary px-6 font-semibold text-on-primary">
          {t('back')}
        </button>
      </div>
    );
  }
  return <TableEditor table={table} back={back} />;
}

function TableEditor({ table, back }: { table: SheetTable; back: () => void }) {
  const { t, commit, undo, redo, canUndo, canRedo, showToast, resetHistory, fmtNum, fmtDateTime, settings, saveState } =
    useStore();
  const id = table.id;
  const nR = table.rows.length;
  const nC = table.columns.length;
  const dateIdx = nC - 1; // the system date column is always last

  const [sel, setSel] = useState<Sel | null>(null);
  const [editing, setEditing] = useState<{ r: number; c: number; text: string; orig: string } | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [renamingCol, setRenamingCol] = useState<string | null>(null);
  const [renamingTable, setRenamingTable] = useState(false);
  const [resizing, setResizing] = useState<{ colId: string; width: number } | null>(null);
  const [fontsVersion, setFontsVersion] = useState(0);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const clipboard = useRef<string[][] | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const tableRef = useRef(table);
  tableRef.current = table;
  const selRef = useRef(sel);
  selRef.current = sel;
  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;

  // History is scoped to the open table session.
  useEffect(() => {
    resetHistory();
    return () => resetHistory();
  }, [resetHistory]);

  // Re-measure once web fonts (Cairo / Inter) finish loading so auto-size is exact.
  useEffect(() => {
    const bump = () => {
      resetMeasureCache();
      setFontsVersion((v) => v + 1);
    };
    document.fonts?.ready.then(bump);
    document.fonts?.addEventListener?.('loadingdone', bump);
    return () => document.fonts?.removeEventListener?.('loadingdone', bump);
  }, []);

  // Drop selection if the table shrank underneath it (undo, delete…).
  useEffect(() => {
    if (!sel) return;
    if (sel.ar >= nR || sel.fr >= nR || sel.ac >= nC || sel.fc >= nC) setSel(null);
    if (editingRef.current && (editingRef.current.r >= nR || editingRef.current.c >= nC)) setEditing(null);
  }, [sel, nR, nC]);

  // ── layout (auto-size) ──
  const dateWidth = useMemo(
    () => measureCellText(fmtDateTime(new Date(2000, 10, 28, 20, 38).getTime())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.hour12, settings.arabicDigits, settings.lang, fontsVersion],
  );
  const draftRow = editing ? table.rows[editing.r] : undefined;
  const draftCol = editing ? table.columns[editing.c] : undefined;
  const draftText = editing?.text;
  const layout = useMemo(
    () =>
      computeLayout(table, {
        dateWidth,
        resizing,
        draft:
          draftRow && draftCol && !draftCol.isDate && draftText !== undefined
            ? { rowId: draftRow.id, colId: draftCol.id, text: draftText }
            : null,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, dateWidth, resizing, draftRow?.id, draftCol?.id, draftText, fontsVersion],
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const range = sel ? toRange(sel, nR, nC) : null;
  const active = sel ? { r: Math.min(sel.ar, nR - 1), c: Math.min(sel.ac, nC - 1) } : null;

  // keep the active cell on screen (keyboard moves, inserted rows/columns…)
  useEffect(() => {
    if (active) ensureVisible(scrollerRef.current, layoutRef.current, active.r, active.c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.r, active?.c]);

  // ── editing ──
  const startEdit = useCallback((r: number, c: number) => {
    const tb = tableRef.current;
    const col = tb.columns[c];
    const row = tb.rows[r];
    if (!col || !row) return;
    setSel({ mode: 'cell', ar: r, ac: c, fr: r, fc: c });
    if (col.isDate) {
      showToast(t('dateColumnReadOnly'));
      return;
    }
    const text = row.cells[col.id] ?? '';
    setEditing({ r, c, text, orig: text });
  }, [showToast, t]);

  /** Commits (or discards) the in-place editor. */
  const finishEdit = useCallback(
    (action: 'none' | 'down' | 'right' | 'left' | 'cancel') => {
      const ed = editingRef.current;
      if (!ed) return;
      editingRef.current = null;
      setEditing(null);
      const tb = tableRef.current;
      const row = tb.rows[ed.r];
      const col = tb.columns[ed.c];
      if (action !== 'cancel' && row && col) {
        const text = ed.text.replace(/\s+$/, '');
        if (text !== ed.orig) commit((d) => setCell(d, tb.id, row.id, col.id, text, Date.now()));
      }
      if (action === 'down' && ed.r + 1 < tb.rows.length) startEdit(ed.r + 1, ed.c);
      else if (action === 'right' && ed.c + 1 < tb.columns.length - 1) startEdit(ed.r, ed.c + 1);
      else if (action === 'left' && ed.c > 0) startEdit(ed.r, ed.c - 1);
    },
    [commit, startEdit],
  );

  // ── selection ──
  const selectCell = (r: number, c: number, extend: boolean) => {
    finishEdit('none');
    const cur = selRef.current;
    const ext = extend || (selectModeRef.current && cur !== null);
    if (ext && cur && cur.mode === 'cell') setSel({ ...cur, fr: r, fc: c });
    else setSel({ mode: 'cell', ar: r, ac: c, fr: r, fc: c });
  };

  const tapCell = (r: number, c: number, shift: boolean) => {
    if (shift) return;
    if (selectModeRef.current) {
      const cur = selRef.current;
      if (!cur || cur.mode !== 'cell') setSel({ mode: 'cell', ar: r, ac: c, fr: r, fc: c });
      else setSel({ ...cur, fr: r, fc: c });
      return;
    }
    finishEdit('none');
    startEdit(r, c);
  };

  const tapHeader = (kind: 'row' | 'col', index: number, shift: boolean) => {
    finishEdit('none');
    const cur = selRef.current;
    const extend = (shift || selectModeRef.current) && cur && cur.mode === kind;
    if (kind === 'row') {
      setSel(extend && cur ? { ...cur, fr: index } : { mode: 'row', ar: index, ac: 0, fr: index, fc: nC - 1 });
    } else {
      setSel(extend && cur ? { ...cur, fc: index } : { mode: 'col', ar: 0, ac: index, fr: nR - 1, fc: index });
    }
  };

  /** Selects the pressed target (if outside the current selection) and opens the menu. */
  const openCellMenu = (r: number, c: number, x: number, y: number) => {
    finishEdit('none');
    const cur = selRef.current;
    const inside = cur && cur.mode === 'cell' && (() => {
      const rg = toRange(cur, nR, nC);
      return r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2;
    })();
    if (!inside) setSel({ mode: 'cell', ar: r, ac: c, fr: r, fc: c });
    setMenu({ x, y });
  };

  const openHeaderMenu = (kind: 'row' | 'col', index: number, x: number, y: number) => {
    finishEdit('none');
    const cur = selRef.current;
    const inside =
      cur &&
      cur.mode === kind &&
      (() => {
        const rg = toRange(cur, nR, nC);
        return kind === 'row' ? index >= rg.r1 && index <= rg.r2 : index >= rg.c1 && index <= rg.c2;
      })();
    if (!inside) tapHeader(kind, index, false);
    setMenu({ x, y });
  };

  // ── actions on the current selection ──
  const cellRefsInRange = (rg: Range) => {
    const out: { rowId: string; colId: string }[] = [];
    for (let r = rg.r1; r <= rg.r2; r++)
      for (let c = rg.c1; c <= rg.c2; c++) out.push({ rowId: table.rows[r].id, colId: table.columns[c].id });
    return out;
  };

  const doCopy = () => {
    if (!range) return;
    const matrix: string[][] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const line: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) {
        const col = table.columns[c];
        line.push(col.isDate ? fmtDateTime(table.rows[r].updatedAt) : (table.rows[r].cells[col.id] ?? ''));
      }
      matrix.push(line);
    }
    clipboard.current = matrix;
    navigator.clipboard?.writeText(toTsv(matrix)).catch(() => undefined);
    showToast(t('copied'));
  };

  const applyPaste = (matrix: string[][]) => {
    if (!range || matrix.length === 0) {
      showToast(t('nothingToPaste'));
      return;
    }
    const writes: { rowId: string; colId: string; text: string }[] = [];
    const single = matrix.length === 1 && matrix[0].length === 1;
    const rEnd = single ? range.r2 : Math.min(nR - 1, range.r1 + matrix.length - 1);
    const cEnd = single ? range.c2 : Math.min(dateIdx - 1, range.c1 + matrix[0].length - 1);
    for (let r = range.r1; r <= rEnd; r++) {
      for (let c = range.c1; c <= cEnd; c++) {
        if (table.columns[c].isDate) continue;
        const text = single ? matrix[0][0] : (matrix[r - range.r1]?.[c - range.c1] ?? '');
        writes.push({ rowId: table.rows[r].id, colId: table.columns[c].id, text });
      }
    }
    commit((d) => setCells(d, id, writes, Date.now()));
  };

  const doPaste = async () => {
    let matrix: string[][] | null = null;
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) matrix = parseTsv(txt);
    } catch {
      /* permission denied – fall back to the in-app clipboard */
    }
    applyPaste(matrix ?? clipboard.current ?? []);
  };

  const doClear = () => {
    if (!range) return;
    const refs = cellRefsInRange(range);
    const n = refs.filter((r) => {
      const row = table.rows.find((x) => x.id === r.rowId);
      const col = table.columns.find((x) => x.id === r.colId);
      return !!row && !!col && !col.isDate && !!row.cells[r.colId];
    }).length;
    if (n === 0) return;
    commit((d) => clearCells(d, id, refs, Date.now()));
    showToast(t('cellsCleared', { n: fmtNum(n) }), { label: t('undo'), run: undo });
  };

  const doDeleteRows = () => {
    if (!range) return;
    const ids = table.rows.slice(range.r1, range.r2 + 1).map((r) => r.id);
    commit((d) => deleteRows(d, id, ids, Date.now()));
    setSel(null);
    showToast(t('rowsDeleted', { n: fmtNum(ids.length) }), { label: t('undo'), run: undo });
  };

  const doDeleteCols = () => {
    if (!range) return;
    const ids = table.columns.slice(range.c1, range.c2 + 1).filter((c) => !c.isDate).map((c) => c.id);
    if (ids.length === 0) {
      showToast(t('dateColumnProtected'));
      return;
    }
    commit((d) => deleteColumns(d, id, ids, Date.now()));
    setSel(null);
    showToast(t('columnsDeleted', { n: fmtNum(ids.length) }), { label: t('undo'), run: undo });
  };

  const addRowAt = (index: number) => {
    if (nR >= LIMITS.maxRows) return showToast(t('limitRows', { n: fmtNum(LIMITS.maxRows) }));
    commit((d) => insertRow(d, id, index, Date.now()));
    setSel({ mode: 'cell', ar: index, ac: 0, fr: index, fc: 0 });
  };

  const addColAt = (index: number) => {
    if (nC - 1 >= LIMITS.maxCols) return showToast(t('limitCols', { n: fmtNum(LIMITS.maxCols) }));
    const at = Math.min(index, dateIdx);
    commit((d) => insertColumn(d, id, at, '', Date.now()));
    setSel({ mode: 'cell', ar: 0, ac: at, fr: 0, fc: at });
  };

  // ── keyboard shortcuts & paste (desktop / hardware keyboards) ──
  useEffect(() => {
    const typing = (e: Event) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || editingRef.current) return;
      const mod = e.ctrlKey || e.metaKey;
      const cur = selRef.current;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (!cur) return;
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        doCopyRef.current();
        return;
      }
      if (mod) return;
      const tb = tableRef.current;
      const move = (dr: number, dc: number) => {
        e.preventDefault();
        const r = Math.min(Math.max(cur.fr + dr, 0), tb.rows.length - 1);
        const c = Math.min(Math.max(cur.fc + dc, 0), tb.columns.length - 1);
        if (e.shiftKey && cur.mode === 'cell') setSel({ ...cur, fr: r, fc: c });
        else setSel({ mode: 'cell', ar: r, ac: c, fr: r, fc: c });
      };
      if (e.key === 'ArrowDown') move(1, 0);
      else if (e.key === 'ArrowUp') move(-1, 0);
      else if (e.key === 'ArrowRight') move(0, 1);
      else if (e.key === 'ArrowLeft') move(0, -1);
      else if (e.key === 'Escape') setSel(null);
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        doClearRef.current();
      } else if ((e.key === 'Enter' || e.key === 'F2') && cur.mode === 'cell') {
        e.preventDefault();
        startEdit(Math.min(cur.ar, tb.rows.length - 1), Math.min(cur.ac, tb.columns.length - 1));
      } else if (e.key.length === 1 && cur.mode === 'cell' && cur.ar === cur.fr && cur.ac === cur.fc) {
        const col = tb.columns[cur.ac];
        if (col && !col.isDate) {
          e.preventDefault();
          setEditing({ r: cur.ar, c: cur.ac, text: e.key, orig: tb.rows[cur.ar].cells[col.id] ?? '' });
        }
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e) || editingRef.current || !selRef.current) return;
      const txt = e.clipboardData?.getData('text');
      if (txt) {
        e.preventDefault();
        applyPasteRef.current(parseTsv(txt));
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
  }, [redo, undo, startEdit]);

  // handlers read through refs so the global listeners never go stale
  const doCopyRef = useRef(doCopy);
  doCopyRef.current = doCopy;
  const doClearRef = useRef(doClear);
  doClearRef.current = doClear;
  const applyPasteRef = useRef(applyPaste);
  applyPasteRef.current = applyPaste;

  // ── context menu content ──
  const menuItems = (): MenuItem[] => {
    if (!range) return [];
    const onlyDate = range.c1 === range.c2 && range.c1 === dateIdx;
    const singleCol = range.c1 === range.c2 ? table.columns[range.c1] : undefined;
    const items: MenuItem[] = [
      { label: t('insertRowAbove'), icon: <ArrowUpToLine size={18} />, onClick: () => addRowAt(range.r1) },
      { label: t('insertRowBelow'), icon: <ArrowDownToLine size={18} />, onClick: () => addRowAt(range.r2 + 1) },
      { label: t('insertColLeft'), icon: <ArrowLeftToLine size={18} />, onClick: () => addColAt(range.c1) },
      { label: t('insertColRight'), icon: <ArrowRightToLine size={18} />, onClick: () => addColAt(range.c2 + 1) },
      { label: t('copy'), icon: <Copy size={18} />, divider: true, onClick: doCopy },
      { label: t('paste'), icon: <ClipboardPaste size={18} />, onClick: doPaste },
      { label: t('clear'), icon: <Eraser size={18} />, onClick: doClear },
    ];
    if (singleCol && !singleCol.isDate) {
      items.push({
        label: t('renameColumn'),
        icon: <Pencil size={18} />,
        divider: true,
        onClick: () => setRenamingCol(singleCol.id),
      });
    }
    items.push(
      { label: t('deleteRows'), icon: <Rows3 size={18} />, danger: true, divider: !singleCol || singleCol.isDate, onClick: doDeleteRows },
      { label: t('deleteColumns'), icon: <Columns3 size={18} />, danger: true, disabled: onlyDate, onClick: doDeleteCols },
    );
    return items;
  };

  const selectedCount = !range
    ? 0
    : sel?.mode === 'row'
      ? range.r2 - range.r1 + 1
      : sel?.mode === 'col'
        ? range.c2 - range.c1 + 1
        : (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1);

  const contextual = !!sel && !editing;
  const renamingColumn = renamingCol ? table.columns.find((c) => c.id === renamingCol) : undefined;

  return (
    <div className="flex h-dvh flex-col bg-app">
      {/* top bar: normal ↔ contextual selection bar */}
      <header className="z-30 flex min-h-16 shrink-0 items-center gap-1 border-b border-line bg-surface px-2 pt-[env(safe-area-inset-top)]">
        {contextual && range ? (
          <>
            <IconButton label={t('close')} onClick={() => setSel(null)}>
              <X size={22} />
            </IconButton>
            <div className="min-w-0 flex-1 truncate px-1 text-base font-semibold">
              {t('selectedCount', { n: fmtNum(selectedCount) })}
            </div>
            <IconButton label={t('copy')} onClick={doCopy}>
              <Copy size={21} />
            </IconButton>
            <IconButton label={t('paste')} onClick={doPaste}>
              <ClipboardPaste size={21} />
            </IconButton>
            <IconButton label={t('clear')} onClick={doClear}>
              <Eraser size={21} />
            </IconButton>
            {sel?.mode === 'row' && (
              <IconButton label={t('deleteRows')} onClick={doDeleteRows} className="text-danger">
                <Trash2 size={21} />
              </IconButton>
            )}
            {sel?.mode === 'col' && (
              <IconButton label={t('deleteColumns')} onClick={doDeleteCols} className="text-danger">
                <Trash2 size={21} />
              </IconButton>
            )}
            <IconButton
              label={t('more')}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ x: r.left - 180, y: r.bottom });
              }}
            >
              <MoreVertical size={21} />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton label={t('back')} onClick={back} className="rtl:rotate-180">
              <ArrowLeft size={22} />
            </IconButton>
            <button
              onClick={() => setRenamingTable(true)}
              className="flex min-w-0 flex-1 flex-col items-start rounded-xl px-2 py-1 text-start hover:bg-surface2"
              aria-label={t('rename')}
            >
              <span dir="auto" className="w-full truncate text-lg font-semibold leading-tight">
                {table.name}
              </span>
              <span className="text-xs text-muted">
                {t('rowsColsCount', { rows: fmtNum(nR), cols: fmtNum(nC - 1) })}
              </span>
            </button>
            <span className="flex items-center gap-1 pe-2 text-xs text-muted" aria-live="polite">
              {saveState === 'saving' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              <span className="hidden sm:inline">{saveState === 'saving' ? t('saving') : t('saved')}</span>
            </span>
          </>
        )}
      </header>

      {/* grid */}
      <main className="min-h-0 flex-1">
        <Grid
          table={table}
          layout={layout}
          scrollerRef={scrollerRef}
          range={range}
          mode={sel?.mode ?? null}
          active={active}
          editing={editing}
          onEditChange={(text) => setEditing((e) => (e ? { ...e, text } : e))}
          onEditKey={(action, r, c) => {
            const ed = editingRef.current;
            if (!ed || ed.r !== r || ed.c !== c) return; // stale blur from an unmounting editor
            finishEdit(action === 'blur' ? 'none' : action);
          }}
          onCellSelect={selectCell}
          onCellTap={tapCell}
          onCellMenu={openCellMenu}
          onHeaderTap={tapHeader}
          onHeaderMenu={openHeaderMenu}
          onResizing={setResizing}
          onResizeEnd={(colId, width) => commit((d) => resizeColumn(d, id, colId, width))}
        />
      </main>

      {/* bottom action bar (thumb reachable) */}
      <nav className="z-30 flex shrink-0 items-stretch justify-around border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <BarButton label={t('undo')} disabled={!canUndo} onClick={undo} icon={<Undo2 size={22} />} />
        <BarButton label={t('redo')} disabled={!canRedo} onClick={redo} icon={<Redo2 size={22} />} />
        <BarButton
          label={t('addRow')}
          onClick={() => {
            finishEdit('none');
            addRowAt(nR);
          }}
          icon={<Rows3 size={22} />}
          badge
        />
        <BarButton
          label={t('addColumn')}
          onClick={() => {
            finishEdit('none');
            addColAt(dateIdx);
          }}
          icon={<Columns3 size={22} />}
          badge
        />
        <BarButton
          label={t('select')}
          active={selectMode}
          onClick={() => setSelectMode((s) => !s)}
          icon={<MousePointerSquareDashed size={22} />}
        />
      </nav>

      {menu && range && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
      {renamingTable && (
        <PromptDialog
          title={t('rename')}
          label={t('tableName')}
          initial={table.name}
          submitLabel={t('save')}
          onClose={() => setRenamingTable(false)}
          onSubmit={(v) => commit((d) => renameTable(d, id, v, Date.now()))}
        />
      )}
      {renamingColumn && (
        <PromptDialog
          title={t('renameColumn')}
          label={t('columnTitle')}
          initial={renamingColumn.title}
          submitLabel={t('save')}
          onClose={() => setRenamingCol(null)}
          onSubmit={(v) => commit((d) => renameColumn(d, id, renamingColumn.id, v, Date.now()))}
        />
      )}
      <Snackbar bottomOffset={84} />
    </div>
  );
}

function BarButton({
  label,
  icon,
  onClick,
  disabled,
  active,
  badge,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  badge?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        'relative flex h-16 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
        'hover:bg-surface2 disabled:pointer-events-none disabled:opacity-35',
        active ? 'text-primary' : 'text-ink',
      )}
    >
      <span className={cn('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors', active && 'bg-pc')}>
        {icon}
        {badge && (
          <span className="absolute -end-0 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-on-primary">
            <Plus size={11} strokeWidth={3.5} />
          </span>
        )}
      </span>
      <span className="max-w-full truncate px-1">{label}</span>
    </button>
  );
}
