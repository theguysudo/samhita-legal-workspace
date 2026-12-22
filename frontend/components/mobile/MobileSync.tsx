'use client';

import React, { useEffect, useState } from 'react';
import { useSamhita } from '@/lib/store';
import { Icon } from '@/components/icons';
import { OUTBOX_EVENT, readOutbox } from '@/lib/mobile-outbox';

/**
 * Mobile sync status pill: device online/offline + backend reachability + queued
 * offline edits. Tapping opens the Sync sheet. Same connection facts the desktop
 * Connection card shows.
 */
export function MobileSyncPill({ onClick }: { onClick: () => void }) {
  const { backendOnline, demoMode } = useSamhita();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queued, setQueued] = useState(0);

  useEffect(() => {
    const refresh = () => {
      setOnline(navigator.onLine);
      setQueued(readOutbox().length);
    };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener(OUTBOX_EVENT, refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener(OUTBOX_EVENT, refresh);
    };
  }, []);

  const state = !online
    ? { label: queued ? `Offline · ${queued} queued` : 'Offline', dot: 'bg-seal', cls: 'text-seal' }
    : queued
      ? { label: `Syncing · ${queued} queued`, dot: 'bg-ochre', cls: 'text-[#d7d7d7]' }
      : backendOnline
        ? { label: demoMode ? 'Synced · demo' : 'Synced', dot: 'bg-moss', cls: 'text-moss' }
        : { label: 'Demo data', dot: 'bg-ochre', cls: 'text-[#d7d7d7]' };

  return (
    <button className="m-sync-pill" onClick={onClick} aria-label={`Sync status: ${state.label}. Open sync details`}>
      {!online ? <Icon.Offline size={14} /> : <span className={`dot ${state.dot} ${online ? '' : 'blink'}`} />}
      <span className={`hidden min-[400px]:inline ${state.cls}`}>{state.label}</span>
      {queued > 0 && <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ochre px-1 text-[10px] font-bold text-white min-[400px]:hidden">{queued}</span>}
    </button>
  );
}

/** Inline save state chip used inside the reader. */
export function SaveChip({ state, label }: { state: 'saved' | 'saving' | 'dirty' | 'offline' | 'queued' | 'denied'; label: string }) {
  const map = {
    saved: { dot: 'bg-moss', text: 'text-moss', spin: false },
    saving: { dot: 'bg-ochre', text: 'text-[#d7d7d7]', spin: true },
    dirty: { dot: 'bg-ochre', text: 'text-[#d7d7d7]', spin: false },
    offline: { dot: 'bg-seal', text: 'text-seal', spin: false },
    queued: { dot: 'bg-seal', text: 'text-seal', spin: false },
    denied: { dot: 'bg-seal', text: 'text-seal', spin: false },
  }[state];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${map.text}`} role="status" aria-live="polite">
      {map.spin ? <Icon.Spinner size={13} /> : <span className={`dot ${map.dot}`} />}
      {label}
    </span>
  );
}
