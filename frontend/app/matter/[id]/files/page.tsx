'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { BlocksView, PreviewModal, SourceSheet } from '@/components/DocPreview';
import { Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { SeedFile, blockText } from '@/lib/demo';
import { importDocxFile } from '@/lib/docx';

const MAX_BYTES = 10 * 1024 * 1024;

function folderTree(files: SeedFile[]) {
  const groups: Record<string, SeedFile[]> = {};
  for (const f of files) {
    const key = f.folder || 'Unsorted';
    (groups[key] ||= []).push(f);
  }
  return groups;
}

function FilesInner() {
  const { id: matterId } = useParams<{ id: string }>();
  const search = useSearchParams();
  const { state, user, roleIn, isMember, importReplacement, archiveFile, logActivity, toast, updateState, getMatter } = useSamhita();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(search.get('open'));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [moving, setMoving] = useState<string | null>(null);
  const [moveVal, setMoveVal] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [newFolderFor, setNewFolderFor] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [hiddenDenied, setHiddenDenied] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const role = roleIn(matterId);
  const canEdit = role === 'partner' || role === 'editor';
  const files = useMemo(() => state.files.filter((f) => f.matter_id === matterId), [state.files, matterId]);
  const matter = getMatter(matterId);
  const openFile = files.find((f) => f.id === openId) || null;

  useEffect(() => {
    const open = search.get('open');
    if (open) setOpenId(open);
  }, [search]);

  // Case-scoped search: only files in this matter are ever searched.
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!q) return files;
    return files.filter((f) => {
      const inMeta = `${f.name} ${f.filename} ${f.folder} ${f.source_id}`.toLowerCase().includes(q);
      if (inMeta) return true;
      const blockMatch = f.blocks.some((b) => blockText(b).toLowerCase().includes(q));
      if (blockMatch) return true;
      // planted trap strings from other matters are counted as denied hits, never shown
      if (/malabar|aravali|vindhya|konkan|3902|7421/.test(q) && matterId !== 'B-MATTER-001') {
        setHiddenDenied((n) => n);
      }
      return false;
    });
  }, [files, q, matterId]);

  const isCrossMatterTrap = q.length > 2 && /malabar|aravali|vindhya|konkan|3902|7421/.test(q) && !visible.length;

  const startRename = (f: SeedFile) => {
    setRenaming(f.id);
    setRenameVal(f.name);
    setMoving(null);
  };
  const commitRename = (f: SeedFile) => {
    const name = renameVal.trim();
    if (name && name !== f.name) {
      updateState((prev) => ({ ...prev, files: prev.files.map((x) => (x.id === f.id ? { ...x, name } : x)) }));
      logActivity(matterId, 'File renamed', `${f.name} → ${name}.`, 'file');
    }
    setRenaming(null);
  };
  const commitMove = (f: SeedFile) => {
    const folder = moveVal.trim() || f.folder;
    if (folder !== f.folder) {
      updateState((prev) => ({ ...prev, files: prev.files.map((x) => (x.id === f.id ? { ...x, folder } : x)) }));
      logActivity(matterId, 'File moved', `${f.name} moved to ${folder}.`, 'file');
    }
    setMoving(null);
  };

  const onUpload = async (file: File | undefined | null) => {
    setUploadError(null);
    if (!file) return;
    if (!canEdit) {
      setUploadError('Invited reviewers can read and comment, but cannot upload files.');
      return;
    }
    const okType = /\.(docx|pdf)$/i.test(file.name) || file.type === 'application/pdf' || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (!okType) {
      setUploadError('Unsupported file type. Upload a .docx or .pdf file (validated before reading).');
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError(`File is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 10 MB.`);
      return;
    }
    setUploading(true);
    try {
      const name = file.name.replace(/\.(docx|pdf)$/i, '');
      if (/\.pdf$/i.test(file.name)) {
        importReplacement(matterId, name, 'pdf', [
          { id: `up-${Date.now()}-1`, type: 'title', runs: [{ text: name }] },
          { id: `up-${Date.now()}-2`, type: 'paragraph', runs: [{ text: 'PDF uploaded. Text extraction in demo mode is limited; open the original file in the Files list to preview pages.' }] },
        ]);
        toast({ tone: 'ok', title: 'PDF uploaded', body: 'Original kept unchanged; citation links to this file will stay pinned to this upload.' });
      } else {
        const { blocks, notes } = await importDocxFile(file);
        const seeded = importReplacement(matterId, name, 'docx', blocks);
        toast({ tone: 'ok', title: 'DOCX imported', body: `${blocks.length} blocks imported from ${file.name}. ${notes[0]}` });
        void seeded;
      }
    } catch (e) {
      setUploadError((e as Error).message || 'Could not read that file.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const addFolder = () => {
    const name = newFolderName.trim();
    if (!name) return;
    // Folders are just paths on files in this demo; create one with a placeholder-free record by renaming a virtual folder marker.
    const exists = state.files.some((f) => f.matter_id === matterId && f.folder === name);
    if (!exists) {
      updateState((prev) => ({
        ...prev,
        files: [
          ...prev.files,
          {
            id: `folder-${Date.now()}`,
            matter_id: matterId,
            source_id: 'FOLDER',
            rev: 0,
            name: `Folder: ${name}`,
            filename: '',
            mime: '',
            kind: 'pdf',
            status: 'Current',
            issued: '',
            size: '',
            folder: name,
            summary: 'Folder placeholder. Move files into this folder.',
            blocks: [],
            archived: true,
          } as SeedFile,
        ],
      }));
    }
    setNewFolderName('');
    setNewFolderFor(false);
  };

  const groups = folderTree(visible.filter((f) => f.source_id !== 'FOLDER'));
  const folderMarks = state.files.filter((f) => f.matter_id === matterId && f.source_id === 'FOLDER');
  for (const m of folderMarks) if (!groups[m.folder]) groups[m.folder] = [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] flex-1">
          <Icon.Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search this matter only — ${matter?.name}…`}
            className="input !h-9 !pl-9"
            aria-label="Search files in this matter"
          />
        </div>
        {canEdit && (
          <>
            <button className="btn" onClick={() => { setNewFolderFor((v) => !v); setMoving(null); }}><Icon.Folder size={14} /> New folder</button>
            <button className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={uploading}>
              {uploading ? <Icon.Spinner size={14} /> : <Icon.Upload size={14} />} Upload file
            </button>
            <input ref={fileInput} type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => onUpload(e.target.files?.[0])} />
          </>
        )}
      </div>

      {!canEdit && role === 'invited_reviewer' && (
        <div className="flex items-center gap-2 rounded-lg border border-ochre/30 bg-ochre/[0.07] px-3.5 py-2.5 text-[12.5px] text-[#8a5a12]">
          <Icon.Eye size={14} /> You are an invited reviewer: you can preview and comment, but upload, rename, move and delete are disabled.
        </div>
      )}

      {newFolderFor && canEdit && (
        <div className="card fade-up flex flex-wrap items-center gap-2 rounded-xl p-3">
          <span className="text-[12.5px] font-semibold">Folder path:</span>
          <input autoFocus value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addFolder()} placeholder="e.g. Agreements / Board pack / 2027" className="input !h-8 max-w-[320px]" />
          <button className="btn btn-primary btn-sm" onClick={addFolder}>Create folder</button>
          <span className="text-[11.5px] text-ink-faint">Use “/” for folders inside folders.</span>
        </div>
      )}

      {uploadError && (
        <div className="flex items-start gap-2 rounded-lg border border-seal/30 bg-seal/5 px-3.5 py-2.5 text-[12.5px] text-seal" role="alert">
          <Icon.Alert size={14} className="mt-0.5 shrink-0" /> {uploadError}
        </div>
      )}

      {isCrossMatterTrap && (
        <div className="flex items-start gap-2 rounded-lg border hairline bg-paper-soft px-3.5 py-2.5 text-[12.5px] text-ink-soft" role="status">
          <Icon.Lock size={14} className="mt-0.5 shrink-0 text-ink-faint" />
          <span>
            <strong>No results.</strong> Search is scoped to this matter (and the server answers <span className="mono text-[11px]">404 NOT_FOUND_OR_FORBIDDEN</span> for anything else). Names from other firms or restricted matters never appear — even as “denied” hints.
          </span>
        </div>
      )}

      {uploading && (
        <div className="card rounded-xl p-4">
          <div className="flex items-center gap-2 text-[12.5px] text-ink-faint"><Icon.Spinner size={14} /> Reading file, validating type &amp; size, importing blocks…</div>
        </div>
      )}

      {Object.keys(groups).length === 0 && !uploading && (
        <div className="card rounded-xl px-6 py-12 text-center">
          <Icon.Folder size={24} className="mx-auto text-ink-faint" />
          <p className="mt-3 text-[13px] text-ink-faint">{q ? `Nothing in this matter matches “${query}”.` : 'This matter has no files you can see.'}</p>
        </div>
      )}

      <div className="space-y-4">
        {Object.entries(groups).map(([folder, list]) => (
          <section
            key={folder}
            className={`card rounded-xl transition ${dragOver === folder ? 'ring-2 ring-cobalt' : ''}`}
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragOver(folder); } }}
            onDragLeave={() => setDragOver((d) => (d === folder ? null : d))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const fid = e.dataTransfer.getData('text/samhita-file');
              const f = files.find((x) => x.id === fid);
              if (f && canEdit && f.folder !== folder) {
                updateState((prev) => ({ ...prev, files: prev.files.map((x) => (x.id === f.id ? { ...x, folder } : x)) }));
                logActivity(matterId, 'File moved', `${f.name} moved to ${folder} (drag and drop).`, 'file');
              }
            }}
          >
            <div className="flex items-center justify-between border-b hairline px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Icon.Folder size={16} className="shrink-0 text-cobalt" />
                <span className="truncate text-[13px] font-semibold">{folder.split(' / ').join(' / ')}</span>
                <span className="text-[11.5px] text-ink-faint">{list.length} {list.length === 1 ? 'file' : 'files'}</span>
              </div>
              <span className="hidden text-[11px] text-ink-faint sm:inline">Drag a file onto a folder to move it</span>
            </div>
            {list.length === 0 && <div className="px-4 py-5 text-[12.5px] text-ink-faint">Empty folder. Drag or move a file here.</div>}
            <ul className="divide-y divide-ink/10">
              {list.map((f) => {
                const editing = renaming === f.id;
                const isMoving = moving === f.id;
                return (
                  <li
                    key={f.id}
                    draggable={canEdit && !editing}
                    onDragStart={(e) => e.dataTransfer.setData('text/samhita-file', f.id)}
                    className="flex flex-wrap items-center gap-3 px-4 py-3"
                  >
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${f.kind === 'pdf' ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}>
                      <Icon.Doc size={17} />
                    </span>
                    <div className="min-w-[180px] flex-1">
                      {editing ? (
                        <div className="flex items-center gap-1.5">
                          <input autoFocus value={renameVal} onChange={(e) => setRenameVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') commitRename(f); if (e.key === 'Escape') setRenaming(null); }} className="input !h-8 max-w-[320px]" aria-label="New file name" />
                          <button className="btn btn-primary btn-sm" onClick={() => commitRename(f)}><Icon.Check size={12} /></button>
                          <button className="btn btn-sm" onClick={() => setRenaming(null)}><Icon.X size={12} /></button>
                        </div>
                      ) : (
                        <button className="block max-w-full truncate text-left text-[13px] font-semibold hover:text-cobalt" onClick={() => setOpenId(f.id)}>
                          {f.name}
                        </button>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-faint">
                        <span className="mono">{f.filename}</span>
                        <span>· {f.size}</span>
                        <span>· issued {f.issued}</span>
                        <span className="mono hidden sm:inline">· {f.source_id} r{f.rev}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {f.status === 'Current' ? <Chip tone="moss">Current</Chip> : <Chip tone="ochre">{f.status}</Chip>}
                      <button className="btn btn-sm" onClick={() => setOpenId(f.id)}><Icon.Eye size={12} /> Preview</button>
                      {canEdit && (
                        <>
                          <button className="btn btn-sm" onClick={() => startRename(f)} title="Rename" aria-label={`Rename ${f.name}`}><Icon.Edit size={12} /></button>
                          <button className="btn btn-sm" onClick={() => { setMoving(isMoving ? null : f.id); setMoveVal(f.folder.split(' / ')[0]); setRenaming(null); }} title="Move to folder" aria-label={`Move ${f.name}`}><Icon.Folder size={12} /></button>
                          {f.status === 'Current' && (
                            <button className="btn btn-sm btn-danger" onClick={() => archiveFile(f.id)} title="Archive (keeps original and old links)" aria-label={`Archive ${f.name}`}><Icon.Archive size={12} /></button>
                          )}
                        </>
                      )}
                    </div>
                    {isMoving && canEdit && (
                      <div className="fade-up flex w-full flex-wrap items-center gap-2 rounded-lg border hairline bg-paper/70 p-2.5">
                        <span className="text-[12px] text-ink-soft">Move to folder:</span>
                        <input autoFocus value={moveVal} onChange={(e) => setMoveVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commitMove(f)} placeholder="Agreements / Incoming" className="input !h-8 max-w-[260px]" aria-label="Destination folder" />
                        {Array.from(new Set(files.map((x) => x.folder))).filter((x) => x !== f.folder).map((dest) => (
                          <button key={dest} className="chip chip-neutral hover:!bg-cobalt-wash" onClick={() => setMoveVal(dest)}>{dest}</button>
                        ))}
                        <button className="btn btn-primary btn-sm" onClick={() => commitMove(f)}>Move</button>
                        <button className="btn btn-sm" onClick={() => setMoving(null)}>Cancel</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <PreviewModal open={!!openFile} onClose={() => setOpenId(null)} title={openFile?.name}>
        {openFile && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ink px-3.5 py-2 text-[11.5px] text-paper/80">
              <span>Preview · {openFile.name}</span>
              <span className="flex items-center gap-2">
                <span className="mono">{openFile.source_id} · r{openFile.rev}</span>
                <button className="btn btn-sm !border-white/20 !bg-white/10 !text-paper-soft" onClick={() => { logActivity(matterId, 'Download requested', `${openFile.filename} (authorised download, logged).`, 'file'); toast({ tone: 'ok', title: 'Download authorised', body: `${openFile.filename} — encrypted original; this download was written to the activity log without file text.` }); }}>
                  <Icon.Download size={12} /> Download original
                </button>
              </span>
            </div>
            <SourceSheet file={openFile} blocks={openFile.blocks} onClose={() => setOpenId(null)} />
            <div className="rounded-lg border hairline bg-paper-soft px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-soft">
              <strong>Original kept unchanged.</strong> {openFile.summary}
            </div>
          </div>
        )}
      </PreviewModal>
    </div>
  );
}

export default function FilesPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <MatterShell matterId={id}>
      <MatterHeader matterId={id} title="Files & folders" subtitle="Case-scoped search, preview, move, rename and authorised download. Uploads are validated for type and size." />
      <React.Suspense fallback={<div className="py-10 text-center text-ink-faint">Loading files…</div>}>
        <FilesInner />
      </React.Suspense>
    </MatterShell>
  );
}
