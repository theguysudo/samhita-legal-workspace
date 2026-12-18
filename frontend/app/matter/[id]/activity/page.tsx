'use client';

import React, { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { USERS } from '@/lib/demo';

const KINDS = ['all', 'edit', 'comment', 'review', 'merge', 'access', 'ai', 'file'] as const;

const KIND_META: Record<string, { tone: 'neutral' | 'cobalt' | 'moss' | 'seal' | 'ochre'; label: string }> = {
  edit: { tone: 'cobalt', label: 'Editing' },
  comment: { tone: 'neutral', label: 'Comments' },
  review: { tone: 'cobalt', label: 'Review' },
  merge: { tone: 'moss', label: 'Merge' },
  access: { tone: 'seal', label: 'Access' },
  ai: { tone: 'cobalt', label: 'AI' },
  file: { tone: 'ochre', label: 'Files' },
};

export default function ActivityPage() {
  const { id: matterId } = useParams<{ id: string }>();
  const { state, getMatter, isMember } = useSamhita();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('all');
  const [actor, setActor] = useState('all');
  const matter = getMatter(matterId);

  const items = useMemo(() => {
    return state.activity.filter((a) => {
      if (kind !== 'all' && a.kind !== kind) return false;
      if (actor !== 'all' && a.actor_id !== actor) return false;
      return true;
    });
  }, [state.activity, kind, actor]);

  const actors = Array.from(new Set(state.activity.map((a) => a.actor_id)));

  if (!matter || !isMember(matterId)) return null;

  return (
    <MatterShell matterId={matterId}>
      <MatterHeader matterId={matterId} title="Activity" subtitle="Attributable record of edits, comments, access changes, review, merges and AI — actor, matter and object IDs only, never document text." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition ${kind === k ? 'border-ink bg-ink text-paper-soft' : 'border-ink/15 bg-paper-soft text-ink-soft hover:border-ink/35'}`}>
              {k === 'all' ? 'All events' : KIND_META[k].label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="actor-filter" className="text-[11.5px] text-ink-faint">Actor</label>
          <select id="actor-filter" className="input !h-8 !w-auto text-[12px]" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="all">Everyone</option>
            {actors.map((a) => {
              const u = USERS.find((x) => x.id === a);
              return <option key={a} value={a}>{u?.name || a}</option>;
            })}
          </select>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="card rounded-xl">
          {items.length === 0 && (
            <div className="px-6 py-12 text-center text-[13px] text-ink-faint">No events match these filters yet. Edit, comment, branch, resolve or merge to see entries appear here.</div>
          )}
          <ol className="divide-y divide-ink/10">
            {items.map((a) => {
              const u = USERS.find((x) => x.id === a.actor_id);
              const meta = KIND_META[a.kind] || KIND_META.edit;
              return (
                <li key={a.id} className="flex items-start gap-3 px-4 py-3.5">
                  {u ? <Avatar name={u.name} size={30} tone={u.role === 'partner' ? 'ink' : u.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} /> : <span className="dot mt-2" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[13px] font-semibold">{a.actor}</span>
                      <span className="text-[12.5px] text-ink-soft">{a.action}</span>
                      <Chip tone={meta.tone}>{meta.label}</Chip>
                    </div>
                    <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">{a.detail}</div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-faint">
                      <span>{a.at}</span>
                      <span className="mono">{matter.id}</span>
                      <span className="mono">{a.id}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <aside className="space-y-4">
          <div className="card rounded-xl p-4">
            <div className="eyebrow">Audit trail</div>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-faint">
              Each entry records <strong className="text-ink-soft">who</strong>, <strong className="text-ink-soft">what</strong>, the matter ID and the object reference. Sensitive
              document text, passwords and tokens are kept out of operational logs.
            </p>
          </div>
          <div className="card rounded-xl p-4">
            <div className="eyebrow">By event type</div>
            <div className="mt-3 space-y-2">
              {KINDS.filter((k) => k !== 'all').map((k) => {
                const n = state.activity.filter((a) => a.kind === k).length;
                return (
                  <div key={k} className="flex items-center gap-2 text-[12px]">
                    <span className="w-20 text-ink-soft">{KIND_META[k].label}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.07]">
                      <div className="h-full rounded-full bg-cobalt" style={{ width: `${Math.min(100, (n / Math.max(1, state.activity.length)) * 100)}%` }} />
                    </div>
                    <span className="mono w-5 text-right text-[11px] text-ink-faint">{n}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rounded-xl border hairline bg-paper-soft p-4">
            <div className="flex items-center gap-2 text-[12px] font-semibold"><Icon.Shield size={14} className="text-cobalt" /> Persistence note</div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">In demo mode this feed lives in your browser. With the FastAPI backend running, the same events are stored server-side and survive restarts.</p>
          </div>
        </aside>
      </div>
    </MatterShell>
  );
}
