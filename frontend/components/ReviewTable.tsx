'use client';

import React, { useState } from 'react';
import { useSamhita } from '@/lib/store';
import { FindingValue } from '@/lib/demo';
import { Chip } from './Shell';
import { Icon } from './icons';

const DETAILS: { key: FindingValue['detail']; label: string; def: string; format: string; placeholder: string }[] = [
  { key: 'effective', label: 'Effective date', def: 'The date when the agreement starts to apply.', format: 'date', placeholder: 'e.g. 1 July 2027' },
  { key: 'liability', label: 'Liability cap', def: 'The maximum amount the seller may have to pay under this agreement.', format: 'money', placeholder: 'e.g. INR 4,000,000' },
  { key: 'notice', label: 'Notice period', def: 'Days of advance notice required before ending the agreement.', format: 'days', placeholder: 'e.g. 30 days' },
];

function KindChip({ f }: { f: FindingValue }) {
  if (f.kind === 'document') return <Chip tone="cobalt">Document value</Chip>;
  if (f.kind === 'proposed') return <Chip tone="ochre">Proposed — not agreed</Chip>;
  if (f.kind === 'missing') return <Chip tone="seal">Missing / unknown</Chip>;
  return <Chip tone="moss">Lawyer correction</Chip>;
}

export function ReviewTable({ matterId, docId, onOpenSource }: { matterId: string; docId?: string; onOpenSource: (sourceId: string, blockId: string, quote: string) => void }) {
  const { state, user, roleIn, updateState, logActivity, toast } = useSamhita();
  const role = roleIn(matterId);
  const canCorrect = role === 'partner' || role === 'editor';
  const [editing, setEditing] = useState<string | null>(null);
  const [val, setVal] = useState('');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Show baseline source findings for the Sahyadri purchase matter; corrections are stored with the matter.
  const base = state.findings.filter((f) => f.detail);
  const corrections = base.filter((f) => f.kind === 'correction');
  const showTable = matterId === 'A-ACQ-001';

  if (!showTable) {
    return (
      <div className="card rounded-xl p-6 text-center">
        <Icon.Info size={20} className="mx-auto text-ink-faint" />
        <p className="mt-2.5 text-[13px] text-ink-faint">The cross-document review table is prepared for the Sahyadri acquisition matter (effective date, liability cap, notice period).</p>
      </div>
    );
  }

  const saveCorrection = (detail: FindingValue['detail'], label: string, raw: string, text: string) => {
    const v = raw.trim();
    const n = note.trim();
    if (!v) return;
    if (!canCorrect) {
      toast({ tone: 'bad', title: 'Invited reviewers cannot enter corrections', body: 'Ask an editor or partner to record a lawyer correction.' });
      return;
    }
    const actor = user!;
    const item: FindingValue = {
      id: `corr-${detail}`,
      detail,
      label,
      value: v,
      raw: v,
      source_id: 'correction',
      source_name: 'Lawyer correction',
      source_rev: 0,
      clause: '',
      clause_label: '',
      block_id: '',
      quote: text,
      kind: 'correction',
      author: actor.name,
      note: n || 'Recorded in review table.',
      date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
    };
    updateState((prev) => ({ ...prev, findings: [...prev.findings.filter((f) => !(f.kind === 'correction' && f.detail === detail)), item] }));
    logActivity(matterId, 'Review correction recorded', `${label} correction entered as “${v}” — labelled as a lawyer correction, not partner approval.`, 'review');
    setEditing(null);
    setVal('');
    setNote('');
    toast({ tone: 'ok', title: 'Correction saved', body: 'Labelled “Lawyer correction — not partner approval”. Original document values stay visible beside it.' });
  };

  const deleteCorrection = (detail: FindingValue['detail']) => {
    updateState((prev) => ({ ...prev, findings: prev.findings.filter((f) => !(f.kind === 'correction' && f.detail === detail)) }));
    setConfirmDelete(null);
    logActivity(matterId, 'Review correction deleted', `${detail} correction removed. Original document values remain.`, 'review');
  };

  const v2 = state.files.find((f) => f.id === 'doc-agreement-v2');
  const v2Shows = {
    effective: v2 && !v2.archived ? '1 July 2027' : null,
    liability: v2 && !v2.archived ? 'INR 4,000,000' : null,
    notice: v2 && !v2.archived ? '30 calendar days' : null,
  };

  let v2Shown = false;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="eyebrow">Review table · matters A-ACQ-001</div>
          <h3 className="display mt-0.5 text-[21px]">Three details a partner must check</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-faint">
          <span className="inline-flex items-center gap-1"><span className="dot bg-cobalt" /> Document value</span>
          <span className="inline-flex items-center gap-1"><span className="dot bg-ochre" /> Proposed</span>
          <span className="inline-flex items-center gap-1"><span className="dot bg-seal" /> Unknown</span>
          <span className="inline-flex items-center gap-1"><span className="dot bg-moss" /> Correction</span>
        </div>
      </div>

      <div className="space-y-3">
        {DETAILS.map((d) => {
          const rows = base.filter((f) => f.detail === d.key && f.kind !== 'correction');
          const corr = corrections.find((c) => c.detail === d.key);
          const docs = rows.filter((r) => r.kind === 'document');
          const proposed = rows.filter((r) => r.kind === 'proposed');
          const missing = rows.filter((r) => r.kind === 'missing');
          let status: { label: string; tone: 'seal' | 'moss' | 'ochre' | 'cobalt' };
          const distinct = new Set([...docs, ...proposed].map((r) => r.value)).size;
          if (d.key === 'notice') status = { label: missing.length && !corr ? 'Unknown — do not show 0 days' : 'Unknown in documents · notice clause absent in V1', tone: 'seal' };
          else if (distinct > 1) status = { label: 'Different values — needs review', tone: 'seal' };
          else status = { label: 'Consistent', tone: 'moss' };
          const showV2 = d.key === 'effective' || d.key === 'liability' || d.key === 'notice';
          const v2Value = v2Shows[d.key];
          const v2Anchor = d.key === 'effective' ? 'b2-effective' : d.key === 'liability' ? 'b2-liability' : 'b2-notice';
          const editingThis = editing === d.key;
          return (
            <div key={d.key} className="overflow-hidden rounded-xl border hairline bg-paper-soft">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b hairline bg-paper/70 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="display text-[18px] leading-none">{d.label}</h4>
                    <span className="mono text-[10.5px] text-ink-faint">{d.format}</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-ink-faint">{d.def}</p>
                </div>
                <Chip tone={status.tone}>{status.label}</Chip>
              </div>
              <div className="grid gap-0 md:grid-cols-2">
                <div className="space-y-2.5 p-4">
                  {rows.map((r) => (
                    <div key={r.id} className={`rounded-lg border px-3 py-2.5 ${r.kind === 'missing' ? 'border-seal/25 bg-seal/[0.035]' : r.kind === 'proposed' ? 'border-ochre/25 bg-ochre/[0.04]' : 'border-cobalt/20 bg-cobalt/[0.035]'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <KindChip f={r} />
                        <span className="text-[10.5px] text-ink-faint">{r.date}</span>
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className={`display text-[22px] leading-none ${r.kind === 'missing' ? 'text-seal' : ''}`}>{r.value}</span>
                        {r.kind !== 'missing' && <span className="mono text-[10.5px] text-ink-faint">{r.raw}</span>}
                      </div>
                      <div className="mt-1 text-[12px] text-ink-soft">
                        <strong>{r.source_name}</strong>, {r.clause_label}
                        {r.kind === 'missing' ? `: ${r.quote}` : `: “${r.quote}”`}
                      </div>
                      {r.block_id && (
                        <button className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-cobalt hover:underline" onClick={() => onOpenSource(r.source_id, r.block_id, r.quote)}>
                          <Icon.Link size={12} /> Open source · version {r.source_rev === 1 ? 'V1' : 'V2'} and sentence
                        </button>
                      )}
                    </div>
                  ))}

                  {v2Value && showV2 && (
                    <div className="rounded-lg border border-ink/15 bg-ink/[0.035] px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <Chip tone="neutral">Incoming source · replaces rev 1</Chip>
                        <span className="text-[10.5px] text-ink-faint">21 June 2027</span>
                      </div>
                      <div className="mt-1.5 display text-[22px] leading-none">{v2Value}</div>
                      <div className="mt-1 text-[12px] text-ink-soft">
                        <strong>Later Sahyadri agreement (source V2)</strong>, {d.key === 'effective' ? 'clause 1' : d.key === 'liability' ? 'clause 3' : 'clause 4'} — a separate incoming source, not an approval of the editable draft.
                      </div>
                      <button className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-cobalt hover:underline" onClick={() => onOpenSource('doc-agreement-v2', v2Anchor, v2Value)}>
                        <Icon.Link size={12} /> Open source · version V2 ({v2?.archived ? 'Older version / archived' : 'kept original'})
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-3 border-t hairline p-4 md:border-l md:border-t-0">
                  <div>
                    <div className="eyebrow">Lawyer correction</div>
                    {corr ? (
                      <div className="mt-2 rounded-lg border border-moss/30 bg-moss/[0.05] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <Chip tone="moss">Lawyer correction — not partner approval</Chip>
                          <span className="text-[10.5px] text-ink-faint">{corr.date}</span>
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-2">
                          <span className="display text-[24px] leading-none">{corr.value}</span>
                          <span className="text-[11px] text-ink-faint">entered by {corr.author}</span>
                        </div>
                        <div className="mt-1 text-[12px] text-ink-soft">{corr.note}</div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {canCorrect && (
                            <button className="btn btn-sm" onClick={() => { setEditing(d.key); setVal(corr.value); setNote(corr.note || ''); }}>
                              <Icon.Edit size={12} /> Edit correction
                            </button>
                          )}
                          {canCorrect && (confirmDelete === d.key ? (
                            <>
                              <button className="btn btn-sm btn-danger" onClick={() => deleteCorrection(d.key)}>Confirm delete</button>
                              <button className="btn btn-sm" onClick={() => setConfirmDelete(null)}>Cancel</button>
                            </>
                          ) : (
                            <button className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(d.key)}><Icon.Trash size={12} /> Delete</button>
                          ))}
                        </div>
                        <p className="mt-2.5 border-t hairline pt-2 text-[11px] leading-snug text-ink-faint">
                          A correction is the reviewer’s note. It is <strong>not</strong> partner approval and never replaces the original document values shown on the left. {d.key === 'liability' && v2Value === 'INR 4,000,000' ? 'Note: the later agreement also shows INR 4,000,000 — the two values are separate: one is a document value, the other a lawyer correction.' : ''}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">
                        {d.key === 'notice' ? 'No confirmed notice period exists in V1 or the commercial terms. Leave Unknown unless you have a sourced value.' : 'No correction entered. Original values and proposals stay as found in the documents.'}
                      </p>
                    )}
                  </div>

                  {canCorrect && (editingThis ? (
                    <div className="fade-up rounded-lg border hairline bg-paper/70 p-3">
                      <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft" htmlFor={`corr-${d.key}`}>Your correction for {d.label}</label>
                      <input id={`corr-${d.key}`} autoFocus className="input" value={val} onChange={(e) => setVal(e.target.value)} placeholder={d.placeholder} />
                      <label className="mb-1 mt-2 block text-[11.5px] font-semibold text-ink-soft" htmlFor={`note-${d.key}`}>Reason / source (optional)</label>
                      <input id={`note-${d.key}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. instructed by client email, 20 June" />
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button className="btn btn-primary btn-sm" onClick={() => saveCorrection(d.key, d.label, val, '')}>Save correction</button>
                        <button className="btn btn-sm" onClick={() => { setEditing(null); setVal(''); setNote(''); }}>Cancel</button>
                        <span className="text-[11px] text-ink-faint">Saves only if a value is entered.</span>
                      </div>
                    </div>
                  ) : (
                    <button className="btn btn-sm" onClick={() => { setEditing(d.key); setVal(''); setNote(''); }}>
                      <Icon.Plus size={12} /> {corr ? 'Replace correction' : `Enter a lawyer correction`}
                    </button>
                  ))}
                  {!canCorrect && <div className="text-[11.5px] text-ink-faint">Invited reviewers can read the table and open sources, but cannot edit corrections.</div>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-start gap-2 rounded-lg border hairline bg-paper/60 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
        <Icon.Info size={14} className="mt-0.5 shrink-0 text-ink-faint" />
        <span>
          Findings link to an <strong>exact uploaded source version and sentence</strong>. Importing the later agreement never redirects an older link: V1 values keep
          pointing at V1. {v2?.archived ? 'V2 is archived and now labelled “Older version”; its link still opens the original.' : v2 ? 'Use Files → archive to see the “Older version” label.' : 'V2 has not been imported in this browser yet.'}
          {v2Shown && null}
        </span>
      </div>
      {docId && (
        <div className="text-[11.5px] text-ink-faint">
          Reviewing <span className="mono">{docId}</span>. Extraction finds dates, amounts and notice periods; missing values are labelled Unknown, never 0 days.
        </div>
      )}
    </div>
  );
}
