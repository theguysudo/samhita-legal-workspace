'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { api } from '@/lib/api';
import { useSamhita } from '@/lib/store';

type ScenarioStep = {
  id: string;
  phase: string;
  title: string;
  minutes: string;
  goal: string;
  role: string;
  actions: string[];
  prompts?: string[];
  links?: { label: string; href: string }[];
  expect: string;
};

const STEPS: ScenarioStep[] = [
  {
    id: 'admin-setup',
    phase: 'Setup',
    title: 'Admin panel: people, keys and workspace',
    minutes: '4 min',
    role: 'Admin (admin@mehtarao.example / samhita-demo)',
    goal: 'Show that one control room configures the whole platform — accounts, matter access, AI/Exa/email services and enabled features.',
    actions: [
      'Sign in as admin and open Admin. Confirm the overview shows users, matters, invitation counts and service status.',
      'Users → Create user: add a colleague with username, email, password, access level (e.g. Standard), matter assignment and role.',
      'Users → Edit/Deactivate: change an access level or remove a user; their sessions and access update immediately.',
      'API services → add/rotate NVIDIA, Groq or Exa keys (keys are write-only; only "Configured" is shown), and configure Brevo/Resend email with From address + Public base URL.',
      'Workspace → toggle sections on/off and add a custom feature (label + internal path). Save; the sidebar changes for every user.',
    ],
    prompts: [
      'Create a user named Priya Shah, email priya@mehtarao.example, password Samhita@2027, role editor, with standard access',
      'Disable the Studio feature',
      'Add a custom feature called Case Digest going to /research',
    ],
    links: [{ label: 'Open Admin', href: '/admin' }],
    expect: 'New credentials work at /login, restricted sections disappear from the sidebar, and no API key is ever displayed again.',
  },
  {
    id: 'updates-invite',
    phase: 'Matter workspace',
    title: 'Updates, team and single-use email invitation',
    minutes: '4 min',
    role: 'Maya Sen (partner)',
    goal: 'Run the day-to-day matter workspace and invite a reviewer with an exclusive, expiring link.',
    actions: [
      'Open Updates: review matters, activity feed and recent documents.',
      'Open Sahyadri acquisition → Team → create an invitation for a reviewer (role: Invited reviewer, expiry 24h).',
      'If email is configured, confirm the delivery banner says the email was sent and check the invitee inbox; otherwise copy the exclusive link shown.',
      'Open the link in a private window: it is single-use, shows who it was issued to, and requires the matching account (or creates a new account from the invite).',
      'Accept, then reopen the same link — it must report that the invitation was already used.',
    ],
    links: [
      { label: 'Updates', href: '/app' },
      { label: 'Sahyadri matter', href: '/matter/A-ACQ-001' },
      { label: 'Team & invites', href: '/matter/A-ACQ-001/team' },
    ],
    expect: 'Only one acceptance succeeds; the reviewer sees only the matter they were invited to, with reviewer capabilities.',
  },
  {
    id: 'drafting',
    phase: 'Drafting',
    title: 'Evidence-linked Docs: clarity, correctness, engagement',
    minutes: '5 min',
    role: 'Arjun Rao (editor)',
    goal: 'Show drafting with alignment-safe AI review, a clean A4 sheet, and local assistance that still works when the LLM is offline.',
    actions: [
      'Open Docs and pick a document. Confirm the editor sits on a plain square A4 sheet with no capsule/door selection border.',
      'Select a clause and run Review / Rewrite: correctness, clarity and engagement findings align with the text and stay inside the sheet.',
      'Turn off or remove the LLM key (Admin → API services), then repeat local review/grammar: rule-based suggestions still appear and are labelled local.',
      'Apply a suggestion, add a comment, and export/verify the document still keeps tracked revisions.',
    ],
    prompts: [
      'Rewrite the selected clause to be clearer and more concise',
      'Check this clause for correctness, clarity and engagement',
    ],
    links: [
      { label: 'Docs', href: '/docs' },
      { label: 'Editor (Sahyadri)', href: '/matter/A-ACQ-001/editor' },
    ],
    expect: 'Layout never jumps; suggestions are anchored to text; local checks work with no AI provider configured.',
  },
  {
    id: 'merge',
    phase: 'Revisions',
    title: 'GitHub-style Merge Studio',
    minutes: '4 min',
    role: 'Arjun Rao or Maya Sen',
    goal: 'Resolve a three-way document merge with a familiar compare-and-conflict workflow.',
    actions: [
      'Open a document → Merge Studio (or open a branch/merge from the matter).',
      'Review the compare header (base ← compare), file summary, unified/split toggle and add/remove counts.',
      'For each conflict choose Accept current, Accept incoming, Accept both or Edit combined, and enter a short reason.',
      'Resolve all conflicts, submit for approval, approve as the required role, then merge.',
      'Confirm the merged document shows the resolved text in history and that stale approvals are rejected.',
    ],
    links: [
      { label: 'Sahyadri matter', href: '/matter/A-ACQ-001' },
      { label: 'Merge Studio', href: '/matter/A-ACQ-001/merge' },
    ],
    expect: 'The page heading is aligned with the content, conflicts are colour-coded green/red like GitHub, and merge commits only when every conflict is resolved and approved.',
  },
  {
    id: 'research-archive',
    phase: 'Research',
    title: 'Archive and Research with Exa + Indian/international libraries',
    minutes: '4 min',
    role: 'Any member',
    goal: 'Show real legal research sources, a monochrome Archive, and Exa-powered live search when a key is configured.',
    actions: [
      'Open Archive: confirm the background is black-and-white only, the "Real legal library" label has no green dot, and the library drawer lists ~70% Indian and ~30% international public sources.',
      'Search a title or open a volume detail card; check the source link points to the real public catalogue.',
      'Admin → API services → Exa: add the Exa key and enable it. Open Research: the engine badge should switch to Exa (otherwise DuckDuckGo fallback), and the source directory lists all libraries.',
      'Run a search from Research, then open a matter → Information: live public updates show the same engine badge.',
    ],
    prompts: [
      'Search the archive for Indian Contract Act',
      'Open the book called The Indian Contract Act in the archive',
      'Research consideration under Indian contract law',
    ],
    links: [
      { label: 'Archive', href: '/archive' },
      { label: 'Research', href: '/research' },
      { label: 'Information', href: '/matter/A-ACQ-001/information' },
    ],
    expect: 'Exa badge reflects admin configuration; search results cite real legal sources; Archive remains strictly monochrome.',
  },
  {
    id: 'atlas',
    phase: 'Intelligence',
    title: 'Interactive Atlas: every node expands',
    minutes: '3 min',
    role: 'Maya Sen',
    goal: 'Show the firm graph where every node can be opened and explained in place.',
    actions: [
      'Open Atlas. Click the firm hub, a matter (e.g. Sahyadri acquisition), a document and a team member.',
      'For each selection check the side panel: short summary, key facts, open-matter/Merge/Information links, and "What people did" activity timeline with names and actions.',
      'Use the jump list to move between matters and confirm selection highlighting follows.',
    ],
    links: [{ label: 'Open Atlas', href: '/atlas' }],
    expect: 'Every clickable node updates the side panel; no dead or unlabelled nodes.',
  },
  {
    id: 'assistant',
    phase: 'Autonomy',
    title: 'Assistant with workspace + admin control',
    minutes: '5 min',
    role: 'Admin or member',
    goal: 'Demonstrate the assistant navigating the workspace and performing real actions.',
    actions: [
      'Open Assistant. Ask it to create a document in Sahyadri, append a paragraph, log a note, open the Archive book, or open Merge/Atlas/Studio.',
      'Watch the "Actions taken" chips report each tool result and the UI navigate to the destination.',
      'As admin, ask it to create a user or toggle a feature. Admin tools execute server-side; API keys are masked.',
      'With an LLM key configured, replies are model-planned; without one, a deterministic command planner still executes the same workspace actions.',
    ],
    prompts: [
      'Create a document titled Due Diligence Checklist in Sahyadri acquisition with content: Confirm corporate approvals and title.',
      'Add a note to Sahyadri acquisition: Client call scheduled for Monday',
      'Open the book called The Indian Contract Act in the archive',
      'Open Merge Studio for Sahyadri acquisition',
      'Create a user named Demo User, email demo.user@mehtarao.example, password Samhita@2027, role editor, standard access',
    ],
    links: [{ label: 'Open Assistant', href: '/assistant' }],
    expect: 'Each request produces visible actions, the destination page updates, and admin-only calls fail safely for non-admins.',
  },
  {
    id: 'finale',
    phase: 'Wrap-up',
    title: 'CoWork, Studio and reset',
    minutes: '2 min',
    role: 'Any member',
    goal: 'Close the demo and restore a clean state for the next run.',
    actions: [
      'Open CoWork and Studio to show the remaining workspace surfaces use the same glass theme and background.',
      'Use sidebar → Reset demo data (or run scripts/seed_demo.py) before the next demonstration.',
      'Run the automated demo check: python scripts/demo_smoke.py (against a running backend) to verify the same paths programmatically.',
    ],
    links: [
      { label: 'CoWork', href: '/cowork' },
      { label: 'Studio', href: '/studio' },
      { label: 'Admin', href: '/admin' },
    ],
    expect: 'The workspace is back to seeded users, matters, docs and archive for a repeatable demo.',
  },
];

