'use client';

import React, { useEffect, useState } from 'react';
import { Block, blockText, SeedFile } from '@/lib/demo';
import { Icon } from './icons';
import { Chip } from './Shell';
import { monoColor } from '@/lib/utils';

/** Renders a document the way the source file looks: DOCX pages on paper, PDFs as a typeset PDF page. */
export function BlocksView({ blocks, highlightBlockId, highlightQuery, compact = false }: { blocks: Block[]; highlightBlockId?: string | null; highlightQuery?: string; compact?: boolean }) {
  let numbered = 0;
  const hl = (text: string) => {
    if (!highlightQuery || highlightQuery.trim().length < 2) return text;
    const parts = text.split(new RegExp(`(${highlightQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'));
    return parts.map((p, i) => (p.toLowerCase() === highlightQuery.toLowerCase() ? <mark key={i} className="rounded bg-ochre/30 px-0.5">{p}</mark> : <React.Fragment key={i}>{p}</React.Fragment>));
  };
  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
      {blocks.map((b, i) => {
        if (b.type === 'numbered') numbered += 1;
        const text = blockText(b);
        const runs = (
          <>
            {b.runs.map((r, ri) => {
              const inner = hl(r.text);
              let node: React.ReactNode = inner;
              if (r.highlight) node = <mark className="rounded bg-ochre/25 px-0.5 text-ink">{node}</mark>;
              if (r.underline) node = <u>{node}</u>;
              if (r.strike) node = <s>{node}</s>;
              if (r.italic) node = <em>{node}</em>;
              if (r.bold) node = <strong className="font-semibold text-ink">{node}</strong>;
              if (r.sup) node = <sup className="text-[0.75em]">{node}</sup>;
              if (r.sub) node = <sub className="text-[0.75em]">{node}</sub>;
              if (r.color) { const c = monoColor(r.color); if (c) node = <span style={{ color: c }}>{node}</span>; }
              return <React.Fragment key={ri}>{node}</React.Fragment>;
            })}
          </>
        );
        const active = highlightBlockId === b.id;
        const cls = `rounded px-1 -mx-1 transition ${active ? 'bg-ochre/20 ring-2 ring-ochre/60' : ''}`;
        if (b.type === 'title') return <h2 key={b.id || i} className={`display text-[25px] leading-tight text-ink ${cls}`}>{runs}</h2>;
        if (b.type === 'heading') return <h3 key={b.id || i} className={`display pt-1.5 text-[17px] leading-snug text-ink ${cls}`}>{runs}</h3>;
        if (b.type === 'bullet')
          return (
            <div key={b.id || i} className={`flex gap-2 text-[13.5px] leading-relaxed text-ink-soft ${cls}`}>
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt" />
              <span className="min-w-0">{runs}</span>
            </div>
          );
        if (b.type === 'numbered')
          return (
            <div key={b.id || i} className={`flex gap-2 text-[13.5px] leading-relaxed text-ink-soft ${cls}`}>
              <span className="mono w-4 shrink-0 text-[12px] font-semibold text-cobalt">{numbered}.</span>
              <span className="min-w-0">{runs}</span>
            </div>
          );
        if (b.type === 'quote')
          return (
            <blockquote key={b.id || i} className={`border-l-2 border-cobalt/50 pl-3 text-[13.5px] italic leading-relaxed text-ink-soft ${cls}`}>{runs}</blockquote>
          );
        return <p key={b.id || i} className={`text-[13.5px] leading-relaxed text-ink-soft ${i === 0 ? 'mono text-[11px] uppercase tracking-[0.08em] text-ink-faint' : ''} ${cls}`}>{runs}</p>;
      })}
    </div>
  );
}

export function SourceSheet({ file, blocks, highlightBlockId, highlightQuery, label, onClose }: { file: Pick<SeedFile, 'name' | 'filename' | 'kind' | 'status' | 'issued' | 'source_id' | 'rev' | 'pages'>; blocks: Block[]; highlightBlockId?: string | null; highlightQuery?: string; label?: string; onClose?: () => void }) {
  const isPdf = file.kind === 'pdf';
  return (
    <div className="overflow-hidden rounded-xl border hairline bg-paper-deep/60 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline bg-paper-soft px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${isPdf ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}><Icon.Doc size={13} /></span>
          <span className="truncate text-[12.5px] font-semibold">{label || file.name}</span>
          <Chip tone={file.status === 'Current' ? 'moss' : 'ochre'}>{file.status === 'Current' ? `rev ${file.rev}` : file.status}</Chip>
        </div>
        <div className="flex items-center gap-2 text-[10.5px] text-ink-faint">
          <span className="mono truncate">{file.source_id}</span>
          {onClose && <button onClick={onClose} className="rounded p-1 hover:bg-ink/5" aria-label="Close preview"><Icon.X size={13} /></button>}
        </div>
      </div>
      <div className={`max-h-[560px] overflow-y-auto thin-scroll p-4 ${isPdf ? 'bg-[#131313]' : 'bg-paper-deep/50'}`}>
        <div className={`mx-auto max-w-[640px] ${isPdf ? 'border border-ink/10 bg-[#1a1a1a] px-8 py-9 shadow-[0_18px_40px_-24px_rgba(24, 24, 24, 0.5)]' : 'doc-paper border border-ink/10 px-7 py-7 shadow-[0_18px_40px_-24px_rgba(24, 24, 24, 0.4)]'}`}>
          {isPdf && (
            <div className="mb-5 flex items-center justify-between border-b hairline pb-2 text-[9.5px] uppercase tracking-[0.18em] text-ink-faint">
              <span>Exploration Lab · Source PDF</span>
              <span>{file.pages || '1 page'} · {file.issued}</span>
            </div>
          )}
          <BlocksView blocks={blocks} highlightBlockId={highlightBlockId} highlightQuery={highlightQuery} />
          {isPdf && (
            <div className="mt-7 flex items-center justify-between border-t hairline pt-2 text-[9.5px] uppercase tracking-[0.16em] text-ink-faint">
              <span>{file.source_id} · rev {file.rev}</span>
              <span>Page 1 of 1</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Modal wrapper used from Files, Review table and Editor sources. */
export function PreviewModal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-ink/50 p-4 pt-10 backdrop-blur-sm sm:p-8" onClick={onClose} role="dialog" aria-modal aria-label={title || 'Preview'}>
      <div className="w-full max-w-[760px]" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="card rounded-xl p-6" role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-[12.5px] text-ink-faint"><Icon.Spinner size={14} /> {label}</div>
      <div className="mt-4 space-y-2.5">
        <div className="skeleton h-4 w-1/3" />
        <div className="skeleton h-3 w-full" />
        <div className="skeleton h-3 w-5/6" />
        <div className="skeleton h-3 w-2/3" />
      </div>
    </div>
  );
}

export function useSimulatedLoad(ms = 350) {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setLoading(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return loading;
}
