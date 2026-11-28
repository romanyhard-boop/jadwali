import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  clearCells,
  createTable,
  deleteColumns,
  deleteRows,
  deleteTable,
  duplicateTable,
  emptyData,
  emptyTrash,
  getTable,
  insertColumn,
  insertRow,
  listTrash,
  purgeEntries,
  purgeExpired,
  remainingDays,
  restoreEntries,
  setCell,
} from './ops';

const T0 = 1_700_000_000_000;

function setup(rows = 3, cols = 3) {
  const { data, id } = createTable(
    emptyData(),
    { name: 'Sales', rows, cols, headers: ['Name', '', 'Qty'] },
    T0,
  );
  return { data, id };
}

describe('createTable', () => {
  it('adds a protected date column as the LAST column and default headers', () => {
    const { data, id } = setup(4, 3);
    const t = getTable(data, id)!;
    expect(t.rows).toHaveLength(4);
    expect(t.columns).toHaveLength(4);
    expect(t.columns.map((c) => c.title).slice(0, 3)).toEqual(['Name', 'B', 'Qty']);
    expect(t.columns[3].isDate).toBe(true);
  });

  it('enforces upper limits (500 x 50)', () => {
    const { data, id } = createTable(emptyData(), { name: 'Big', rows: 9999, cols: 999, headers: [] }, T0);
    const t = getTable(data, id)!;
    expect(t.rows).toHaveLength(500);
    expect(t.columns.filter((c) => !c.isDate)).toHaveLength(50);
  });
});

describe('date & time column', () => {
  it('updates row.updatedAt when a cell is edited', () => {
    const { data, id } = setup();
    const t = getTable(data, id)!;
    const next = setCell(data, id, t.rows[0].id, t.columns[0].id, 'hello', T0 + 5000);
    const row = getTable(next, id)!.rows[0];
    expect(row.updatedAt).toBe(T0 + 5000);
    expect(getTable(next, id)!.rows[1].updatedAt).toBe(T0);
  });

  it('is read-only', () => {
    const { data, id } = setup();
    const t = getTable(data, id)!;
    const dateCol = t.columns.find((c) => c.isDate)!;
    expect(setCell(data, id, t.rows[0].id, dateCol.id, 'x', T0 + 1)).toBe(data);
  });

  it('can never be deleted and new columns are inserted before it', () => {
    const { data, id } = setup();
    const t = getTable(data, id)!;
    const dateCol = t.columns.find((c) => c.isDate)!;
    expect(deleteColumns(data, id, [dateCol.id], T0 + 1)).toBe(data);
    const withCol = insertColumn(data, id, 999, 'Extra', T0 + 1);
    const cols = getTable(withCol, id)!.columns;
    expect(cols[cols.length - 1].isDate).toBe(true);
    expect(cols[cols.length - 2].title).toBe('Extra');
  });
});

