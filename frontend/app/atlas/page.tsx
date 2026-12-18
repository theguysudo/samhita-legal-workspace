'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { MATTERS, USERS } from '@/lib/demo';
import { Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';

// 06 — Matter Atlas · Isometric cutaway
// Mirrors the Figma frame (KHzL8bhPFvEavfYWVseXG8 → "06 — Matter Atlas · Isometric"):
// left column = hero + LAYERS toggle switches + LEGEND + hint; stage = 2:1 isometric cutaway drawn in SVG
// (two firm plinths, client rooms with slabs and document stacks, people pins, blocked cross-firm link,
// compass, callouts, minimap); bottom row = one access card per room.
// All geometry is derived from the live workspace state (matter names, member roles, approvals, file counts).

type Layers = { floors: boolean; rooms: boolean; restricted: boolean; pins: boolean; links: boolean };

type Person = { id: string; name: string; role: string; tone: string; matterIds: string[] };

const ROLE_TONE: Record<string, string> = {
  partner: '#1f3fb0',
  editor: '#c9a227',
  invited_reviewer: '#2f7a58',
};

const PERSON_POS: Record<string, { pin: [number, number]; label: [number, number] }> = {
  // pin stem base (sx, sy) and label pill position in stage coords (1012×548)
  'A-PARTNER': { pin: [396, 194], label: [214, 150] },
  'A-EDITOR-1': { pin: [428, 252], label: [352, 334] },
  'A-EDITOR-2': { pin: [548, 164], label: [596, 136] },
  'A-REVIEWER': { pin: [534, 324], label: [592, 352] },
  'B-MEMBER': { pin: [784, 424], label: [672, 496] },
};

// Isometric projection: 2:1 dimetric, origin at stage centre.
const S = 1;
const OX = 520, OY = 176;
function iso(x: number, y: number, z = 0): [number, number] {
  return [OX + (x - y) * S, OY + (x + y) * 0.5 * S - z * S];
}
const pts = (arr: [number, number][]) => arr.map((p) => p.join(',')).join(' ');

/** Box helper: returns top, left, right faces as point strings for a cuboid at (x,y) footprint w×d, height h. */
function box(x: number, y: number, w: number, d: number, h: number, z = 0) {
  const a = iso(x, y, z + h), b = iso(x + w, y, z + h), c = iso(x + w, y + d, z + h), e = iso(x, y + d, z + h);
  const c0 = iso(x + w, y + d, z), e0 = iso(x, y + d, z), b0 = iso(x + w, y, z);
  return {
    top: pts([a, b, c, e]),
    left: pts([e, c, c0, e0]),
    right: pts([c, b, b0, c0]),
    topPts: { a, b, c, e },
  };
}

function IsoBox({ x, y, w, d, h, z = 0, top, left, right, stroke = '#141414', strokeWidth = 0.8, opacity = 1 }: { x: number; y: number; w: number; d: number; h: number; z?: number; top: string; left: string; right: string; stroke?: string; strokeWidth?: number; opacity?: number }) {
  const f = box(x, y, w, d, h, z);
  return (
    <g opacity={opacity} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round">
      <polygon points={f.left} fill={left} />
      <polygon points={f.right} fill={right} />
      <polygon points={f.top} fill={top} />
    </g>
  );
}

export default function AtlasPage() {
  const { state, user, isMember, roleIn } = useSamhita();
  const [layers, setLayers] = useState<Layers>({ floors: true, rooms: true, restricted: true, pins: true, links: true });
  const [hoverMatter, setHoverMatter] = useState<string | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<string | null>(null);
  const [selectedMatter, setSelectedMatter] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gsapRef = useRef<typeof import('gsap').gsap | null>(null);

  // GSAP intro for the cutaway
  useEffect(() => {
    let cancelled = false;
    let ctx: { revert?: () => void } | null = null;
    (async () => {
      const mod = await import('gsap');
      if (cancelled) return;
      const gsap = mod.gsap || (mod as unknown as { default: typeof mod.gsap }).default;
      gsapRef.current = gsap;
      if (!gsap || !stageRef.current) return;
      ctx = gsap.context(() => {
        gsap.from('.atl-plinth', { y: 26, opacity: 0, duration: 0.8, stagger: 0.08, ease: 'power3.out' });
        gsap.from('.atl-room', { y: 18, opacity: 0, duration: 0.65, stagger: 0.07, delay: 0.22, ease: 'power3.out' });
        gsap.from('.atl-pin', { y: -14, opacity: 0, duration: 0.5, stagger: 0.06, delay: 0.42, ease: 'back.out(1.6)' });
        gsap.from('.atl-callout', { opacity: 0, x: 10, duration: 0.55, stagger: 0.08, delay: 0.5, ease: 'power2.out' });
      }, stageRef);
    })();
    return () => { cancelled = true; ctx?.revert?.(); };
  }, []);

  // Live data
  const matterInfo = useMemo(() => {
    return MATTERS.map((m) => {
      const files = state.files.filter((f) => f.matter_id === m.id && f.source_id !== 'FOLDER');
      const members = state.team.filter((t) => t.matter_id === m.id && t.status === 'Active');
      const branches = state.branches.filter((b) => files.some((f) => f.id === b.doc_id));
      const reviews = state.reviewRequests.filter((r) => files.some((f) => f.id === r.docId));
      const merges = state.merges.filter((mg) => files.some((f) => f.id === mg.docId));
      const pendingApproval = state.approvals.some((a) => a.status === 'active' && files.some((f) => f.id === a.docId));
      const staleApproval = state.approvals.some((a) => a.status === 'stale' && files.some((f) => f.id === a.docId));
      const comments = state.comments.filter((c) => files.some((f) => f.id === c.doc_id) && !c.resolved);
      return { m, files, members, branches, reviews, merges, pendingApproval, staleApproval, comments };
    });
  }, [state]);

  const sahyadri = matterInfo.find((x) => x.m.id === 'A-ACQ-001')!;
  const aravali = matterInfo.find((x) => x.m.id === 'A-RESTRICTED-002')!;
  const malabar = matterInfo.find((x) => x.m.id === 'B-MATTER-001')!;

  const people: Person[] = USERS.map((u) => ({
    id: u.id,
    name: u.name.toUpperCase(),
    role: u.role === 'invited_reviewer' ? 'REVIEWER' : u.role.toUpperCase(),
    tone: ROLE_TONE[u.role] || '#1f3fb0',
    matterIds: state.team.filter((t) => t.user_id === u.id && t.status === 'Active').map((t) => t.matter_id),
  }));

  const signedInName = user?.name.toUpperCase() || 'GUEST';
  const signedInTone = user ? ROLE_TONE[user.role] : '#6e675c';

  const toggle = (k: keyof Layers) => setLayers((l) => ({ ...l, [k]: !l[k] }));

  // Who can enter per room (dynamic from team state) — respects the viewer's own access too
  const viewerAllowed = (matterId: string) => !user || isMember(matterId);
  const cardVisible = (matterId: string) => viewerAllowed(matterId);

  const roomMembers = (matterId: string) => state.team.filter((t) => t.matter_id === matterId && t.status === 'Active');

  const hoverInfo = useMemo(() => {
    if (selectedPerson) {
      const p = people.find((x) => x.id === selectedPerson);
      if (!p) return null;
      return {
        title: p.name,
        sub: `${p.role} · can enter ${p.matterIds.length} room${p.matterIds.length === 1 ? '' : 's'}`,
        rooms: p.matterIds.map((id) => MATTERS.find((m) => m.id === id)?.name).filter(Boolean) as string[],
      };
    }
    if (selectedMatter) {
      const info = matterInfo.find((x) => x.m.id === selectedMatter);
      if (!info) return null;
      return { title: info.m.name, sub: `${info.m.firm} · ${info.members.length} members · ${info.files.length} files · ${info.branches.length} branches`, rooms: info.members.map((t) => USERS.find((u) => u.id === t.user_id)?.name || t.user_id) };
    }
    if (hoverMatter) {
      const info = matterInfo.find((x) => x.m.id === hoverMatter);
      if (!info) return null;
      if (!viewerAllowed(hoverMatter)) return { title: 'Private room', sub: 'Your account cannot see this room — hover shows only that access is denied.', rooms: [] };
      return { title: info.m.name, sub: `${info.m.name} · ${info.members.length} members can enter`, rooms: info.members.map((t) => `${USERS.find((u) => u.id === t.user_id)?.name} · ${t.role.replace('_', ' ')}`) };
    }
    return null;
  }, [selectedPerson, selectedMatter, hoverMatter, state.team, people, matterInfo]);

  const restrictedOn = layers.restricted;
  const aravaliDim = restrictedOn && !viewerAllowed('A-RESTRICTED-002');
  // When a person is selected, dim rooms they cannot enter (access preview)
  const selPerson = selectedPerson ? people.find((p) => p.id === selectedPerson) : null;
  const roomDim = (matterId: string) => {
    if (selPerson && !selPerson.matterIds.includes(matterId)) return true;
    if (selectedMatter && selectedMatter !== matterId) return true;
    return false;
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* Top bar — 60px, mirrors the Figma frame */}
      <header className="border-b border-line bg-paper/95">
      <div className="mx-auto flex h-[60px] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={user ? '/app' : '/login'} className="flex shrink-0 items-center gap-2" aria-label="Samhita workspace">
            <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-cobalt text-[#f5f2eb]"><Icon.Scale size={16} /></span>
            <span className="hidden text-[13px] font-bold tracking-[0.12em] sm:inline">SAMHITA</span>
          </Link>
          <span className="hidden h-5 w-px bg-line sm:block" />
          <span className="mono truncate text-[11px] text-ink-faint">Workspace <span className="mx-1.5 opacity-50">/</span> <span className="font-medium text-ink">Matter Atlas</span></span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-ink px-4 py-[6px] text-[12px] font-semibold text-paper-soft">Atlas</span>
          <Link href="/app" className="rounded-full px-3 py-[6px] text-[12px] font-medium text-ink-faint hover:text-ink">Access</Link>
          <Link href="/matter/A-ACQ-001/activity" className="rounded-full px-3 py-[6px] text-[12px] font-medium text-ink-faint hover:text-ink">Activity</Link>
          {user ? (
            <span className="ml-2 flex items-center gap-2">
              <Avatar name={user.name} size={28} tone="cobalt" />
              <span className="hidden text-[12px] font-medium sm:inline">{user.first}</span>
            </span>
          ) : (
            <Link href="/login" className="btn btn-sm ml-2">Sign in</Link>
          )}
        </div>
      </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pb-12 pt-6 sm:px-8 lg:px-11">
      <div className="grid gap-6 lg:grid-cols-[316px_minmax(0,1fr)]">
        {/* Left column */}
        <aside className="min-w-0">
          <div className="mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-cobalt">Matter Atlas · {user?.firm || 'Samhita workspace'}</div>
          <h1 className="display mt-3 text-[42px] leading-[1.02] sm:text-[48px]" style={{ fontWeight: 500 }}>Every matter,<br />one cutaway view.</h1>
          <p className="mt-3 max-w-[310px] text-[13.5px] leading-[21px] text-ink-soft">
            Two firms, three matters, five people — see who can reach which room before you open a single file.
          </p>

          {/* LAYERS switches */}
          <section className="card mt-6 rounded-2xl p-4">
            <div className="mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Layers</div>
            <div className="mt-2.5 space-y-1">
              {([
                ['floors', 'Firm floors', `${layers.floors ? '2' : '0'} plinths`],
                ['rooms', 'Client rooms', `${layers.rooms ? '3' : '0'} matters`],
                ['restricted', 'Restricted rooms', '2 lawyers'],
                ['pins', 'People pins', '5 people'],
                ['links', 'Cross-firm links', layers.links ? 'blocked' : 'hidden'],
              ] as [keyof Layers, string, string][]).map(([key, label, hint]) => {
                const on = layers[key];
                return (
                  <button key={key} onClick={() => toggle(key)} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-[7px] text-left transition hover:bg-paper" role="switch" aria-checked={on} aria-label={label}>
                    <span>
                      <span className="block text-[12.5px] font-semibold leading-tight text-ink">{label}</span>
                      <span className="mono mt-0.5 block text-[9.5px] uppercase tracking-[0.06em] text-ink-faint">{hint}</span>
                    </span>
                    <span className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-colors ${on ? 'bg-cobalt' : 'bg-line-strong/70'}`}>
                      <span className={`absolute h-[16px] w-[16px] rounded-full bg-[#f5f2eb] shadow-[0_1px_3px_rgba(20,20,20,0.4)] transition-transform duration-200 ${on ? 'translate-x-[21px]' : 'translate-x-[3px]'}`} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* LEGEND */}
          <section className="card mt-4 rounded-2xl p-4">
            <div className="mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Legend</div>
            <ul className="mt-2.5 space-y-1.5 text-[12px] text-ink-soft">
              <li className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full bg-cobalt" /> Sahyadri acquisition <span className="text-ink-faint">· open to {sahyadri.members.length}</span></li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full bg-mustard" /> Restricted review <span className="text-ink-faint">· {aravali.members.length} lawyers</span></li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full bg-seal" /> Malabar supplier <span className="text-ink-faint">· Firm B only</span></li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full bg-moss" /> Document stack <span className="text-ink-faint">· {sahyadri.files.length + aravali.files.length + malabar.files.length} sources</span></li>
              <li className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full bg-ink-faint" /> People pins <span className="text-ink-faint">· click to preview access</span></li>
            </ul>
          </section>

          {/* Access preview readout */}
          <section className="mt-4 rounded-2xl border border-line bg-paper-soft/70 p-4">
            <div className="mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Access preview</div>
            {hoverInfo ? (
              <>
                <div className="mt-1.5 text-[13px] font-semibold text-ink">{hoverInfo.title}</div>
                <div className="mt-0.5 text-[12px] leading-snug text-ink-faint">{hoverInfo.sub}</div>
                {hoverInfo.rooms.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {hoverInfo.rooms.map((r) => <span key={r} className="rounded-full bg-paper px-2 py-0.5 text-[10.5px] font-medium text-ink-soft">{r}</span>)}
                  </div>
                )}
              </>
            ) : (
              <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">Hover a room to preview access. Click a pin to open that person’s view of the atlas. {!user && 'Sign in to see your own permissions.'}</p>
            )}
            {(selectedPerson || selectedMatter) && (
              <button className="btn btn-sm mt-3" onClick={() => { setSelectedPerson(null); setSelectedMatter(null); }}>Clear selection</button>
            )}
          </section>
          <p className="mt-3 text-[11.5px] leading-snug text-ink-faint">Same server checks as the workspace: firm membership plus a matter membership row on every read, write and live subscription.</p>
        </aside>

        {/* Right: stage + room cards */}
        <section className="min-w-0">
          <div ref={stageRef} className="relative h-[500px] overflow-hidden rounded-[20px] bg-paper-deep sm:h-[548px]" style={{ boxShadow: 'inset 0 0 0 1px rgba(20,20,20,0.05)' }}>
            <div className="paper-grain pointer-events-none absolute inset-0 opacity-60" />
            <div className="halftone-soft pointer-events-none absolute -left-6 -top-6 h-[200px] w-[260px] opacity-50 [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_70%)]" />

            <svg viewBox="0 0 1012 548" className="absolute inset-0 h-full w-full" role="img" aria-label="Isometric cutaway of two firms with client rooms, document stacks and people pins">
              <defs>
                <linearGradient id="floorA" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#fbf9f4" /><stop offset="1" stopColor="#e9e4d8" />
                </linearGradient>
                <linearGradient id="floorB" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#fbf9f4" /><stop offset="1" stopColor="#ece6da" />
                </linearGradient>
                <pattern id="isogrid" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="skewX(0)">
                  <path d="M0 4 H8" stroke="rgba(20,20,20,0.05)" strokeWidth="0.6" />
                </pattern>
              </defs>

              {/* ---------- FIRM A plinth + rooms (shown when floors on; rooms layer hides the rooms) ---------- */}
              {layers.floors && (
                <g className="atl-plinth">
                  {/* shadow */}
                  <polygon points={pts([iso(-146, 8), iso(142, 8), iso(142, 178), iso(-146, 178)].map(([x, y]) => [x + 10, y + 16]) as [number, number][])} fill="rgba(20,20,20,0.10)" />
                  {/* plinth sides */}
                  <polygon points={pts([iso(-146, 178, 0), iso(142, 178, 0), iso(142, 178, 14), iso(-146, 178, 14)])} fill="#cfc7b8" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  <polygon points={pts([iso(142, 8, 0), iso(142, 178, 0), iso(142, 178, 14), iso(142, 8, 14)])} fill="#b9b0a0" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  {/* plinth top */}
                  <polygon points={pts([iso(-146, 8, 14), iso(142, 8, 14), iso(142, 178, 14), iso(-146, 178, 14)])} fill="#f4f0e7" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  {/* inner floor */}
                  <polygon points={pts([iso(-132, 20, 14), iso(128, 20, 14), iso(128, 164, 14), iso(-132, 164, 14)])} fill="url(#floorA)" stroke="rgba(20,20,20,0.25)" strokeWidth="0.6" />
                  {/* iso grid lines */}
                  {Array.from({ length: 9 }).map((_, i) => {
                    const g = -116 + i * 29;
                    const [x1, y1] = iso(g, 24, 14.1); const [x2, y2] = iso(g, 160, 14.1);
                    return <line key={`gv${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(20,20,20,0.06)" strokeWidth="0.7" />;
                  })}
                  {Array.from({ length: 6 }).map((_, i) => {
                    const g = 34 + i * 26;
                    const [x1, y1] = iso(-128, g, 14.1); const [x2, y2] = iso(124, g, 14.1);
                    return <line key={`gh${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(20,20,20,0.06)" strokeWidth="0.7" />;
                  })}
                </g>
              )}

              {/* Room: Sahyadri acquisition (cobalt slab) */}
              {layers.floors && layers.rooms && (
                <g className={`atl-room transition-opacity duration-300 ${roomDim('A-ACQ-001') ? 'opacity-30' : 'opacity-100'}`} onMouseEnter={() => setHoverMatter('A-ACQ-001')} onMouseLeave={() => setHoverMatter(null)} onClick={(e) => { e.stopPropagation(); setSelectedMatter('A-ACQ-001'); setSelectedPerson(null); }} style={{ cursor: 'pointer' }}>
                  {/* room floor outline */}
                  <polygon points={pts([iso(-124, 28, 14.3), iso(4, 28, 14.3), iso(4, 100, 14.3), iso(-124, 100, 14.3)])} fill="rgba(31,63,176,0.10)" stroke="#1f3fb0" strokeWidth="1.4" strokeLinejoin="round" />
                  {/* raised cobalt platform */}
                  <IsoBox x={-114} y={36} w={46} d={32} h={16} z={14} top="#2c50e0" left="#18307f" right="#1f3fb0" stroke="#0e1d55" />
                  {/* mustard desk block */}
                  <IsoBox x={-60} y={46} w={30} d={22} h={12} z={14} top="#d9b23a" left="#a8851d" right="#c9a227" stroke="#5c4808" />
                  <IsoBox x={-62} y={48} w={34} d={13} h={6} z={26} top="#f1d16b" left="#c9a227" right="#dcb53c" stroke="#5c4808" strokeWidth={0.7} />
                  {/* document stack (live count) */}
                  {Array.from({ length: Math.min(6, Math.max(2, Math.ceil(sahyadri.files.length / 2))) }).map((_, i) => (
                    <IsoBox key={i} x={-86} y={74} w={24} d={18} h={5} z={14 + i * 5.5} top="#f5f2eb" left="#b9b0a0" right="#d3cbbe" stroke="#6e675c" strokeWidth={0.6} />
                  ))}
                  {/* extra small cubes (branches / approvals) */}
                  {sahyadri.branches.filter((b) => b.name !== 'main').slice(0, 3).map((b, i) => (
                    <IsoBox key={b.id} x={-26 + i * 12} y={76 + (i % 2) * 10} w={9} d={9} h={9} z={14} top={b.state === 'Approved' ? '#4a9a76' : b.state === 'Changes Requested' ? '#c25a42' : '#1f3fb0'} left="#141414" right="#2a2a2a" stroke="#141414" strokeWidth={0.5} />
                  ))}
                  {/* label upright on the room */}
                  <g transform="translate(0,0)">
                    <text x="312" y="262" fontSize="9" fontWeight="700" fill="#1f3fb0" fontFamily="var(--font-mono), monospace">01</text>
                    <text x="326" y="262" fontSize="11" fontWeight="700" fill="#141414" fontFamily="var(--font-sans), sans-serif">Sahyadri acquisition</text>
                    <text x="326" y="276" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{sahyadri.members.length} members · {sahyadri.branches.length} branch{sahyadri.branches.length === 1 ? '' : 'es'}{sahyadri.staleApproval ? ' · approval stale' : sahyadri.pendingApproval ? ' · approved' : ''}</text>
                  </g>
                </g>
              )}

              {/* Room: Restricted review (mustard slab) */}
              {layers.floors && layers.rooms && layers.restricted && (
                <g className={`atl-room transition-opacity duration-300 ${roomDim('A-RESTRICTED-002') ? 'opacity-30' : 'opacity-100'}`} onMouseEnter={() => setHoverMatter('A-RESTRICTED-002')} onMouseLeave={() => setHoverMatter(null)} onClick={(e) => { e.stopPropagation(); setSelectedMatter('A-RESTRICTED-002'); setSelectedPerson(null); }} style={{ cursor: 'pointer' }}>
                  <polygon points={pts([iso(14, 70, 14.3), iso(112, 70, 14.3), iso(112, 134, 14.3), iso(14, 134, 14.3)])} fill="rgba(201,162,39,0.16)" stroke="#c9a227" strokeWidth="1.4" strokeLinejoin="round" strokeDasharray={aravaliDim ? '4 3' : undefined} />
                  <IsoBox x={20} y={78} w={36} d={26} h={10} z={14} top="#d9b23a" left="#a8851d" right="#c9a227" stroke="#5c4808" />
                  <IsoBox x={62} y={82} w={22} d={18} h={12} z={14} top="#f5f2eb" left="#b9b0a0" right="#d3cbbe" stroke="#6e675c" strokeWidth={0.6} />
                  {/* lock glyph */}
                  <g transform="translate(438,314)">
                    <rect x="0" y="6" width="11" height="8" rx="1.5" fill={aravaliDim ? '#a63c24' : '#141414'} />
                    <path d="M2.5 6 V3.5 a3 3 0 0 1 6 0 V6" fill="none" stroke={aravaliDim ? '#a63c24' : '#141414'} strokeWidth="1.4" />
                  </g>
                  <text x="454" y="326" fontSize="11" fontWeight="700" fill="#141414" fontFamily="var(--font-sans), sans-serif">Restricted review</text>
                  <text x="454" y="339" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{aravali.members.map((t) => USERS.find((u) => u.id === t.user_id)?.first).join(' + ')} only · {aravali.files.length} file{aravali.files.length === 1 ? '' : 's'}</text>
                </g>
              )}

              {/* Filing room (paper) */}
              {layers.floors && layers.rooms && (
                <g className="atl-room">
                  <polygon points={pts([iso(-34, 114, 14.3), iso(62, 114, 14.3), iso(62, 158, 14.3), iso(-34, 158, 14.3)])} fill="rgba(245,242,235,0.75)" stroke="#b9b0a0" strokeWidth="1.2" strokeLinejoin="round" />
                  <IsoBox x={-26} y={118} w={26} d={20} h={16} z={14} top="#f5f2eb" left="#b9b0a0" right="#d3cbbe" stroke="#6e675c" strokeWidth={0.6} />
                  <IsoBox x={4} y={124} w={22} d={18} h={11} z={14} top="#ece8e0" left="#a39a89" right="#c9c0b0" stroke="#6e675c" strokeWidth={0.6} />
                  <text x="352" y="418" fontSize="9" fontWeight="700" fill="#6e675c" fontFamily="var(--font-mono), monospace">FILING</text>
                  <text x="352" y="430" fontSize="8.5" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{sahyadri.files.length} sources · encrypted originals</text>
                </g>
              )}

              {/* Firm A label on plinth */}
              {layers.floors && (
                <g className="atl-plinth">
                  <text x="216" y="304" fontSize="8.5" fontWeight="700" letterSpacing="1.2" fill="#3e3a34" fontFamily="var(--font-sans), sans-serif">FIRM A · MEHTA &amp; RAO LEGAL · NEW DELHI</text>
                </g>
              )}

              {/* ---------- FIRM B plinth + Malabar room ---------- */}
              {layers.floors && (
                <g className="atl-plinth">
                  <polygon points={pts([iso(196, 146, 0), iso(344, 146, 0), iso(344, 244, 0), iso(196, 244, 0)])} fill="rgba(20,20,20,0.10)" transform="translate(8,14)" />
                  {/* plinth sides */}
                  <polygon points={pts([iso(196, 244, 0), iso(344, 244, 0), iso(344, 244, 12), iso(196, 244, 12)])} fill="#cfc7b8" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  <polygon points={pts([iso(344, 146, 0), iso(344, 244, 0), iso(344, 244, 12), iso(344, 146, 12)])} fill="#b9b0a0" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  <polygon points={pts([iso(196, 146, 12), iso(344, 146, 12), iso(344, 244, 12), iso(196, 244, 12)])} fill="#f4f0e7" stroke="#141414" strokeWidth="0.9" strokeLinejoin="round" />
                  <polygon points={pts([iso(206, 156, 12), iso(334, 156, 12), iso(334, 234, 12), iso(206, 234, 12)])} fill="url(#floorB)" stroke="rgba(20,20,20,0.25)" strokeWidth="0.6" />
                  {Array.from({ length: 5 }).map((_, i) => {
                    const g = 214 + i * 24;
                    const [x1, y1] = iso(g, 158, 12.1); const [x2, y2] = iso(g, 232, 12.1);
                    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(20,20,20,0.06)" strokeWidth="0.7" />;
                  })}
                </g>
              )}

              {layers.floors && layers.rooms && (
                <g className={`atl-room transition-opacity duration-300 ${roomDim('B-MATTER-001') ? 'opacity-30' : 'opacity-100'}`} onMouseEnter={() => setHoverMatter('B-MATTER-001')} onMouseLeave={() => setHoverMatter(null)} onClick={(e) => { e.stopPropagation(); setSelectedMatter('B-MATTER-001'); setSelectedPerson(null); }} style={{ cursor: 'pointer' }}>
                  <polygon points={pts([iso(214, 164, 12.3), iso(324, 164, 12.3), iso(324, 224, 12.3), iso(214, 224, 12.3)])} fill="rgba(166,60,36,0.12)" stroke="#a63c24" strokeWidth="1.4" strokeLinejoin="round" />
                  <IsoBox x={220} y={170} w={42} d={28} h={14} z={12} top="#bd4a30" left="#7a2a19" right="#a63c24" stroke="#40150c" />
                  <IsoBox x={268} y={176} w={26} d={20} h={9} z={12} top="#f5f2eb" left="#b9b0a0" right="#d3cbbe" stroke="#6e675c" strokeWidth={0.6} />
                  <IsoBox x={272} y={180} w={18} d={13} h={4} z={21} top="#ece8e0" left="#a39a89" right="#c9c0b0" stroke="#6e675c" strokeWidth={0.5} />
                  <text x="642" y="428" fontSize="11" fontWeight="700" fill="#141414" fontFamily="var(--font-sans), sans-serif">Malabar supplier</text>
                  <text x="642" y="441" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{malabar.members.map((t) => USERS.find((u) => u.id === t.user_id)?.first).join(' + ')} only · {malabar.files.length} file{malabar.files.length === 1 ? '' : 's'} · private notes</text>
                </g>
              )}
              {layers.floors && (
                <g className="atl-plinth">
                  <text x="596" y="476" fontSize="8" fontWeight="700" letterSpacing="1.1" fill="#3e3a34" fontFamily="var(--font-sans), sans-serif">FIRM B · IYER &amp; MENON ASSOCIATES · BENGALURU</text>
                </g>
              )}

              {/* ---------- Blocked cross-firm link ---------- */}
              {layers.links && layers.floors && (
                <g className="atl-room">
                  <line x1="632" y1="366" x2="700" y2="402" stroke="#a63c24" strokeWidth="1.6" strokeDasharray="5 4" />
                  <circle cx="666" cy="384" r="10" fill="#a63c24" stroke="#f5f2eb" strokeWidth="1.5" />
                  <path d="M662 380 L670 388 M670 380 L662 388" stroke="#f5f2eb" strokeWidth="1.8" strokeLinecap="round" />
                  <g>
                    <rect x="556" y="330" width="150" height="19" rx="9.5" fill="#a63c24" />
                    <text x="631" y="343" textAnchor="middle" fontSize="7.6" fontWeight="700" letterSpacing="0.7" fill="#f5f2eb" fontFamily="var(--font-mono), monospace">BLOCKED · NO CROSS-FIRM READ</text>
                    <line x1="632" y1="349" x2="656" y2="372" stroke="#a63c24" strokeWidth="1" />
                  </g>
                </g>
              )}

              {/* ---------- Callouts (stage coordinates from Figma) ---------- */}
              {layers.rooms && layers.floors && (
                <g className="atl-callout">
                  <text x="308" y="62" fontSize="10" fontWeight="700" fill="#1f3fb0" fontFamily="var(--font-mono), monospace">01</text>
                  <text x="308" y="78" fontSize="14" fontWeight="600" fill="#141414" fontFamily="var(--font-display), Newsreader, serif">{sahyadri.m.name}</text>
                  <text x="308" y="94" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{sahyadri.m.firm} · Client: {sahyadri.m.client}</text>
                  <line x1="356" y1="100" x2="400" y2="160" stroke="rgba(20,20,20,0.35)" strokeWidth="0.9" />
                  <circle cx="400" cy="160" r="2.5" fill="#141414" />
                </g>
              )}
              {layers.rooms && layers.floors && layers.restricted && (
                <g className="atl-callout">
                  <text x="820" y="96" fontSize="10" fontWeight="700" fill="#c9a227" fontFamily="var(--font-mono), monospace">02</text>
                  <text x="820" y="111" fontSize="13" fontWeight="600" fill="#141414" fontFamily="var(--font-display), Newsreader, serif">{aravali.m.name}</text>
                  <text x="820" y="132" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{aravali.members.map((t) => USERS.find((u) => u.id === t.user_id)?.first).join(' + ')} only · {viewerAllowed('A-RESTRICTED-002') ? 'you can view' : 'hidden from your account'}</text>
                  <line x1="812" y1="118" x2="652" y2="176" stroke="rgba(20,20,20,0.35)" strokeWidth="0.9" />
                  <circle cx="652" cy="176" r="2.5" fill="#141414" />
                </g>
              )}
              {layers.rooms && layers.floors && (
                <g className="atl-callout">
                  <text x="772" y="252" fontSize="10" fontWeight="700" fill="#a63c24" fontFamily="var(--font-mono), monospace">03</text>
                  <text x="772" y="267" fontSize="13" fontWeight="600" fill="#141414" fontFamily="var(--font-display), Newsreader, serif">{malabar.m.name}</text>
                  <text x="772" y="288" fontSize="9" fill="#6e675c" fontFamily="var(--font-sans), sans-serif">{malabar.m.firm} · {malabar.members.map((t) => USERS.find((u) => u.id === t.user_id)?.first).join(' + ')} only</text>
                  <line x1="818" y1="282" x2="850" y2="336" stroke="rgba(20,20,20,0.35)" strokeWidth="0.9" />
                  <circle cx="850" cy="336" r="2.5" fill="#141414" />
                </g>
              )}

              {/* ---------- People pins ---------- */}
              {layers.pins && people.map((p) => {
                const pos = PERSON_POS[p.id];
                if (!pos) return null;
                const sel = selectedPerson === p.id;
                const [px, py] = pos.pin;
                const [lx, ly] = pos.label;
                const lw = 128;
                const dim = selectedPerson && !sel;
                // if the viewer cannot see any room this person belongs to, hide the label text
                return (
                  <g key={p.id} className="atl-pin" style={{ cursor: 'pointer', opacity: dim ? 0.35 : 1, transition: 'opacity 200ms ease' }} onClick={(e) => { e.stopPropagation(); setSelectedPerson(sel ? null : p.id); setSelectedMatter(null); }} onMouseEnter={() => setHoverMatter(null)} aria-label={`${p.name} pin`}>
                    {/* stem + dot */}
                    <line x1={px} y1={ly + 18} x2={px} y2={py - 8} stroke={p.tone} strokeWidth="1.6" />
                    <circle cx={px} cy={py - 8} r={sel ? 6 : 4.5} fill={p.tone} stroke="#f5f2eb" strokeWidth="2" />
                    {sel && <circle cx={px} cy={py - 8} r="10" fill="none" stroke={p.tone} strokeWidth="1.4" opacity="0.5" />}
                    {/* label pill */}
                    <rect x={lx} y={ly} width={lw} height="18" rx="9" fill={p.tone} stroke="#f5f2eb" strokeWidth={sel ? 2 : 1} />
                    <text x={lx + lw / 2} y={ly + 12.2} textAnchor="middle" fontSize="7.6" fontWeight="700" letterSpacing="0.4" fill={p.tone === '#c9a227' ? '#141414' : '#f5f2eb'} fontFamily="var(--font-mono), monospace">
                      {`${p.name} · ${p.role}`}
                    </text>
                  </g>
                );
              })}

              {/* role chips near restricted room when pins hidden */}
              {!layers.pins && layers.rooms && layers.restricted && (
                <g className="atl-pin">
                  <rect x="404" y="330" width="152" height="18" rx="9" fill="#1f3fb0" />
                  <text x="480" y="342.2" textAnchor="middle" fontSize="7.6" fontWeight="700" fill="#f5f2eb" fontFamily="var(--font-mono), monospace">MAYA SEN · PARTNER · ARJUN RAO · EDITOR</text>
                </g>
              )}

              {/* ---------- Compass ---------- */}
              <g transform="translate(958, 14)">
                <circle cx="13" cy="18" r="13" fill="rgba(245,242,235,0.7)" stroke="#b9b0a0" strokeWidth="1" />
                <path d="M13 9 L16 19 L13 17 L10 19 Z" fill="#141414" />
                <text x="30" y="21" fontSize="9" fontWeight="600" fill="#6e675c" fontFamily="var(--font-mono), monospace">N</text>
              </g>
            </svg>

            {/* Stage pill */}
            <div className="pointer-events-none absolute left-[18px] top-[18px] z-20 flex h-6 items-center gap-2 rounded-full bg-ink px-3">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7bd3a5]" />
              <span className="mono text-[8px] font-medium uppercase tracking-[0.06em] text-paper-soft">Isometric cutaway · live permissions</span>
            </div>

            {/* Minimap */}
            <div className="absolute bottom-[14px] left-[14px] z-20 w-[172px] rounded-xl border border-line bg-paper-soft/95 px-3 py-2 shadow-card backdrop-blur">
              <div className="mono flex items-center justify-between text-[8px] uppercase tracking-[0.08em] text-ink-faint">
                <span>Minimap</span><span>Firm 01–02</span>
              </div>
              <svg viewBox="0 0 150 46" className="mt-1 h-[44px] w-full" aria-hidden>
                <ellipse cx="70" cy="24" rx="62" ry="20" fill="rgba(20,20,20,0.04)" />
                <path d="M10 20 L48 8 L86 20 L48 32 Z" fill={viewerAllowed('A-ACQ-001') ? '#1f3fb0' : '#b9b0a0'} opacity="0.9" />
                <path d="M62 22 L84 15 L106 22 L84 29 Z" fill={viewerAllowed('A-RESTRICTED-002') ? '#c9a227' : '#d3cbbe'} opacity="0.95" />
                <path d="M88 34 L116 25 L144 34 L116 43 Z" fill={viewerAllowed('B-MATTER-001') ? '#a63c24' : '#d3cbbe'} opacity="0.95" />
                {/* viewport bracket */}
                <rect x="4" y="4" width="100" height="38" rx="7" fill="none" stroke="rgba(20,20,20,0.45)" strokeWidth="1.3" strokeDasharray="4 3" />
                {selectedMatter === 'A-ACQ-001' && <circle cx="48" cy="20" r="3" fill="#141414" />}
                {selectedMatter === 'A-RESTRICTED-002' && <circle cx="84" cy="22" r="3" fill="#141414" />}
                {selectedMatter === 'B-MATTER-001' && <circle cx="116" cy="34" r="3" fill="#141414" />}
              </svg>
            </div>

            {/* Bottom-left hint pill */}
            <div className="pointer-events-none absolute bottom-[18px] right-[18px] z-20 hidden items-center gap-2 rounded-full border border-line bg-paper-soft/90 px-3 py-1.5 lg:flex">
              <span className="mono text-[9px] uppercase tracking-[0.06em] text-ink-faint">Click a room or pin · toggles redraw live</span>
            </div>
          </div>

          {/* Room cards */}
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {[sahyadri, aravali, malabar].map((info, idx) => {
              const allowed = viewerAllowed(info.m.id);
              const isSel = selectedMatter === info.m.id;
              const tone = idx === 0 ? 'cobalt' : idx === 1 ? 'mustard' : 'seal';
              const dot = idx === 0 ? 'bg-cobalt' : idx === 1 ? 'bg-mustard' : 'bg-seal';
              const stateLine =
                idx === 0
                  ? `Open to assigned members · ${info.pendingApproval ? 'exact preview approved' : info.staleApproval ? 'approval stale — fresh preview needed' : 'review in progress'}`
                  : idx === 1
                    ? allowed
                      ? `Private · not shared with ${USERS.filter((u) => !info.members.some((t) => t.user_id === u.id) && u.firm_id === 'FIRM-A').map((u) => u.first).join(' / ') || 'other teams'}`
                      : 'Private · your account is not assigned'
                    : `Firm B only · blocked to Firm A${allowed ? '' : ' (including you)'}`;
              const stateBg = idx === 0 ? 'bg-moss/15 text-[#1f5a40]' : idx === 1 ? (allowed ? 'bg-mustard/20 text-[#7a5c0c]' : 'bg-seal/10 text-seal') : allowed ? 'bg-seal/10 text-seal' : 'bg-seal/10 text-seal';
              return (
                <article
                  key={info.m.id}
                  onMouseEnter={() => setHoverMatter(info.m.id)}
                  onMouseLeave={() => setHoverMatter(null)}
                  onClick={() => { setSelectedMatter(isSel ? null : info.m.id); setSelectedPerson(null); }}
                  className={`card cursor-pointer rounded-2xl p-4 transition duration-200 hover:-translate-y-0.5 ${isSel ? 'ring-2 ring-cobalt' : ''} ${!allowed ? 'opacity-80' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-[5px] text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-soft ${idx === 0 ? 'bg-paper' : idx === 1 ? 'bg-mustard/25' : 'bg-seal/15'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} /> {allowed ? info.m.id : idx === 2 ? 'FIRM B · PRIVATE' : 'PRIVATE MATTER'}
                    </span>
                  </div>
                  <h3 className="display mt-2 text-[21px] leading-tight">{allowed ? info.m.name : 'Private matter'}</h3>
                  <div className="mt-0.5 text-[11.5px] text-ink-faint">{allowed ? `${info.m.firm} · Client: ${info.m.client}` : 'Not disclosed to your account'}</div>

                  <div className="mono mt-3.5 text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Who can enter</div>
                  {allowed ? (
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      {roomMembers(info.m.id).map((t) => {
                        const u = USERS.find((x) => x.id === t.user_id);
                        if (!u) return null;
                        const c = t.role === 'partner' ? 'bg-cobalt text-white' : t.role === 'editor' ? 'bg-mustard text-[#141414]' : 'bg-moss text-white';
                        const sel = selectedPerson === u.id;
                        return (
                          <button
                            key={t.user_id}
                            onClick={(e) => { e.stopPropagation(); setSelectedPerson(sel ? null : u.id); setSelectedMatter(null); }}
                            onMouseEnter={() => setHoverMatter(null)}
                            onMouseLeave={() => setHoverMatter(info.m.id)}
                            className={`h-[22px] truncate rounded-[5px] px-2 text-[9.5px] font-semibold uppercase tracking-[0.04em] transition ${c} ${sel ? 'ring-2 ring-ink ring-offset-1' : ''}`}
                            title={`Preview ${u.name}'s access`}
                          >
                            {u.first} · {t.role === 'invited_reviewer' ? 'REVIEWER' : t.role.toUpperCase()}
                          </button>
                        );
                      })}
                      {roomMembers(info.m.id).length < 4 && (
                        <span className="col-span-1 flex h-[22px] items-center justify-center rounded-[5px] border border-dashed border-line-strong text-[9.5px] text-ink-faint">— empty seat —</span>
                      )}
                    </div>
                  ) : (
                    <div className="mt-1.5 flex h-[43px] items-center justify-center rounded-lg border border-dashed border-line-strong text-[11px] text-ink-faint">Membership not visible · 404 on every file and link</div>
                  )}

                  <div className={`mono mt-3 flex min-h-[30px] items-center justify-center rounded-lg px-2.5 py-1 text-center text-[8.5px] font-medium uppercase tracking-[0.08em] ${stateBg}`}>
                    {allowed ? stateLine : 'No access · same answer for missing and forbidden'}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mono mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[9.5px] uppercase tracking-[0.06em] text-ink-ghost">
            <span>Rooms: {matterInfo.length} · people: {people.length} · sources: {sahyadri.files.length + aravali.files.length + malabar.files.length}</span>
            <span>Optional view · same workspace state, no extra permissions</span>
            <Link href="/archive" className="text-cobalt hover:underline">Open the Archive shelf →</Link>
          </div>
        </section>
      </div>
      </main>
    </div>
  );
}
