'use client';

import { useEffect, useRef } from 'react';

/**
 * Pointer-reactive liquid-glass light: updates the shell's ambient spotlight
 * and the per-card specular origin used by the `.lg-shell` styles.
 */
export function useLiquidGlassPointer<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = root.getBoundingClientRect();
        root.style.setProperty('--lg-px', `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
        root.style.setProperty('--lg-py', `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
        const target = e.target instanceof Element
          ? e.target.closest<HTMLElement>('.card, .lg-panel, .app1-card, .lg-panel-soft, .lg-glass-reactive, [data-slot="card"]')
          : null;
        if (target) {
          const tr = target.getBoundingClientRect();
          target.style.setProperty('--lg-x', `${(((e.clientX - tr.left) / Math.max(1, tr.width)) * 100).toFixed(1)}%`);
          target.style.setProperty('--lg-y', `${(((e.clientY - tr.top) / Math.max(1, tr.height)) * 100).toFixed(1)}%`);
        }
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return ref;
}