describe('soft delete & restore', () => {
  it('moves a deleted row to trash and restores it at the original position', () => {
    let { data } = setup(4);
    const tid = data.tables[0].id;
    const t = getTable(data, tid)!;
    const colId = t.columns[0].id;
    data = setCell(data, tid, t.rows[2].id, colId, 'keep me', T0 + 1);
    const rowId = getTable(data, tid)!.rows[2].id;

    data = deleteRows(data, tid, [rowId], T0 + 10);
    expect(getTable(data, tid)!.rows).toHaveLength(3);
    const entries = listTrash(data);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'row', position: 3, preview: 'keep me' });

    const res = restoreEntries(data, [entries[0].key], T0 + 20);
    const restored = getTable(res.data, tid)!;
    expect(restored.rows).toHaveLength(4);
    expect(restored.rows[2].id).toBe(rowId);
    expect(restored.rows[2].cells[colId]).toBe('keep me');
    expect(res.data.trash).toHaveLength(0);
  });

  it('restores a deleted column with its cell content and position', () => {
    let { data, id } = setup(2);
    let t = getTable(data, id)!;
    data = setCell(data, id, t.rows[1].id, t.columns[1].id, 'B-data', T0 + 1);
    t = getTable(data, id)!;
    const colId = t.columns[1].id;

    data = deleteColumns(data, id, [colId], T0 + 2);
    expect(getTable(data, id)!.columns.map((c) => c.id)).not.toContain(colId);

    const entries = listTrash(data);
    expect(entries[0]).toMatchObject({ kind: 'column', position: 2, count: 1 });
    const res = restoreEntries(data, [entries[0].key], T0 + 3);
    const after = getTable(res.data, id)!;
    expect(after.columns[1].id).toBe(colId);
    expect(after.rows[1].cells[colId]).toBe('B-data');
  });

  it('clearing a cell goes to trash and restores the text', () => {
    let { data, id } = setup();
    const t = getTable(data, id)!;
    data = setCell(data, id, t.rows[0].id, t.columns[0].id, 'abc', T0 + 1);
    data = setCell(data, id, t.rows[0].id, t.columns[0].id, '', T0 + 2);
    expect(getTable(data, id)!.rows[0].cells[t.columns[0].id]).toBeUndefined();
    const entries = listTrash(data);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('cell');
    const res = restoreEntries(data, [entries[0].key], T0 + 3);
    expect(getTable(res.data, id)!.rows[0].cells[t.columns[0].id]).toBe('abc');
  });

  it('clearing a range creates a single trash entry and ignores empty cells', () => {
    let { data, id } = setup();
    let t = getTable(data, id)!;
    data = setCell(data, id, t.rows[0].id, t.columns[0].id, 'a', T0 + 1);
    data = setCell(data, id, t.rows[1].id, t.columns[2].id, 'b', T0 + 1);
    t = getTable(data, id)!;
    const refs = t.rows.flatMap((r) => t.columns.map((c) => ({ rowId: r.id, colId: c.id })));
    data = clearCells(data, id, refs, T0 + 2);
    const entries = listTrash(data);
    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(2);
    expect(clearCells(data, id, refs, T0 + 3)).toBe(data);
  });

  it('deleting a table is soft and restoring a row restores its parent table', () => {
    let { data, id } = setup();
    const t = getTable(data, id)!;
    data = deleteRows(data, id, [t.rows[0].id], T0 + 1);
    data = deleteTable(data, id, T0 + 2);
    expect(getTable(data, id)!.deletedAt).toBe(T0 + 2);

    const rowEntry = listTrash(data).find((e) => e.kind === 'row')!;
    const res = restoreEntries(data, [rowEntry.key], T0 + 3);
    expect(getTable(res.data, id)!.deletedAt).toBeNull();
    expect(res.autoRestoredTables).toEqual(['Sales']);
    expect(getTable(res.data, id)!.rows).toHaveLength(3);
  });

  it('keeps row text for a column deleted before the row was deleted', () => {
    let { data, id } = setup(2);
    let t = getTable(data, id)!;
    const colId = t.columns[0].id;
    data = setCell(data, id, t.rows[0].id, colId, 'X', T0 + 1);
    t = getTable(data, id)!;
    const rowId = t.rows[0].id;
    data = deleteColumns(data, id, [colId], T0 + 2);
    data = deleteRows(data, id, [rowId], T0 + 3);
    const colKey = listTrash(data).find((e) => e.kind === 'column')!.key;
    const rowKey = listTrash(data).find((e) => e.kind === 'row')!.key;
    // restore column first, then the row: text must come back
    let res = restoreEntries(data, [colKey], T0 + 4);
    res = restoreEntries(res.data, [rowKey], T0 + 5);
    expect(getTable(res.data, id)!.rows[0].cells[colId]).toBe('X');
  });

  it('duplicates a table with fresh ids and identical content', () => {
    let { data, id } = setup();
    const t = getTable(data, id)!;
    data = setCell(data, id, t.rows[0].id, t.columns[0].id, 'dup', T0 + 1);
    data = duplicateTable(data, id, 'Sales (copy)', T0 + 2);
    expect(data.tables).toHaveLength(2);
    const copy = data.tables[0];
    expect(copy.id).not.toBe(id);
    expect(copy.rows[0].cells[copy.columns[0].id]).toBe('dup');
    expect(copy.columns[0].id).not.toBe(t.columns[0].id);
  });

  it('insertRow adds a row at the requested index', () => {
    const { data, id } = setup(2);
    const next = insertRow(data, id, 1, T0 + 1);
    expect(getTable(next, id)!.rows).toHaveLength(3);
    expect(getTable(next, id)!.rows[1].updatedAt).toBe(T0 + 1);
  });
});

describe('permanent deletion', () => {
  it('purgeEntries removes a table together with its trash children', () => {
    let { data, id } = setup();
    data = deleteRows(data, id, [getTable(data, id)!.rows[0].id], T0 + 1);
    data = deleteTable(data, id, T0 + 2);
    data = purgeEntries(data, [id]);
    expect(data.tables).toHaveLength(0);
    expect(data.trash).toHaveLength(0);
  });

  it('emptyTrash keeps live tables only', () => {
    const a = setup();
    let data = a.data;
    data = createTable(data, { name: 'Other', rows: 1, cols: 1, headers: [] }, T0).data;
    data = deleteTable(data, a.id, T0 + 1);
    data = emptyTrash(data);
    expect(data.tables.map((t) => t.name)).toEqual(['Other']);
  });
});

describe('auto purge (retention)', () => {
  it('computes remaining days', () => {
    expect(remainingDays(T0, 30, T0)).toBe(30);
    expect(remainingDays(T0, 30, T0 + 10 * DAY_MS)).toBe(20);
    expect(remainingDays(T0, 7, T0 + 100 * DAY_MS)).toBe(0);
  });

  it('removes only items older than the retention period', () => {
    let { data, id } = setup(5);
    const rows = getTable(data, id)!.rows;
    data = deleteRows(data, id, [rows[0].id], T0); // old
    data = deleteRows(data, id, [rows[1].id], T0 + 25 * DAY_MS); // recent
    const now = T0 + 31 * DAY_MS;
    const res = purgeExpired(data, 30, now);
    expect(res.purged).toBe(1);
    expect(res.data.trash).toHaveLength(1);
    expect(res.data.trash[0].deletedAt).toBe(T0 + 25 * DAY_MS);
  });

  it('purges expired tables and their children, keeps recent ones, and is a no-op otherwise', () => {
    const a = setup();
    let data = a.data;
    const b = createTable(data, { name: 'B', rows: 1, cols: 1, headers: [] }, T0);
    data = b.data;
    data = deleteTable(data, a.id, T0);
    data = deleteTable(data, b.id, T0 + 40 * DAY_MS);
    const res = purgeExpired(data, 30, T0 + 45 * DAY_MS);
    expect(res.purged).toBe(1);
    expect(res.data.tables.map((t) => t.id)).toEqual([b.id]);
    expect(purgeExpired(res.data, 30, T0 + 45 * DAY_MS).data).toBe(res.data);
  });

  it('honours a shorter retention window', () => {
    let { data, id } = setup();
    data = deleteTable(data, id, T0);
    expect(purgeExpired(data, 90, T0 + 10 * DAY_MS).purged).toBe(0);
    expect(purgeExpired(data, 7, T0 + 10 * DAY_MS).purged).toBe(1);
  });
});
