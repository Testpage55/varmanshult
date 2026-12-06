import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isDemo } from '../lib/supabase';
import Logo from './Logo';
import { Icon } from './icons';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

/* ---------------- Button ---------------- */
type Variant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'success' | 'warn';
const variants: Record<Variant, string> = {
  primary: 'bg-forest text-white hover:bg-forest-hover shadow-sm',
  success: 'bg-forest text-white hover:bg-forest-hover shadow-sm',
  dark: 'bg-ink text-white hover:bg-ink/90 shadow-sm',
  secondary: 'bg-white text-ink border border-line hover:bg-linen',
  ghost: 'bg-transparent text-ink/70 hover:bg-sand hover:text-ink',
  danger: 'bg-terracotta-soft text-terracotta border border-terracotta/25 hover:bg-terracotta/15',
  warn: 'bg-honey-soft text-honey border border-honey/25',
};

export function Button({
  variant = 'primary', size = 'lg', className, ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[0.98] select-none',
        'disabled:pointer-events-none disabled:opacity-40',
        size === 'lg' ? 'min-h-[52px] px-5 text-[15px]' : size === 'md' ? 'min-h-[44px] px-4 text-sm' : 'min-h-[36px] px-3 text-xs',
        variants[variant], className,
      )}
    />
  );
}

/* ---------------- Badge ---------------- */
type Tone = 'gray' | 'blue' | 'sky' | 'green' | 'red' | 'amber' | 'ochre' | 'dark';
const tones: Record<Tone, string> = {
  gray: 'bg-sand text-ink/75',
  blue: 'bg-frost-soft text-frost',
  sky: 'bg-frost-soft text-frost',
  green: 'bg-forest-soft text-forest',
  red: 'bg-terracotta-soft text-terracotta',
  amber: 'bg-honey-soft text-honey',
  ochre: 'bg-ochre-soft text-ochre',
  dark: 'bg-ink text-white',
};
export function Badge({ children, tone = 'gray', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

/* ---------------- Card ---------------- */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-2xl border border-line bg-white p-4 shadow-soft', className)}>{children}</div>;
}

/* ---------------- Sheet (bottom sheet / modal) ---------------- */
export function Sheet({ title, subtitle, onClose, children, wide }: {
  title?: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean | 'xl';
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={cx('sheet-in flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-white shadow-lifted sm:rounded-3xl', wide === 'xl' ? 'sm:max-w-4xl' : wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line sm:hidden" />
        {title && (
          <div className="no-print flex items-start justify-between gap-3 px-5 pb-2 pt-3 sm:px-6 sm:pt-5">
            <div className="min-w-0">
              <h2 className="font-serif text-2xl font-semibold leading-tight">{title}</h2>
              {subtitle && <div className="mt-0.5 text-xs text-ink/60">{subtitle}</div>}
            </div>
            <button onClick={onClose} aria-label="Stäng" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-linen text-ink/70 hover:bg-sand">
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pb-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- Form ---------------- */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-ink/75">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink/50">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full min-h-[48px] rounded-xl border border-line bg-white px-3.5 text-[15px] text-ink placeholder:text-ink/35 transition focus:border-forest focus:outline-none focus:ring-4 focus:ring-forest/10';

/* ---------------- Segmented ---------------- */
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: readonly (readonly [T, ReactNode])[]; className?: string;
}) {
  return (
    <div className={cx('inline-flex rounded-xl border border-line bg-white p-1 shadow-sm', className)}>
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={cx('flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-semibold transition sm:px-4 sm:text-sm',
            value === v ? 'bg-forest text-white shadow-sm' : 'text-ink/65 hover:text-ink')}>{l}</button>
      ))}
    </div>
  );
}

/* ---------------- Layout ---------------- */
export function DemoBanner() {
  if (!isDemo) return null;
  return (
    <div className="no-print bg-honey-soft px-4 py-1.5 text-center text-[11px] font-medium text-honey">
      Demoläge · ingen databas kopplad, data sparas bara i den här webbläsaren
    </div>
  );
}

export function TopBar({ right, subtitle = 'Gårdsbutik' }: { right?: ReactNode; subtitle?: string }) {
  return (
    <>
      <DemoBanner />
      <header className="no-print sticky top-0 z-40 border-b border-line bg-linen/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-2.5 px-4">
          <Logo className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate font-serif text-[17px] font-semibold tracking-tight">Värmanshult Gård</div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-forest">{subtitle}</div>
          </div>
          {right}
        </div>
      </header>
    </>
  );
}
/** @deprecated använd TopBar */
export const Header = TopBar;

export function Spinner() {
  return <div className="mx-auto my-16 h-8 w-8 animate-spin rounded-full border-[3px] border-forest/15 border-t-forest" />;
}

export function Empty({ icon = 'box', title, text }: { icon?: Parameters<typeof Icon>[0]['name']; title: string; text?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white/60 px-6 py-12 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sand text-ink/50"><Icon name={icon} /></div>
      <div className="mt-3 font-serif text-lg font-semibold">{title}</div>
      {text && <p className="mt-1 text-sm text-ink/55">{text}</p>}
    </div>
  );
}

/* ---------------- Toast ---------------- */
type T = { id: number; msg: string; tone: 'ok' | 'warn' | 'err' };
let items: T[] = [];
let seq = 0;
let listeners: ((t: T[]) => void)[] = [];
const emit = () => listeners.forEach((l) => l(items));

export function toast(msg: string, tone: T['tone'] = 'ok') {
  const t = { id: ++seq, msg, tone };
  items = [...items, t]; emit();
  setTimeout(() => { items = items.filter((x) => x.id !== t.id); emit(); }, 3200);
}

export function Toaster() {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    listeners.push(setList);
    return () => { listeners = listeners.filter((l) => l !== setList); };
  }, []);
  return (
    <div className="no-print pointer-events-none fixed inset-x-4 bottom-28 z-[70] flex flex-col items-center gap-2 sm:bottom-8 sm:left-auto sm:right-8 sm:items-end">
      {list.map((t) => (
        <div key={t.id} className={cx('fade-in pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-white shadow-lifted',
          t.tone === 'ok' ? 'bg-ink' : t.tone === 'warn' ? 'bg-honey' : 'bg-terracotta')}>
          <span className={cx('h-2 w-2 shrink-0 rounded-full', t.tone === 'ok' ? 'bg-emerald-400' : 'bg-white')} />
          {t.msg}
        </div>
      ))}
    </div>
  );
}
