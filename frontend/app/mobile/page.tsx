'use client';

import dynamic from 'next/dynamic';

// Client-only shell: the store reads localStorage / navigator on mount.
const MobileApp = dynamic(() => import('@/components/mobile/MobileApp').then((m) => m.MobileApp), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-paper text-ink-faint">
      <span className="text-[12px] uppercase tracking-[0.18em]">Opening Samhita Mobile…</span>
    </div>
  ),
});

export default function MobilePage() {
  return <MobileApp />;
}
