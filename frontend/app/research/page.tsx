'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { gsap } from 'gsap';
import { AppShell } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { api, ApiFailure } from '@/lib/api';
import { useSamhita } from '@/lib/store';

type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  kind: string;
  source: string;
};

type CollectionLink = { name: string; url: string };
type LegalSource = { name: string; region: string; url: string; search: string; note: string };

type SearchResponse = {
  query: string;
  scope: string;
  engine: string;
  results: SearchResult[];
  count: number;
  notice: string | null;
  library_collections: CollectionLink[];
};

type ScrapePage = {
  url: string;
  final_url?: string;
  title?: string;
  status?: number;
  depth?: number;
  word_count?: number;
  relevance?: number;
  fetched_at?: string;
  links?: string[];
};

type ScrapeJob = {
  id: string;
  topic: string;
  seed_urls: string[];
  depth: number;
  max_pages: number;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  mode?: string;
  created_at?: string;
  started_at?: string;
  finished_at?: string;
  page_count: number;
  word_total: number;
  pages: ScrapePage[];
  skipped: { url: string; reason: string }[];
  log: { at: number; text: string }[];
  error?: string | null;
};

type IndexHit = {
  job_id: string;
  topic: string;
  url: string;
  title: string;
  snippet: string;
  score: number;
};

