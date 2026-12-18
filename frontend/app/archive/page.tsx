'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { ARCHIVE_ITEMS, ArchiveItem } from '@/lib/demo';
import { Icon } from '@/components/icons';

// 05 — Archive · The Curved Shelf
// Layout mirrors the Figma frame (KHzL8bhPFvEavfYWVseXG8 → "05 — Archive · The Curved Shelf"):
// top bar 60px · left editorial column · 944px curved-shelf stage · provenance timeline · ink-bleed detail card.
// The shelf is interactive: drag to orbit, ← → / arrows / wheel to step, click a spine for its provenance,
// double-click or "Open dossier" for the full ink-bleed sheet. Motion uses GSAP (durations/eases matched to the
// Figma motion spec: shelf tween 0.72s power3.out, spine lift 0.42s, ink sheet clip 0.62s power3.out).

type BookStyle = { bg: string; fg: string; sub: string; rule: string; top: string; border: string; pages: string; pagesOpacity: number };
type BookLook = { cover: string[]; tag: string; sub: string; style: BookStyle };

// Spine treatments lifted from the Figma shelf: paper, mustard, cobalt, ink, seal (and a moss variant for the sixth colour token).
const SPINES: Record<string, BookStyle> = {
  paper: { bg: '#f5f2eb', fg: '#3e3a34', sub: '#6e675c', rule: '#d3cbbe', top: '#9a9387', border: '#b9b0a0', pages: '#d3cbbe', pagesOpacity: 0.7 },
  ochre: { bg: '#c9a227', fg: '#3e3a34', sub: '#6e675c', rule: '#d3cbbe', top: '#141414', border: '#141414', pages: '#d3cbbe', pagesOpacity: 0.7 },
  cobalt: { bg: '#1f3fb0', fg: '#f5f2eb', sub: '#d3cbbe', rule: '#3e3a34', top: '#c9a227', border: '#141414', pages: '#f5f2eb', pagesOpacity: 0.25 },
  ink: { bg: '#141414', fg: '#f5f2eb', sub: '#d3cbbe', rule: '#3e3a34', top: '#c9a227', border: '#141414', pages: '#f5f2eb', pagesOpacity: 0.25 },
  seal: { bg: '#a63c24', fg: '#f5f2eb', sub: '#d3cbbe', rule: '#3e3a34', top: '#f5f2eb', border: '#141414', pages: '#f5f2eb', pagesOpacity: 0.25 },
  moss: { bg: '#2f7a58', fg: '#f5f2eb', sub: '#cfe3d8', rule: '#1d4432', top: '#c9a227', border: '#141414', pages: '#f5f2eb', pagesOpacity: 0.25 },
};

const splitTitle = (title: string): string[] => {
  const words = title.split(' ');
  if (words.length <= 2) return words;
  // two balanced lines
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
};

const lookOf = (item: ArchiveItem): BookLook => {
  const style = SPINES[item.color] || SPINES.cobalt;
  const kindTag = /Statute/i.test(item.repo) ? 'SR' : 'RPT';
  return { cover: splitTitle(item.title), tag: `${kindTag} · ${item.tag.slice(0, 4).toUpperCase()}`, sub: `${item.year} · ${item.pages} pp`, style };
};

/** Halftone dot arc used behind the shelf in the Figma stage. */
function HalftoneArcs() {
  const dots: { x: number; y: number; r: number; c: string; o: number }[] = [];
  const cx = 760, cy = 150;
  for (let ring = 0; ring < 6; ring++) {
    const radius = 86 + ring * 34;
    const count = 20 + ring * 7;
    for (let k = 0; k < count; k++) {
      const a = Math.PI + (k / (count - 1)) * Math.PI; // upper half arc
      const r = 2.6 - ring * 0.24;
      dots.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius * 0.82, r, c: ring < 3 ? '#c9a227' : '#1f3fb0', o: ring < 3 ? 0.55 - ring * 0.1 : 0.42 - (ring - 3) * 0.07 });
    }
  }
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 944 544" aria-hidden preserveAspectRatio="xMidYMid slice">
      {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y - 34} r={d.r} fill={d.c} opacity={d.o} />)}
    </svg>
  );
}

/** Curved shelf: dark top surface, gold edge, soft shadow and floor line. */
function ShelfPlank() {
  return (
    <svg className="pointer-events-none absolute inset-x-0 bottom-[40px] h-[150px] w-full" viewBox="0 0 944 150" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="plankTop" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a2a2a" />
          <stop offset="1" stopColor="#141414" />
        </linearGradient>
        <linearGradient id="plankShadow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgba(20,20,20,0.28)" />
          <stop offset="1" stopColor="rgba(20,20,20,0)" />
        </linearGradient>
      </defs>
      {/* floor line + shadow */}
      <path d="M60 112 Q472 138 884 112 L884 126 Q472 152 60 126 Z" fill="url(#plankShadow)" />
      {/* curved shelf top */}
      <path d="M28 78 Q472 20 916 78 L916 96 Q472 40 28 96 Z" fill="url(#plankTop)" />
      {/* gold edge */}
      <path d="M28 78 Q472 20 916 78 L916 82 Q472 24 28 82 Z" fill="#c9a227" />
      {/* right end cap */}
      <path d="M916 78 Q472 20 28 78" fill="none" stroke="#141414" strokeWidth="2" />
      <rect x="28" y="82" width="4" height="16" rx="2" fill="#141414" />
      <rect x="912" y="82" width="4" height="16" rx="2" fill="#141414" />
    </svg>
  );
}

