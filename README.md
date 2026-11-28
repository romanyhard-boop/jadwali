# SmartSheets (web edition)

A simple, beautiful spreadsheet / table manager for phones and desktops, built with
**React + TypeScript + Vite + Tailwind CSS v4**. Arabic and English UI (full RTL/LTR), light/dark themes,
fully offline (data lives in `localStorage`, no network access needed after the fonts load).

> **Note:** this project is a web app. It is **not** the Kotlin / Jetpack Compose / Room / Hilt Android
> project from the original brief – this environment can only build web projects. The product behaviour
> (tables, auto-sizing grid, automatic Date & Time column, soft-delete Trash, settings) is implemented here,
> and the layered structure maps 1:1 onto the Android architecture (see the table at the bottom).

## Build & run

```bash
npm install
npm run dev        # development server
npm run build      # production build → dist/index.html (single file)
npx vitest run     # unit + smoke tests
```

## Main features

| Feature | How it works |
| --- | --- |
| **Tables** | Home lists tables as cards (name, rows × columns, last modified). *Create table* asks for name, rows (≤ 500), columns (≤ 50) and optional column names. Rename / duplicate / delete from the card menu. Search filters by name. |
| **Grid** | Virtualised: only visible cells are mounted, so 500 × 50 stays smooth. Frozen header row + row-number column, visible borders. Tap a cell to edit inline (Enter = next row, Tab = next column, Shift+Enter = newline, Esc = cancel). |
| **Auto-size** | Column widths and row heights are computed from measured text (canvas, cached) with min/max limits and word-wrap, live while typing. Works for Arabic, English and mixed text. Drag the header edge to override a width; double-click/tap the edge to go back to auto. |
| **Text direction** | Every cell uses `dir="auto"`, so Arabic aligns RTL and English LTR per cell. |
| **Insert / select** | Long-press (touch) or right-click opens the context menu: insert row above/below, column left/right, copy, paste, clear, rename column, delete. Tap row/column headers to select them; use the **Select** toggle (or Shift / mouse-drag) for ranges. A contextual top bar shows Copy, Paste, Clear, Delete. |
| **Undo / Redo** | Bottom bar buttons (Ctrl+Z / Ctrl+Y on keyboards). History is kept per open table session. |
| **Auto-save** | Every change is saved to storage after a 500 ms debounce (and flushed when the page is hidden). |
| **Date & Time column** | Always the **last** column, read-only, tinted, and protected from deletion. A row's value is its `updatedAt` – set when the row is created and refreshed whenever any cell in that row is edited. Format `yyyy/MM/dd HH:mm` in the device's local time zone; 12h/24h and Western/Arabic-Indic digits in Settings. |
| **Soft delete & Trash** | Deleting tables, rows, columns or clearing cells never erases data: it moves to Trash with `deletedAt` plus enough data to restore the exact position. Every delete shows an **Undo** snackbar. Trash groups items (Tables, Rows, Columns, Cell contents) with deletion date and remaining days; restore or permanently delete one/many, or empty the Trash – all permanent deletions ask for confirmation. Restoring a row/column/cell whose table is in Trash restores the table too (and tells you). |
| **Retention & auto-purge** | 7 / 14 / 30 / 60 / 90 days (default 30). Expired items are purged at launch, when the app returns to the foreground, and hourly while open. Shortening retention first asks for confirmation if it would delete existing items. |
| **Settings** | Language (Arabic/English), theme (system/light/dark), accent colour, retention, 12/24h, digit style. |

## Project structure

```
src/
  domain/
    types.ts          data model (Table, Column, Row, trash items, Settings)
    ops.ts            pure operations: create/rename/duplicate/delete, cells, rows, columns,
                      trash listing, restore, purge, auto-purge
    ops.test.ts       unit tests: Date column, soft delete, restore, purge, retention
    tsv.ts            clipboard (TSV) helpers
  lib/
    measure.ts        cached text measurement + auto-size layout engine
    format.ts         date/time + digit formatting
    router.ts         hash router (survives reload / rotation, Back works)
  store.tsx           app store: state, undo/redo, debounced auto-save, migrations, i18n, toasts
  i18n.ts             English + Arabic strings (Arabic must define every key – enforced by TS)
  components/         Grid (virtualised), Menu, Dialogs/Snackbar/controls, CreateTableDialog
  screens/            Home, TableScreen, Trash, Settings
  App.tsx             theme/direction wiring, auto-purge scheduler, routing
  app.smoke.test.tsx  end-to-end flow test (create → edit → delete → trash → restore)
  perf.test.ts        500 × 50 layout performance check
```

## Mapping to the Android architecture from the brief

| Brief | Here |
| --- | --- |
| Room entities / DAOs | `domain/types.ts` + immutable data in `localStorage` (versioned envelope, `migrate()` in `store.tsx`) |
| Use-cases / domain layer | `domain/ops.ts` (pure, fully unit-tested) |
| ViewModel + Flow | `store.tsx` (context store) |
| Compose UI | React components in `components/` and `screens/` |
| WorkManager purge job | `purgeExpired()` driven by `useAutoPurge()` in `App.tsx` |
| strings.xml (ar/en) | `i18n.ts` |
| Dynamic colour | selectable accent palettes + system light/dark |

## Known limits

* The grid is always laid out left-to-right (column A on the left) in both languages; text inside each cell
  follows its own direction and all surrounding UI mirrors for Arabic.
* There is no background process on the web, so the purge runs while the app is open (see above).
* Clipboard paste uses the browser clipboard API when permitted, otherwise the in-app clipboard.
