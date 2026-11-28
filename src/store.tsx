// Application store (the "ViewModel" layer): holds data + settings, undo/redo history,
// debounced auto-save to localStorage, toasts and i18n/format helpers.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { dictionaries, type Key } from './i18n';
import type { AppData, Settings } from './domain/types';
import { emptyData, purgeExpired } from './domain/ops';
import { formatDate, formatDateTime, localizeDigits } from './lib/format';

// ───────────── persistence & migrations ─────────────
const DATA_KEY = 'smartsheets.data';
const SETTINGS_KEY = 'smartsheets.settings';
const PURGE_KEY = 'smartsheets.lastPurge';
/** Bump when the stored shape changes and add a step to `migrate`. */
export const SCHEMA_VERSION = 2;
const SAVE_DEBOUNCE_MS = 500;
const HISTORY_LIMIT = 100;

interface Envelope {
  version: number;
  data: unknown;
}

/** Upgrades older stored shapes to the current one, step by step. */
export function migrate(env: Envelope): AppData {
  let d = (env.data ?? {}) as AppData;
  let v = env.version;
  if (v < 2) {
    // v1 → v2: soft-delete markers and trash list became mandatory.
    d = {
      tables: (d.tables ?? []).map((t) => ({ ...t, deletedAt: t.deletedAt ?? null })),
      trash: d.trash ?? [],
    };
    v = 2;
  }
  return d;
}

function loadData(): AppData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) return emptyData();
    return migrate(JSON.parse(raw) as Envelope);
  } catch {
    return emptyData();
  }
}

const defaultSettings = (): Settings => ({
  lang: typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en',
  theme: 'system',
  accent: 'indigo',
  retentionDays: 30,
  hour12: false,
  arabicDigits: false,
});

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...defaultSettings(), ...JSON.parse(raw) } : defaultSettings();
  } catch {
    return defaultSettings();
  }
}

// ───────────── context ─────────────
export interface Toast {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

type SaveState = 'saved' | 'saving';
type Vars = Record<string, string | number>;

interface Store {
  data: AppData;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Applies a pure transformation; recorded in undo history unless `history:false`. */
  commit: (fn: (d: AppData) => AppData, opts?: { history?: boolean }) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  resetHistory: () => void;
  runPurge: () => number;
  toast: Toast | null;
  showToast: (message: string, action?: { label: string; run: () => void }) => void;
  dismissToast: () => void;
  saveState: SaveState;
  t: (key: Key, vars?: Vars) => string;
  fmtNum: (n: number | string) => string;
  fmtDateTime: (ts: number) => string;
  fmtDate: (ts: number) => string;
  dir: 'rtl' | 'ltr';
}

const Ctx = createContext<Store | null>(null);

export const useStore = (): Store => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
};

interface Snapshot {
  data: AppData;
  past: AppData[];
  future: AppData[];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot>(() => ({ data: loadData(), past: [], future: [] }));
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [toast, setToast] = useState<Toast | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const toastId = useRef(0);
  const dataRef = useRef(snap.data);
  dataRef.current = snap.data;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // ── auto-save (debounced) ──
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setSaveState('saving');
    const write = () => {
      try {
        localStorage.setItem(DATA_KEY, JSON.stringify({ version: SCHEMA_VERSION, data: dataRef.current }));
      } catch {
        /* storage full / unavailable – keep working in memory */
      }
    };
    const id = window.setTimeout(() => {
      write();
      setSaveState('saved');
    }, SAVE_DEBOUNCE_MS);
    // flush if the page is hidden before the debounce fires (rotation, app switch, close)
    const flush = () => {
      window.clearTimeout(id);
      write();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [snap.data]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  const dismissToast = useCallback(() => setToast(null), []);

  const showToast = useCallback<Store['showToast']>((message, action) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message, actionLabel: action?.label, onAction: action?.run });
  }, []);

  const commit = useCallback<Store['commit']>((fn, opts) => {
    const record = opts?.history !== false;
    setToast(null); // any new change supersedes the previous "Undo" snackbar
    setSnap((prev) => {
      const next = fn(prev.data);
      if (next === prev.data) return prev;
      return {
        data: next,
        past: record ? [...prev.past.slice(-(HISTORY_LIMIT - 1)), prev.data] : prev.past,
        future: record ? [] : prev.future,
      };
    });
  }, []);

  const undo = useCallback(() => {
    setToast(null);
    setSnap((p) =>
      p.past.length === 0
        ? p
        : { data: p.past[p.past.length - 1], past: p.past.slice(0, -1), future: [p.data, ...p.future] },
    );
  }, []);

  const redo = useCallback(() => {
    setToast(null);
    setSnap((p) =>
      p.future.length === 0
        ? p
        : { data: p.future[0], past: [...p.past, p.data], future: p.future.slice(1) },
    );
  }, []);

  const resetHistory = useCallback(() => setSnap((p) => (p.past.length || p.future.length ? { ...p, past: [], future: [] } : p)), []);

  /** Permanently deletes expired Trash items (also driven by a periodic timer in <App/>). */
  const runPurge = useCallback(() => {
    const res = purgeExpired(dataRef.current, settingsRef.current.retentionDays, Date.now());
    localStorage.setItem(PURGE_KEY, String(Date.now()));
    if (res.purged > 0) setSnap({ data: res.data, past: [], future: [] });
    return res.purged;
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);

  const dict = dictionaries[settings.lang];
  const t = useCallback<Store['t']>(
    (key, vars) => {
      let s: string = dict[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
      return s;
    },
    [dict],
  );

  const value = useMemo<Store>(
    () => ({
      data: snap.data,
      settings,
      updateSettings,
      commit,
      undo,
      redo,
      canUndo: snap.past.length > 0,
      canRedo: snap.future.length > 0,
      resetHistory,
      runPurge,
      toast,
      showToast,
      dismissToast,
      saveState,
      t,
      fmtNum: (n) => localizeDigits(String(n), settings.arabicDigits),
      fmtDateTime: (ts) =>
        formatDateTime(ts, {
          hour12: settings.hour12,
          arabicDigits: settings.arabicDigits,
          am: dict.am,
          pm: dict.pm,
        }),
      fmtDate: (ts) => formatDate(ts, settings.arabicDigits),
      dir: settings.lang === 'ar' ? 'rtl' : 'ltr',
    }),
    [snap, settings, updateSettings, commit, undo, redo, resetHistory, runPurge, toast, showToast, dismissToast, saveState, t, dict],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const PURGE_STORAGE_KEY = PURGE_KEY;