/** Ink bleed seal used in the detail card — concentric rings and § mark. */
function MergeSeal({ size = 295, glyph = '§' }: { size?: number; glyph?: string }) {
  return (
    <div className="pointer-events-none relative" style={{ width: size, height: size }} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="absolute rounded-full border" style={{ inset: i * 20, borderColor: i === 0 ? 'rgba(201,162,39,0.34)' : i === 1 ? 'rgba(201,162,39,0.26)' : i === 2 ? 'rgba(201,162,39,0.2)' : 'rgba(201,162,39,0.14)', borderWidth: i === 0 ? 2 : 1 }} />
      ))}
      <div className="halftone absolute inset-0 rounded-full opacity-[0.18] [mask-image:radial-gradient(circle,black_30%,transparent_72%)]" style={{ filter: 'invert(1)' }} />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="display text-[96px] leading-none text-mustard" style={{ fontWeight: 500, transform: 'translateY(-6px)' }}>{glyph}</span>
      </div>
      {Array.from({ length: 18 }).map((_, i) => {
        const a = (i / 18) * Math.PI * 2 + 0.4;
        const r = size * (0.34 + ((i * 37) % 10) * 0.016);
        return <span key={i} className="absolute rounded-full bg-mustard/50" style={{ width: 2 + (i % 3), height: 2 + (i % 2), left: size / 2 + Math.cos(a) * r, top: size / 2 + Math.sin(a) * r, opacity: 0.5 }} />;
      })}
    </div>
  );
}

