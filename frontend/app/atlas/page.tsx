'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { AppShell, Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { USERS, type Matter } from '@/lib/demo';
import { TASK_META, taskProgress } from '@/lib/workspace-data';

type NodeKind = 'hub' | 'matter' | 'file' | 'member';

type Sel = { kind: NodeKind; id: string } | null;

function shortName(s: string, max = 22) {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function roleLabel(role: string) {
  return role === 'partner' ? 'Partner' : role === 'editor' ? 'Editor' : role === 'invited_reviewer' ? 'Viewer' : role;
}

const KIND_LABEL: Record<string, string> = {
  edit: 'Edit', comment: 'Comment', review: 'Review', merge: 'Merge', access: 'Access', ai: 'AI', file: 'File',
};

function ActivityFeed({ items, limit = 8, empty = 'No recorded activity for this item yet.' }: { items: { id: string; at: string; actor: string; actor_id?: string; action: string; detail: string; kind: string }[]; limit?: number; empty?: string }) {
  const rows = [...items].reverse().slice(0, limit);
  if (!rows.length) {
    return <div className="rounded-lg border border-dashed hairline px-3 py-3 text-[11.5px] leading-relaxed text-ink-faint">{empty}</div>;
  }
  return (
    <ol className="relative space-y-3.5">
      <span className="pointer-events-none absolute left-[5px] top-1 bottom-1 w-px bg-ink/10" aria-hidden />
      {rows.map((a) => (
        <li key={a.id} className="relative flex gap-2.5 pl-0">
          <span className={`relative z-10 mt-1 flex h-[11px] w-[11px] shrink-0 items-center justify-center rounded-full border-2 border-paper ${a.kind === 'merge' ? 'bg-cobalt' : a.kind === 'comment' ? 'bg-moss' : a.kind === 'access' ? 'bg-ochre' : a.kind === 'review' ? 'bg-seal' : 'bg-ink-faint'}`} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-[12px] font-semibold text-ink">{a.actor}</span>
              <span className="text-[11.5px] text-ink-soft">{a.action.toLowerCase()}</span>
              <span className="mono ml-auto shrink-0 text-[9.5px] text-ink-faint">{a.at}</span>
            </div>
            <div className="mt-0.5 text-[11.5px] leading-snug text-ink-soft">{a.detail}</div>
            <div className="mono mt-1 text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">{KIND_LABEL[a.kind] || a.kind}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function AtlasInner() {
  const { user, state, myMatters, roleIn, getMatter } = useSamhita();
  const matters = useMemo(() => myMatters(), [myMatters, state.team, user]);
  const [selectedMatterId, setSelectedMatterId] = useState<string>('');
  const [sel, setSel] = useState<Sel>(null);
  const [focusTeam, setFocusTeam] = useState(true);
  const [focusFiles, setFocusFiles] = useState(true);

  useEffect(() => {
    if (!selectedMatterId || !matters.some((m) => m.id === selectedMatterId)) {
      setSelectedMatterId(matters[0]?.id || '');
    }
  }, [matters, selectedMatterId]);

  const selectMatter = (id: string) => {
    setSelectedMatterId(id);
    setSel({ kind: 'matter', id });
  };

  if (!user) return null;

  const metaFor = (m: Matter) => TASK_META[m.id];
  const matter = matters.find((m) => m.id === selectedMatterId) || matters[0];
  const files = matter ? state.files.filter((f) => f.matter_id === matter.id) : [];
  const members = matter ? state.team.filter((t) => t.matter_id === matter.id && t.status === 'Active') : [];
  const progress = matter ? taskProgress(metaFor(matter)) : 0;

  // Graph geometry (viewBox 1160 x 640)
  const W = 1160, H = 640;
  const hub = { x: 100, y: H / 2 };
  const mx = 370;
  const matterNodes = matters.map((m, i) => {
    const n = Math.max(1, matters.length);
    const y = n === 1 ? H / 2 : 90 + (i * (H - 180)) / (n - 1);
    return { m, x: mx, y, meta: metaFor(m), progress: taskProgress(metaFor(m)) };
  });
  const selMatterNode = matterNodes.find((n) => n.m.id === matter?.id);
  const fileX = 680;
  const visibleFiles = files.slice(0, 8);
  const fileNodes = visibleFiles.map((f, i) => {
    const n = Math.max(1, visibleFiles.length);
    const y = n === 1 ? H / 2 : 70 + (i * (H - 140)) / (n - 1);
    return { f, x: fileX, y };
  });
  const teamX = 960;
  const memberNodes = members.slice(0, 6).map((t, i) => {
    const n = Math.max(1, Math.min(6, members.length));
    const y = n === 1 ? H / 2 : 100 + (i * (H - 200)) / (n - 1);
    return { t, x: teamX, y };
  });
  const curSel = sel
    ? sel.kind === 'hub'
      ? { kind: 'hub' as const }
      : sel.kind === 'matter'
        ? { kind: 'matter' as const, m: getMatter(sel.id) }
        : sel.kind === 'file'
          ? { kind: 'file' as const, f: state.files.find((x) => x.id === sel.id) }
          : sel.kind === 'member'
            ? { kind: 'member' as const, t: state.team.find((x) => x.user_id === sel.id && x.matter_id === matter?.id) }
            : null
    : null;

  const visibleMatterIds = new Set(matters.map((m) => m.id));
  const visibleActivity = state.activity.filter((a) => (a.matterId ? visibleMatterIds.has(a.matterId) : false));
  const fileActivity = curSel?.kind === 'file' && curSel.f
    ? (() => {
        const stem = curSel.f.name.toLowerCase().replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
        const direct = state.activity.filter((a) => a.matterId === curSel.f!.matter_id && stem.some((w) => `${a.detail} ${a.action}`.toLowerCase().includes(w)));
        return direct.length ? direct : state.activity.filter((a) => a.matterId === curSel.f!.matter_id);
      })()
    : [];
  const memberActivity = curSel?.kind === 'member' && curSel.t
    ? state.activity.filter((a) => a.actor_id === curSel.t!.user_id && (a.matterId === curSel.t!.matter_id || a.matterId === matter?.id))
    : [];
  const matterActivity = matter ? state.activity.filter((a) => a.matterId === matter.id) : [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Matter Atlas · {user.firm}</div>
          <h1 className="display mt-1.5 text-[34px] leading-none sm:text-[40px]">The whole practice on one map.</h1>
          <p className="mt-2 max-w-[660px] text-[13.5px] leading-relaxed text-ink-soft">
            Firm → matters → files and branches → people. Only matters your account is a member of appear here. Select a matter to expand its files and team.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={`btn btn-sm ${focusFiles ? '!border-cobalt !bg-cobalt-wash !text-cobalt-deep' : ''}`} onClick={() => setFocusFiles((v) => !v)}>
            <Icon.Doc size={13} /> Files
          </button>
          <button className={`btn btn-sm ${focusTeam ? '!border-cobalt !bg-cobalt-wash !text-cobalt-deep' : ''}`} onClick={() => setFocusTeam((v) => !v)}>
            <Icon.Users size={13} /> Team
          </button>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Graph */}
        <section className="card relative overflow-hidden rounded-2xl">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_50%,rgba(164, 164, 164, 0.10),transparent_55%)]" />
          <div className="relative flex items-center justify-between border-b hairline bg-paper-soft/80 px-4 py-2.5">
            <span className="inline-flex items-center gap-2 text-[11.5px] text-ink-faint"><Icon.Map size={14} className="text-cobalt" /> {matters.length} matter{matters.length === 1 ? '' : 's'} · {files.length} file{files.length === 1 ? '' : 's'} · {members.length} member{members.length === 1 ? '' : 's'} in view</span>
            <span className="hidden items-center gap-3 text-[10.5px] text-ink-faint sm:flex">
              <span className="inline-flex items-center gap-1"><span className="dot bg-ink" /> firm</span>
              <span className="inline-flex items-center gap-1"><span className="dot bg-cobalt" /> matter</span>
              <span className="inline-flex items-center gap-1"><span className="dot bg-moss" /> document</span>
              <span className="inline-flex items-center gap-1"><span className="dot bg-ochre" /> person</span>
            </span>
          </div>
          <div className="relative overflow-x-auto thin-scroll p-2 sm:p-4">
            {matters.length === 0 ? (
              <div className="py-24 text-center text-[13px] text-ink-faint">No matters available to map yet.</div>
            ) : (
              <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[520px]" role="img" aria-label="Matter Atlas map">
                <defs>
                  <pattern id="atlas-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                    <path d="M32 0H0V32" fill="none" stroke="rgba(255, 255, 255, 0.06)" strokeWidth="1" />
                  </pattern>
                  <filter id="atlas-shadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#181818" floodOpacity="0.16" />
                  </filter>
                  <linearGradient id="atlas-edge" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#404040" stopOpacity="0.5" />
                    <stop offset="100%" stopColor="#404040" stopOpacity="0.12" />
                  </linearGradient>
                </defs>
                <rect width={W} height={H} fill="url(#atlas-grid)" />

                {/* hub → matter edges */}
                {matterNodes.map((n) => {
                  const active = n.m.id === matter?.id;
                  const d = `M ${hub.x + 62} ${hub.y} C ${hub.x + 150} ${hub.y}, ${mx - 170} ${n.y}, ${mx - 112} ${n.y}`;
                  return <path key={`e-${n.m.id}`} d={d} fill="none" stroke={active ? '#bababa' : 'rgba(255, 255, 255, 0.16)'} strokeWidth={active ? 2.2 : 1.4} strokeDasharray={active ? '6 5' : undefined} className={active ? 'atlas-dash' : ''} />;
                })}

                {/* selected matter → files */}
                {selMatterNode && focusFiles && fileNodes.map(({ f, x, y }) => {
                  const d = `M ${selMatterNode.x + 112} ${selMatterNode.y} C ${selMatterNode.x + 190} ${selMatterNode.y}, ${x - 170} ${y}, ${x - 82} ${y}`;
                  const active = sel?.kind === 'file' && sel.id === f.id;
                  return <path key={`ef-${f.id}`} d={d} fill="none" stroke={active ? 'var(--moss)' : 'url(#atlas-edge)'} strokeWidth={active ? 2.2 : 1.2} />;
                })}
                {/* selected matter → members */}
                {selMatterNode && focusTeam && memberNodes.map(({ t, x, y }) => {
                  const d = `M ${selMatterNode.x + 112} ${selMatterNode.y} C ${selMatterNode.x + 260} ${selMatterNode.y}, ${x - 180} ${y}, ${x - 48} ${y}`;
                  const active = sel?.kind === 'member' && sel.id === t.user_id;
                  return <path key={`em-${t.user_id}`} d={d} fill="none" stroke={active ? 'var(--ochre)' : 'rgba(201, 201, 201, 0.32)'} strokeWidth={active ? 2.2 : 1.2} />;
                })}

                {/* Hub node */}
                <g className="cursor-pointer" onClick={() => setSel({ kind: 'hub', id: 'hub' })} role="button" tabIndex={0} aria-label={`Firm overview — ${user.firm}`} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSel({ kind: 'hub', id: 'hub' }); } }}>
                  {sel?.kind === 'hub' && <rect x={hub.x - 68} y={hub.y - 42} width="136" height="84" rx="19" fill="rgba(164, 164, 164, 0.10)" stroke="rgba(164, 164, 164, 0.5)" strokeWidth="1" />}
                  <g filter="url(#atlas-shadow)">
                    <rect x={hub.x - 60} y={hub.y - 34} width="120" height="68" rx="14" fill={sel?.kind === 'hub' ? '#3a3a3a' : '#151515'} stroke={sel?.kind === 'hub' ? 'rgba(255, 255, 255, 0.42)' : 'rgba(255, 255, 255, 0.14)'} />
                  </g>
                  <g transform={`translate(${hub.x - 44}, ${hub.y - 18})`} stroke="#b3b3b3" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0L7 7zm10 0l-3 7a3 3 0 0 0 6 0l-3-7zM8 21h8" />
                  </g>
                  <text x={hub.x - 22} y={hub.y - 10} fill="#f1f1f1" fontSize="12" fontWeight="600" fontFamily="var(--font-display), Georgia, serif">Samhita</text>
                  <text x={hub.x - 44} y={hub.y + 22} fill="rgba(241, 241, 241, 0.66)" fontSize="8.5" fontFamily="var(--font-sans), sans-serif">{shortName(user.firm, 20)}</text>
                  <text x={hub.x} y={hub.y + 48} textAnchor="middle" fontSize="8" fill="#8a8a8a">Firm overview</text>
                </g>

                {/* Matter nodes */}
                {matterNodes.map(({ m, x, y, meta, progress }) => {
                  const active = m.id === matter?.id;
                  const teamCount = state.team.filter((t) => t.matter_id === m.id && t.status === 'Active').length;
                  const fileCount = state.files.filter((f) => f.matter_id === m.id).length;
                  return (
                    <g key={m.id} transform={`translate(${x},${y})`} className="cursor-pointer" onClick={() => selectMatter(m.id)} role="button" tabIndex={0} aria-label={`Open matter ${m.name}`} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectMatter(m.id); } }}>
                      {active && <rect x={-122} y={-48} width="244" height="96" rx="18" fill="rgba(164, 164, 164, 0.10)" stroke="rgba(164, 164, 164, 0.45)" strokeWidth="1" />}
                      {sel?.kind === 'matter' && sel.id === m.id && <circle cx={102} cy={-28} r="5" fill="#bababa" stroke="#1b1b1b" strokeWidth="2" />}
                      <g filter="url(#atlas-shadow)">
                        <rect x={-112} y={-38} width="224" height="76" rx="14" fill={active ? '#545454' : '#1b1b1b'} stroke={active ? '#a4a4a4' : 'rgba(255, 255, 255, 0.16)'} strokeWidth="1" />
                      </g>
                      <circle cx={-88} cy={0} r="16" fill={active ? 'rgba(255, 255, 255, 0.16)' : 'rgba(164, 164, 164, 0.14)'} />
                      <text x={-88} y={4} textAnchor="middle" fontSize="10.5" fontWeight="700" fill={active ? '#ffffff' : '#bababa'}>{progress}%</text>
                      <text x={-62} y={-10} fontSize="13.5" fontWeight="600" fill={active ? '#ffffff' : '#f1f1f1'} fontFamily="var(--font-display), Georgia, serif">{shortName(meta?.title || m.name, 22)}</text>
                      <text x={-62} y={7} fontSize="9" fill={active ? 'rgba(255, 255, 255, 0.75)' : '#bfbfbf'}>{shortName(m.client, 28)}</text>
                      <text x={-62} y={22} fontSize="8.5" fill={active ? 'rgba(255, 255, 255, 0.65)' : '#999999'}>{fileCount} files · {teamCount} people{m.restricted ? ' · restricted' : ''}</text>
                    </g>
                  );
                })}

                {/* File nodes */}
                {selMatterNode && focusFiles && fileNodes.map(({ f, x, y }) => {
                  const active = sel?.kind === 'file' && sel.id === f.id;
                  const isDoc = f.kind === 'docx';
                  const branchCount = isDoc ? state.branches.filter((b) => b.doc_id === f.id).length : 0;
                  return (
                    <g key={f.id} transform={`translate(${x},${y})`} className="cursor-pointer" onClick={() => { setSel({ kind: 'file', id: f.id }); }} role="button" tabIndex={0} aria-label={`Open file ${f.name}`} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSel({ kind: 'file', id: f.id }); } }}>
                      <g filter="url(#atlas-shadow)">
                        <rect x={-82} y={-23} width="214" height="46" rx="11" fill="#1b1b1b" stroke={active ? '#bababa' : f.kind === 'pdf' ? 'rgba(161, 161, 161, 0.4)' : 'rgba(186, 186, 186, 0.4)'} strokeWidth={active ? 2 : 1} />
                      </g>
                      <rect x={-82} y={-23} width="6" height="46" rx="3" fill={isDoc ? '#bababa' : '#a1a1a1'} />
                      <text x={-66} y={-3} fontSize="10.5" fontWeight="600" fill="#f1f1f1">{shortName(f.name, 27)}</text>
                      <text x={-66} y={12} fontSize="8.5" fill="#686868">{f.kind.toUpperCase()} · {shortName(f.folder, 16)}{branchCount ? ` · ${branchCount} branch${branchCount === 1 ? '' : 'es'}` : ''}</text>
                    </g>
                  );
                })}

                {/* Member nodes */}
                {selMatterNode && focusTeam && memberNodes.map(({ t, x, y }) => {
                  const u = USERS.find((z) => z.id === t.user_id);
                  if (!u) return null;
                  const active = sel?.kind === 'member' && sel.id === t.user_id;
                  const tone = t.role === 'partner' ? '#f1f1f1' : t.role === 'invited_reviewer' ? '#c9c9c9' : '#bababa';
                  return (
                    <g key={t.user_id} transform={`translate(${x},${y})`} className="cursor-pointer" onClick={() => { setSel({ kind: 'member', id: t.user_id }); }} role="button" tabIndex={0} aria-label={`Open person ${u.name}`} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSel({ kind: 'member', id: t.user_id }); } }}>
                      <g filter="url(#atlas-shadow)">
                        <rect x={-48} y={-27} width="196" height="54" rx="27" fill="#1b1b1b" stroke={active ? tone : 'rgba(255, 255, 255, 0.16)'} strokeWidth={active ? 2 : 1} />
                      </g>
                      <circle cx={-16} cy={0} r="18" fill={tone} />
                      <text x={-16} y={4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0a0a0a">{u.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</text>
                      <text x={10} y={-3} fontSize="10.5" fontWeight="600" fill="#f1f1f1">{shortName(u.name, 19)}</text>
                      <text x={10} y={11} fontSize="8.5" fill="#686868">{u.designation} · {roleLabel(t.role)}</text>
                    </g>
                  );
                })}

                {/* Labels for columns (only when expanded) */}
                {selMatterNode && focusFiles && visibleFiles.length > 0 && (
                  <text x={fileX - 82} y={34} fontSize="9" fontWeight="700" letterSpacing="1.4" fill="#686868">FILES &amp; BRANCHES</text>
                )}
                {selMatterNode && focusTeam && memberNodes.length > 0 && (
                  <text x={teamX - 48} y={58} fontSize="9" fontWeight="700" letterSpacing="1.4" fill="#686868">PEOPLE</text>
                )}
                {selMatterNode && focusFiles && files.length > visibleFiles.length && (
                  <text x={fileX - 82} y={H - 10} fontSize="9" fill="#848484">+{files.length - visibleFiles.length} more files in the Files tab</text>
                )}
              </svg>
            )}
          </div>
        </section>

        {/* Detail panel */}
        <aside className="space-y-4">
          {curSel?.kind === 'hub' && (() => {
            const totalFiles = matters.reduce((n, m) => n + state.files.filter((f) => f.matter_id === m.id).length, 0);
            const activePeople = new Set(state.team.filter((t) => t.status === 'Active' && visibleMatterIds.has(t.matter_id)).map((t) => t.user_id)).size;
            return (
              <div className="fade-up card rounded-2xl p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="eyebrow">Firm overview</div>
                    <h2 className="display mt-1 text-[22px] leading-tight">{user.firm}</h2>
                    <div className="text-[12px] text-ink-soft">You are viewing {matters.length} matter{matters.length === 1 ? '' : 's'} you belong to.</div>
                  </div>
                  <Avatar name={user.name} size={36} tone="ink" />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t hairline pt-3">
                  {[
                    { k: 'Matters', v: matters.length },
                    { k: 'Files', v: totalFiles },
                    { k: 'People', v: activePeople },
                  ].map((x) => (
                    <div key={x.k}>
                      <div className="display text-[21px] leading-none">{x.v}</div>
                      <div className="mt-1 text-[10px] uppercase tracking-[0.08em] text-ink-faint">{x.k}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-2 text-[11px] leading-relaxed text-ink-faint">Select a matter node to expand its files and team. Click any node — firm, matter, file or person — to read its summary and the actions recorded on it.</div>
                <div className="mt-4 border-t hairline pt-3">
                  <div className="eyebrow mb-2.5">Recent activity across your matters</div>
                  <ActivityFeed items={visibleActivity} limit={6} empty="No recorded activity across your matters yet." />
                </div>
              </div>
            );
          })()}

          {matter && (curSel?.kind === 'matter' || curSel === null) && (
            <div className={`${curSel?.kind === 'matter' ? 'fade-up ' : ''}card rounded-2xl p-4`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="eyebrow">{curSel?.kind === 'matter' ? 'Selected matter' : 'Current matter'}</div>
                  <h2 className="display mt-1 text-[22px] leading-tight">{matter.name}</h2>
                  <div className="text-[12px] text-ink-soft">{matter.client}{matter.ref ? ` · ${matter.ref}` : ''}</div>
                </div>
                {matter.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted</Chip>}
              </div>
              <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-soft">{metaFor(matter)?.focus || matter.summary}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t hairline pt-3">
                {[
                  { k: 'Progress', v: `${progress}%` },
                  { k: 'Files', v: files.length },
                  { k: 'People', v: members.length },
                ].map((x) => (
                  <div key={x.k}>
                    <div className="display text-[21px] leading-none">{x.v}</div>
                    <div className="mt-1 text-[10px] uppercase tracking-[0.08em] text-ink-faint">{x.k}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <Link href={`/matter/${matter.id}`} className="btn btn-primary btn-sm">Open matter <Icon.ArrowRight size={12} /></Link>
                <Link href={`/matter/${matter.id}/information`} className="btn btn-sm"><Icon.Info size={12} /> Information</Link>
                <Link href={`/matter/${matter.id}/merge`} className="btn btn-sm"><Icon.Merge size={12} /> Merge</Link>
              </div>
              <div className="mt-3 text-[11px] text-ink-faint">Your role on this matter: <strong className="text-ink-soft">{roleLabel(roleIn(matter.id) || '')}</strong></div>
              <div className="mt-4 border-t hairline pt-3">
                <div className="eyebrow mb-2.5">What people did on this matter</div>
                <ActivityFeed items={matterActivity} limit={6} empty="No recorded actions on this matter yet." />
              </div>
              {(metaFor(matter)?.openIssues?.length ?? 0) > 0 && (
                <div className="mt-3 border-t hairline pt-2.5">
                  <div className="eyebrow mb-1.5">Open issues</div>
                  <ul className="space-y-1 text-[11.5px] leading-snug text-ink-soft">
                    {metaFor(matter)!.openIssues.slice(0, 4).map((x, i) => <li key={i}>· {typeof x === 'string' ? x : String(x)}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}

          {curSel?.kind === 'file' && curSel.f && (
            <div className="fade-up card rounded-2xl p-4">
              <div className="eyebrow">File</div>
              <div className="mt-1 text-[15px] font-semibold leading-snug">{curSel.f.name}</div>
              <div className="mt-0.5 text-[11.5px] text-ink-faint">{curSel.f.folder} · {curSel.f.source_id} r{curSel.f.rev} · {curSel.f.kind.toUpperCase()}</div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">{curSel.f.summary}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {curSel.f.kind === 'docx' ? (
                  <Link href={`/matter/${curSel.f.matter_id}/editor?doc=${curSel.f.id}`} className="btn btn-sm btn-primary">Open in editor</Link>
                ) : (
                  <Link href={`/matter/${curSel.f.matter_id}/files?open=${curSel.f.id}`} className="btn btn-sm btn-primary">Preview file</Link>
                )}
                <Link href={`/matter/${curSel.f.matter_id}/files`} className="btn btn-sm">Files</Link>
                <Link href={`/matter/${curSel.f.matter_id}`} className="btn btn-sm">Open matter</Link>
              </div>
              <div className="mt-4 border-t hairline pt-3">
                <div className="eyebrow mb-2.5">What happened on this file</div>
                <ActivityFeed items={fileActivity} limit={5} empty="No actions recorded on this file yet." />
              </div>
            </div>
          )}

          {curSel?.kind === 'member' && curSel.t && (() => {
            const u = USERS.find((z) => z.id === curSel.t!.user_id);
            if (!u) return null;
            return (
              <div className="fade-up card rounded-2xl p-4">
                <div className="eyebrow">Person on this matter</div>
                <div className="mt-2 flex items-center gap-3">
                  <Avatar name={u.name} size={40} tone={curSel.t.role === 'partner' ? 'ink' : curSel.t.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} />
                  <div>
                    <div className="text-[15px] font-semibold leading-tight">{u.name}</div>
                    <div className="text-[11.5px] text-ink-faint">{u.designation} · {u.firm}</div>
                  </div>
                </div>
                <div className="mt-3 text-[12px] leading-relaxed text-ink-soft"><strong>Matter role:</strong> {roleLabel(curSel.t.role)}</div>
                <div className="mt-1 text-[12px] leading-relaxed text-ink-soft"><strong>Access:</strong> {u.powers}</div>
                <div className="mt-2 text-[11.5px] text-ink-faint">{u.email}</div>
                <div className="mt-4 border-t hairline pt-3">
                  <div className="eyebrow mb-2.5">What {u.first || u.name.split(' ')[0]} did here</div>
                  <ActivityFeed items={memberActivity} limit={5} empty="No recorded actions by this person on this matter yet." />
                </div>
              </div>
            );
          })()}

          {!curSel && (
            <div className="card rounded-2xl p-4">
              <div className="eyebrow">How to use the atlas</div>
              <ol className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
                <li><strong>1.</strong> Click the firm node or any matter to see its brief and people’s actions.</li>
                <li><strong>2.</strong> Click any file or person to see details, activity and jump straight into it.</li>
                <li><strong>3.</strong> Toggle <em>Files</em> and <em>Team</em> to keep the map readable.</li>
              </ol>
              <div className="mt-3 rounded-lg border hairline bg-paper/60 px-3 py-2 text-[11px] leading-relaxed text-ink-faint">
                <Icon.Shield size={12} className="mr-1 inline text-cobalt" /> Access-filtered: matters you are not a member of are never drawn or counted.
              </div>
            </div>
          )}

          <div className="card rounded-2xl p-4">
            <div className="eyebrow">Jump to a matter</div>
            <div className="mt-2 space-y-1.5">
              {matters.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectMatter(m.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[12.5px] transition ${m.id === matter?.id ? 'border-cobalt/40 bg-cobalt-wash/60 font-semibold text-cobalt-deep' : 'border-transparent hover:bg-ink/5'}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={`dot shrink-0 ${m.id === 'A-RESTRICTED-002' ? 'bg-seal' : 'bg-cobalt'}`} />
                    <span className="truncate">{m.name}</span>
                  </span>
                  <span className="mono text-[10.5px] text-ink-faint">{taskProgress(metaFor(m))}%</span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <style jsx>{`
        .atlas-dash {
          animation: atlas-flow 1.4s linear infinite;
        }
        @keyframes atlas-flow {
          to { stroke-dashoffset: -22; }
        }
      `}</style>
    </div>
  );
}

export default function AtlasPage() {
  return (
    <AppShell>
      <AtlasInner />
    </AppShell>
  );
}
