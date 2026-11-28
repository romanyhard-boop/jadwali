import { expect, it } from 'vitest';
import { createTable, emptyData, setCells } from './domain/ops';
import { computeLayout } from './lib/measure';

it('lays out a full 500 x 50 table quickly (cached measurement)', () => {
  const { data, id } = createTable(emptyData(), { name: 'Big', rows: 500, cols: 50, headers: [] }, 0);
  const t = data.tables[0];
  const writes = t.rows.flatMap((r, i) =>
    t.columns.filter((c) => !c.isDate).map((c, j) => ({ rowId: r.id, colId: c.id, text: i % 3 ? `Row ${i} مرحبا ${j} some longer sample text` : `v${i * j}` })),
  );
  const full = setCells(data, id, writes, 1).tables[0];
  computeLayout(full, { dateWidth: 120 }); // warm cache
  const start = performance.now();
  const layout = computeLayout(full, { dateWidth: 120 });
  const ms = performance.now() - start;
  expect(layout.colW).toHaveLength(51);
  expect(layout.rowH).toHaveLength(500);
  expect(ms).toBeLessThan(250);
  console.log('warm layout ms:', ms.toFixed(1));
});
