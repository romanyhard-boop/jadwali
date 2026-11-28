import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../utils/cn';
import { useStore } from '../store';

// ───────────── buttons ─────────────
export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cn(
        'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink transition-colors',
        'hover:bg-surface2 active:bg-pc disabled:pointer-events-none disabled:opacity-35',
        className,
      )}
    >
      {children}
    </button>
  );
}

type Variant = 'filled' | 'tonal' | 'text' | 'danger';
export function Button({
  variant = 'filled',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    filled: 'bg-primary text-on-primary hover:brightness-110',
    tonal: 'bg-pc text-on-pc hover:brightness-95',
    text: 'text-primary hover:bg-pc/60',
    danger: 'bg-danger text-white hover:brightness-110 dark:text-black',
  };
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        'inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition active:scale-[0.98]',
        'disabled:pointer-events-none disabled:opacity-40',
        styles[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

// ───────────── dialogs ─────────────
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="anim-fade absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'anim-pop relative flex max-h-[92dvh] w-full flex-col rounded-t-[28px] bg-surface text-ink shadow-2xl sm:rounded-[28px]',
          wide ? 'sm:max-w-lg' : 'sm:max-w-sm',
        )}
      >
        <div className="px-6 pb-2 pt-6 text-xl font-semibold">{title}</div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-2">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-4 pb-4 pt-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useStore();
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'filled'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="pb-2 text-sm leading-6 text-muted">{body}</p>
    </Dialog>
  );
}

export function PromptDialog({
  title,
  label,
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial: string;
  submitLabel: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useStore();
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = () => {
    if (!value.trim()) return;
    onSubmit(value.trim());
    onClose();
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button onClick={submit} disabled={!value.trim()}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <TextField
        label={label}
        value={value}
        inputRef={ref}
        onChange={setValue}
        onEnter={submit}
        maxLength={80}
      />
    </Dialog>
  );
}

export function TextField({
  label,
  value,
  onChange,
  onEnter,
  inputRef,
  type = 'text',
  maxLength,
  min,
  max,
  inputMode,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  type?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  inputMode?: 'numeric' | 'text';
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block px-1 text-xs font-medium text-muted">{label}</span>
      <input
        ref={inputRef}
        dir="auto"
        type={type}
        value={value}
        min={min}
        max={max}
        inputMode={inputMode}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="h-12 w-full rounded-2xl border border-line bg-app px-4 text-base text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
      />
    </label>
  );
}

// ───────────── snackbar ─────────────
export function Snackbar({ bottomOffset = 16 }: { bottomOffset?: number }) {
  const { toast, dismissToast } = useStore();
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(dismissToast, toast.onAction ? 7000 : 3500);
    return () => window.clearTimeout(id);
  }, [toast, dismissToast]);
  if (!toast) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-3"
      style={{ bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom))` }}
    >
      <div
        key={toast.id}
        role="status"
        className="anim-snack pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl bg-ink py-1 ps-4 pe-1 text-sm text-app shadow-xl"
      >
        <span className="flex-1 py-3">{toast.message}</span>
        {toast.onAction && (
          <button
            className="h-11 rounded-full px-4 font-semibold text-[#b9b6ff] dark:text-[#4338ca]"
            onClick={() => {
              toast.onAction?.();
              dismissToast();
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        <button aria-label="close" className="flex h-11 w-11 items-center justify-center rounded-full opacity-70 hover:opacity-100" onClick={dismissToast}>
          <X size={18} />
        </button>
      </div>
    </div>
  );
}

// ───────────── form controls ─────────────
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-11 min-w-[4.5rem] rounded-full border px-4 text-sm font-medium transition',
            o.value === value
              ? 'border-transparent bg-pc text-on-pc'
              : 'border-line text-ink hover:bg-surface2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="flex h-12 w-12 shrink-0 items-center justify-center"
    >
      <span
        className={cn(
          'flex h-6 w-6 items-center justify-center rounded-md border-2 transition',
          checked ? 'border-primary bg-primary text-on-primary' : 'border-muted',
        )}
      >
        {checked && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12l5 5L20 7" />
          </svg>
        )}
      </span>
    </button>
  );
}

export function AppBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex min-h-16 items-center gap-1 bg-app/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur',
        className,
      )}
    >
      {children}
    </header>
  );
}
