import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { isDemo } from '../../lib/supabase';
import { Button, Segmented, Spinner, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import { CategoriesView } from './ManageTab';
import type { Batch } from '../../types/database';

type View = 'categories' | 'mail';

const CRON_SQL = `-- Automatiska påminnelser varje dag kl 08.00 (kräver tilläggen pg_cron och pg_net i Supabase)
select cron.schedule('varmanshult-paminnelser', '0 7 * * *', $$
  select net.http_post(
    url := 'https://DITT-PROJEKT.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'DIN-HEMLIGA-NYCKEL'),
    body := '{"action":"daily"}'::jsonb
  );
$$);`;

export default function SettingsTab({ batches }: { batches: Batch[] }) {
  const [view, setView] = useState<View>('categories');
  const [batch, setBatch] = useState<Batch | null>(batches.find((b) => b.kind !== 'shop') ?? null);
  useEffect(() => { if (!batch) api.getShopBatch().then(setBatch).catch(() => {}); }, [batch]);

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Inställningar</h1>
      <Segmented value={view} onChange={setView} options={[['categories', 'Kategorier'], ['mail', 'Mejl & påminnelser']] as const} />
      {view === 'categories' && (batch ? <CategoriesView batch={batch} /> : <Spinner />)}
      {view === 'mail' && (
        <div className="space-y-3">
          <Card title="Mejl som skickas" icon="mail">
            <ul className="space-y-1.5 text-sm text-ink/75">
              <li>• <b>Påminnelse</b> dagen före utlämningen till alla som inte hämtat. Du kan också skicka manuellt under utlämningen → Mer.</li>
              <li>• <b>Väntelista</b>: när en slutsåld vara får lager igen trycker du "Skicka besked".</li>
              <li>• <b>Ny utlämning</b>: mejla alla prenumeranter när bokningen öppnar (utlämningen → Mer).</li>
              <li>• <b>Kvitto</b> med länk till kvittot online och "beställ samma igen".</li>
            </ul>
          </Card>
          <Card title="Så sätter du upp mejlen" icon="gear">
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink/75">
              <li>Skapa ett konto på resend.com och verifiera din domän.</li>
              <li>Sätt secrets i Supabase: <code className="rounded bg-sand px-1">RESEND_API_KEY</code>, <code className="rounded bg-sand px-1">RESEND_FROM_EMAIL</code>, <code className="rounded bg-sand px-1">SITE_URL</code>, <code className="rounded bg-sand px-1">SWISH_NUMBER</code> och <code className="rounded bg-sand px-1">CRON_SECRET</code>.</li>
              <li>Driftsätt funktionerna <code className="rounded bg-sand px-1">notify</code> och <code className="rounded bg-sand px-1">send-receipt</code>.</li>
              <li>För automatiska påminnelser: kör SQL:en nedan i SQL Editor (byt projektadress och nyckel).</li>
            </ol>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-ink p-3 text-[11px] leading-relaxed text-white/85">{CRON_SQL}</pre>
            <Button size="md" variant="secondary" className="mt-2" onClick={async () => { try { await navigator.clipboard.writeText(CRON_SQL); toast('SQL kopierad'); } catch { toast('Kunde inte kopiera', 'warn'); } }}><Icon name="copy" className="h-4 w-4" />Kopiera SQL</Button>
          </Card>
          {isDemo && <p className="text-xs text-ink/50">I demoläget skickas inga riktiga mejl.</p>}
        </div>
      )}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: Parameters<typeof Icon>[0]['name']; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-4 shadow-soft sm:p-5">
      <h3 className="mb-2.5 flex items-center gap-2 font-serif text-lg font-semibold"><span className="grid h-8 w-8 place-items-center rounded-lg bg-forest-soft text-forest"><Icon name={icon} className="h-4 w-4" /></span>{title}</h3>
      {children}
    </section>
  );
}
