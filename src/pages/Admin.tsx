import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { isDemo } from '../lib/supabase';
import { Button, Field, Spinner, TopBar, cx, inputCls } from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import Logo from '../components/Logo';
import NewBatchSheet from '../components/NewBatchSheet';
import TodayTab from './admin/TodayTab';
import BatchesTab from './admin/BatchesTab';
import ShopTab from './admin/ShopTab';
import CustomersTab from './admin/CustomersTab';
import ReportsTab from './admin/ReportsTab';
import SettingsTab from './admin/SettingsTab';
import type { Batch } from '../types/database';

type Tab = 'today' | 'batches' | 'shop' | 'customers' | 'reports' | 'settings';
type Auth = 'loading' | 'out' | 'denied' | 'in';
const TABS: [Tab, IconName, string][] = [
  ['today', 'spark', 'Idag'], ['batches', 'calendar', 'Utlämningar'], ['shop', 'cart', 'Gårdsbutik'], ['customers', 'clipboard', 'Kunder'], ['reports', 'chart', 'Ekonomi'],
];

export default function Admin() {
  const [auth, setAuth] = useState<Auth>('loading');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const TAB_KEYS = ['today', 'batches', 'shop', 'customers', 'reports', 'settings'];
  const tab = (TAB_KEYS.includes(params.get('v') ?? '') ? params.get('v') : 'today') as Tab;
  const open = tab === 'batches' && params.get('b') ? { id: params.get('b')!, sub: params.get('s') ?? undefined } : null;
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [newBatch, setNewBatch] = useState(false);

  const check = useCallback(async () => {
    const s = await api.getSession();
    if (!s) return setAuth('out');
    setAuth((await api.isAdmin()) ? 'in' : 'denied');
  }, []);
  useEffect(() => { void check(); }, [check]);

  const loadBatches = useCallback(async () => { setBatches(await api.listBatches()); }, []);
  useEffect(() => { if (auth === 'in') void loadBatches(); }, [auth, loadBatches]);

  // Varje vy får en egen post i historiken: bakåtknapp och bakåtsvep tar dig tillbaka i appen
  const go = (p: Record<string, string>, replace = false) => { setParams(p, { replace }); window.scrollTo({ top: 0 }); };
  const setTab = (t: Tab) => { if (t !== tab || open) go(t === 'today' ? {} : { v: t }); else window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const openBatch = (id: string, sub?: string) => go(sub ? { v: 'batches', b: id, s: sub } : { v: 'batches', b: id });

  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api.signIn(email, pw); await check(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Inloggningen misslyckades'); }
    finally { setBusy(false); }
  }
  const logout = async () => { await api.signOut(); setAuth('out'); };

  if (auth === 'loading') return <><TopBar subtitle="Admin" /><Spinner /></>;

  if (auth !== 'in') {
    return (
      <div className="grid min-h-dvh place-items-center px-4 py-10">
        <div className="fade-in w-full max-w-sm">
          <div className="text-center">
            <Logo className="mx-auto h-24 w-24" />
            <h1 className="mt-4 font-serif text-3xl font-semibold">Gårdsbutiken</h1>
            <p className="mt-1 text-sm text-ink/55">Logga in för att hantera bokningar, kassa och utlämning</p>
          </div>
          <form onSubmit={login} className="mt-6 space-y-3.5 rounded-3xl border border-line bg-white p-6 shadow-soft">
            {auth === 'denied' && (
              <div className="rounded-xl border border-honey/25 bg-honey-soft p-3 text-sm text-honey">
                Kontot saknar behörighet. Lägg till användarens id i <code>varmanshult_admins</code>.{' '}
                <button type="button" onClick={logout} className="font-semibold underline">Logga ut</button>
              </div>
            )}
            <Field label="E-post"><input required type="email" autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Lösenord"><input required type="password" autoComplete="current-password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
            {err && <div className="rounded-xl border border-terracotta/25 bg-terracotta-soft p-3 text-sm font-medium text-terracotta">{err}</div>}
            <Button type="submit" disabled={busy} className="w-full">{busy ? 'Loggar in…' : 'Logga in'}</Button>
            {isDemo && <p className="text-center text-xs text-ink/50">Demoläge: valfri e-post och lösenord fungerar.</p>}
          </form>
          <Link to="/" className="mt-4 block text-center text-sm text-ink/55 hover:text-ink">← Till kundsidan</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh pb-28 sm:pb-10">
      <TopBar subtitle="Admin" right={
        <div className="flex items-center gap-1">
          <Link to="/" className="hidden rounded-xl px-3 py-2 text-sm font-semibold text-ink/60 hover:bg-sand hover:text-ink sm:block">Kundsidan</Link>
          <button onClick={() => setTab('settings')} aria-label="Inställningar" className={cx('grid h-10 w-10 place-items-center rounded-xl hover:bg-sand', tab === 'settings' ? 'bg-sand text-ink' : 'text-ink/60')}><Icon name="gear" /></button>
          <button onClick={logout} aria-label="Logga ut" className="grid h-10 w-10 place-items-center rounded-xl text-ink/60 hover:bg-sand hover:text-ink"><Icon name="logout" /></button>
        </div>
      } />

      <div className="sticky top-16 z-30 hidden border-b border-line bg-linen/90 backdrop-blur-md sm:block">
        <nav className="mx-auto flex max-w-5xl gap-1 px-4 py-2">
          {TABS.map(([k, ic, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={cx('flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition', tab === k ? 'bg-forest text-white shadow-sm' : 'text-ink/60 hover:bg-sand hover:text-ink')}>
              <Icon name={ic} className="h-4 w-4" />{l}
            </button>
          ))}
        </nav>
      </div>

      <main className="mx-auto max-w-5xl px-4 pt-5">
        {!batches ? <Spinner /> : (
          <>
            {tab === 'today' && <TodayTab batches={batches} openBatch={openBatch} goto={setTab} onNewBatch={() => setNewBatch(true)} />}
            {tab === 'batches' && <BatchesTab batches={batches} openId={open?.id ?? null} initialSub={open?.sub} setOpenId={(id) => (id ? openBatch(id) : go({ v: 'batches' }))}
              onSub={(s) => open && setParams({ v: 'batches', b: open.id, s }, { replace: true })} reload={loadBatches} />}
            {tab === 'shop' && <ShopTab batches={batches} />}
            {tab === 'customers' && <CustomersTab />}
            {tab === 'reports' && <ReportsTab onOpenBatch={(id) => openBatch(id, 'stats')} />}
            {tab === 'settings' && <SettingsTab batches={batches} />}
          </>
        )}
      </main>

      {newBatch && batches && <NewBatchSheet batches={batches.filter((b) => b.kind !== 'shop')} onClose={() => setNewBatch(false)} onCreated={async (b) => { setNewBatch(false); await loadBatches(); openBatch(b.id, 'products'); }} />}

      <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden">
        <div className="mx-auto grid max-w-5xl grid-cols-5">
          {TABS.map(([k, ic, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={cx('flex min-h-[64px] flex-col items-center justify-center gap-1 text-[10.5px] font-semibold transition', tab === k ? 'text-forest' : 'text-ink/45')}>
              <span className={cx('grid h-8 w-12 place-items-center rounded-full transition', tab === k && 'bg-forest-soft')}><Icon name={ic} /></span>{l}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
