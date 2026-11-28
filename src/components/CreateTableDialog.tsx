import { useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { Button, Dialog, TextField } from './ui';
import { useStore } from '../store';
import { LIMITS, clamp, createTable } from '../domain/ops';

/** "Create table" dialog: name, rows, columns and optional header names. */
export function CreateTableDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t, commit, fmtNum, data } = useStore();
  const [name, setName] = useState('');
  const [rows, setRows] = useState('10');
  const [cols, setCols] = useState('4');
  const [showHeaders, setShowHeaders] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);

  const nRows = clamp(parseInt(rows, 10) || 1, 1, LIMITS.maxRows);
  const nCols = clamp(parseInt(cols, 10) || 1, 1, LIMITS.maxCols);

  const submit = () => {
    const spec = { name: name.trim() || t('untitled'), rows: nRows, cols: nCols, headers };
    // The dialog is modal, so `data` cannot change underneath us; compute the result up front
    // so we know the new table's id synchronously.
    const res = createTable(data, spec, Date.now());
    commit(() => res.data, { history: false });
    onCreated(res.id);
    onClose();
  };

  return (
    <Dialog
      wide
      title={t('newTable')}
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button onClick={submit}>{t('create')}</Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <TextField label={t('tableName')} value={name} onChange={setName} onEnter={submit} maxLength={LIMITS.maxNameLength} />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('rowsLabel')}
            type="number"
            inputMode="numeric"
            min={1}
            max={LIMITS.maxRows}
            value={rows}
            onChange={setRows}
          />
          <TextField
            label={t('colsLabel')}
            type="number"
            inputMode="numeric"
            min={1}
            max={LIMITS.maxCols}
            value={cols}
            onChange={setCols}
          />
        </div>
        <p className="px-1 text-xs text-muted">
          {t('limitsHint', { rows: fmtNum(LIMITS.maxRows), cols: fmtNum(LIMITS.maxCols) })}
        </p>
        <div className="flex items-start gap-2 rounded-2xl bg-pc px-3 py-3 text-xs leading-5 text-on-pc">
          <Info size={16} className="mt-0.5 shrink-0" />
          {t('dateColumnNote')}
        </div>

        <button
          type="button"
          onClick={() => setShowHeaders((s) => !s)}
          className="flex h-12 w-full items-center justify-between rounded-2xl px-3 text-start hover:bg-surface2"
          aria-expanded={showHeaders}
        >
          <span>
            <span className="block text-sm font-semibold">{t('columnNames')}</span>
            <span className="block text-xs text-muted">{t('columnNamesOptional')}</span>
          </span>
          <ChevronDown size={20} className={showHeaders ? 'rotate-180 transition' : 'transition'} />
        </button>
        {showHeaders && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Array.from({ length: nCols }, (_, i) => (
              <TextField
                key={i}
                label={t('columnN', { n: fmtNum(i + 1) })}
                value={headers[i] ?? ''}
                maxLength={40}
                onChange={(v) =>
                  setHeaders((h) => {
                    const next = h.slice();
                    next[i] = v;
                    return next;
                  })
                }
              />
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