const STORAGE_KEY = 'samhita_demo_scenario_v1';

export default function DemoScenarioPage() {
  const { toast, workspaceConfig } = useSamhita();
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState<{ backend: boolean; engine: string; exa: boolean; indian: number; international: number }>({
    backend: false, engine: '', exa: false, indian: 0, international: 0,
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setDone(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await api('/health', { silent: true });
        const sources = await api<{ engine?: string; exa_configured?: boolean; indian_count?: number; international_count?: number }>('/research/sources', { silent: true });
        if (alive) setStatus({
          backend: true,
          engine: sources.engine || 'DuckDuckGo',
          exa: Boolean(sources.exa_configured),
          indian: sources.indian_count || 0,
          international: sources.international_count || 0,
        });
      } catch {
        if (alive) setStatus((s) => ({ ...s, backend: false }));
      }
    })();
    return () => { alive = false; };
  }, []);

  const toggle = useCallback((id: string) => {
    setDone((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const resetProgress = () => {
    setDone({});
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    toast({ tone: 'info', title: 'Scenario progress cleared', body: 'All steps are unchecked again.' });
  };

  const completed = useMemo(() => STEPS.filter((s) => done[s.id]).length, [done]);
  const pct = Math.round((completed / STEPS.length) * 100);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'ok', title: 'Copied', body: 'Prompt copied to clipboard.' });
    } catch {
      toast({ tone: 'warn', title: 'Copy failed', body: 'Select and copy the prompt manually.' });
    }
  };

  return (
    <AppShell wide>
      <div className="mx-auto w-full max-w-[1200px] pb-14">
        <div className="card rounded-2xl p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 max-w-[720px]">
              <div className="eyebrow">Repeatable live demo</div>
              <h1 className="display mt-1.5 text-[32px] leading-tight sm:text-[38px]">Samhita demo scenario</h1>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
                An eight-part walkthrough for a 30-minute product demo. Each step names the account to use, what to click, ready-to-paste Assistant prompts, and the result to show. Progress is saved in this browser.
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className="chip chip-neutral">{workspaceConfig.workspace_name || 'Samhita'}</span>
              <button className="btn btn-sm" onClick={resetProgress}><Icon.Refresh size={13} /> Reset checklist</button>
            </div>
          </div>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
              <div className="text-[10px] uppercase tracking-[0.14em] text-ink-faint">Backend</div>
              <div className="mt-1 flex items-center gap-2 text-[13px] font-semibold">
                <span className={`size-2 rounded-full ${status.backend ? 'bg-moss' : 'bg-ochre'}`} />
                {status.backend ? 'Connected' : 'Unreachable / demo mode'}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
              <div className="text-[10px] uppercase tracking-[0.14em] text-ink-faint">Research engine</div>
              <div className="mt-1 text-[13px] font-semibold">{status.backend ? `${status.engine}${status.exa ? ' · Exa configured' : ' · fallback'}` : '—'}</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
              <div className="text-[10px] uppercase tracking-[0.14em] text-ink-faint">Legal libraries</div>
              <div className="mt-1 text-[13px] font-semibold">{status.backend ? `${status.indian} Indian · ${status.international} international` : '—'}</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
              <div className="text-[10px] uppercase tracking-[0.14em] text-ink-faint">Checklist progress</div>
              <div className="mt-1 flex items-center gap-2 text-[13px] font-semibold">
                <span>{completed}/{STEPS.length} steps</span>
                <span className="text-ink-faint">· {pct}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-white/70 transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
            Start from a clean state: sidebar → <strong>Reset demo data</strong>, or <code className="rounded bg-white/10 px-1">python scripts/seed_demo.py</code>. Seeded password: <code className="rounded bg-white/10 px-1">samhita-demo</code> unless changed in Admin or <code className="rounded bg-white/10 px-1">DEMO_PASSWORD</code>.
          </p>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="card h-fit rounded-2xl p-3">
            <div className="px-1.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Run of show</div>
            <div className="flex flex-col gap-1">
              {STEPS.map((s, i) => (
                <button
                  key={s.id}
                  onClick={() => setActive(i)}
                  className={`flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${active === i ? 'bg-white/10 ring-1 ring-white/15' : 'hover:bg-white/[0.05]'}`}
                >
                  <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${done[s.id] ? 'bg-moss text-white' : active === i ? 'bg-white text-black' : 'bg-white/10 text-ink-faint'}`}>
                    {done[s.id] ? <Icon.Check size={11} /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] uppercase tracking-[0.12em] text-ink-faint">{s.phase} · {s.minutes}</span>
                    <span className={`block text-[12.5px] leading-snug ${done[s.id] ? 'text-ink-faint line-through' : 'text-ink'}`}>{s.title}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="min-w-0 space-y-4">
            {(() => {
              const s = STEPS[active];
              const isDone = Boolean(done[s.id]);
              return (
                <div className="card rounded-2xl p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip chip-neutral">Step {active + 1} of {STEPS.length}</span>
                        <span className="chip chip-cobalt">{s.phase}</span>
                        <span className="text-[11px] text-ink-faint">{s.minutes}</span>
                      </div>
                      <h2 className="display mt-2 text-[26px] leading-tight">{s.title}</h2>
                      <div className="mt-1 text-[12px] text-ink-soft">Who: <strong>{s.role}</strong></div>
                    </div>
                    <button
                      className={`btn btn-sm ${isDone ? 'btn-primary' : ''}`}
                      onClick={() => toggle(s.id)}
                    >
                      {isDone ? <><Icon.Check size={13} /> Completed</> : <>Mark complete</>}
                    </button>
                  </div>

                  <p className="mt-3 text-[13.5px] leading-relaxed text-ink-soft">{s.goal}</p>

                  <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.035] p-4">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Do this</div>
                    <ol className="mt-2 space-y-2">
                      {s.actions.map((a, i) => (
                        <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed">
                          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-ink-soft">{i + 1}</span>
                          <span>{a}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {s.prompts && s.prompts.length > 0 && (
                    <div className="mt-4">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Assistant prompts</div>
                      <div className="mt-2 grid gap-2">
                        {s.prompts.map((p, i) => (
                          <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
                            <code className="min-w-0 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink-soft">“{p}”</code>
                            <button className="btn btn-sm shrink-0" onClick={() => void copy(p)} title="Copy prompt"><Icon.Copy size={12} /> Copy</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.035] px-3.5 py-3">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">What to point out</div>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{s.expect}</p>
                  </div>

                  {s.links && s.links.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {s.links.map((l) => (
                        <Link key={l.href} href={l.href} className="btn btn-sm btn-primary">
                          {l.label} <Icon.ArrowRight size={13} />
                        </Link>
                      ))}
                    </div>
                  )}

                  <div className="mt-5 flex items-center justify-between gap-2 border-t hairline pt-4">
                    <button className="btn btn-sm" disabled={active === 0} onClick={() => setActive((v) => Math.max(0, v - 1))}>← Previous</button>
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={active === STEPS.length - 1}
                      onClick={() => { toggle(s.id); setActive((v) => Math.min(STEPS.length - 1, v + 1)); }}
                    >
                      Complete &amp; next →
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="card rounded-2xl p-5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">All steps at a glance</div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {STEPS.map((s, i) => (
                  <button key={s.id} onClick={() => setActive(i)} className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left hover:bg-white/[0.06]">
                    <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${done[s.id] ? 'bg-moss text-white' : 'bg-white/10 text-ink-faint'}`}>
                      {done[s.id] ? <Icon.Check size={10} /> : i + 1}
                    </span>
                    <span className="min-w-0 text-[12px] leading-snug">{s.title}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
                Deployment and email/Exa setup for the live demo VM: <code className="rounded bg-white/10 px-1">deploy/README.md</code>. Full written runbook: <code className="rounded bg-white/10 px-1">docs/DEMO_RUNBOOK.md</code>.
              </p>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
