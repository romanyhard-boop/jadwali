// Pure, side-effect free operations over AppData. Every function returns a NEW AppData
// (or the very same reference when nothing changed) so the store can diff cheaply and
// keep undo history as plain snapshots.

import type {
  AppData,
  Column,
  Row,
  SheetTable,
  TrashCells,
  TrashEntry,
  TrashItem,
} from './types';

export const LIMITS = { maxRows: 500, maxCols: 50, maxNameLength: 80 } as const;
export const DAY_MS = 24 * 60 * 60 * 1000;

let counter = 0;
/** Collision-safe id generator. */
export const uid = (): string =>
  `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyData = (): AppData => ({ tables: [], trash: [] });

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Excel-style column label: 0 → A, 25 → Z, 26 → AA … */
export function defaultColumnTitle(index: number): string {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export const getTable = (data: AppData, id: string) => data.tables.find((t) => t.id === id);

/** Index of the system date column (always last). */
export const dateColumnIndex = (t: SheetTable) => t.columns.findIndex((c) => c.isDate);

const mapTable = (data: AppData, id: string, fn: (t: SheetTable) => SheetTable): AppData => {
  let changed = false;
  const tables = data.tables.map((t) => {
    if (t.id !== id) return t;
    const next = fn(t);
    if (next !== t) changed = true;
    return next;
  });
  return changed ? { ...data, tables } : data;
};

const newRow = (now: number): Row => ({ id: uid(), updatedAt: now, cells: {} });

// ───────────────────────────── Tables ─────────────────────────────

export interface CreateTableSpec {
  name: string;
  rows: number;
  cols: number;
  headers: string[];
}

export function createTable(
  data: AppData,
  spec: CreateTableSpec,
  now: number,
): { data: AppData; id: string } {
  const rows = clamp(Math.floor(spec.rows) || 1, 1, LIMITS.maxRows);
  const cols = clamp(Math.floor(spec.cols) || 1, 1, LIMITS.maxCols);
  const columns: Column[] = Array.from({ length: cols }, (_, i) => ({
    id: uid(),
    title: (spec.headers[i] ?? '').trim() || defaultColumnTitle(i),
  }));
  columns.push({ id: uid(), title: '', isDate: true });
  const table: SheetTable = {
    id: uid(),
    name: spec.name.trim().slice(0, LIMITS.maxNameLength),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    columns,
    rows: Array.from({ length: rows }, () => newRow(now)),
  };
  return { data: { ...data, tables: [table, ...data.tables] }, id: table.id };
}

export const renameTable = (data: AppData, id: string, name: string, now: number): AppData =>
  mapTable(data, id, (t) => {
    const n = name.trim().slice(0, LIMITS.maxNameLength);
    return n && n !== t.name ? { ...t, name: n, updatedAt: now } : t;
  });

export function duplicateTable(data: AppData, id: string, name: string, now: number): AppData {
  const src = getTable(data, id);
  if (!src) return data;
  const colMap = new Map<string, string>();
  const columns = src.columns.map((c) => {
    const nid = uid();
    colMap.set(c.id, nid);
    return { ...c, id: nid };
  });
  const rows = src.rows.map((r) => {
    const cells: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.cells)) {
      const nk = colMap.get(k);
      if (nk) cells[nk] = v;
    }
    return { id: uid(), updatedAt: r.updatedAt, cells };
  });
  const copy: SheetTable = {
    ...src,
    id: uid(),
    name,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    columns,
    rows,
  };
  return { ...data, tables: [copy, ...data.tables] };
}

/** Soft delete: table stays in storage with a deletedAt marker. */
export const deleteTable = (data: AppData, id: string, now: number): AppData =>
  mapTable(data, id, (t) => (t.deletedAt === null ? { ...t, deletedAt: now } : t));

export const restoreTable = (data: AppData, id: string, now: number): AppData =>
  mapTable(data, id, (t) => (t.deletedAt !== null ? { ...t, deletedAt: null, updatedAt: now } : t));

// ───────────────────────────── Cells ─────────────────────────────

export interface CellRef {
  rowId: string;
  colId: string;
}

const cellsTrashItem = (
  tableId: string,
  entries: TrashCells['entries'],
  now: number,
): TrashCells => ({ id: uid(), kind: 'cell', tableId, deletedAt: now, entries });

/**
 * Sets a cell. Date column is read-only. Editing a non-empty cell to blank is a
 * "clear" and is therefore recoverable from Trash. Touches the row's updatedAt,
 * which refreshes the Date & Time column.
 */
export function setCell(
  data: AppData,
  tableId: string,
  rowId: string,
  colId: string,
  text: string,
  now: number,
): AppData {
  const table = getTable(data, tableId);
  if (!table) return data;
  const col = table.columns.find((c) => c.id === colId);
  const row = table.rows.find((r) => r.id === rowId);
  if (!col || col.isDate || !row) return data;
  const old = row.cells[colId] ?? '';
  if (old === text) return data;

  let next = mapTable(data, tableId, (t) => ({
    ...t,
    updatedAt: now,
    rows: t.rows.map((r) => {
      if (r.id !== rowId) return r;
      const cells = { ...r.cells };
      if (text === '') delete cells[colId];
      else cells[colId] = text;
      return { ...r, cells, updatedAt: now };
    }),
  }));
  if (text === '' && old !== '') {
    next = { ...next, trash: [cellsTrashItem(tableId, [{ rowId, colId, text: old }], now), ...next.trash] };
  }
  return next;
}

/** Writes many cells at once (paste). Overwritten text is not trashed – use undo. */
export function setCells(
  data: AppData,
  tableId: string,
  writes: (CellRef & { text: string })[],
  now: number,
): AppData {
  if (writes.length === 0) return data;
  return mapTable(data, tableId, (t) => {
    const dateIds = new Set(t.columns.filter((c) => c.isDate).map((c) => c.id));
    const byRow = new Map<string, (CellRef & { text: string })[]>();
    for (const w of writes) {
      if (dateIds.has(w.colId)) continue;
      const list = byRow.get(w.rowId) ?? [];
      list.push(w);
      byRow.set(w.rowId, list);
    }
    if (byRow.size === 0) return t;
    return {
      ...t,
      updatedAt: now,
      rows: t.rows.map((r) => {
        const list = byRow.get(r.id);
        if (!list) return r;
        const cells = { ...r.cells };
        for (const w of list) {
          if (w.text === '') delete cells[w.colId];
          else cells[w.colId] = w.text;
        }
        return { ...r, cells, updatedAt: now };
      }),
    };
  });
}

/** Clears cells, moving the previous text to Trash as ONE "cell contents" entry. */
export function clearCells(data: AppData, tableId: string, refs: CellRef[], now: number): AppData {
  const table = getTable(data, tableId);
  if (!table) return data;
  const dateIds = new Set(table.columns.filter((c) => c.isDate).map((c) => c.id));
  const rowsById = new Map(table.rows.map((r) => [r.id, r]));
  const entries: TrashCells['entries'] = [];
  for (const ref of refs) {
    if (dateIds.has(ref.colId)) continue;
    const text = rowsById.get(ref.rowId)?.cells[ref.colId];
    if (text) entries.push({ rowId: ref.rowId, colId: ref.colId, text });
  }
  if (entries.length === 0) return data;
  const clear = new Map<string, Set<string>>();
  for (const e of entries) {
    const s = clear.get(e.rowId) ?? new Set<string>();
    s.add(e.colId);
    clear.set(e.rowId, s);
  }
  const next = mapTable(data, tableId, (t) => ({
    ...t,
    updatedAt: now,
    rows: t.rows.map((r) => {
      const cols = clear.get(r.id);
      if (!cols) return r;
      const cells = { ...r.cells };
      cols.forEach((c) => delete cells[c]);
      return { ...r, cells, updatedAt: now };
    }),
  }));
  return { ...next, trash: [cellsTrashItem(tableId, entries, now), ...next.trash] };
}

// ───────────────────────────── Rows & columns ─────────────────────────────

export function insertRow(data: AppData, tableId: string, index: number, now: number): AppData {
  return mapTable(data, tableId, (t) => {
    if (t.rows.length >= LIMITS.maxRows) return t;
    const rows = t.rows.slice();
    rows.splice(clamp(index, 0, rows.length), 0, newRow(now));
    return { ...t, rows, updatedAt: now };
  });
}

/** Inserts a data column. It can never land after the system date column. */
export function insertColumn(
  data: AppData,
  tableId: string,
  index: number,
  title: string,
  now: number,
): AppData {
  return mapTable(data, tableId, (t) => {
    const dataCols = t.columns.filter((c) => !c.isDate).length;
    if (dataCols >= LIMITS.maxCols) return t;
    const columns = t.columns.slice();
    const at = clamp(index, 0, dateColumnIndex(t) < 0 ? columns.length : dateColumnIndex(t));
    columns.splice(at, 0, { id: uid(), title: title.trim() || defaultColumnTitle(dataCols) });
    return { ...t, columns, updatedAt: now };
  });
}

/** Soft-deletes rows; each is stored with its original index for exact restoration. */
export function deleteRows(data: AppData, tableId: string, rowIds: string[], now: number): AppData {
  const table = getTable(data, tableId);
  if (!table || rowIds.length === 0) return data;
  const ids = new Set(rowIds);
  const trashed: TrashItem[] = [];
  table.rows.forEach((row, index) => {
    if (ids.has(row.id)) trashed.push({ id: uid(), kind: 'row', tableId, deletedAt: now, index, row });
  });
  if (trashed.length === 0) return data;
  const next = mapTable(data, tableId, (t) => ({
    ...t,
    updatedAt: now,
    rows: t.rows.filter((r) => !ids.has(r.id)),
  }));
  return { ...next, trash: [...trashed, ...next.trash] };
}

/** Soft-deletes columns. The protected date column is silently skipped. */
export function deleteColumns(data: AppData, tableId: string, colIds: string[], now: number): AppData {
  const table = getTable(data, tableId);
  if (!table || colIds.length === 0) return data;
  const ids = new Set(colIds);
  const trashed: TrashItem[] = [];
  table.columns.forEach((column, index) => {
    if (!ids.has(column.id) || column.isDate) return;
    const cells: Record<string, string> = {};
    for (const r of table.rows) {
      const v = r.cells[column.id];
      if (v) cells[r.id] = v;
    }
    trashed.push({ id: uid(), kind: 'column', tableId, deletedAt: now, index, column, cells });
  });
  if (trashed.length === 0) return data;
  const removed = new Set(trashed.map((t) => (t.kind === 'column' ? t.column.id : '')));
  const next = mapTable(data, tableId, (t) => ({
    ...t,
    updatedAt: now,
    columns: t.columns.filter((c) => !removed.has(c.id)),
    rows: t.rows.map((r) => {
      if (!Object.keys(r.cells).some((k) => removed.has(k))) return r;
      const cells = { ...r.cells };
      removed.forEach((k) => delete cells[k]);
      return { ...r, cells };
    }),
  }));
  return { ...next, trash: [...trashed, ...next.trash] };
}

export const renameColumn = (
  data: AppData,
  tableId: string,
  colId: string,
  title: string,
  now: number,
): AppData =>
  mapTable(data, tableId, (t) => {
    const col = t.columns.find((c) => c.id === colId);
    const clean = title.trim();
    if (!col || col.isDate || !clean || clean === col.title) return t;
    return {
      ...t,
      updatedAt: now,
      columns: t.columns.map((c) => (c.id === colId ? { ...c, title: clean } : c)),
    };
  });

/** `width === undefined` returns the column to auto-size. */
export const resizeColumn = (
  data: AppData,
  tableId: string,
  colId: string,
  width: number | undefined,
): AppData =>
  mapTable(data, tableId, (t) => {
    const col = t.columns.find((c) => c.id === colId);
    if (!col || col.width === width) return t;
    return { ...t, columns: t.columns.map((c) => (c.id === colId ? { ...c, width } : c)) };
  });

// ───────────────────────────── Trash ─────────────────────────────

const preview = (texts: string[]) =>
  texts
    .filter(Boolean)
    .slice(0, 3)
    .map((s) => s.replace(/\s+/g, ' ').slice(0, 40))
    .join(' | ');

/** Builds the flattened Trash list (newest first). */
export function listTrash(data: AppData): TrashEntry[] {
  const out: TrashEntry[] = [];
  const names = new Map(data.tables.map((t) => [t.id, t.name]));
  for (const t of data.tables) {
    if (t.deletedAt === null) continue;
    out.push({
      key: t.id,
      kind: 'table',
      tableId: t.id,
      tableName: t.name,
      deletedAt: t.deletedAt,
      preview: t.name,
      count: t.rows.length,
      cols: t.columns.filter((c) => !c.isDate).length,
    });
  }
  for (const item of data.trash) {
    const tableName = names.get(item.tableId);
    if (tableName === undefined) continue;
    const base = { key: item.id, tableId: item.tableId, tableName, deletedAt: item.deletedAt };
    if (item.kind === 'row') {
      out.push({
        ...base,
        kind: 'row',
        position: item.index + 1,
        preview: preview(Object.values(item.row.cells)),
        count: Object.values(item.row.cells).filter(Boolean).length,
      });
    } else if (item.kind === 'column') {
      out.push({
        ...base,
        kind: 'column',
        position: item.index + 1,
        preview: item.column.title,
        count: Object.keys(item.cells).length,
      });
    } else {
      out.push({
        ...base,
        kind: 'cell',
        preview: preview(item.entries.map((e) => e.text)),
        count: item.entries.length,
      });
    }
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt);
}

export const remainingDays = (deletedAt: number, retentionDays: number, now: number) =>
  Math.max(0, Math.ceil((deletedAt + retentionDays * DAY_MS - now) / DAY_MS));

export interface RestoreResult {
  data: AppData;
  /** Names of tables that had to be restored because a child item was restored. */
  autoRestoredTables: string[];
  restored: number;
}

const KIND_ORDER = { row: 0, column: 1, cell: 2 } as const;

/**
 * Restores trash entries (tables, rows, columns, cell contents) to their exact original
 * position. If the parent table is in Trash it is restored too.
 */
export function restoreEntries(data: AppData, keys: string[], now: number): RestoreResult {
  const keySet = new Set(keys);
  let d = data;
  let restored = 0;
  const autoRestored = new Set<string>();

  // 1) tables explicitly requested
  for (const t of d.tables) {
    if (keySet.has(t.id) && t.deletedAt !== null) {
      d = restoreTable(d, t.id, now);
      restored++;
    }
  }

  // 2) child items; rows first (ascending index), then columns, then cell contents
  const items = d.trash
    .filter((i) => keySet.has(i.id))
    .sort((a, b) => {
      if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      const ai = a.kind === 'cell' ? 0 : a.index;
      const bi = b.kind === 'cell' ? 0 : b.index;
      return ai - bi;
    });

  for (const item of items) {
    const table = getTable(d, item.tableId);
    if (!table) {
      d = { ...d, trash: d.trash.filter((i) => i.id !== item.id) };
      continue;
    }
    if (table.deletedAt !== null) {
      d = restoreTable(d, table.id, now);
      if (!keySet.has(table.id)) autoRestored.add(table.name);
    }
    d = applyRestore(d, item);
    d = { ...d, trash: d.trash.filter((i) => i.id !== item.id) };
    restored++;
  }
  return { data: d, autoRestoredTables: [...autoRestored], restored };
}

function applyRestore(d: AppData, item: TrashItem): AppData {
  if (item.kind === 'row') {
    return mapTable(d, item.tableId, (t) => {
      if (t.rows.some((r) => r.id === item.row.id)) return t;
      const rows = t.rows.slice();
      rows.splice(Math.min(item.index, rows.length), 0, item.row);
      return { ...t, rows };
    });
  }

  if (item.kind === 'column') {
    let next = mapTable(d, item.tableId, (t) => {
      if (t.columns.some((c) => c.id === item.column.id)) return t;
      const columns = t.columns.slice();
      const dateIdx = dateColumnIndex(t);
      const limit = dateIdx < 0 ? columns.length : dateIdx;
      columns.splice(Math.min(item.index, limit), 0, item.column);
      return {
        ...t,
        columns,
        rows: t.rows.map((r) =>
          item.cells[r.id] !== undefined ? { ...r, cells: { ...r.cells, [item.column.id]: item.cells[r.id] } } : r,
        ),
      };
    });
    // Rows deleted *after* this column was removed still need their text for it.
    next = {
      ...next,
      trash: next.trash.map((i) =>
        i.kind === 'row' && i.tableId === item.tableId && item.cells[i.row.id] !== undefined
          ? { ...i, row: { ...i.row, cells: { ...i.row.cells, [item.column.id]: item.cells[i.row.id] } } }
          : i,
      ),
    };
    return next;
  }

  // cell contents: restore into rows/columns that still exist; anything we overwrite
  // goes back to Trash so no data is silently lost.
  const table = getTable(d, item.tableId);
  if (!table) return d;
  const colIds = new Set(table.columns.filter((c) => !c.isDate).map((c) => c.id));
  const rowsById = new Map(table.rows.map((r) => [r.id, r]));
  const writes: (CellRef & { text: string })[] = [];
  const overwritten: TrashCells['entries'] = [];
  for (const e of item.entries) {
    const row = rowsById.get(e.rowId);
    if (!row || !colIds.has(e.colId)) continue;
    const current = row.cells[e.colId];
    if (current && current !== e.text) overwritten.push({ rowId: e.rowId, colId: e.colId, text: current });
    writes.push({ rowId: e.rowId, colId: e.colId, text: e.text });
  }
  let next = setCellsKeepDate(d, item.tableId, writes);
  if (overwritten.length) {
    next = { ...next, trash: [cellsTrashItem(item.tableId, overwritten, item.deletedAt), ...next.trash] };
  }
  return next;
}

/** Like setCells, but does not bump row.updatedAt – a restore must be "exact". */
function setCellsKeepDate(d: AppData, tableId: string, writes: (CellRef & { text: string })[]): AppData {
  if (writes.length === 0) return d;
  const byRow = new Map<string, (CellRef & { text: string })[]>();
  for (const w of writes) byRow.set(w.rowId, [...(byRow.get(w.rowId) ?? []), w]);
  return mapTable(d, tableId, (t) => ({
    ...t,
    rows: t.rows.map((r) => {
      const list = byRow.get(r.id);
      if (!list) return r;
      const cells = { ...r.cells };
      for (const w of list) cells[w.colId] = w.text;
      return { ...r, cells };
    }),
  }));
}

/** Permanently removes the given entries (tables take all their trash children along). */
export function purgeEntries(data: AppData, keys: string[]): AppData {
  const keySet = new Set(keys);
  const goneTables = new Set(
    data.tables.filter((t) => keySet.has(t.id) && t.deletedAt !== null).map((t) => t.id),
  );
  if (goneTables.size === 0 && !data.trash.some((i) => keySet.has(i.id))) return data;
  return {
    tables: data.tables.filter((t) => !goneTables.has(t.id)),
    trash: data.trash.filter((i) => !keySet.has(i.id) && !goneTables.has(i.tableId)),
  };
}

export const emptyTrash = (data: AppData): AppData => ({
  tables: data.tables.filter((t) => t.deletedAt === null),
  trash: [],
});

/** Auto-purge: permanently removes everything older than the retention period. */
export function purgeExpired(
  data: AppData,
  retentionDays: number,
  now: number,
): { data: AppData; purged: number } {
  const cutoff = now - retentionDays * DAY_MS;
  const expiredTables = data.tables.filter((t) => t.deletedAt !== null && t.deletedAt <= cutoff);
  const expiredIds = new Set(expiredTables.map((t) => t.id));
  const trash = data.trash.filter((i) => i.deletedAt > cutoff && !expiredIds.has(i.tableId));
  const purged = expiredTables.length + (data.trash.length - trash.length);
  if (purged === 0) return { data, purged: 0 };
  return {
    data: { tables: data.tables.filter((t) => !expiredIds.has(t.id)), trash },
    purged,
  };
}
