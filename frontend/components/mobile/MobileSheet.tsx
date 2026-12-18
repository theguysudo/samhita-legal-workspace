'use client';

import React, { useEffect } from 'react';
import { Icon } from '@/components/icons';

/** Touch bottom sheet. Slides in with a clip-path mask (Leon Vasari sheet motion). */
export function MobileSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  full = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  full?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="m-sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="m-sheet" style={full ? { height: '88dvh' } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="m-sheet-grab" aria-hidden />
        <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-1">
          <div className="min-w-0">
            <h2 className="display text-[23px] leading-tight">{title}</h2>
            {subtitle && <div className="m-label mt-1">{subtitle}</div>}
          </div>
          <button
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border hairline bg-paper-soft text-ink-soft"
            onClick={onClose}
            aria-label="Close sheet"
          >
            <Icon.X size={17} />
          </button>
        </div>
        <div className="m-sheet-body min-h-0 flex-1">{children}</div>
        {footer && <div className="shrink-0 border-t hairline bg-paper-soft px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}