const STATUS_TONE: Record<string, string> = {
  queued: 'bg-cobalt-wash text-cobalt-deep border-cobalt/20',
  running: 'bg-cobalt-wash text-cobalt-deep border-cobalt/20',
  done: 'bg-moss/10 text-moss border-moss/25',
  failed: 'bg-seal/10 text-seal border-seal/25',
  cancelled: 'bg-ink/5 text-ink-faint border-ink/15',
};

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function timeOf(ts?: number | string) {
  if (!ts) return '';
  const d = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function ResearchInner() {
  const { user, toast, backendOnline } = useSamhita();
  const rootRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // ---- DuckDuckGo live search
  const [scope, setScope] = useState<'web' | 'library'>('library');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState<SearchResponse | null>(null);
  const [searchError, setSearchError] = useState('');
  const [engine, setEngine] = useState<{ engine: string; exa_configured: boolean }>({ engine: 'DuckDuckGo', exa_configured: false });
  const [legalSources, setLegalSources] = useState<LegalSource[]>([]);

  // ---- autonomous scraper
  const [jobs, setJobs] = useState<ScrapeJob[]>([]);
  const [stats, setStats] = useState<{ jobs: number; running: number; pages: number } | null>(null);
  const [openJob, setOpenJob] = useState<string>('');
  const [topic, setTopic] = useState('');
  const [seedText, setSeedText] = useState('');
  const [depth, setDepth] = useState(1);
  const [maxPages, setMaxPages] = useState(5);
  const [starting, setStarting] = useState(false);
  const [scrapeError, setScrapeError] = useState('');

  // ---- corpus search
  const [indexQuery, setIndexQuery] = useState('');
  const [indexHits, setIndexHits] = useState<IndexHit[] | null>(null);
  const [indexLoading, setIndexLoading] = useState(false);

  const executeSearch = useCallback(async (qRaw: string, sc: 'web' | 'library') => {
    const q = qRaw.trim();
    if (!q) {
      setSearchError('Type a query to search the live web and open libraries.');
      return;
    }
    setSearching(true);
    setSearchError('');
    try {
      const res = await api<SearchResponse>(
        `/research/search?q=${encodeURIComponent(q)}&scope=${sc}&limit=10`,
        { timeoutMs: 25000 },
      );
      setSearch(res);
      requestAnimationFrame(() => {
        if (resultsRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          gsap.fromTo(
            resultsRef.current.querySelectorAll('.rs-result'),
            { y: 14, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.45, stagger: 0.045, ease: 'power2.out', clearProps: 'transform' },
          );
        }
      });
    } catch (err) {
      const f = err as ApiFailure;
      setSearchError(f.message || 'Search failed.');
    } finally {
      setSearching(false);
    }
  }, []);

  const runSearch = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      await executeSearch(query, scope);
    },
    [executeSearch, query, scope],
  );

  // Engine status + legal library directory (Exa when configured in Admin → API services).
  useEffect(() => {
    let alive = true;
    fetch('/api/research/sources', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { engine?: string; exa_configured?: boolean; sources?: LegalSource[] } | null) => {
        if (!alive || !data) return;
        setEngine({ engine: data.engine || 'DuckDuckGo', exa_configured: Boolean(data.exa_configured) });
        setLegalSources(Array.isArray(data.sources) ? data.sources : []);
      })
      .catch(() => { /* keep DuckDuckGo default */ });
    return () => { alive = false; };
  }, []);

  // Deep links from the Assistant: /research?q=...&scope=...
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    if (!q.trim()) return;
    autoRan.current = true;
    const sc = params.get('scope') === 'web' ? 'web' : 'library';
    setScope(sc);
    setQuery(q);
    void executeSearch(q, sc);
  }, [executeSearch]);

  const loadJobs = useCallback(async (silent = false) => {
    if (typeof window === 'undefined' || !localStorage.getItem('samhita_token')) return;
    try {
      const res = await api<{ jobs: ScrapeJob[]; stats: { jobs: number; running: number; pages: number } }>('/research/scraper/jobs', {
        silent,
      });
      setJobs(res.jobs || []);
      setStats(res.stats || null);
    } catch (err) {
      if (!silent && (err as ApiFailure).status !== 401) setScrapeError((err as ApiFailure).message);
    }
  }, []);

  const loadJob = useCallback(async (id: string) => {
    try {
      const job = await api<ScrapeJob>(`/research/scraper/jobs/${id}`, { silent: true });
      setJobs((prev) => prev.map((j) => (j.id === id ? job : j)));
    } catch {
      /* keep last snapshot */
    }
  }, []);

  useEffect(() => {
    void loadJobs(true);
  }, [loadJobs]);

  // Poll running jobs until they settle.
  const hasActive = useMemo(() => jobs.some((j) => j.status === 'queued' || j.status === 'running'), [jobs]);
  useEffect(() => {
    if (!hasActive) return;
    const t = window.setInterval(() => {
      jobs.forEach((j) => {
        if (j.status === 'queued' || j.status === 'running') void loadJob(j.id);
      });
      void loadJobs(true);
    }, 1400);
    return () => window.clearInterval(t);
  }, [hasActive, jobs, loadJob, loadJobs]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.rs-reveal', { y: 20, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, stagger: 0.08, ease: 'power3.out', clearProps: 'transform' });
    }, root);
    return () => ctx.revert();
  }, []);

  const startJob = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setScrapeError('');
    const urls = seedText.split(/\s+/).map((u) => u.trim()).filter(Boolean);
    if (!topic.trim() && urls.length === 0) {
      setScrapeError('Give the crawler a research topic, a seed URL, or both.');
      return;
    }
    setStarting(true);
    try {
      const job = await api<ScrapeJob>('/research/scraper/jobs', {
        body: { topic: topic.trim(), urls, depth, max_pages: maxPages },
        timeoutMs: 15000,
      });
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      setOpenJob(job.id);
      setTopic('');
      setSeedText('');
      toast({ tone: 'ok', title: 'Autonomous crawl started', body: 'Discovering and reading pages within the safety budget.' });
      void loadJobs(true);
    } catch (err) {
      const f = err as ApiFailure;
      setScrapeError(f.status === 429 ? 'Scraper rate limit reached — wait a minute before starting another crawl.' : f.message || 'Could not start the crawl.');
    } finally {
      setStarting(false);
    }
  };

  const cancelJob = async (id: string) => {
    try {
      const job = await api<ScrapeJob>(`/research/scraper/jobs/${id}/cancel`, { body: {} });
      setJobs((prev) => prev.map((j) => (j.id === id ? job : j)));
    } catch (err) {
      toast({ tone: 'warn', title: 'Cancel failed', body: (err as ApiFailure).message });
    }
  };

  const searchIndex = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!indexQuery.trim()) return;
    setIndexLoading(true);
    try {
      const res = await api<{ query: string; results: IndexHit[] }>(`/research/index?q=${encodeURIComponent(indexQuery.trim())}`);
      setIndexHits(res.results || []);
    } catch (err) {
      toast({ tone: 'warn', title: 'Index search failed', body: (err as ApiFailure).message });
      setIndexHits([]);
    } finally {
      setIndexLoading(false);
    }
  };

  const seedFromResult = (url: string) => {
    setSeedText((prev) => (prev.includes(url) ? prev : `${prev ? prev + '\n' : ''}${url}`));
    toast({ tone: 'info', title: 'Added to crawler seeds', body: hostOf(url) });
  };

  const selectedJob = jobs.find((j) => j.id === openJob) || null;

  return (
    <div ref={rootRef} className="space-y-6">
      <header className="rs-reveal flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="lg-glass-badge"><span className="dot bg-[#8e8e8e]" /> Research desk</span>
            <span className="lg-glass-badge"><Icon.Globe size={11} /> {engine.exa_configured ? 'Exa live search' : 'DuckDuckGo live'}</span>
            {legalSources.length > 0 && (
              <span className="lg-glass-badge"><Icon.Book size={11} /> {legalSources.filter((x) => x.region === 'India').length} Indian · {legalSources.filter((x) => x.region !== 'India').length} international libraries</span>
            )}
            {stats && (
              <span className="lg-glass-badge">
                <Icon.Sparkle size={11} /> {stats.pages} pages indexed
              </span>
            )}
          </div>
          <h1 className="display lg-hero-title mt-3 text-[36px] leading-[0.98] sm:text-[46px]">Research &amp; live web.</h1>
          <p className="mt-2.5 max-w-[680px] text-[13.5px] leading-relaxed text-ink-soft">
            Search the live web and open-source legal libraries through {engine.exa_configured ? 'Exa (configured in Admin → API services) with DuckDuckGo fallback' : 'DuckDuckGo (add an Exa API key in Admin → API services to switch engine)'}, then hand a topic or seed URL to the in-house
            autonomous crawler. The crawler respects robots.txt, blocks private networks, stays inside a page budget and indexes every
            page it reads for {user?.first || 'your'} workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/archive" className="btn"><Icon.Archive size={14} /> Archive shelf</Link>
          <Link href="/docs" className="btn btn-primary"><Icon.Doc size={14} /> Capture in Docs</Link>
        </div>
      </header>

      {!backendOnline && (
        <div className="rs-reveal lg-panel flex items-start gap-3 rounded-2xl px-4 py-3 text-[12.5px] text-ink-soft">
          <Icon.Info size={15} className="mt-0.5 shrink-0 text-cobalt" />
          Backend is unreachable right now. Live search and autonomous crawl jobs run on the FastAPI service on localhost:8000 — start it and retry.
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        {/* ---------------- Live search ---------------- */}
        <section className="rs-reveal lg-panel rounded-3xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="eyebrow">Open-source library live search</div>
              <h2 className="display mt-1 text-[24px] leading-tight">{engine.exa_configured ? 'Exa, tuned for law.' : 'DuckDuckGo, tuned for law.'}</h2>
            </div>
            <div className="flex rounded-full border border-white/11 bg-white/[0.05] p-1 shadow-inner backdrop-blur">
              {(['library', 'web'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition ${scope === s ? 'bg-ink text-white shadow' : 'text-ink-soft hover:bg-white/[0.07]'}`}
                  aria-pressed={scope === s}
                >
                  {s === 'library' ? 'Open libraries' : 'Whole web'}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={runSearch} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">Search query</span>
              <Icon.Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="input !pl-9"
                placeholder={scope === 'library' ? 'e.g. Indian Contract Act 1872 full text' : 'Search the live web…'}
                maxLength={200}
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={searching}>
              {searching ? <Icon.Spinner size={14} /> : <Icon.Search size={14} />}
              {searching ? 'Searching…' : 'Search live'}
            </button>
          </form>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {['Indian Contract Act 1872', 'arbitration act bare act', 'evidence act section 65B', 'constitutional law cases'].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuery(q)}
                className="rounded-full border border-white/11 bg-white/[0.04] px-2.5 py-1 text-[11px] text-ink-soft transition hover:bg-white/[0.09]"
              >
                {q}
              </button>
            ))}
          </div>

          {searchError && (
            <div className="mt-4 rounded-xl border border-seal/25 bg-seal/5 px-3.5 py-2.5 text-[12.5px] text-seal" role="alert">
              {searchError}
            </div>
          )}

          {search && (
            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-faint">
                <span>
                  <strong className="text-ink-soft">{search.count}</strong> result{search.count === 1 ? '' : 's'} for “{search.query}” via{' '}
                  {search.engine} · {search.scope === 'library' ? 'open libraries' : 'web'}
                </span>
              </div>
              {search.notice && (
                <div className="mt-2 rounded-xl border border-ochre/25 bg-ochre/5 px-3 py-2 text-[11.5px] leading-snug text-[#d7d7d7]">
                  {search.notice}
                </div>
              )}

              {search.library_collections.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {search.library_collections.map((c) => (
                    <a
                      key={c.name}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-3 py-1.5 text-[11.5px] font-semibold text-ink-soft shadow-sm transition hover:bg-white/[0.08]"
                    >
                      <Icon.Book size={12} /> {c.name} <Icon.ArrowRight size={11} className="-rotate-45" />
                    </a>
                  ))}
                </div>
              )}

              <div ref={resultsRef} className="mt-4 space-y-2.5">
                {search.results.map((r, i) => (
                  <article key={`${r.url}-${i}`} className="rs-result lg-panel-soft rounded-2xl p-3.5 transition hover:bg-white/[0.07]">
                    <div className="flex items-start justify-between gap-3">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="display text-[17px] leading-snug text-ink transition hover:text-cobalt"
                      >
                        {r.title}
                      </a>
                      <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                        {r.kind}
                      </span>
                    </div>
                    {r.snippet && <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{r.snippet}</p>}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="truncate text-[11px] text-ink-faint">{hostOf(r.url)}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => seedFromResult(r.url)}
                          className="rounded-full border border-white/11 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-ink-soft transition hover:bg-white/[0.08]"
                        >
                          + Crawl this
                        </button>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-cobalt-deep"
                        >
                          Open ↗
                        </a>
                      </div>
                    </div>
                  </article>
                ))}
                {search.results.length === 0 && (
                  <div className="lg-panel-soft rounded-2xl p-5 text-center text-[12.5px] text-ink-faint">
                    No live results came back for this query. DuckDuckGo may be rate-limiting the HTML endpoint — try again shortly, or use one
                    of the open library collections above.
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {legalSources.length > 0 && (
          <div className="lg-panel-soft rounded-2xl p-4 xl:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow">Real legal libraries · 70% Indian / 30% international</div>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-faint">
                  Curated public databases connected to this desk and the Archive. Open a library to search it directly, or run a query above through {engine.engine}.
                </p>
              </div>
              <span className="lg-glass-badge">{legalSources.length} sources</span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {legalSources.map((src) => (
                <a
                  key={src.name}
                  href={src.search}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="group rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5 transition hover:border-white/25 hover:bg-white/[0.08]"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="mono rounded-full border border-white/15 bg-white/[0.06] px-1.5 py-[1px] text-[8.5px] font-semibold uppercase tracking-wide text-ink-faint">{src.region === 'India' ? 'IN' : 'INT'}</span>
                    <span className="truncate text-[12px] font-semibold text-ink">{src.name}</span>
                    <Icon.ArrowRight size={11} className="ml-auto shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
                  </div>
                  <div className="mt-1 line-clamp-2 text-[10.5px] leading-snug text-ink-faint">{src.note}</div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* ---------------- Autonomous scraper ---------------- */}
        <section className="rs-reveal lg-panel rounded-3xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="eyebrow">Indigenous autonomous web scraper</div>
              <h2 className="display mt-1 text-[24px] leading-tight">Point it. It reads.</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/11 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-ink-soft">
              <span className={`dot ${hasActive ? 'bg-ochre blink' : 'bg-moss'}`} />
              {hasActive ? 'crawling' : 'idle'}
            </span>
          </div>

          <form onSubmit={startJob} className="mt-4 space-y-3">
            <label className="block">
              <span className="eyebrow">Research topic</span>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="input mt-1.5"
                placeholder="e.g. force majeure clauses in Indian construction contracts"
                maxLength={200}
              />
            </label>
            <label className="block">
              <span className="eyebrow">Seed URLs <span className="normal-case tracking-normal text-ink-faint">(optional, one per line)</span></span>
              <textarea
                value={seedText}
                onChange={(e) => setSeedText(e.target.value)}
                className="input mt-1.5 font-mono text-[11.5px]"
                rows={2}
                placeholder="https://example.org/legal-guide"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="eyebrow">Link depth</span>
                <select
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                  className="input mt-1.5 !rounded-full"
                >
                  <option value={0}>0 · seeds only</option>
                  <option value={1}>1 · follow relevant links</option>
                  <option value={2}>2 · two hops</option>
                </select>
              </label>
              <label className="block">
                <span className="eyebrow">Page budget</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                  className="input mt-1.5"
                />
              </label>
            </div>
            {scrapeError && (
              <div className="rounded-xl border border-seal/25 bg-seal/5 px-3 py-2 text-[12px] text-seal" role="alert">
                {scrapeError}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="max-w-[290px] text-[10.5px] leading-snug text-ink-faint">
                Same-host BFS · relevance scoring · robots.txt · SSRF guard · 10s fetch timeout · 512 KB page cap.
              </p>
              <button type="submit" className="btn btn-primary" disabled={starting}>
                {starting ? <Icon.Spinner size={14} /> : <Icon.Play size={13} />}
                {starting ? 'Starting…' : 'Start autonomous crawl'}
              </button>
            </div>
          </form>

          {/* Job list */}
          <div className="mt-5 border-t hairline pt-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Crawl jobs</div>
              <button type="button" onClick={() => void loadJobs()} className="text-[11px] font-semibold text-cobalt hover:underline">
                Refresh
              </button>
            </div>
            {jobs.length === 0 && (
              <div className="mt-2 text-[12px] text-ink-faint">No crawls yet. Start one above — results stay in memory for this server run.</div>
            )}
            <div className="mt-2.5 space-y-2">
              {jobs.slice(0, 8).map((j) => {
                const pct = Math.min(100, Math.round((j.page_count / Math.max(1, j.max_pages)) * 100));
                const open = openJob === j.id;
                return (
                  <div key={j.id} className="lg-panel-soft rounded-2xl p-3">
                    <button
                      type="button"
                      className="flex w-full items-start justify-between gap-3 text-left"
                      onClick={() => {
                        setOpenJob(open ? '' : j.id);
                        if (!open) void loadJob(j.id);
                      }}
                      aria-expanded={open}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-semibold">{j.topic || j.seed_urls[0] || 'Untitled crawl'}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-faint">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${STATUS_TONE[j.status] || ''}`}>{j.status}</span>
                          <span>{j.page_count}/{j.max_pages} pages</span>
                          <span>· {j.word_total.toLocaleString()} words</span>
                          {j.mode === 'auto' && <span>· auto-discovered</span>}
                        </div>
                      </div>
                      <Icon.ChevronDown size={14} className={`mt-1 shrink-0 text-ink-faint transition ${open ? 'rotate-180' : ''}`} />
                    </button>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${j.status === 'failed' ? 'bg-seal' : j.status === 'cancelled' ? 'bg-ink-faint' : 'bg-cobalt'}`}
                        style={{ width: `${j.status === 'done' ? 100 : pct}%` }}
                      />
                    </div>

                    {open && (
                      <div className="mt-3 space-y-3">
                        {(j.status === 'running' || j.status === 'queued') && (
                          <button type="button" onClick={() => void cancelJob(j.id)} className="btn btn-sm btn-danger">
                            <Icon.Stop size={11} /> Cancel crawl
                          </button>
                        )}
                        {j.error && <div className="rounded-lg border border-seal/25 bg-seal/5 px-2.5 py-1.5 text-[11.5px] text-seal">{j.error}</div>}
                        {j.pages.length > 0 && (
                          <div>
                            <div className="eyebrow">Pages read</div>
                            <ul className="mt-1.5 space-y-1.5">
                              {j.pages.map((p) => (
                                <li key={p.url} className="rounded-xl border border-white/11 bg-white/[0.05] px-2.5 py-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <a href={p.url} target="_blank" rel="noreferrer noopener" className="text-[12px] font-semibold leading-snug text-ink hover:text-cobalt hover:underline">
                                      {p.title || hostOf(p.url)}
                                    </a>
                                    <span className="shrink-0 text-[10px] text-ink-faint">{p.word_count ?? 0}w</span>
                                  </div>
                                  <div className="mt-0.5 truncate text-[10.5px] text-ink-faint">
                                    depth {p.depth ?? 0} · {hostOf(p.final_url || p.url)}
                                    {typeof p.relevance === 'number' ? ` · relevance ${p.relevance}` : ''}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {j.skipped.length > 0 && (
                          <details className="rounded-xl border border-white/11 bg-white/[0.04] px-2.5 py-2">
                            <summary className="cursor-pointer text-[11.5px] font-semibold text-ink-soft">{j.skipped.length} URL(s) skipped by guards</summary>
                            <ul className="mt-1.5 space-y-1">
                              {j.skipped.slice(0, 10).map((s, i) => (
                                <li key={`${s.url}-${i}`} className="truncate text-[10.5px] text-ink-faint">
                                  <span className="font-mono">{s.url}</span> — {s.reason}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {j.log.length > 0 && (
                          <div>
                            <div className="eyebrow">Crawler log</div>
                            <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto thin-scroll rounded-xl bg-ink/[0.04] px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-ink-soft">
                              {j.log.slice(-14).map((l, i) => (
                                <div key={i}>
                                  <span className="text-ink-faint">{timeOf(l.at)}</span> {l.text}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {j.status === 'done' && (
                          <button type="button" onClick={() => { setIndexQuery(j.topic || 'contract'); void searchIndex(); }} className="text-[11px] font-semibold text-cobalt hover:underline">
                            Search this crawl in the corpus index →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* ---------------- Corpus index ---------------- */}
      <section className="rs-reveal lg-panel rounded-3xl p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="eyebrow">Scraped corpus index</div>
            <h2 className="display mt-1 text-[24px] leading-tight">Ask your own crawl.</h2>
          </div>
          <form onSubmit={searchIndex} className="flex w-full max-w-[460px] gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Search crawled corpus</span>
              <Icon.Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" />
              <input
                value={indexQuery}
                onChange={(e) => setIndexQuery(e.target.value)}
                className="input !pl-9"
                placeholder="Search words inside every page you crawled…"
                maxLength={200}
              />
            </label>
            <button type="submit" className="btn" disabled={indexLoading || !indexQuery.trim()}>
              {indexLoading ? <Icon.Spinner size={13} /> : <Icon.Find size={13} />} Search
            </button>
          </form>
        </div>

        {indexHits && (
          <div className="mt-4">
            {indexHits.length === 0 ? (
              <div className="lg-panel-soft rounded-2xl p-5 text-center text-[12.5px] text-ink-faint">
                Nothing indexed matches “{indexQuery}”. Run a crawl first, then search again.
              </div>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {indexHits.map((h, i) => (
                  <article key={`${h.url}-${i}`} className="lg-panel-soft rounded-2xl p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <a href={h.url} target="_blank" rel="noreferrer noopener" className="display text-[16px] leading-snug hover:text-cobalt">
                        {h.title || hostOf(h.url)}
                      </a>
                      <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-ink-faint">score {h.score}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">…{h.snippet}…</p>
                    <div className="mt-2 flex items-center justify-between text-[10.5px] text-ink-faint">
                      <span className="truncate">{hostOf(h.url)}</span>
                      <span className="shrink-0">topic: {h.topic || '—'}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
        {!indexHits && (
          <p className="mt-3 text-[12px] text-ink-faint">
            Every page the crawler reads is stored in this in-memory index (full text). Search returns the strongest passages with a relevance score.
          </p>
        )}
      </section>
    </div>
  );
}

export default function ResearchPage() {
  return (
    <AppShell>
      <ResearchInner />
    </AppShell>
  );
}
