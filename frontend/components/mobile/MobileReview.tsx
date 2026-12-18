'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { FindingValue } from '@/lib/demo';
import { Icon } from '@/components/icons';
import { Chip } from '@/components/Shell';

const DETAILS: { key: FindingValue['detail']; label: string; def: string; format: string; placeholder: string }[] = [
  { key: 'effective', label: 'Effective date', def: 'The date when the agreement starts to apply.', format: 'date', placeholder: 'e.g. 1 July 2027' },
  { key: 'liability', label: 'Liability cap', def: 'The maximum amount the seller may have to pay under this agreement.', format: 'money', placeholder: 'e.g. INR 4,000,000' },
  { key: 'notice', label: 'Notice period', def: 'Days of advance notice required before ending the agreement.', format: 'days', placeholder: 'e.g. 30 days' },
];

const KIND: Record<FindingValue['kind'], { label: string; tone: 'cobalt' | 'ochre' | 'seal' | 'moss' }> = {
  document: { label: 'Document value', tone: 'cobalt' },
  proposed: { label: 'Proposed — not agreed', tone: 'ochre' },
  missing: { label: 'Missing / unknown', tone: 'seal' },
  correction: { label: 'Lawyer correction', tone: 'moss' },
};

/** Touch-first review table. Same rules & store actions as components/ReviewTable.tsx. */
export function MobileReview({
  matterId,
  docId,
  onOpenSource,
}: {
  matterId: string;
  docId?: string;
  onOpenSource?: (sourceId: string, blockId: string, quote: string) => void;
}) {
  const { state, user, roleIn, updateState, logActivity, toast } = useSamhita();
  const role = roleIn(matterId);
  const canCorrect = role === 'partner' || role === 'editor';
  const [editing, setEditing] = useState<string | null>(null);
  const [val, setVal] = useState('');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const base = state.findings.filter((f) => f.detail);
  const corrections = base.filter((f) => f.kind === 'correction');

  if (matterId !== 'A-ACQ-001') {
    return (
      <div className="card rounded-2xl p-6 text-center">
        <Icon.Info size={22} className="mx-auto text-ink-faint" />
        <h2 className="display mt-3 text-[21px]">Review table not prepared for this matter</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-faint">
          The cross-document review table (effective date, liability cap, notice period) covers the Sahyadri acquisition matter. Open A-ACQ-001 as a member to see it.
        </p>
      </div>
    );
  }

  const saveCorrection = (detail: FindingValue['detail'], label: string, raw: string) => {
    const v = raw.trim();
    if (!v) return;
    if (!canCorrect || !user) {
      toast({ tone: 'bad', title: 'Invited reviewers cannot enter corrections', body: 'Ask an editor or partner to record a lawyer correction.' });
      return;
    }
    const item: FindingValue = {
      id: `corr-${detail}`,
      detail, label, value: v, raw: v,
      source_id: 'correction', source_name: 'Lawyer correction', source_rev: 0,
      clause: '', clause_label: '', block_id: '', quote: '',
      kind: 'correction', author: user.name, note: note.trim() || 'Recorded in review table.',
      date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
    };
    updateState((prev) => ({ ...prev, findings: [...prev.findings.filter((f) => !(f.kind === 'correction' && f.detail === detail)), item] }));
    logActivity(matterId, 'Review correction recorded', `${label} correction entered as “${v}” — labelled as a lawyer correction, not partner approval.`, 'review');
    setEditing(null); setVal(''); setNote('');
    toast({ tone: 'ok', title: 'Correction saved', body: 'Labelled “Lawyer correction — not partner approval”. Original values stay visible.' });
  };

  const deleteCorrection = (detail: FindingValue['detail']) => {
    updateState((prev) => ({ ...prev, findings: prev.findings.filter((f) => !(f.kind === 'correction' && f.detail === detail)) }));
    setConfirmDelete(null);
    logActivity(matterId, 'Review correction deleted', `${detail} correction removed. Original document values remain.`, 'review');
  };

  const v2 = state.files.find((f) => f.id === 'doc-agreement-v2');
  const v2Shows: Record<string, string | null> = {
    effective: v2 && !v2.archived ? '1 July 2027' : null,
    liability: v2 && !v2.archived ? 'INR 4,000,000' : null,
    notice: v2 && !v2.archived ? '30 calendar days' : null,
  };

  return (
    <div className="space-y-3.5">
      <div>
        <div className="eyebrow">Review table · A-ACQ-001</div>
        <h2 className="display mt-0.5 text-[23px] leading-tight">Three details a partner must check</h2>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-ink-faint">
          {Object.values(KIND).map((k) => (
            <span key={k.label} className="inline-flex items-center gap-1"><span className={`dot ${k.tone === 'cobalt' ? 'bg-cobalt' : k.tone === 'ochre' ? 'bg-ochre' : k.tone === 'moss' ? 'bg-moss' : 'bg-seal'}`} />{k.label}</span>
          ))}
        </div>
      </div>

      {DETAILS.map((d) => {
        const rows = base.filter((f) => f.detail === d.key && f.kind !== 'correction');
        const corr = corrections.find((c) => c.detail === d.key);
        const docs = rows.filter((r) => r.kind === 'document');
        const proposed = rows.filter((r) => r.kind === 'proposed');
        const missing = rows.filter((r) => r.kind === 'missing');
        const distinct = new Set([...docs, ...proposed].map((r) => r.value)).size;
        const status: { label: string; tone: 'seal' | 'moss' | 'ochre' | 'cobalt'; short: string } =
          d.key === 'notice'
            ? { label: 'Unknown in documents · notice clause absent in V1', tone: 'seal', short: 'Unknown' }
            : distinct > 1
              ? { label: 'Different values — needs review', tone: 'seal', short: 'Needs review' }
              : { label: 'Consistent', tone: 'moss', short: 'Consistent' };
        const v2Value = v2Shows[d.key];
        const v2Anchor = d.key === 'effective' ? 'b2-effective' : d.key === 'liability' ? 'b2-liability' : 'b2-notice';
        const editingThis = editing === d.key;
        return (
          <section key={d.key} className="m-mask-in overflow-hidden rounded-2xl border hairline bg-paper-soft shadow-card">
            <div className="border-b hairline bg-paper/70 px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="display text-[19px] leading-none">{d.label}</h3>
                    <span className="mono text-[10.5px] text-ink-faint">{d.format}</span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-snug text-ink-faint">{d.def}</p>
                </div>
                <Chip tone={status.tone}>{status.short}</Chip>
              </div>
              <p className={`mt-1.5 text-[11px] font-medium ${status.tone === 'moss' ? 'text-moss' : 'text-seal'}`}>{status.label}</p>
            </div>

            <div className="space-y-2.5 p-3.5">
              {rows.map((r) => (
                <div key={r.id} className={`rounded-xl border px-3 py-2.5 ${r.kind === 'missing' ? 'border-seal/25 bg-seal/[0.035]' : r.kind === 'proposed' ? 'border-ochre/25 bg-ochre/[0.04]' : 'border-cobalt/20 bg-cobalt/[0.035]'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Chip tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Chip>
                    <span className="text-[10.5px] text-ink-faint">{r.date}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className={`display text-[24px] leading-none ${r.kind === 'missing' ? 'text-seal' : ''}`}>{r.value}</span>
                    {r.kind !== 'missing' && <span className="mono text-[11px] text-ink-faint">{r.raw}</span>}
                  </div>
                  <div className="mt-1 text-[12px] leading-snug text-ink-soft">
                    <strong>{r.source_name}</strong>, {r.clause_label}
                    {r.kind === 'missing' ? `: ${r.quote}` : `: “${r.quote}”`}
                  </div>
                  {r.block_id && onOpenSource && (
                    <button className="btn btn-sm mt-2.5 !border-cobalt/30 !text-cobalt" onClick={() => onOpenSource(r.source_id, r.block_id, r.quote)}>
                      <Icon.Link size={13} /> Open source · {r.source_rev === 1 ? 'V1' : 'V2'} sentence
                    </button>
                  )}
                </div>
              ))}

              {v2Value && (
                <div className="rounded-xl border border-ink/15 bg-ink/[0.035] px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Chip tone="neutral">Incoming source · replaces rev 1</Chip>
                    <span className="text-[10.5px] text-ink-faint">21 June 2027</span>
                  </div>
                  <div className="display mt-1.5 text-[24px] leading-none">{v2Value}</div>
                  <div className="mt-1 text-[12px] leading-snug text-ink-soft">
                    <strong>Later Sahyadri agreement (source V2)</strong> — a separate incoming source, not an approval of the editable draft.
                  </div>
                  {onOpenSource && (
                    <button className="btn btn-sm mt-2.5 !border-cobalt/30 !text-cobalt" onClick={() => onOpenSource('doc-agreement-v2', v2Anchor, v2Value)}>
                      <Icon.Link size={13} /> Open source · V2 ({v2?.archived ? 'Older version' : 'kept original'})
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-3 border-t hairline p-3.5">
              <div className="eyebrow">Lawyer correction</div>
              {corr ? (
                <div className="rounded-xl border border-moss/30 bg-moss/[0.05] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Chip tone="moss">Lawyer correction — not partner approval</Chip>
                    <span className="text-[10.5px] text-ink-faint">{corr.date}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
                    <span className="display text-[25px] leading-none">{corr.value}</span>
                    <span className="text-[11px] text-ink-faint">entered by {corr.author}</span>
                  </div>
                  <div className="mt-1 text-[12px] leading-snug text-ink-soft">{corr.note}</div>
                  {canCorrect && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <button className="btn btn-sm" onClick={() => { setEditing(d.key); setVal(corr.value); setNote(corr.note || ''); setConfirmDelete(null); }}>
                        <Icon.Edit size={13} /> Edit
                      </button>
                      {confirmDelete === d.key ? (
                        <>
                          <button className="btn btn-sm btn-danger" onClick={() => deleteCorrection(d.key)}>Confirm delete</button>
                          <button className="btn btn-sm" onClick={() => setConfirmDelete(null)}>Cancel</button>
                        </>
                      ) : (
                        <button className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(d.key)}><Icon.Trash size={13} /> Delete</button>
                      )}
                    </div>
                  )}
                  <p className="mt-2.5 border-t hairline pt-2 text-[11px] leading-snug text-ink-faint">
                    A correction is the reviewer’s note. It is <strong>not</strong> partner approval and never replaces the original document values above.
                  </p>
                </div>
              ) : (
                <p className="text-[12px] leading-relaxed text-ink-faint">
                  {d.key === 'notice' ? 'No confirmed notice period exists in V1 or the commercial terms. Leave Unknown unless you have a sourced value.' : 'No correction entered. Original values and proposals stay as found in the documents.'}
                </p>
              )}

              {canCorrect && (editingThis ? (
                <div className="fade-up space-y-2 rounded-xl border hairline bg-paper/70 p-3">
                  <label className="block text-[12px] font-semibold text-ink-soft" htmlFor={`m-corr-${d.key}`}>Your correction for {d.label}</label>
                  <input id={`m-corr-${d.key}`} autoFocus className="input" value={val} onChange={(e) => setVal(e.target.value)} placeholder={d.placeholder} />
                  <label className="block text-[12px] font-semibold text-ink-soft" htmlFor={`m-note-${d.key}`}>Reason / source (optional)</label>
                  <input id={`m-note-${d.key}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. instructed by client email" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button className="btn btn-primary btn-sm" onClick={() => saveCorrection(d.key, d.label, val)} disabled={!val.trim()}>Save correction</button>
                    <button className="btn btn-sm" onClick={() => { setEditing(null); setVal(''); setNote(''); }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button className="btn btn-sm" onClick={() => { setEditing(d.key); setVal(''); setNote(''); setConfirmDelete(null); }}>
                  <Icon.Plus size={13} /> {corr ? 'Replace correction' : 'Enter a lawyer correction'}
                </button>
              ))}
              {!canCorrect && <div className="text-[11.5px] leading-snug text-ink-faint">Invited reviewers can read the table and open sources, but cannot edit corrections.</div>}
            </div>
          </section>
        );
      })}

      <div className="flex items-start gap-2 rounded-2xl border hairline bg-paper-soft px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-soft">
        <Icon.Info size={14} className="mt-0.5 shrink-0 text-ink-faint" />
        <span>
          Findings link to an <strong>exact uploaded source version and sentence</strong>. Importing a later agreement never redirects an older link: V1 values keep pointing at V1.
          {docId && <> Reviewing <span className="mono">{docId}</span>.</>}
        </span>
      </div>
      <Link href="/matter/A-ACQ-001/files" className="btn w-full"><Icon.Folder size={14} /> Files &amp; folders on desktop</Link>
    </div>
  );
}
