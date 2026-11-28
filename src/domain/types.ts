// Domain model for SmartSheets. Mirrors the relational model (tables → columns/rows → cells)
// but stored as nested immutable structures so that undo/redo can use cheap structural sharing.

export interface Column {
  id: string;
  /** User-visible header. Ignored (localized) for the system date column. */
  title: string;
  /** Manual width override in px. `undefined` means "auto-size". */
  width?: number;
  /** System "Date & Time" column – always last, read-only, protected. */
  isDate?: boolean;
}

export interface Row {
  id: string;
  /** Last edit time. Drives the Date & Time column. */
  updatedAt: number;
  /** columnId -> text. Missing key = empty cell. */
  cells: Record<string, string>;
}

export interface SheetTable {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Soft delete marker. `null` = alive. */
  deletedAt: number | null;
  columns: Column[];
  rows: Row[];
}

/** A soft-deleted row, remembered with its original position. */
export interface TrashRow {
  id: string;
  kind: 'row';
  tableId: string;
  deletedAt: number;
  index: number;
  row: Row;
}

/** A soft-deleted column, with the content of every cell it contained. */
export interface TrashColumn {
  id: string;
  kind: 'column';
  tableId: string;
  deletedAt: number;
  index: number;
  column: Column;
  /** rowId -> text */
  cells: Record<string, string>;
}

/** Cleared cell content (one or many cells cleared in a single action). */
export interface TrashCells {
  id: string;
  kind: 'cell';
  tableId: string;
  deletedAt: number;
  entries: { rowId: string; colId: string; text: string }[];
}

export type TrashItem = TrashRow | TrashColumn | TrashCells;

export interface AppData {
  tables: SheetTable[];
  trash: TrashItem[];
}

export type TrashKind = 'table' | 'row' | 'column' | 'cell';

/** Flattened, display-ready view of one thing in the Trash. */
export interface TrashEntry {
  /** Table id for tables, trash item id otherwise. */
  key: string;
  kind: TrashKind;
  tableId: string;
  tableName: string;
  deletedAt: number;
  preview: string;
  /** 1-based position for rows/columns. */
  position?: number;
  /** Number of cells (for cell/column entries) or rows (for tables). */
  count?: number;
  /** Data-column count (tables only). */
  cols?: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';
export type Lang = 'ar' | 'en';
export type Accent = 'indigo' | 'teal' | 'rose' | 'amber' | 'green';

export interface Settings {
  lang: Lang;
  theme: ThemeMode;
  accent: Accent;
  retentionDays: number;
  hour12: boolean;
  arabicDigits: boolean;
}
