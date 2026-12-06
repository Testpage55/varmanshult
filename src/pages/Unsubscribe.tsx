import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { Button, Spinner, TopBar } from '../components/ui';
import { Icon } from '../components/icons';

export default function Unsubscribe() {
  const [params] = useSearchParams();
  const [state, setState] = useState<'loading' | 'ok' | 'fail'>('loading');
  useEffect(() => {
    const t = params.get('t');
    if (!t) { setState('fail'); return; }
    api.unsubscribe(t).then((ok) => setState(ok ? 'ok' : 'fail')).catch(() => setState('fail'));
  }, [params]);
  return (
    <div className="min-h-dvh"><TopBar />
      <main className="mx-auto max-w-md px-4 pt-10 text-center">
        {state === 'loading' ? <Spinner /> : (
          <div className="rounded-3xl border border-line bg-white p-7 shadow-soft">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-forest-soft text-forest"><Icon name={state === 'ok' ? 'check' : 'x'} className="h-7 w-7" /></div>
            <h1 className="mt-3 font-serif text-2xl font-semibold">{state === 'ok' ? 'Du är avregistrerad' : 'Länken fungerade inte'}</h1>
            <p className="mt-1 text-sm text-ink/60">{state === 'ok' ? 'Du får inga fler mejl om nya utlämningar. Välkommen tillbaka när du vill!' : 'Den kan vara gammal eller redan använd.'}</p>
            <Link to="/"><Button className="mt-5 w-full">Till butiken</Button></Link>
          </div>
        )}
      </main>
    </div>
  );
}
