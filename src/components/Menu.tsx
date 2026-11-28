import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Draws a divider line above this item. */
  divider?: boolean;
}

/**
 * Context menu. On narrow screens it becomes a bottom sheet with large touch targets
 * (one-hand friendly); on wider screens it is a popover anchored at (x, y).
 */
export function ContextMenu({
  x,
  y,
  items,
  onClose,
  title,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const sheet = typeof window !== 'undefined' && window.innerWidth < 640;

  useLayoutEffect(() => {
    if (sheet || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y, sheet]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const list = items.map((it, i) => (
    <div key={i}>
      {it.divider && <div className="my-1 h-px bg-line" />}
      <button
        type="button"
        disabled={it.disabled}
        onClick={() => {
          onClose();
          it.onClick();
        }}
        className={cn(
          'flex w-full items-center gap-3 px-4 text-start text-sm font-medium transition-colors',
          sheet ? 'h-14' : 'h-11',
          'hover:bg-surface2 active:bg-pc disabled:pointer-events-none disabled:opacity-35',
          it.danger ? 'text-danger' : 'text-ink',
        )}
      >
        <span className="flex h-5 w-5 items-center justify-center text-muted">{it.icon}</span>
        {it.label}
      </button>
    </div>
  ));

  return (
    <div className="fixed inset-0 z-50" onContextMenu={(e) => e.preventDefault()}>
      <div className={cn('absolute inset-0', sheet && 'anim-fade bg-black/40')} onPointerDown={onClose} />
      {sheet ? (
        <div className="anim-sheet absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-[28px] bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-2xl">
          <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-line" />
          {title && <div className="px-4 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</div>}
          {list}
        </div>
      ) : (
        <div
          ref={ref}
          className="anim-pop elev absolute min-w-56 overflow-hidden rounded-2xl border border-line bg-surface py-1"
          style={{ left: pos.left, top: pos.top }}
        >
          {list}
        </div>
      )}
    </div>
  );
}
