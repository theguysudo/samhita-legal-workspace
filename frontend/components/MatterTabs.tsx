'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { AppShell, Chip } from './Shell';
import { Icon } from './icons';

const TABS = [
  { seg: '', label: 'Overview', icon: Icon.Home },
  { seg: 'files', label: 'Files', icon: Icon.Folder },
  { seg: 'editor', label: 'Editor', icon: Icon.Doc },
  { seg: 'merge', label: 'Merge Studio', icon: Icon.Merge },
  { seg: 'information', label: 'Information', icon: Icon.Info },
  { seg: 'team', label: 'Team', icon: Icon.Users },
  { seg: 'activity', label: 'Activity', icon: Icon.Clock },
];

export function MatterTabs({ matterId }: { matterId: string }) {
  const pathname = usePathname();
  const base = `/matter/${matterId}`;
  return (
    <div className="no-scrollbar -mx-1 mb-5 flex gap-1 overflow-x-auto border-b hairline pb-px">
      {TABS.map((t) => {
        const href = t.seg ? `${base}/${t.seg}` : base;
        const active = t.seg === '' ? pathname === base : pathname?.startsWith(href);
        const I = t.icon;
        return (
          <Link
            key={t.seg}
            href={href}
            className={`relative inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-medium transition ${active ? 'text-ink' : 'text-ink-faint hover:text-ink'}`}
          >
            <I size={14} />
            {t.label}
            {active && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-cobalt" />}
          </Link>
        );
      })}
    </div>
  );
}

export function MatterHeader({ matterId, title, subtitle, right }: { matterId: string; title?: string; subtitle?: string; right?: React.ReactNode }) {
  const { getMatter, roleIn, isMember, user } = useSamhita();
  const m = getMatter(matterId);
  if (!m) return null;
  const role = roleIn(matterId);
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/app" className="inline-flex items-center gap-1 text-[11.5px] text-ink-faint hover:text-ink">
            <Icon.ArrowLeft size={12} /> Updates
          </Link>
          <span className="text-ink-faint">/</span>
          <span className="mono text-[11px] text-ink-faint">{m.id}</span>
          {m.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted</Chip>}
          {role && <Chip tone={role === 'partner' ? 'dark' : role === 'editor' ? 'cobalt' : 'ochre'}>{role === 'invited_reviewer' ? 'Invited reviewer' : role}</Chip>}
        </div>
        <h1 className="display mt-1 truncate text-[30px] leading-tight sm:text-[34px]">{title || m.name}</h1>
        <div className="mt-0.5 text-[12.5px] text-ink-faint">{subtitle || `${m.client} · ${m.kind}`}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {right}
        {!isMember(matterId) && user && <Chip tone="seal">No access</Chip>}
      </div>
    </div>
  );
}

export function MatterShell({ matterId, children, wide = false }: { matterId: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <AppShell wide={wide}>
      <MatterTabs matterId={matterId} />
      {children}
    </AppShell>
  );
}

export function EmptyState({ icon: I, title, body, action }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center rounded-xl px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/5 text-ink-faint"><I size={22} /></span>
      <h3 className="display mt-4 text-[21px]">{title}</h3>
      <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-faint">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
