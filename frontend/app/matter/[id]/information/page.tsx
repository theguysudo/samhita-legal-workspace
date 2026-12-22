'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { blockText } from '@/lib/demo';
import { api } from '@/lib/api';
import { DEFAULT_NEWS, NEWS, TASK_META, taskProgress, type Milestone, type NewsItem } from '@/lib/workspace-data';

type LiveUpdate = { title: string; url: string; snippet: string; source: string; date?: string };

/** RSS snippets sometimes carry only a publication timestamp — show it as a date, not raw GMT text. */
function cleanLiveSnippet(raw: string): { date: string; snippet: string } {
  const s = (raw || '').trim();
  if (/^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return { date: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }), snippet: '' };
  }
  return { date: '', snippet: s };
}

const KIND_TONE: Record<NewsItem['kind'], 'cobalt' | 'seal' | 'moss' | 'ochre' | 'neutral'> = {
  Filing: 'cobalt',
  Regulatory: 'moss',
  Court: 'seal',
  Market: 'cobalt',
  Press: 'neutral',
  Client: 'ochre',
};

const SCAN_STEPS = [
  'Searching the case database for connected files and revisions…',
  'Reading public filings, news and client communications…',
  'Cross-checking facts against the working draft…',
  'Drawing the progress map…',
];

function pct(ms: Milestone[]) {
  if (!ms.length) return 0;
  const total = ms.reduce((a, m) => a + (m.weight ?? 1), 0);
  const done = ms.reduce((a, m) => a + (m.weight ?? 1) * (m.state === 2 ? 1 : m.state === 1 ? 0.5 : 0), 0);
  return Math.round((done / total) * 100);
}

