import { useEffect, useRef, useState } from 'react';
import { cx } from './ui';
import { Icon } from './icons';

// Instagram-flöde via Behold.so (https://behold.so). Sätt VITE_INSTAGRAM_FEED_URL i .env.
// Utan flöde visas ett "Följ oss"-kort som länkar till profilen.
const HANDLE = 'varmanshultgard';
const PROFILE = `https://www.instagram.com/${HANDLE}/`;
const FEED = import.meta.env.VITE_INSTAGRAM_FEED_URL as string | undefined;

interface Post { id: string; url: string; img: string; caption: string; video: boolean }

interface BeholdPost {
  id: string; permalink: string; mediaType?: string; mediaUrl?: string; thumbnailUrl?: string;
  caption?: string; prunedCaption?: string;
  sizes?: { medium?: { mediaUrl?: string }; large?: { mediaUrl?: string } };
}

function normalize(data: unknown): Post[] {
  const list = (Array.isArray(data) ? data : (data as { posts?: unknown[] })?.posts ?? []) as BeholdPost[];
  return list
    .map((p) => {
      const video = p.mediaType === 'VIDEO';
      const img = p.sizes?.medium?.mediaUrl ?? p.sizes?.large?.mediaUrl ?? (video ? p.thumbnailUrl : p.mediaUrl) ?? p.thumbnailUrl ?? '';
      return { id: p.id, url: p.permalink, img, caption: p.prunedCaption ?? p.caption ?? '', video };
    })
    .filter((p) => p.img && p.url)
    .slice(0, 12);
}

function InstaGlyph({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function InstagramCarousel() {
  const [posts, setPosts] = useState<Post[] | null>(FEED ? null : []);
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  useEffect(() => {
    if (!FEED) return;
    let alive = true;
    fetch(FEED).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => alive && setPosts(normalize(d))).catch(() => alive && setPosts([]));
    return () => { alive = false; };
  }, []);

  const onScroll = () => {
    const el = track.current; if (!el) return;
    setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
  };
  useEffect(onScroll, [posts]);
  const go = (dir: 1 | -1) => { const el = track.current; if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' }); };

  const header = (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        <h2 className="font-serif text-2xl font-semibold">Från gården</h2>
        <a href={PROFILE} target="_blank" rel="noreferrer" className="text-sm font-medium text-ink/55 hover:text-forest">@{HANDLE} på Instagram</a>
      </div>
      {posts && posts.length > 0 && (
        <div className="hidden gap-2 sm:flex">
          {([-1, 1] as const).map((d) => (
            <button key={d} onClick={() => go(d)} disabled={d === -1 ? edge.start : edge.end} aria-label={d === -1 ? 'Föregående' : 'Nästa'}
              className="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-ink/70 shadow-sm transition hover:text-ink disabled:opacity-30">
              <Icon name="arrow" className={cx('h-4 w-4', d === -1 && 'rotate-180')} />
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // Laddar
  if (posts === null) {
    return (
      <section>{header}
        <div className="flex gap-3 overflow-hidden">{[0, 1, 2, 3].map((i) => <div key={i} className="aspect-square w-[70%] shrink-0 animate-pulse rounded-2xl bg-sand sm:w-[32%]" />)}</div>
      </section>
    );
  }

  // Inget flöde: följ-kort
  if (posts.length === 0) {
    return (
      <section>
        <a href={PROFILE} target="_blank" rel="noreferrer"
          className="group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-line bg-white p-5 shadow-soft transition hover:shadow-lifted sm:p-6">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-ochre-soft" />
          <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#F2B25C] via-[#D8577A] to-[#7A4FC2] text-white shadow-sm">
            <InstaGlyph className="h-7 w-7" />
          </span>
          <div className="relative min-w-0 flex-1">
            <div className="font-serif text-xl font-semibold leading-tight">Följ livet på gården</div>
            <div className="text-sm text-ink/60">Lamm, höns och nyheter om nästa utlämning på <b className="text-ink/80">@{HANDLE}</b></div>
          </div>
          <span className="relative hidden shrink-0 items-center gap-1.5 rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white transition group-hover:bg-ink/90 sm:inline-flex">
            Följ oss <Icon name="arrow" className="h-4 w-4" />
          </span>
        </a>
      </section>
    );
  }

  return (
    <section>
      {header}
      <div className="relative">
        <div ref={track} onScroll={onScroll}
          className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-1">
          {posts.map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer"
              className="group relative aspect-square w-[72%] shrink-0 snap-start overflow-hidden rounded-2xl border border-line bg-sand shadow-soft sm:w-[calc((100%-1.5rem)/3)] lg:w-[calc((100%-2.25rem)/4)]">
              <img src={p.img} alt={p.caption.slice(0, 120) || 'Inlägg från Värmanshult Gård'} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />
              {p.video && <span className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full bg-ink/60 text-white"><svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>}
              {p.caption && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/80 via-ink/40 to-transparent p-3 pt-10 text-[13px] leading-snug text-white opacity-0 transition group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                  <p className="line-clamp-2">{p.caption}</p>
                </div>
              )}
            </a>
          ))}
          <a href={PROFILE} target="_blank" rel="noreferrer"
            className="flex aspect-square w-[72%] shrink-0 snap-start flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-white text-center sm:w-[calc((100%-1.5rem)/3)] lg:w-[calc((100%-2.25rem)/4)]">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#F2B25C] via-[#D8577A] to-[#7A4FC2] text-white"><InstaGlyph className="h-6 w-6" /></span>
            <span className="font-serif text-lg font-semibold">Se fler på Instagram</span>
            <span className="text-sm text-ink/55">@{HANDLE}</span>
          </a>
        </div>
      </div>
    </section>
  );
}
