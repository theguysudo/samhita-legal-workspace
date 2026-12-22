'use client';

import React from 'react';
import App1 from '@/components/ui/app-1';

// /app (Updates) — the Samhita workspace home, built on the App1 shadcn dashboard.
export default function AppPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-paper text-sm text-ink-faint">Loading workspace…</div>}>
      <App1 />
    </React.Suspense>
  );
}