function short(s: string, max = 24) {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function InfoInner() {
  const { id: matterId } = useParams<{ id: string }>();
  const { state, user, getMatter, isMember, myMatters, roleIn } = useSamhita();
  const matter = getMatter(matterId);
  const member = isMember(matterId);
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'done'>('idle');
  const [step, setStep] = useState(0);
  const [lastRun, setLastRun] = useState<string>('');
  const [live, setLive] = useState<LiveUpdate[]>([]);
  const [liveState, setLiveState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [liveNotice, setLiveNotice] = useState<string>('');
  const [liveEngine, setLiveEngine] = useState<string>('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const liveSeq = useRef(0);

  const fetchLiveUpdates = (m: { name: string; client: string; kind: string; id: string }) => {
    const seq = ++liveSeq.current;
    setLiveState('loading');
    setLiveNotice('');
    const broadQuery = m.id === 'A-ACQ-001'
      ? 'India acquisition merger competition law news'
      : m.id === 'B-MATTER-001'
        ? 'India supplier contract dispute news'
        : m.id === 'A-RESTRICTED-002'
          ? 'India commercial arbitration court news'
          : `${m.kind} India legal news`;
    const q = m.id === 'A-ACQ-001'
      ? 'Sahyadri Components Kaveri Devices acquisition'
      : `${m.name} ${m.kind} India legal news`;
    const load = (query: string, isFallback: boolean): Promise<LiveUpdate[]> =>
      api<{ results?: { title: string; url: string; snippet: string; source: string }[]; notice?: string | null; engine?: string }>(
        `/research/search?q=${encodeURIComponent(query)}&scope=web&limit=6`,
        { timeoutMs: 20000, silent: true },
      ).then((res) => {
        if (seq !== liveSeq.current) return [] as LiveUpdate[];
        if (res.engine) setLiveEngine(res.engine);
        const items = (res.results || [])
          .filter((r) => r.title && r.url)
          .map((r) => {
            const clean = cleanLiveSnippet(r.snippet || '');
            return { title: r.title, url: r.url, snippet: clean.snippet, date: clean.date, source: r.source || 'Web' };
          });
        if (items.length === 0 && !isFallback) return load(broadQuery, true);
        setLive(items);
        setLiveNotice(
          isFallback && items.length > 0
            ? `No live results matched the matter’s demo party names, so these are the latest public updates for this practice area (${broadQuery}).`
            : res.notice || '',
        );
        setLiveState('done');
        return items;
      });
    load(q, false).catch(() => {
      if (seq !== liveSeq.current) return;
      setLiveState('error');
    });
  };

  const runScan = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPhase('scanning');
    setStep(0);
    SCAN_STEPS.forEach((_, i) => {
      timers.current.push(setTimeout(() => setStep(i), i * 420));
    });
    timers.current.push(
      setTimeout(() => {
        setPhase('done');
        setLastRun(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      }, SCAN_STEPS.length * 420 + 220),
    );
    if (matter) fetchLiveUpdates(matter);
  };

  useEffect(() => {
    runScan();
    return () => timers.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matterId]);

  const meta = TASK_META[matterId];
  const news = useMemo(() => NEWS[matterId] || (matter ? DEFAULT_NEWS(matter.name, matter.client) : []), [matterId, matter]);

  // Cross-database scan, limited to matters this account is allowed to see.
  const db = useMemo(() => {
    if (!matter || !user) return { accessible: 0, files: [] as { id: string; name: string; matterId: string; matterName: string; folder: string; kind: string; source: string; snippet: string; sameMatter: boolean; href: string }[], blocks: 0 };
    const allowed = myMatters();
    const keywords = [matter.name, matter.client, ...matter.name.split(/\s+/).filter((w) => w.length > 4)].map((k) => k.toLowerCase());
    const extra = matter.id === 'A-ACQ-001' ? ['kaveri', 'sahyadri', 'liability', 'notice', 'confidentiality'] : matter.id === 'B-MATTER-001' ? ['malabar', 'supplier', 'batch'] : matter.id === 'A-RESTRICTED-002' ? ['aravali', 'vindhya', 'invoice'] : [];
    const allKw = Array.from(new Set([...keywords, ...extra]));
    let blockCount = 0;
    const rows = [] as { id: string; name: string; matterId: string; matterName: string; folder: string; kind: string; source: string; snippet: string; sameMatter: boolean; href: string }[];
    for (const m of allowed) {
      for (const f of state.files.filter((x) => x.matter_id === m.id && x.source_id !== 'FOLDER')) {
        blockCount += f.blocks.length;
        const full = f.blocks.map((b) => blockText(b)).join(' ');
        const hit = allKw.find((k) => full.toLowerCase().includes(k) || f.name.toLowerCase().includes(k) || f.summary.toLowerCase().includes(k));
        const same = f.matter_id === matter.id;
        if (!same && !hit) continue;
        const idx = hit ? full.toLowerCase().indexOf(hit) : -1;
        const snippet = idx >= 0 ? full.slice(Math.max(0, idx - 60), idx + 120).trim() : f.summary;
        rows.push({
          id: f.id, name: f.name, matterId: m.id, matterName: m.name, folder: f.folder, kind: f.kind, source: `${f.source_id} r${f.rev}`,
          snippet, sameMatter: same,
          href: f.kind === 'docx' ? `/matter/${m.id}/editor?doc=${f.id}` : `/matter/${m.id}/files?open=${f.id}`,
        });
      }
    }
    rows.sort((a, b) => Number(b.sameMatter) - Number(a.sameMatter));
    return { accessible: allowed.length, files: rows, blocks: blockCount };
  }, [matter, user, myMatters, state.files]);

  if (!matter || !isMember(matterId) || !user) return null;

  const milestones: Milestone[] = meta?.milestones || [
    { id: 'g1', label: 'Matter opened', ownerRole: 'partner', state: 2 },
    { id: 'g2', label: 'Documents indexed', ownerRole: 'editor', state: 1 },
    { id: 'g3', label: 'Review in progress', ownerRole: 'editor', state: 1 },
    { id: 'g4', label: 'Partner sign-off', ownerRole: 'partner', state: 0 },
  ];
  const progress = meta ? taskProgress(meta) : pct(milestones);
  const groups = [
    { title: 'Preparation', ms: milestones.slice(0, Math.ceil(milestones.length / 4)), x: 300, y: 105 },
    { title: 'Drafting', ms: milestones.slice(Math.ceil(milestones.length / 4), Math.ceil(milestones.length / 2)), x: 300, y: 365 },
    { title: 'Review', ms: milestones.slice(Math.ceil(milestones.length / 2), Math.ceil((milestones.length * 3) / 4)), x: 780, y: 105 },
    { title: 'Approval & closing', ms: milestones.slice(Math.ceil((milestones.length * 3) / 4)), x: 780, y: 365 },
  ].filter((g) => g.ms.length > 0);

  const role = roleIn(matterId);
  const facts = meta?.facts || [
    { label: 'Client', value: matter.client },
    { label: 'Reference', value: matter.ref },
    { label: 'Status', value: matter.status },
  ];
  const issues = meta?.openIssues || [];
  const brief = meta?.brief || [{ heading: 'Matter', body: matter.summary }];

  // Mind-map leaf layout: leaves fan outward from each phase node (left phases → left edge, right phases → right edge).
  const W = 1080, H = 470;
  const cx = 540, cy = 235;
  const leaves: { id: string; label: string; state: number; owner: string; x: number; y: number; phaseX: number; phaseY: number; side: 'l' | 'r' }[] = [];
  groups.forEach((g) => {
    const side: 'l' | 'r' = g.x < cx ? 'l' : 'r';
    const yStart = g.y - ((g.ms.length - 1) * 46) / 2;
    g.ms.forEach((ms, i) => {
      leaves.push({
        id: ms.id, label: ms.label, state: ms.state, owner: ms.ownerRole,
        x: side === 'l' ? 16 : W - 16, y: yStart + i * 46, phaseX: g.x, phaseY: g.y, side,
      });
    });
  });

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border hairline bg-ink p-5 text-paper-soft shadow-card sm:p-6">
        <div className="paper-grain pointer-events-none absolute inset-0 opacity-30" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-[680px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/8 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#bababa]">
                <Icon.Sparkle size={12} /> AI information brief
              </span>
              {matter.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted matter</Chip>}
              <span className="mono text-[10.5px] text-paper/45">{matter.ref}</span>
            </div>
            <h1 className="display mt-3 text-[28px] leading-tight sm:text-[34px]">{matter.name} — everything connected, in one place.</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-paper/70">
              Samhita searched the files you can access ({db.files.length} connected file{db.files.length === 1 ? '' : 's'} from {db.accessible} accessible matter{db.accessible === 1 ? '' : 's'}, {db.blocks} text blocks) and public
              updates about this matter, then summarised the position and mapped its progress.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button className="btn btn-sm !border-white/20 !bg-white/10 !text-[#f1f1f1] hover:!bg-white/10" onClick={runScan} disabled={phase === 'scanning'}>
                {phase === 'scanning' ? <Icon.Spinner size={12} /> : <Icon.Refresh size={12} />} {phase === 'scanning' ? 'Scanning…' : 'Refresh brief'}
              </button>
              <Link href={`/matter/${matterId}`} className="btn btn-sm !border-white/20 !bg-transparent !text-[#f1f1f1] hover:!bg-white/10"><Icon.Home size={12} /> Matter overview</Link>
              <Link href={`/matter/${matterId}/files`} className="btn btn-sm !border-white/20 !bg-transparent !text-[#f1f1f1] hover:!bg-white/10"><Icon.Folder size={12} /> Files ({state.files.filter((f) => f.matter_id === matterId).length})</Link>
              {phase === 'done' && lastRun && <span className="text-[11px] text-paper/50">Last refreshed {lastRun}</span>}
            </div>
            {phase === 'scanning' && (
              <div className="fade-up mt-4 max-w-[520px] rounded-xl border border-white/8 bg-white/[0.06] px-3.5 py-3">
                <div className="flex items-center gap-2 text-[12px] text-paper/85"><Icon.Spinner size={13} className="text-[#bababa]" /> {SCAN_STEPS[step]}</div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full rounded-full bg-[#b3b3b3] transition-all duration-300" style={{ width: `${((step + 1) / SCAN_STEPS.length) * 100}%` }} />
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-white/8 bg-white/[0.06] px-4 py-3">
            <div className="relative flex h-[78px] w-[78px] items-center justify-center">
              <svg width="78" height="78" className="-rotate-90">
                <circle cx="39" cy="39" r="32" fill="none" stroke="rgba(255, 255, 255, 0.14)" strokeWidth="7" />
                <circle cx="39" cy="39" r="32" fill="none" stroke="#b3b3b3" strokeWidth="7" strokeLinecap="round" strokeDasharray={2 * Math.PI * 32} strokeDashoffset={2 * Math.PI * 32 * (1 - progress / 100)} />
              </svg>
              <span className="display absolute text-[20px] leading-none">{progress}%</span>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/50">Case progress</div>
              <div className="mt-1 text-[12.5px] text-paper/85">{milestones.filter((m) => m.state === 2).length} done · {milestones.filter((m) => m.state === 1).length} in progress · {milestones.filter((m) => m.state === 0).length} to do</div>
              <div className="mt-0.5 text-[11px] text-paper/50">Your role: {role === 'invited_reviewer' ? 'Viewer' : role}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Progress mind map */}
      <section className="card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline px-5 py-3.5">
          <div>
            <div className="eyebrow">Progress mind map</div>
            <h2 className="display mt-0.5 text-[21px] leading-tight">How far this matter has moved</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-ink-faint">
            <span className="inline-flex items-center gap-1"><span className="dot bg-moss" /> Done</span>
            <span className="inline-flex items-center gap-1"><span className="dot bg-cobalt" /> In progress</span>
            <span className="inline-flex items-center gap-1"><span className="dot bg-ink/20" /> To do</span>
          </div>
        </div>
        <div className="overflow-x-auto thin-scroll p-2 sm:p-4">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[680px]" role="img" aria-label={`Progress mind map for ${matter.name}: ${progress}% complete`}>
            <defs>
              <radialGradient id="info-center" cx="50%" cy="45%" r="70%">
                <stop offset="0%" stopColor="#434343" />
                <stop offset="100%" stopColor="#141414" />
              </radialGradient>
              <filter id="info-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#181818" floodOpacity="0.16" />
              </filter>
            </defs>

            {/* phase → center edges */}
            {groups.map((g) => {
              const d = `M ${g.x} ${g.y} C ${g.x < cx ? g.x + 130 : g.x - 130} ${g.y}, ${cx + (g.x < cx ? -150 : 150)} ${cy}, ${cx + (g.x < cx ? -96 : 96)} ${cy}`;
              const gp = pct(g.ms);
              return <path key={`gc-${g.title}`} d={d} fill="none" stroke={gp === 100 ? '#686868' : 'rgba(66, 66, 66, 0.45)'} strokeWidth="2.2" />;
            })}
            {/* phase → leaf edges */}
            {leaves.map((l) => {
              const d = `M ${l.phaseX + (l.side === 'l' ? -74 : 74)} ${l.phaseY} C ${l.phaseX + (l.side === 'l' ? -150 : 150)} ${l.phaseY}, ${l.side === 'l' ? l.x + 244 : l.x - 244} ${l.y}, ${l.side === 'l' ? l.x + 208 : l.x - 208} ${l.y}`;
              return <path key={`gl-${l.id}`} d={d} fill="none" stroke={l.state === 2 ? 'rgba(104, 104, 104, 0.55)' : l.state === 1 ? 'rgba(66, 66, 66, 0.45)' : 'rgba(24, 24, 24, 0.14)'} strokeWidth="1.4" />;
            })}

            {/* Center */}
            <g filter="url(#info-shadow)">
              <rect x={cx - 96} y={cy - 50} width="192" height="100" rx="52" fill="url(#info-center)" />
            </g>
            <text x={cx} y={cy - 18} textAnchor="middle" fontSize="11" fontWeight="600" fill="rgba(242, 242, 242, 0.65)" letterSpacing="1.2">MATTER</text>
            <text x={cx} y={cy + 4} textAnchor="middle" fontSize="16" fontWeight="600" fill="#ffffff" fontFamily="var(--font-display), Georgia, serif">{short(meta?.title || matter.name, 18)}</text>
            <text x={cx} y={cy + 25} textAnchor="middle" fontSize="11" fill="#b3b3b3" fontWeight="700">{progress}% complete</text>

            {/* Phase nodes + leaves */}
            {groups.map((g) => {
              const gp = pct(g.ms);
              const done = g.ms.every((m) => m.state === 2);
              const active = g.ms.some((m) => m.state === 1);
              return (
                <g key={g.title}>
                  <g filter="url(#info-shadow)">
                    <rect x={g.x - 74} y={g.y - 24} width="148" height="48" rx="14" fill={done ? '#686868' : active ? '#1b1b1b' : '#ececec'} stroke={done ? '#4d4d4d' : active ? '#bababa' : 'rgba(24, 24, 24, 0.16)'} strokeWidth="1.4" />
                  </g>
                  <text x={g.x} y={g.y - 4} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={done ? '#ffffff' : '#f1f1f1'}>{g.title}</text>
                  <text x={g.x} y={g.y + 12} textAnchor="middle" fontSize="9.5" fill={done ? 'rgba(255, 255, 255, 0.8)' : active ? '#bababa' : '#686868'}>{gp}% · {g.ms.length} step{g.ms.length === 1 ? '' : 's'}</text>
                </g>
              );
            })}
            {leaves.map((l) => {
              const fill = l.state === 2 ? 'rgba(104, 104, 104, 0.1)' : l.state === 1 ? 'rgba(66, 66, 66, 0.08)' : 'rgba(24, 24, 24, 0.035)';
              const stroke = l.state === 2 ? 'rgba(104, 104, 104, 0.5)' : l.state === 1 ? 'rgba(66, 66, 66, 0.5)' : 'rgba(24, 24, 24, 0.16)';
              const dot = l.state === 2 ? '#686868' : l.state === 1 ? '#bababa' : 'rgba(24, 24, 24, 0.2)';
              const bx = l.side === 'l' ? l.x : l.x - 200;
              return (
                <g key={l.id} filter="url(#info-shadow)">
                  <rect x={bx} y={l.y - 15} width="200" height="30" rx="15" fill={fill} stroke={stroke} strokeWidth="1" />
                  <circle cx={bx + 16} cy={l.y} r="5" fill={dot} />
                  {l.state === 1 && <circle cx={bx + 16} cy={l.y} r="8" fill="none" stroke={dot} strokeOpacity="0.35" strokeWidth="2" />}
                  <text x={bx + 28} y={l.y + 3.5} fontSize="9.8" fill="#3a3a3a" fontWeight={l.state === 1 ? 600 : 500}>{short(l.label, 28)}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="grid gap-2 border-t hairline bg-paper-soft/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((g) => (
            <div key={g.title} className="rounded-xl border hairline bg-paper/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold">{g.title}</span>
                <span className="mono text-[11px] text-ink-faint">{pct(g.ms)}%</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
                <div className="h-full rounded-full" style={{ width: `${pct(g.ms)}%`, background: pct(g.ms) === 100 ? 'var(--moss)' : 'var(--cobalt)' }} />
              </div>
              <div className="mt-2 space-y-1">
                {g.ms.map((ms) => (
                  <div key={ms.id} className="flex items-start gap-1.5 text-[11px] leading-snug text-ink-soft">
                    <span className={`mt-1.5 dot shrink-0 ${ms.state === 2 ? 'bg-moss' : ms.state === 1 ? 'bg-cobalt' : 'bg-ink/20'}`} />
                    <span>{ms.label}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          {/* AI brief */}
          <section className="card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow">AI summary</div>
                <h2 className="display mt-0.5 text-[22px] leading-tight">Where the matter stands</h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border hairline bg-paper/70 px-2.5 py-1 text-[10.5px] text-ink-faint"><Icon.Sparkle size={11} className="text-cobalt" /> Generated from case files &amp; public sources</span>
            </div>
            <div className="mt-3 space-y-3">
              {brief.map((b) => (
                <div key={b.heading} className="rounded-xl border hairline bg-paper/50 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-cobalt-deep">{b.heading}</div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{b.body}</p>
                </div>
              ))}
            </div>
            {issues.length > 0 && (
              <div className="mt-4">
                <div className="eyebrow">Open questions to resolve</div>
                <ul className="mt-2 space-y-1.5">
                  {issues.map((it) => (
                    <li key={it} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-soft">
                      <span className="mt-1.5 dot shrink-0 bg-ochre" /> {it}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Public updates & news */}
          <section className="card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow">Current updates &amp; news</div>
                <h2 className="display mt-0.5 text-[22px] leading-tight">What is being said publicly</h2>
              </div>
              <span className="text-[11px] text-ink-faint">{news.length} curated item{news.length === 1 ? '' : 's'}{liveState === 'done' && live.length ? ` · ${live.length} live public result${live.length === 1 ? '' : 's'}` : ''}</span>
            </div>

            {/* Live public updates pulled from the web */}
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-ink">
                  <Icon.Globe size={14} className="text-cobalt" /> Live public updates
                  <span className="rounded-full border border-cobalt/25 bg-cobalt/[0.06] px-2 py-[2px] text-[9.5px] font-semibold uppercase tracking-[0.06em] text-cobalt-deep">{liveEngine || 'Exa / web'}</span>
                  {liveState === 'loading' && <Icon.Spinner size={12} className="text-cobalt" />}
                </div>
                <button className="btn btn-sm" onClick={() => matter && fetchLiveUpdates(matter)} disabled={liveState === 'loading'}>
                  <Icon.Refresh size={12} /> Refresh live
                </button>
              </div>
              {liveState === 'loading' && (
                <div className="mt-2 space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="animate-pulse rounded-xl border hairline bg-paper/40 p-3">
                      <div className="h-3 w-2/3 rounded bg-ink/10" />
                      <div className="mt-2 h-2.5 w-full rounded bg-ink/[0.07]" />
                      <div className="mt-1.5 h-2.5 w-4/5 rounded bg-ink/[0.07]" />
                    </div>
                  ))}
                </div>
              )}
              {liveState === 'done' && live.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {live.map((n, i) => (
                    <a
                      key={`${n.url}-${i}`}
                      href={n.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group block rounded-xl border hairline bg-paper/50 p-3.5 transition hover:border-cobalt/40 hover:bg-white/[0.08]"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Chip tone="cobalt"><Icon.Globe size={9} /> Live</Chip>
                        <span className="text-[10.5px] font-medium text-ink-soft">{n.source}</span>
                        {n.date && <span className="text-[10.5px] text-ink-faint">· {n.date}</span>}
                      </div>
                      <div className="display mt-1.5 text-[15.5px] leading-snug text-ink group-hover:text-cobalt-deep">{n.title}</div>
                      {n.snippet && <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-ink-soft">{n.snippet}</p>}
                      <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-cobalt">Open source <Icon.ArrowRight size={11} /></div>
                    </a>
                  ))}
                  {liveNotice && <div className="text-[10.5px] leading-snug text-ink-faint">{liveNotice}</div>}
                </div>
              )}
              {liveState === 'error' && (
                <div className="mt-2 rounded-xl border border-dashed border-ink/15 px-3 py-3 text-[11.5px] text-ink-faint">
                  Live public search is unavailable right now. Showing the curated brief below; try “Refresh live” when the connection is back.
                </div>
              )}
              {liveState === 'done' && live.length === 0 && (
                <div className="mt-2 rounded-xl border border-dashed border-ink/15 px-3 py-3 text-[11.5px] text-ink-faint">
                  No live public results were returned for this query. The curated brief below still covers the matter.
                </div>
              )}
            </div>

            <div className="rule-label mt-5">Curated case updates · fictional demo feed</div>
            <div className="mt-3 space-y-3">
              {news.map((n) => (
                <article key={n.id} className="rounded-xl border hairline bg-paper/50 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={KIND_TONE[n.kind]}>{n.kind}</Chip>
                    <span className="text-[11px] font-medium text-ink-soft">{n.source}</span>
                    <span className="text-[11px] text-ink-faint">· {n.date}</span>
                  </div>
                  <h3 className="display mt-2 text-[18px] leading-snug">{n.headline}</h3>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{n.summary}</p>
                  <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-cobalt/20 bg-cobalt/[0.04] px-3 py-2 text-[12px] leading-snug text-cobalt-deep">
                    <Icon.Info size={13} className="mt-0.5 shrink-0" />
                    <span><strong>Why it matters:</strong> {n.why}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Database cross-reference */}
          <section className="card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow">Connected files across the database</div>
                <h2 className="display mt-0.5 text-[22px] leading-tight">Every relevant file, pulled together</h2>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint"><Icon.Shield size={12} className="text-cobalt" /> Access-filtered</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">
              The search looked across the {db.accessible} matter{db.accessible === 1 ? '' : 's'} your account can access and matched names, summaries and paragraph text against “{matter.name}”, “{matter.client}” and related terms. Files outside your access are never searched.
            </p>
            <div className="mt-3.5 space-y-2">
              {db.files.map((f) => (
                <Link key={`${f.matterId}-${f.id}`} href={f.href} className="flex items-start gap-3 rounded-xl border hairline bg-paper/50 p-3 transition hover:border-cobalt/40 hover:bg-white/[0.08]">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${f.kind === 'pdf' ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}>
                    <Icon.Doc size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-semibold">{f.name}</span>
                      {f.sameMatter ? <Chip tone="cobalt">this matter</Chip> : <Chip tone="ochre">connected</Chip>}
                      <span className="mono text-[10px] text-ink-faint">{f.source}</span>
                    </span>
                    <span className="mt-0.5 block text-[11px] text-ink-faint">{f.matterName} · {f.folder}</span>
                    <span className="mt-1 block line-clamp-2 text-[11.5px] leading-snug text-ink-soft">“{f.snippet}”</span>
                  </span>
                  <Icon.ChevronRight size={14} className="mt-1 shrink-0 text-ink-faint" />
                </Link>
              ))}
              {db.files.length === 0 && <div className="rounded-xl border border-dashed border-ink/15 px-3 py-6 text-center text-[12px] text-ink-faint">No connected files found.</div>}
            </div>
          </section>
        </div>

        {/* Right rail */}
        <aside className="space-y-4">
          <section className="card rounded-2xl p-4">
            <div className="eyebrow">Key facts</div>
            <dl className="mt-3 space-y-2.5">
              {facts.map((f) => (
                <div key={f.label} className="flex items-start justify-between gap-3 border-b hairline pb-2.5 last:border-0 last:pb-0">
                  <dt className="text-[11.5px] text-ink-faint">{f.label}</dt>
                  <dd className={`text-right text-[12px] font-semibold leading-snug ${f.tone === 'warn' ? 'text-[#d7d7d7]' : f.tone === 'ok' ? 'text-moss' : 'text-ink'}`}>{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card rounded-2xl p-4">
            <div className="eyebrow">Sources scanned</div>
            <div className="mt-3 space-y-2.5 text-[12px]">
              {[
                ['Case files in this matter', state.files.filter((f) => f.matter_id === matterId && f.source_id !== 'FOLDER').length],
                ['Connected files across accessible matters', db.files.length],
                ['Text blocks searched', db.blocks],
                ['Public updates & news items', news.length],
                ['Team members', state.team.filter((t) => t.matter_id === matterId && t.status === 'Active').length],
              ].map(([k, v]) => (
                <div key={k as string} className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">{k}</span>
                  <span className="mono text-[12px] font-semibold">{v}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-lg border hairline bg-paper/60 px-3 py-2 text-[11px] leading-relaxed text-ink-faint">
              <Icon.Shield size={12} className="mr-1 inline text-cobalt" /> The scan is scoped to your account’s matters. News items and AI summaries in this prototype are fictional demonstration content.
            </div>
          </section>

          <section className="rounded-2xl border hairline bg-cobalt-wash/60 p-4">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-cobalt-deep"><Icon.Map size={15} /> See it on the map</div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-cobalt-deep/80">Open the Matter Atlas to see this matter, its files and its team in relation to the rest of the practice.</p>
            <Link href="/atlas" className="btn btn-sm mt-3 !border-cobalt/30 !text-cobalt-deep hover:!bg-white/15">Open Atlas <Icon.ArrowRight size={12} /></Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function MatterInformationPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <MatterShell matterId={id}>
      <MatterHeader matterId={id} title="Information" subtitle="AI-gathered case brief, public updates, connected files and a progress mind map." />
      <InfoInner />
    </MatterShell>
  );
}
