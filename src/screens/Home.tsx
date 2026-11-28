import { useMemo, useState } from 'react';
import {
  Copy,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../store';
import { AppBar, IconButton, PromptDialog, Snackbar } from '../components/ui';
import { ContextMenu } from '../components/Menu';
import { CreateTableDialog } from '../components/CreateTableDialog';
import { deleteTable, duplicateTable, listTrash, renameTable, restoreTable } from '../domain/ops';
import type { SheetTable } from '../domain/types';
import type { Route } from '../lib/router';

export function Home({ navigate }: { navigate: (r: Route) => void }) {
  const { t, data, commit, showToast, fmtNum, fmtDate } = useStore();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; table: SheetTable } | null>(null);
  const [renaming, setRenaming] = useState<SheetTable | null>(null);

  const alive = useMemo(() => data.tables.filter((tb) => tb.deletedAt === null), [data.tables]);
  const trashCount = useMemo(() => listTrash(data).length, [data]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? alive.filter((tb) => tb.name.toLowerCase().includes(q)) : alive;
    return list.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  }, [alive, query]);

  const doDelete = (tb: SheetTable) => {
    commit((d) => deleteTable(d, tb.id, Date.now()), { history: false });
    showToast(t('tableDeleted', { name: tb.name }), {
      label: t('undo'),
      run: () => commit((d) => restoreTable(d, tb.id, Date.now()), { history: false }),
    });
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col pb-28">
      <AppBar>
        <div className="flex flex-1 items-center gap-3 px-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary text-on-primary">
            <Table2 size={22} />
          </span>
          <div className="leading-tight">
            <h1 className="text-xl font-bold">{t('appName')}</h1>
            <p className="hidden text-xs text-muted sm:block">{t('tagline')}</p>
          </div>
        </div>
        <div className="relative">
          <IconButton label={t('trash')} onClick={() => navigate({ name: 'trash' })}>
            <Trash2 size={22} />
          </IconButton>
          {trashCount > 0 && (
            <span className="pointer-events-none absolute end-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-on-primary">
              {fmtNum(trashCount > 99 ? 99 : trashCount)}
            </span>
          )}
        </div>
        <IconButton label={t('settings')} onClick={() => navigate({ name: 'settings' })}>
          <SettingsIcon size={22} />
        </IconButton>
      </AppBar>

      <div className="px-4 pb-3 pt-1">
        <label className="flex h-14 items-center gap-3 rounded-full bg-surface2 px-5 focus-within:ring-2 focus-within:ring-primary/40">
          <Search size={20} className="text-muted" />
          <input
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
          />
          {query && (
            <button aria-label={t('close')} onClick={() => setQuery('')} className="text-muted">
              <X size={20} />
            </button>
          )}
        </label>
      </div>

      {alive.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
      ) : filtered.length === 0 ? (
        <p className="px-6 py-16 text-center text-muted">{t('noResults', { q: query.trim() })}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 px-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((tb, i) => (
            <li
              key={tb.id}
              className="anim-card elev group relative rounded-3xl border border-line bg-surface transition hover:border-primary/50"
              style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
            >
              <button
                onClick={() => navigate({ name: 'table', id: tb.id })}
                className="block w-full rounded-3xl p-5 pe-14 text-start"
                aria-label={`${t('open')} ${tb.name}`}
              >
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-pc text-on-pc">
                  <Table2 size={22} />
                </div>
                <div dir="auto" className="truncate text-lg font-semibold">
                  {tb.name}
                </div>
                <div className="mt-1 text-sm text-muted">
                  {t('rowsColsCount', {
                    rows: fmtNum(tb.rows.length),
                    cols: fmtNum(tb.columns.filter((c) => !c.isDate).length),
                  })}
                </div>
                <div className="mt-0.5 text-xs text-muted">{t('modified', { date: fmtDate(tb.updatedAt) })}</div>
              </button>
              <IconButton
                label={t('more')}
                className="absolute end-2 top-2"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ x: document.dir === 'rtl' ? r.left : r.right - 224, y: r.bottom, table: tb });
                }}
              >
                <MoreVertical size={20} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <button
        onClick={() => setCreating(true)}
        className="elev fixed bottom-6 end-6 z-30 flex h-16 items-center gap-3 rounded-[22px] bg-primary px-6 text-base font-semibold text-on-primary transition active:scale-95"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        <Plus size={24} />
        {t('createTable')}
      </button>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.table.name}
          onClose={() => setMenu(null)}
          items={[
            { label: t('open'), icon: <Table2 size={18} />, onClick: () => navigate({ name: 'table', id: menu.table.id }) },
            { label: t('rename'), icon: <Pencil size={18} />, onClick: () => setRenaming(menu.table) },
            {
              label: t('duplicate'),
              icon: <Copy size={18} />,
              onClick: () =>
                commit(
                  (d) => duplicateTable(d, menu.table.id, t('copySuffix', { name: menu.table.name }), Date.now()),
                  { history: false },
                ),
            },
            { label: t('delete'), icon: <Trash2 size={18} />, danger: true, divider: true, onClick: () => doDelete(menu.table) },
          ]}
        />
      )}
      {creating && (
        <CreateTableDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate({ name: 'table', id })}
        />
      )}
      {renaming && (
        <PromptDialog
          title={t('rename')}
          label={t('tableName')}
          initial={renaming.name}
          submitLabel={t('save')}
          onClose={() => setRenaming(null)}
          onSubmit={(v) => commit((d) => renameTable(d, renaming.id, v, Date.now()), { history: false })}
        />
      )}
      <Snackbar bottomOffset={104} />
    </div>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 py-16 text-center">
      <svg width="180" height="150" viewBox="0 0 180 150" fill="none" aria-hidden className="mb-6">
        <rect x="14" y="22" width="152" height="106" rx="16" className="fill-surface2" />
        <rect x="14" y="22" width="152" height="26" rx="14" className="fill-pc" />
        <path d="M14 48h152M14 74h152M14 100h152M64 22v106M114 22v106" className="stroke-line" strokeWidth="2" />
        <rect x="70" y="80" width="38" height="14" rx="4" className="fill-primary" opacity="0.85" />
        <circle cx="150" cy="30" r="16" className="fill-primary" />
        <path d="M150 23v14M143 30h14" stroke="white" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 max-w-xs text-sm leading-6 text-muted">{body}</p>
    </div>
  );
}