/** Full-bleed dossier sheet (ink-bleed detail) opened from a spine. */
function DossierSheet({ item, index, onClose, onStep, onPick }: { item: ArchiveItem; index: number; onClose: () => void; onStep: (dir: 1 | -1) => void; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLDivElement>(null);
  const gsapRef = useRef<typeof import('gsap').gsap | null>(null);
  const book = lookOf(item);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const mod = await import('gsap');
      if (cancelled) return;
      const gsap = mod.gsap || (mod as unknown as { default: typeof mod.gsap }).default;
      gsapRef.current = gsap;
      if (gsap && ref.current) {
        gsap.fromTo(ref.current, { clipPath: 'inset(7% 7% 7% 7% round 28px)', opacity: 0 }, { clipPath: 'inset(0% 0% 0% 0% round 0px)', opacity: 1, duration: 0.62, ease: 'power3.out' });
        gsap.fromTo(ref.current.querySelectorAll('.dtl-in'), { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, delay: 0.16, ease: 'power3.out' });
        if (artRef.current) gsap.fromTo(artRef.current, { rotate: -5, scale: 0.92, opacity: 0 }, { rotate: -1.5, scale: 1, opacity: 1, duration: 0.75, delay: 0.2, ease: 'power3.out' });
      }
    })();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onStep(1);
      if (e.key === 'ArrowLeft') onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => { cancelled = true; window.removeEventListener('keydown', onKey); };
  }, [item.id, onClose, onStep]);

  const close = () => {
    const gsap = gsapRef.current;
    if (gsap && ref.current) gsap.to(ref.current, { clipPath: 'inset(6% 6% 6% 6% round 28px)', opacity: 0, duration: 0.3, ease: 'power2.in', onComplete: onClose });
    else onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto thin-scroll bg-[#0b1647]" role="dialog" aria-modal aria-label={`${item.title} dossier`}>
      <div ref={ref} className="relative min-h-full overflow-hidden" style={{ background: 'radial-gradient(circle at 28% 22%, #2a52d8 0%, #1a35a6 42%, #0d1c62 100%)', color: '#f5f2eb' }}>
        <div className="pointer-events-none absolute -left-24 top-10 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(61,98,242,0.5),transparent_65%)]" />
        <div className="pointer-events-none absolute -right-20 bottom-0 h-[460px] w-[560px] rounded-full bg-[radial-gradient(circle,rgba(6,12,52,0.95),transparent_68%)]" />
        <HalftoneArcs />
        <div className="pointer-events-none absolute -bottom-16 left-1/2 -translate-x-1/2 select-none" aria-hidden>
          <span className="hindi block whitespace-nowrap text-[30vw] font-bold leading-[0.8] text-white/[0.05]">संहिता</span>
        </div>

        <div className="relative mx-auto max-w-[1240px] px-5 py-6 sm:px-10 sm:py-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="dtl-in mono text-[10px] uppercase tracking-[0.16em] text-paper/65">DETAIL · INK BLEED · {item.repo} · {item.year}</div>
            <button className="btn btn-sm !border-white/25 !bg-white/10 !text-paper-soft hover:!bg-white/20" onClick={close}><Icon.X size={13} /> Close dossier <span className="hidden text-[10px] opacity-60 sm:inline">Esc</span></button>
          </div>

          <div className="mt-7 grid gap-9 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
            <div className="min-w-0">
              <div className="dtl-in flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-white/25 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-paper/85">{item.tag}</span>
                <span className="mono text-[10.5px] uppercase tracking-[0.1em] text-paper/55">{item.pages} pages · curated by {item.curator}</span>
              </div>
              <h2 className="dtl-in display mt-3 text-[42px] leading-[0.98] text-[#f5f2eb] sm:text-[60px]">{item.title}</h2>
              <div className="dtl-in mt-2 flex flex-wrap items-baseline gap-3">
                <span className="hindi text-[24px] text-[#b9c6ff]">{item.hindi}</span>
                <span className="display-italic text-[20px] text-paper/55">a fictional report on the Samhita shelf</span>
              </div>
              <p className="dtl-in mt-5 max-w-[600px] text-[15px] leading-relaxed text-paper/85">{item.abstract}</p>

              <blockquote className="dtl-in relative mt-7 max-w-[600px] rounded-2xl border border-white/15 bg-white/[0.06] px-5 py-5 backdrop-blur-sm">
                <span className="display absolute -top-4 left-4 select-none text-[64px] leading-none text-mustard/70" aria-hidden>“</span>
                <p className="display-italic relative text-[22px] leading-snug text-[#f5f2eb]">{item.ink}</p>
                <footer className="mono mt-2 text-[9.5px] uppercase tracking-[0.14em] text-mustard">Ink note · {item.repo}</footer>
              </blockquote>

              <div className="mt-7 rounded-xl border border-white/15 bg-white/[0.05] p-4">
                <div className="mono text-[9px] uppercase tracking-[0.14em] text-mustard">Provenance</div>
                <dl className="mt-2.5 grid gap-x-6 gap-y-1.5 text-[10.5px] sm:grid-cols-2">
                  {[
                    ['OURS', `target branch · rev ${item.year === '1998' ? 1 : 4}`],
                    ['THEIRS', `source branch · rev ${item.year === '1998' ? 2 : 3}`],
                    ['BASE', `main · rev 1`],
                    ['HASH', `c7d0e2a4 · ${item.repo.toLowerCase().replace(/\s+/g, '-')}`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex gap-3">
                      <dt className="mono w-12 shrink-0 uppercase tracking-[0.1em] text-paper/45">{k}</dt>
                      <dd className="mono truncate text-paper/80">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>

            <div className="min-w-0">
              {/* Cover plate built from the same spine styling as the shelf */}
              <div ref={artRef} className="relative mx-auto w-full max-w-[380px]" style={{ transform: 'rotate(-1.5deg)' }}>
                <div className="absolute -inset-4 rounded-[30px] bg-white/10 blur-2xl" aria-hidden />
                <div className="relative overflow-hidden rounded-[22px] border border-white/25 shadow-[0_44px_80px_-34px_rgba(0,0,0,0.8)]" style={{ background: book.style.bg, color: book.style.fg }}>
                  <div className="h-2.5 w-full" style={{ background: book.style.top }} />
                  <div className="px-6 pb-6 pt-5">
                    <div className="mono text-[10px] uppercase tracking-[0.12em]" style={{ color: book.style.sub }}>{book.tag} · {item.repo}</div>
                    <div className="display mt-4 text-[44px] leading-[1.02]">{item.title}</div>
                    <div className="hindi mt-2 text-[20px] opacity-80">{item.hindi}</div>
                    <div className="mt-8 h-px w-full" style={{ background: book.style.rule }} />
                    <div className="mono mt-2.5 flex items-center justify-between text-[9px] uppercase tracking-[0.1em]" style={{ color: book.style.sub }}>
                      <span>{book.sub}</span><span>{item.pages} pp</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 border-t px-6 py-3" style={{ borderColor: book.style.rule }} aria-hidden>
                    {Array.from({ length: 28 }).map((_, i) => <span key={i} className="h-3.5 w-[3px] rounded-full" style={{ background: book.style.sub, opacity: 0.25 + ((i * 7) % 5) * 0.14 }} />)}
                  </div>
                </div>
              </div>

              {/* Timeline */}
              <div className="dtl-in mt-8">
                <div className="mono text-[9px] uppercase tracking-[0.14em] text-mustard">The record, in order</div>
                <ol className="relative mt-3 space-y-4 border-l-2 border-white/20 pl-5">
                  {item.timeline.map((t, i) => (
                    <li key={i} className="relative">
                      <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-[#16298c] ${i === 0 ? 'bg-mustard' : i === 1 ? 'bg-paper-soft' : 'bg-[#f0a28f]'}`} />
                      <div className="mono text-[9.5px] uppercase tracking-[0.1em] text-paper/55">{t.year}</div>
                      <div className="mt-0.5 text-[13.5px] font-semibold text-paper">{t.event}</div>
                      <div className="text-[12px] leading-snug text-paper/65">{t.note}</div>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Related */}
              <div className="dtl-in mt-7">
                <div className="mono text-[9px] uppercase tracking-[0.14em] text-mustard">Pull another spine</div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {item.related.map((rid) => {
                    const r = ARCHIVE_ITEMS.find((x) => x.id === rid);
                    if (!r) return null;
                    return (
                      <button key={rid} className="group inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.07] py-1.5 pl-1.5 pr-3.5 text-[12px] text-paper-soft transition hover:border-white/50 hover:bg-white/15" onClick={() => onPick(rid)}>
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 transition group-hover:bg-white group-hover:text-cobalt"><Icon.ArrowRight size={12} /></span>
                        <span className="display-italic text-[14px]">{r.title}</span>
                        <span className="mono text-[9.5px] text-paper/50">{r.year}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="dtl-in mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-5 text-[11px] text-paper/55">
            <span className="mono uppercase tracking-[0.08em]">Fictional dossier · {item.repo} · Samhita Archive, 2027</span>
            <div className="flex gap-2">
              <button className="btn btn-sm !border-white/20 !bg-white/10 !text-paper-soft hover:!bg-white/20" onClick={() => onStep(-1)}><Icon.ArrowLeft size={12} /> Previous</button>
              <button className="btn btn-sm !border-white/20 !bg-white/10 !text-paper-soft hover:!bg-white/20" onClick={() => onStep(1)}>Next <Icon.ArrowRight size={12} /></button>
              <button className="btn btn-sm !border-white/25 !bg-paper-soft !text-ink hover:!bg-white" onClick={close}>Back to shelf</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ArchivePage() {
  const items = ARCHIVE_ITEMS;
  const n = items.length;
  const { state, user } = useSamhita();

  const [pos, setPos] = useState(0);
  const posRef = useRef(0);
  const [orbit, setOrbit] = useState(0);
  const orbitRef = useRef(0);
  const [filter, setFilter] = useState<'all' | 'report' | 'statute'>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ x: number; pos: number; orbit: number; moved: boolean } | null>(null);
  const tweenRef = useRef<{ kill: () => void } | null>(null);
  const gsapRef = useRef<typeof import('gsap').gsap | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const detailAnimRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => {
    return items
      .map((it, i) => ({ it, i }))
      .filter(({ it }) => (filter === 'all' ? true : filter === 'report' ? /Report/i.test(it.repo) : /Statute/i.test(it.repo)));
  }, [items, filter]);
  const visIndex = (i: number) => visible.findIndex((v) => v.i === i);
  const activeVis = Math.max(0, Math.min(visible.length - 1, Math.round(pos)));
  const activeEntry = visible[activeVis] || { it: items[0], i: 0 };
  const activeItem = activeEntry.it;
  const activeIdx = activeEntry.i;

  // GSAP intro
  useEffect(() => {
    let cancelled = false;
    let ctx: { revert?: () => void } | null = null;
    (async () => {
      const mod = await import('gsap');
      if (cancelled) return;
      const gsap = mod.gsap || (mod as unknown as { default: typeof mod.gsap }).default;
      gsapRef.current = gsap;
      if (!gsap) return;
      ctx = gsap.context(() => {
        gsap.from('.arc-up', { y: 22, opacity: 0, duration: 0.7, stagger: 0.06, ease: 'power3.out' });
        gsap.from('.arc-book', { y: 90, opacity: 0, rotateZ: 0, duration: 0.85, stagger: 0.04, ease: 'power3.out', delay: 0.14 });
        gsap.from('.arc-card', { y: 28, opacity: 0, duration: 0.7, stagger: 0.08, delay: 0.32, ease: 'power3.out' });
      });
    })();
    return () => { cancelled = true; ctx?.revert?.(); tweenRef.current?.kill(); };
  }, []);

  // Reset pos when the filter changes so the first visible object is centred
  useEffect(() => {
    posRef.current = 0;
    setPos(0);
  }, [filter]);

  const wrapVis = (p: number) => {
    const m = visible.length;
    if (!m) return 0;
    const half = m / 2;
    let x = p;
    while (x > half) x -= m;
    while (x <= -half) x += m;
    return x;
  };

  const goTo = useCallback((raw: number, immediate = false) => {
    const gsap = gsapRef.current;
    tweenRef.current?.kill();
    if (!gsap || immediate) {
      posRef.current = raw;
      setPos(raw);
      return;
    }
    const proxy = { p: posRef.current };
    tweenRef.current = gsap.to(proxy, {
      p: raw,
      duration: 0.72,
      ease: 'power3.out',
      onUpdate: () => {
        posRef.current = proxy.p;
        setPos(proxy.p);
      },
    });
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const cur = posRef.current;
    const next = dir > 0 ? Math.floor(cur + 0.0001) + 1 : Math.ceil(cur - 0.0001) - 1;
    goTo(next);
  }, [goTo]);

  const selectIndex = (visIdx: number) => {
    const cur = posRef.current;
    let d = visIdx - cur;
    d = wrapVis(d);
    goTo(cur + d);
  };

  // Caption cross-fade on active change
  const prevActive = useRef(activeIdx);
  useEffect(() => {
    if (prevActive.current === activeIdx) return;
    prevActive.current = activeIdx;
    const gsap = gsapRef.current;
    if (gsap && detailAnimRef.current) {
      gsap.fromTo(detailAnimRef.current.querySelectorAll('.swap'), { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.46, stagger: 0.045, ease: 'power2.out', overwrite: true });
    }
  }, [activeIdx]);

  // Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (detailId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') setDetailId(activeItem.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, detailId, activeItem.id]);

  // Wheel — horizontal or shift-wheel
  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (detailId) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (Math.abs(d) < 10) return;
    const now = Date.now();
    if (now - wheelLock.current < 380) return;
    wheelLock.current = now;
    step(d > 0 ? 1 : -1);
  };

  // Drag to orbit the shelf (horizontal drag rotates the perspective and nudges the shelf)
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, a')) return;
    dragStart.current = { x: e.clientX, pos: posRef.current, orbit: orbitRef.current, moved: false };
    setDragging(true);
    tweenRef.current?.kill();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const ds = dragStart.current;
    if (!ds || !dragging) return;
    const dx = e.clientX - ds.x;
    if (Math.abs(dx) > 4) ds.moved = true;
    const nextOrbit = Math.max(-22, Math.min(22, ds.orbit - dx * 0.09));
    orbitRef.current = nextOrbit;
    setOrbit(nextOrbit);
    // a gentle nudge of shelf position while orbiting so it feels like turning the rack
    const p = ds.pos - dx * 0.0055;
    posRef.current = p;
    setPos(p);
  };
  const onPointerUp = () => {
    if (!dragStart.current) return;
    dragStart.current = null;
    setDragging(false);
    goTo(Math.round(posRef.current));
    if (Math.abs(orbitRef.current) > 9) {
      // settle orbit softly back toward 0 via GSAP
      const gsap = gsapRef.current;
      const proxy = { o: orbitRef.current };
      if (gsap) {
        tweenRef.current?.kill();
        tweenRef.current = gsap.to(proxy, { o: orbitRef.current * 0.35, duration: 0.6, ease: 'power3.out', onUpdate: () => { orbitRef.current = proxy.o; setOrbit(proxy.o); } });
      }
    }
  };

  // Search
  const matches = query.trim().length > 1
    ? items.map((it, i) => ({ it, i })).filter(({ it }) => `${it.title} ${it.hindi} ${it.tag} ${it.repo} ${it.year} ${it.caption}`.toLowerCase().includes(query.trim().toLowerCase()))
    : [];
  const jumpTo = (itemId: string) => {
    const idx = items.findIndex((x) => x.id === itemId);
    if (idx < 0) return;
    if (filter !== 'all' && visIndex(idx) < 0) setFilter('all');
    setTimeout(() => {
      const vIdx = visible.findIndex((v) => v.i === idx);
      const targetIdx = vIdx >= 0 ? vIdx : idx;
      const cur = posRef.current;
      goTo(cur + wrapVis(targetIdx - cur));
    }, 0);
    setQuery('');
    setSearchOpen(false);
  };

  const openDossier = (itemId: string) => setDetailId(itemId);
  const detailIndex = detailId ? items.findIndex((x) => x.id === detailId) : -1;
  const detailItem = detailIndex >= 0 ? items[detailIndex] : null;
  const dossierStep = useCallback((dir: 1 | -1) => {
    setDetailId((cur) => {
      if (!cur) return cur;
      const idx = items.findIndex((x) => x.id === cur);
      const next = items[(idx + dir + n) % n];
      goTo(next.id ? items.findIndex((x) => x.id === next.id) : 0);
      return next.id;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Provenance timeline entries from real workspace activity (fallback to seeded entries)
  const timeline = useMemo(() => {
    const acts = state.activity.slice(0, 5).map((a) => ({ time: a.at, title: a.action, sub: a.detail.length > 64 ? a.detail.slice(0, 61) + '…' : a.detail, fresh: a.kind === 'merge' || a.kind === 'ai' }));
    if (acts.length >= 3) return acts.slice(0, 5);
    return [
      { time: '14 JUN · 09:10', title: 'Source V1 imported', sub: 'SRC-AGREEMENT rev 1 · original bytes locked', fresh: false },
      { time: '18 JUN · 11:25', title: 'Bilingual client note added', sub: 'English + हिन्दी formatting preserved', fresh: false },
      { time: '19 JUN · 16:40', title: 'Draft 01 saved on main', sub: 'Arjun Rao · liability cap INR 3,000,000', fresh: false },
      { time: '21 JUN · 14:05', title: 'Source V2 replaces V1', sub: 'Old citations stay pinned to V1 — “Older version”', fresh: false },
      { time: '22 JUN · 12:42', title: 'Preview 9c4e approved by Maya', sub: 'Bound to rev 4 + rev 2 · hash 9f2c8a1e', fresh: true },
    ];
  }, [state.activity]);

  const latestMerge = state.merges[state.merges.length - 1];
  const m = visible.length;
  const activeBook = lookOf(activeItem);

  // Geometry for books on the curved shelf
  const SPACING = 102;
  const MAX_D = 3.6;
  const bookStyle = (visIdx: number): React.CSSProperties => {
    const d = wrapVis(visIdx - pos);
    const abs = Math.abs(d);
    if (abs > MAX_D + 0.4) return { display: 'none' };
    const clampD = Math.max(-3.4, Math.min(3.4, d));
    const x = clampD * SPACING * (1 - Math.abs(orbit) * 0.004);
    // curved baseline: centre is higher, sides drop away
    const y = (clampD * clampD) * 9.5;
    const z = -Math.abs(clampD) * 34;
    const tilt = clampD * 5.4;
    const height = 300 - Math.min(70, abs * 20);
    const width = 88 - Math.min(22, abs * 5);
    const lift = abs < 0.5 ? -10 : 0;
    const opacity = abs > 3 ? Math.max(0, 1 - (abs - 3) / 0.9) : 1;
    return {
      position: 'absolute',
      left: '50%',
      bottom: 92,
      width,
      height,
      marginLeft: -width / 2,
      zIndex: Math.round(60 - abs * 10),
      opacity,
      transform: `translate3d(${x}px, ${y + lift}px, ${z}px) rotateZ(${tilt}deg) rotateY(${-orbit}deg)`,
      transition: dragging ? 'none' : 'transform 620ms cubic-bezier(.2,.8,.2,1), width 420ms cubic-bezier(.2,.8,.2,1), height 420ms cubic-bezier(.2,.8,.2,1), opacity 320ms ease',
    };
  };

  return (
    <div ref={rootRef} className="relative min-h-screen overflow-hidden bg-paper text-ink" onWheel={onWheel}>
      {/* Top bar — 60px like the Figma frame */}
      <header className="relative z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex h-[60px] max-w-[1440px] items-center gap-3 px-4 sm:px-8">
          <Link href="/app" className="flex shrink-0 items-center gap-2" aria-label="Samhita workspace">
            <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-cobalt text-[#f5f2eb]"><Icon.Scale size={16} /></span>
            <span className="hidden text-[13px] font-bold tracking-[0.12em] sm:inline">SAMHITA</span>
          </Link>
          <span className="hidden h-5 w-px bg-line sm:block" />
          <span className="hidden truncate text-[12.5px] font-medium text-ink-faint md:inline">{user ? 'Sahyadri acquisition' : 'Reference shelf'} <span className="mx-1.5 opacity-50">/</span> Archive</span>

          <nav className="mx-auto hidden items-center gap-1 lg:flex" aria-label="Archive sections">
            {[
              ['Shelf', 'shelf'],
              ['Timeline', 'timeline'],
              ['Bilingual note', 'note'],
              ['Closing set', 'closing'],
            ].map(([label, key]) => (
              <button
                key={key}
                onClick={() => {
                  if (key === 'shelf') { setFilter('all'); selectIndex(0); window.scrollTo({ top: 0, behavior: 'smooth' }); }
                  else if (key === 'timeline') document.getElementById('arc-timeline')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  else if (key === 'note') jumpTo('arc-02');
                  else if (key === 'closing') jumpTo('arc-07');
                }}
                className={`rounded-full px-4 py-[7px] text-[12px] transition ${key === 'shelf' ? 'bg-ink font-semibold text-paper-soft' : 'font-medium text-ink-faint hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="relative ml-auto w-[170px] shrink-0 sm:w-[222px]">
            <div className="flex h-8 items-center gap-2 rounded-full border border-line bg-paper-soft px-3">
              <Icon.Search size={13} className="shrink-0 text-ink-faint" />
              <input
                value={query}
                onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) jumpTo(matches[0].it.id); if (e.key === 'Escape') { setQuery(''); setSearchOpen(false); } }}
                placeholder="Search the archive…"
                className="w-full bg-transparent text-[12px] font-medium text-ink outline-none placeholder:text-ink-ghost"
                aria-label="Search the archive"
              />
            </div>
            {searchOpen && query.trim().length > 1 && (
              <div className="absolute right-0 top-9 z-50 w-[280px] overflow-hidden rounded-xl border border-line bg-paper-soft p-1.5 shadow-lift">
                {matches.length === 0 && <div className="px-3 py-3 text-[12px] text-ink-faint">No object on the shelf matches “{query}”.</div>}
                {matches.slice(0, 5).map(({ it, i }) => (
                  <button key={it.id} onMouseDown={(e) => { e.preventDefault(); jumpTo(it.id); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-paper">
                    <span className="h-8 w-5 shrink-0 rounded-[2px] border border-ink/20" style={{ background: lookOf(it).style.bg }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold">{it.title}</span>
                      <span className="mono block truncate text-[10px] text-ink-faint">{it.repo} · {it.year}</span>
                    </span>
                    <Icon.ArrowRight size={12} className="text-ink-faint" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1440px] px-4 pb-12 pt-6 sm:px-8 lg:px-11">
        <div className="grid gap-6 lg:grid-cols-[352px_minmax(0,1fr)]">
          {/* Left editorial column */}
          <section className="min-w-0">
            <div className="arc-up mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-cobalt">The archive · {items.length} saved objects · A-ACQ-001</div>
            <h1 className="arc-up display mt-3 text-[42px] leading-[1.02] sm:text-[52px]" style={{ fontWeight: 500, lineHeight: 1.04 }}>Nothing is ever<br />thrown away.</h1>
            <p className="arc-up mt-4 max-w-[360px] text-[14px] leading-[22px] text-ink-soft">
              Saved versions, branches and source files sit on the shelf as physical objects — each with a spine, a date, and a reason to return.
            </p>

            <div className="arc-up relative mt-6 inline-block">
              <button className="flex h-[38px] items-center gap-2 rounded-[9px] border border-line-strong bg-paper-soft px-[22px] text-[13px] font-medium text-ink transition hover:border-ink/50" onClick={() => setFilterOpen((v) => !v)} aria-expanded={filterOpen} aria-haspopup="listbox">
                {filter === 'all' ? 'Filter shelf' : filter === 'report' ? 'Reports only' : 'Statute readers'} <Icon.ChevronDown size={13} className={`transition ${filterOpen ? 'rotate-180' : ''}`} />
              </button>
              {filterOpen && (
                <div className="fade-up absolute left-0 top-[44px] z-40 w-[220px] rounded-xl border border-line bg-paper-soft p-1.5 shadow-lift" role="listbox" aria-label="Filter shelf">
                  {([['all', 'All objects', items.length], ['report', 'Reports', items.filter((x) => /Report/i.test(x.repo)).length], ['statute', 'Statute readers', items.filter((x) => /Statute/i.test(x.repo)).length]] as const).map(([k, label, count]) => (
                    <button key={k} role="option" aria-selected={filter === k} onClick={() => { setFilter(k); setFilterOpen(false); }} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[12.5px] ${filter === k ? 'bg-cobalt-wash font-semibold text-cobalt-deep' : 'text-ink-soft hover:bg-paper'}`}>
                      {label} <span className="mono text-[10.5px] text-ink-faint">{count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="arc-up mono mt-3.5 text-[9.5px] tracking-[0.04em] text-ink-ghost">Showing: {filter === 'all' ? 'all objects' : filter === 'report' ? 'reports' : 'statute readers'} · 2027 · {String(activeVis + 1).padStart(2, '0')} of {String(m).padStart(2, '0')}</div>

            {/* Provenance timeline — mirrors Figma card */}
            <div id="arc-timeline" className="arc-card card mt-9 rounded-2xl p-5">
              <div className="mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-cobalt">The record, in order</div>
              <h2 className="display mt-1.5 text-[21px] leading-tight">Provenance timeline</h2>
              <ol className="relative mt-5 space-y-5 border-l-2 border-line pl-[26px]">
                {timeline.map((t, i) => (
                  <li key={i} className="relative">
                    <span className={`absolute -left-[34px] top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-cobalt bg-paper-soft ${t.fresh ? 'ring-2 ring-cobalt/20' : ''}`}>
                      {t.fresh && <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />}
                      {!t.fresh && <span className="h-1.5 w-1.5 rounded-full bg-paper" />}
                    </span>
                    <div className={`mono text-[9.5px] font-medium uppercase tracking-[0.06em] ${t.fresh ? 'text-cobalt' : 'text-ink-faint'}`}>{t.time}</div>
                    <div className="mt-0.5 text-[12.5px] font-semibold text-ink">{t.title}</div>
                    <div className="mt-0.5 text-[11.5px] leading-snug text-ink-faint">{t.sub}</div>
                  </li>
                ))}
              </ol>
              <div className="mt-5 border-t border-line pt-3 text-[11px] text-ink-ghost">Restoring old text creates a new version after the current one.</div>
            </div>

            <div className="arc-up mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-ink-faint">
              <Link href="/app" className="font-semibold text-cobalt hover:underline">← Workspace</Link>
              <Link href="/atlas" className="font-semibold text-cobalt hover:underline">Matter Atlas</Link>
              <Link href="/login" className="font-semibold text-cobalt hover:underline">Sign in</Link>
            </div>
          </section>

          {/* Right: curved shelf stage + lower cards */}
          <section className="min-w-0">
            {/* Stage — 944 × 544 at xl, rounded 20, paper/sunken */}
            <div
              className="arc-up relative h-[480px] select-none overflow-hidden rounded-[20px] bg-paper-deep sm:h-[544px]"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'pan-y' }}
              aria-label="Curved shelf of archive objects. Drag to orbit, use arrow keys to step, click a spine to select."
            >
              {/* faint grain + giant Devanagari watermark */}
              <div className="paper-grain pointer-events-none absolute inset-0 opacity-60" />
              <div className="pointer-events-none absolute inset-x-0 bottom-[-18px] select-none text-center" aria-hidden>
                <span className="hindi block whitespace-nowrap text-[200px] font-bold leading-none text-ink/[0.045]">अभिलेख</span>
              </div>

              {/* Halftone arcs + Devanagari in mustard/cobalt, top-right */}
              <HalftoneArcs />
              <div className="pointer-events-none absolute right-[46px] top-[18px] select-none text-right" aria-hidden>
                <div className="hindi text-[76px] font-bold leading-[0.9] tracking-[-0.02em] text-mustard/25">संहिता</div>
                <div className="hindi -mt-1 text-[34px] font-bold leading-none text-cobalt/25">अभिलेख</div>
              </div>

              {/* Stage pill */}
              <div className="pointer-events-none absolute left-[22px] top-[20px] z-20 flex h-6 items-center gap-2 rounded-full bg-ink pl-8 pr-3.5">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-paper-soft text-[8px] text-ink"><Icon.Archive size={9} /></span>
                <span className="mono text-[8px] font-medium uppercase tracking-[0.08em] text-paper-soft">Curved shelf · object view</span>
              </div>

              {/* Ink bleed blob bottom-left */}
              <div className="pointer-events-none absolute bottom-[34px] left-[26px] h-[86px] w-[86px]" aria-hidden>
                <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_40%_40%,rgba(61,98,242,0.34),rgba(31,63,176,0.12)_55%,transparent_72%)] blur-[2px]" />
                <div className="absolute inset-[18%] rounded-full bg-[radial-gradient(circle_at_45%_45%,rgba(61,98,242,0.28),transparent_70%)]" />
                {Array.from({ length: 12 }).map((_, i) => {
                  const a = (i / 12) * Math.PI * 2;
                  const r = 46 + (i % 4) * 8;
                  return <span key={i} className="absolute rounded-full bg-cobalt/25" style={{ width: 3 + (i % 3) * 2, height: 2 + (i % 2) * 2, left: 43 + Math.cos(a) * r, top: 43 + Math.sin(a) * r }} />;
                })}
              </div>

              {/* Curved plank + floor */}
              <ShelfPlank />

              {/* Books */}
              <div className="absolute inset-0" style={{ perspective: '1400px', perspectiveOrigin: '50% 46%' }} role="listbox" aria-label="Archive objects">
                <div
                  className="absolute inset-x-0 bottom-0 top-0"
                  style={{ transformStyle: 'preserve-3d', transform: `rotateY(${orbit}deg)`, transition: dragging ? 'none' : 'transform 600ms cubic-bezier(.2,.8,.2,1)' }}
                >
                  {visible.map(({ it, i }, vi) => {
                    const b = lookOf(it);
                    const isActive = vi === activeVis;
                    const st = bookStyle(vi);
                    if (st.display === 'none') return null;
                    return (
                      <button
                        key={it.id}
                        role="option"
                        aria-selected={isActive}
                        aria-label={`${it.title}, ${it.year}, ${it.tag}`}
                        className="arc-book group absolute block cursor-pointer border p-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                        style={{ ...st, background: b.style.bg, color: b.style.fg, borderColor: `${b.style.border}`, borderRadius: 5, boxShadow: isActive ? '0 30px 40px -22px rgba(20,20,20,0.65)' : '0 18px 26px -20px rgba(20,20,20,0.5)' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (dragStart.current?.moved) return;
                          if (isActive) openDossier(it.id);
                          else selectIndex(vi);
                        }}
                        onDoubleClick={(e) => { e.stopPropagation(); openDossier(it.id); }}
                      >
                        {/* top spine band */}
                        <span className="absolute -left-px -right-px -top-px h-[7px] rounded-t-[5px]" style={{ background: b.style.top }} aria-hidden />
                        {/* tag */}
                        <span className="mono absolute left-[9px] top-[15px] text-[8px] font-medium uppercase tracking-[0.08em]" style={{ color: b.style.sub }} aria-hidden>{b.tag}</span>
                        {/* title — Newsreader, 15px/19px, wraps within the spine */}
                        <span className="display absolute left-[8px] right-[11px] top-[34px] block overflow-hidden text-[15px] leading-[19px] 2xl:text-[16px]" style={{ maxHeight: 148, color: b.style.fg, fontWeight: 600, letterSpacing: '-0.01em' }} aria-hidden>
                          {b.cover.map((line, k) => <span key={k} className={`block ${/[ऀ-ॿ]/.test(line) ? 'hindi text-[16px] font-bold leading-[24px]' : ''}`}>{line}</span>)}
                        </span>
                        {/* rule + sub anchored to bottom */}
                        <span className="absolute bottom-[34px] left-[8px] right-[8px] h-px" style={{ background: b.style.rule }} aria-hidden />
                        <span className="mono absolute bottom-[14px] left-[8px] right-[8px] block text-[7px] leading-[10px] tracking-[0.02em]" style={{ color: b.style.sub }} aria-hidden>{b.sub}</span>
                        {/* pages strip on right */}
                        <span className="absolute bottom-[7px] right-[7px] top-[7px] w-[4px] rounded-[1px]" style={{ background: b.style.pages, opacity: b.style.pagesOpacity }} aria-hidden />
                        {/* active callout pill */}
                        <span className={`pointer-events-none absolute -top-[34px] left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] transition-all duration-300 ${isActive ? 'bg-ink text-paper-soft opacity-100' : 'translate-y-1 bg-ink text-paper-soft opacity-0'}`} aria-hidden>
                          {isActive ? 'Click to open' : it.year}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Arrows */}
              <button
                className="absolute left-4 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-paper-soft/95 text-ink shadow-card transition hover:border-cobalt hover:bg-cobalt hover:text-white"
                onClick={(e) => { e.stopPropagation(); step(-1); }}
                aria-label="Previous object"
              >
                <Icon.ArrowLeft size={18} />
              </button>
              <button
                className="absolute right-4 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-paper-soft/95 text-ink shadow-card transition hover:border-cobalt hover:bg-cobalt hover:text-white"
                onClick={(e) => { e.stopPropagation(); step(1); }}
                aria-label="Next object"
              >
                <Icon.ArrowRight size={18} />
              </button>

              {/* Stage note */}
              <div className="mono pointer-events-none absolute bottom-[16px] left-[22px] z-20 text-[9.5px] tracking-[0.02em] text-ink-faint">
                Drag to orbit the shelf · click an object for its provenance
              </div>
              {/* Position dots */}
              <div className="absolute bottom-[16px] right-[22px] z-20 flex items-center gap-1.5">
                {visible.map(({ it }, vi) => (
                  <button key={it.id} onClick={(e) => { e.stopPropagation(); selectIndex(vi); }} className={`h-1.5 rounded-full transition-all ${vi === activeVis ? 'w-5 bg-cobalt' : 'w-1.5 bg-ink/25 hover:bg-ink/50'}`} aria-label={`Go to ${it.title}`} />
                ))}
              </div>
            </div>

            {/* Caption row under stage (editorial caption replacing the Figma "showing" line) */}
            <div className="arc-up mt-4 flex flex-wrap items-end justify-between gap-3">
              <div ref={detailAnimRef} className="min-w-0">
                <div className="swap mono text-[10px] font-medium uppercase tracking-[0.1em] text-cobalt">{activeItem.repo} · {activeItem.tag} · curated by {activeItem.curator}</div>
                <h2 className="swap display mt-1 text-[28px] leading-[1.05] sm:text-[34px]">{activeItem.title} <span className="display-italic text-[19px] text-ink-faint">({activeItem.year})</span></h2>
                <p className="swap mt-1 max-w-[640px] text-[13.5px] leading-relaxed text-ink-soft">{activeItem.caption}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button className="btn btn-sm" onClick={() => openDossier(activeItem.id)}><Icon.Eye size={13} /> Open dossier</button>
              </div>
            </div>

            {/* Lower row: object index + ink bleed detail */}
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              {/* Object index card */}
              <div className="arc-card card flex flex-col rounded-2xl p-5">
                <div className="mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-cobalt">On the shelf</div>
                <h3 className="display mt-1.5 text-[21px] leading-tight">Selected object</h3>
                <div ref={detailAnimRef} className="mt-3.5 flex flex-1 items-center gap-4 rounded-xl border-[1.5px] border-cobalt bg-paper p-3.5">
                  {/* mini cover */}
                  <div className="relative h-[94px] w-[64px] shrink-0 overflow-hidden rounded-md" style={{ background: activeBook.style.bg, color: activeBook.style.fg }}>
                    <div className="h-2 w-full" style={{ background: activeBook.style.top }} />
                    <div className="mono px-2 pt-2 text-[9px] font-medium uppercase tracking-[0.06em]" style={{ color: activeBook.style.sub }}>{activeBook.tag}</div>
                    <div className="display px-2 pt-2 text-[10px] leading-[19px]">{activeBook.cover[0]}</div>
                    <div className="mono absolute bottom-2 left-2 right-1 text-[7px] uppercase tracking-[0.04em]" style={{ color: activeBook.style.sub }}>{activeBook.sub}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="swap mono text-[9px] font-medium uppercase tracking-[0.06em] text-cobalt">Revision {activeItem.year === '1998' ? '1' : '2'} · saved · immutable</div>
                    <div className="swap display mt-1.5 text-[19px] leading-tight">{activeItem.title}</div>
                    <div className="hindi text-[12px] text-ink-faint">{activeItem.hindi}</div>
                    <p className="swap mt-1.5 line-clamp-3 text-[12.5px] leading-[19px] text-ink-soft">{activeItem.abstract}</p>
                  </div>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold"><span className="h-2 w-2 rounded-full bg-seal" /> {latestMerge ? 'Latest merged revision' : 'Closing checklist'}</span>
                  <span className="mono text-[8.5px] font-medium uppercase tracking-[0.06em] text-ink-faint">{latestMerge ? `Merge r${latestMerge.mergedRev} · hash ${latestMerge.combinedHash}` : 'Source · 21 Jun 2027'}</span>
                </div>
              </div>

              {/* Ink bleed detail card (dark) */}
              <div className="arc-card relative overflow-hidden rounded-2xl bg-ink p-5 text-paper-soft shadow-card">
                {/* seal bleeds off the bottom-right corner */}
                <div className="pointer-events-none absolute -bottom-[86px] -right-[92px] opacity-95">
                  <MergeSeal size={300} glyph={activeItem.year === '1998' ? '§' : '§'} />
                </div>
                <div className="relative z-10 flex h-full flex-col">
                  <div className="mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-mustard">Detail · ink bleed · {activeItem.tag}</div>
                  <h3 className="display mt-2 text-[24px] leading-tight text-[#f5f2eb]">{activeItem.year === '1998' ? activeItem.title : `${activeItem.title} · ${activeItem.year}`}</h3>
                  <p className="mt-2 max-w-[360px] text-[11.5px] leading-[17px] text-line">{activeItem.caption}</p>
                  <div className="my-4 h-px w-full bg-ink-soft" />
                  <dl className="mono space-y-[7px] text-[10px] tracking-[0.02em] text-ink-ghost">
                    <div className="flex gap-3"><dt className="w-12 text-ink-ghost/70">OURS</dt><dd className="text-line">arjun/liability-cap · rev 4</dd></div>
                    <div className="flex gap-3"><dt className="w-12 text-ink-ghost/70">THEIRS</dt><dd className="text-line">nisha/notice-period · rev 3</dd></div>
                    <div className="flex gap-3"><dt className="w-12 text-ink-ghost/70">BASE</dt><dd className="text-line">main · rev 1 &nbsp; HASH&nbsp; {latestMerge?.combinedHash || 'c7d0e2a4'}</dd></div>
                  </dl>
                  <blockquote className="relative z-10 mt-4 max-w-[235px] rounded-lg border-l-2 border-mustard bg-white/[0.05] px-3 py-2 text-[12.5px] leading-snug text-paper/90">
                    <span className="display-italic">“{activeItem.ink}”</span>
                  </blockquote>
                  <div className="relative z-10 mt-auto flex flex-wrap items-center gap-2 pt-5">
                    <button className="inline-flex h-[42px] items-center gap-2 rounded-[7px] bg-paper-soft px-5 text-[11.5px] font-semibold text-ink transition hover:bg-white" onClick={() => openDossier(activeItem.id)}>
                      Open dossier <Icon.ArrowRight size={13} />
                    </button>
                    <Link href={user ? `/matter/A-ACQ-001/merge` : '/login'} className="inline-flex h-[42px] items-center rounded-[7px] border border-white/25 px-4 text-[11.5px] font-semibold text-paper-soft transition hover:bg-white/10">
                      Merge Studio
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            <div className="mono mt-4 text-[9.5px] uppercase tracking-[0.06em] text-ink-ghost">
              Every report, statute and case number on this shelf is fictional and written for the Samhita demo. Motion: GSAP · shelf 0.72s power3.out · lift 0.42s · dossier clip 0.62s power3.out
            </div>
          </section>
        </div>
      </main>

      {/* Full ink-bleed dossier sheet */}
      {detailItem && (
        <DossierSheet
          item={detailItem}
          index={detailIndex}
          onClose={() => setDetailId(null)}
          onStep={dossierStep}
          onPick={(rid) => {
            const idx = items.findIndex((x) => x.id === rid);
            if (idx >= 0) { setDetailId(rid); goTo(items.findIndex((x) => x.id === rid)); }
          }}
        />
      )}
    </div>
  );
}
