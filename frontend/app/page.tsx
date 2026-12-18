'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSamhita } from '@/lib/store';

export default function Home() {
  const { user, ready } = useSamhita();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    router.replace(user ? '/app' : '/login');
  }, [ready, user, router]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink text-paper/70">
      <div className="text-center">
        <div className="display text-[34px] text-paper-soft">Samhita</div>
        <div className="mt-2 text-[11px] uppercase tracking-[0.24em]">Opening your workspace</div>
      </div>
    </div>
  );
}
