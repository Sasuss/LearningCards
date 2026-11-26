import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Flame, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const ICON = { size: 18, strokeWidth: 2.4 } as const;

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-card border border-line bg-surface p-0 text-ink`}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            <button className="btn-ghost btn-sm -mr-2 px-2" onClick={onClose} aria-label={t('common.close')}>
              <X {...ICON} />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 py-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="h-6 w-10 rounded-[5px] border border-line bg-sunken transition-colors peer-checked:border-pine peer-checked:bg-pine peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pine" />
        <span className="absolute top-1 left-1 h-4 w-4 rounded-[3px] bg-surface shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
      <span>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  name,
  stacked,
  single,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentOption<T>[];
  name: string;
  stacked?: boolean;
  /** Stacked options in one column (for narrow places). */
  single?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={
        stacked
          ? `grid gap-2 ${single ? '' : 'sm:grid-cols-2'}`
          : 'inline-flex flex-wrap rounded-md border border-line bg-sunken p-0.5'
      }
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <label
            key={o.value}
            className={
              stacked
                ? `cursor-pointer rounded-md border px-3 py-2.5 transition-colors ${
                    active ? 'border-pine bg-pine-soft' : 'border-line bg-surface hover:bg-sunken'
                  }`
                : `cursor-pointer rounded-[5px] px-3 py-1.5 text-sm font-semibold transition-colors ${
                    active ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                  }`
            }
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={active}
              onChange={() => onChange(o.value)}
            />
            {stacked ? (
              <>
                <span className="block font-semibold">{o.label}</span>
                {o.hint && <span className="mt-0.5 block text-sm text-muted">{o.hint}</span>}
              </>
            ) : (
              o.label
            )}
          </label>
        );
      })}
    </div>
  );
}

export function ProgressBar({ value, max, tone = 'pine', label }: { value: number; max: number; tone?: 'pine' | 'clay' | 'ochre'; label?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const color = tone === 'clay' ? 'bg-clay' : tone === 'ochre' ? 'bg-ochre' : 'bg-pine';
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-sm bg-sunken"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-label={label}
    >
      <div className={`h-full ${color} transition-[width] duration-300`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function GoalRing({ value, goal, size = 64 }: { value: number; goal: number; size?: number }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(1, value / goal) : 0;
  const done = value >= goal;
  // Starts empty and fills up, so the ring animates when it first appears.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--lc-sunken)" strokeWidth="7" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={done ? 'var(--lc-ochre)' : 'var(--lc-pine)'}
        strokeWidth="7"
        strokeDasharray={`${c * shown} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 700ms cubic-bezier(0.3, 0.8, 0.3, 1), stroke 300ms' }}
      />
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        fill="var(--lc-ink)"
        fontSize={size * 0.26}
        fontWeight="700"
      >
        {value}
      </text>
    </svg>
  );
}

export function StreakBadge({ days, active, compact }: { days: number; active: boolean; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-bold ${active ? 'text-clay' : 'text-muted'}`}
      title={t('streak.days', { count: days })}
    >
      <Flame size={compact ? 18 : 22} strokeWidth={2.4} fill={active ? 'currentColor' : 'none'} />
      <span className={compact ? 'text-base' : 'text-2xl'}>{days}</span>
      {!compact && <span className="text-sm font-semibold text-muted">{t('streak.label', { count: days })}</span>}
    </span>
  );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-3 text-pine">{icon}</div>
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      <div className="mt-2 max-w-md text-muted">{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-3xl font-semibold tracking-tight break-words">{title}</h1>
        {subtitle && <div className="mt-1 text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'pine' | 'sky' | 'clay' }) {
  const color = tone === 'pine' ? 'text-pine' : tone === 'sky' ? 'text-sky' : tone === 'clay' ? 'text-clay' : 'text-ink';
  return (
    <div>
      <div className={`text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-sm text-muted">{label}</div>
    </div>
  );
}
