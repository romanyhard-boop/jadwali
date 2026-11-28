import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Columns3,
  RotateCcw,
  Rows3,
  SquareDashed,
  Table2,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useStore } from '../store';
import { AppBar, Button, Checkbox, ConfirmDialog, IconButton, Snackbar } from '../components/ui';
import { emptyTrash, listTrash, purgeEntries, remainingDays, restoreEntries } from '../domain/ops';
import type { TrashEntry, TrashKind } from '../domain/types';
import { cn } from '../utils/cn';

const GROUPS: { kind: TrashKind; icon: LucideIcon; label: 'tables' | 'rows' | 'columns' | 'cells' }[] = [
  { kind: 'table', icon: Table2, label: 'tables' },
  { kind: 'row', icon: Rows3, label: 'rows' },
  { kind: 'column', icon: Columns3, label: 'columns' },
  { kind: 'cell', icon: SquareDashed, label: 'cells' },
];

export function Trash({ back }: { back: () => void }) {
  const { t, data, commit, settings, fmtNum, fmtDate, showToast } = useStore();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<'empty' | 'selected' | null>(null);
  const now = Date.now();

  const entries = useMemo(() => listTrash(data), [data]);
  const grouped = useMemo(
    () => GROUPS.map((g) => ({ ...g, items: entries.filter((e) => e.kind === g.kind) })).filter((g) => g.items.length),
    [entries],
  );
  // drop selections for entries that no longer exist
  const sel = useMemo(() => [...selected].filter((k) => entries.some((e) => e.key === k)), [selected, entries]);

  const toggle = (key: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });

  const restore = (keys: string[]) => {
    const res = restoreEntries(data, keys, Date.now());
    commit(() => res.data, { history: false });
    setSelected(new Set());
    const msg = t('restoredN', { n: fmtNum(res.restored) });
    showToast(res.autoRestoredTables.length ? `${msg} · ${t('alsoRestoredTable', { name: res.autoRestoredTables.join('، ') })}` : msg);
  };

  const confirmPurge = () => {
    if (confirm === 'empty') {
      commit((d) => emptyTrash(d), { history: false });
      showToast(t('trashEmptied'));
    } else {
      const n = sel.length;
      commit((d) => purgeEntries(d, sel), { history: false });
      showToast(t('purgedN', { n: fmtNum(n) }));
    }
    setSelected(new Set());
  };

  const describe = (e: TrashEntry): { title: string; sub: string } => {
    switch (e.kind) {
      case 'table':
        return {
          title: e.preview || t('untitled'),
          sub: t('rowsColsCount', { rows: fmtNum(e.count ?? 0), cols: fmtNum(e.cols ?? 0) }),
        };
      case 'row':
        return {
          title: `${t('rowPosition', { n: fmtNum(e.position ?? 0) })} — ${e.preview || t('emptyRow')}`,
          sub: t('fromTable', { name: e.tableName }),
        };
      case 'column':
        return {
          title: `${t('columnPosition', { n: fmtNum(e.position ?? 0) })} — ${e.preview}`,
          sub: `${t('cellsCount', { n: fmtNum(e.count ?? 0) })} · ${t('fromTable', { name: e.tableName })}`,
        };
      default:
        return {
          title: e.preview,
          sub: `${t('cellsCount', { n: fmtNum(e.count ?? 0) })} · ${t('fromTable', { name: e.tableName })}`,
        };
    }
  };

  const allKeys = entries.map((e) => e.key);
  const selecting = sel.length > 0;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col pb-10">
      <AppBar className={cn(selecting && 'bg-pc')}>
        {selecting ? (
          <>
            <IconButton label={t('close')} onClick={() => setSelected(new Set())}>
              <X size={22} />
            </IconButton>
            <div className="flex-1 px-1 text-lg font-semibold">{t('selectedCount', { n: fmtNum(sel.length) })}</div>
            <Button variant="text" className="px-3" onClick={() => setSelected(new Set(sel.length === allKeys.length ? [] : allKeys))}>
              {sel.length === allKeys.length ? t('deselect') : t('selectAll')}
            </Button>
            <IconButton label={t('restore')} onClick={() => restore(sel)}>
              <RotateCcw size={22} />
            </IconButton>
            <IconButton label={t('deletePermanently')} className="text-danger" onClick={() => setConfirm('selected')}>
              <Trash2 size={22} />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton label={t('back')} onClick={back} className="rtl:rotate-180">
              <ArrowLeft size={22} />
            </IconButton>
            <h1 className="flex-1 px-1 text-xl font-bold">{t('trash')}</h1>
            {entries.length > 0 && (
              <Button variant="text" className="text-danger" onClick={() => setConfirm('empty')}>
                {t('emptyTrash')}
              </Button>
            )}
          </>
        )}
      </AppBar>

      <p className="mx-4 mb-2 rounded-2xl bg-surface2 px-4 py-3 text-sm text-muted">
        {t('retentionNote', { days: fmtNum(settings.retentionDays) })}
      </p>

      {entries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 py-20 text-center">
          <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-pc text-on-pc">
            <Trash2 size={42} />
          </div>
          <h2 className="text-xl font-bold">{t('trashEmpty')}</h2>
          <p className="mt-2 max-w-xs text-sm leading-6 text-muted">{t('trashEmptyBody')}</p>
        </div>
      ) : (
        grouped.map((g) => (
          <section key={g.kind} className="mt-3">
            <h2 className="flex items-center gap-2 px-5 pb-1 text-sm font-semibold text-muted">
              <g.icon size={16} />
              {t(g.label)} ({fmtNum(g.items.length)})
            </h2>
            <ul className="mx-4 overflow-hidden rounded-3xl border border-line bg-surface">
              {g.items.map((e, i) => {
                const d = describe(e);
                const days = remainingDays(e.deletedAt, settings.retentionDays, now);
                const isSel = selected.has(e.key);
                return (
                  <li
                    key={e.key}
                    className={cn(
                      'flex items-center gap-1 ps-1 pe-2 transition-colors',
                      i > 0 && 'border-t border-line',
                      isSel && 'bg-pc/60',
                    )}
                  >
                    <Checkbox checked={isSel} onChange={(v) => toggle(e.key, v)} label={d.title} />
                    <div className="min-w-0 flex-1 py-3">
                      <div dir="auto" className="truncate text-sm font-semibold text-start">
                        {d.title}
                      </div>
                      <div dir="auto" className="truncate text-xs text-muted text-start">
                        {d.sub}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                        <span>{t('deletedOn', { date: fmtDate(e.deletedAt) })}</span>
                        <span className={cn(days <= 3 && 'font-semibold text-danger')}>
                          {days === 0 ? t('expiresToday') : days === 1 ? t('dayLeft') : t('daysLeft', { n: fmtNum(days) })}
                        </span>
                      </div>
                    </div>
                    <IconButton label={t('restore')} onClick={() => restore([e.key])}>
                      <RotateCcw size={20} />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm === 'empty' ? t('emptyTrashTitle') : t('deletePermanentlyTitle')}
          body={
            confirm === 'empty'
              ? t('emptyTrashBody', { n: fmtNum(entries.length) })
              : t('deletePermanentlyBody', { n: fmtNum(sel.length) })
          }
          confirmLabel={confirm === 'empty' ? t('emptyTrash') : t('deletePermanently')}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={confirmPurge}
        />
      )}
      <Snackbar />
    </div>
  );
}
