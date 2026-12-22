'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { gsap } from 'gsap';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Italic,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Underline,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { GradientCanvas } from '@/components/GradientCanvas';
import { useSamhita } from '@/lib/store';
import {
  MAX_COLS,
  MAX_ROWS,
  cellKey,
  csvToCells,
  evaluateSheet,
  parseRef,
  seedWorkbook,
  sheetToCsv,
  type CellFormat,
  type NumberFormat,
  type SheetDoc,
  type SheetTab,
} from '@/lib/sheet-engine';

const STORAGE_KEY = 'samhita_sheets_v1';
const COL_W = 96;
const ROW_H = 28;
const HEAD_H = 28;
const ROW_HEAD_W = 44;
const COLS = 26;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function colName(i: number) {
  return String.fromCharCode(65 + i);
}

/** Collapse legacy chromatic cell colours to the monochrome workspace palette. */
function monoColor(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const hex = value.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (hex) {
    const h = hex[1];
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 6) return value;
    const v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const two = v.toString(16).padStart(2, '0');
    return `#${two}${two}${two}`;
  }
  const rgb = value.trim().match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(\s*,\s*[0-9.]+)?\s*\)$/);
  if (!rgb) return value;
  const r = Number(rgb[1]);
  const g = Number(rgb[2]);
  const b = Number(rgb[3]);
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 6) return value;
  const v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  return rgb[4] ? `rgba(${v}, ${v}, ${v}${rgb[4]})` : `rgb(${v}, ${v}, ${v})`;
}

function monoFormats(formats: unknown): Record<string, CellFormat> {
  if (!formats || typeof formats !== 'object') return {};
  const out: Record<string, CellFormat> = {};
  for (const [key, fmt] of Object.entries(formats as Record<string, CellFormat>)) {
    out[key] = {
      ...fmt,
      ...(fmt.color ? { color: monoColor(fmt.color) as string } : {}),
      ...(fmt.bg ? { bg: monoColor(fmt.bg) as string } : {}),
    };
  }
  return out;
}

function loadBook(): SheetDoc | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SheetDoc;
    if (!d || !Array.isArray(d.sheets) || d.sheets.length === 0) return null;
    const sheets = d.sheets.map((s) => ({
      id: s.id || `sheet-${Math.random().toString(36).slice(2, 8)}`,
      name: s.name || 'Sheet',
      rowCount: clamp(s.rowCount || 100, 20, MAX_ROWS),
      colCount: clamp(s.colCount || COLS, 1, MAX_COLS),
      cells: s.cells && typeof s.cells === 'object' ? s.cells : {},
      formats: monoFormats(s.formats),
      colWidths: Array.isArray(s.colWidths) ? s.colWidths.map((w) => clamp(Number(w) || COL_W, 48, 360)) : undefined,
    }));
    return { sheets, activeId: sheets.some((s) => s.id === d.activeId) ? d.activeId : sheets[0].id, updatedAt: d.updatedAt };
  } catch {
    return null;
  }
}

function cloneSheet(s: SheetTab): SheetTab {
  return { ...s, cells: { ...s.cells }, formats: JSON.parse(JSON.stringify(s.formats || {})) as Record<string, CellFormat> };
}

export default function SheetPage() {
  const router = useRouter();
  const { user, ready, toast } = useSamhita();
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const editorInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selBoxRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialised = useRef(false);
  const historyRef = useRef<{ past: SheetTab[]; future: SheetTab[] }>({ past: [], future: [] });
  const revealRef = useRef({ v: 1 });

  const [doc, setDoc] = useState<SheetDoc | null>(null);
  const [sel, setSel] = useState({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState({ r: 0, c: 0 });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [renaming, setRenaming] = useState<string>('');
  const [renameDraft, setRenameDraft] = useState('');
  const [finding, setFinding] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findHits, setFindHits] = useState<string[]>([]);
  const [findIdx, setFindIdx] = useState(0);

  const sheet = useMemo(() => {
    if (!doc) return null;
    return doc.sheets.find((s) => s.id === doc.activeId) || doc.sheets[0];
  }, [doc]);

  const evaluated = useMemo(() => (sheet ? evaluateSheet(sheet.cells, sheet.formats) : {}), [sheet]);

  const colCount = sheet?.colCount || COLS;
  const rowCount = sheet?.rowCount || 100;
  const colWidths = useMemo(
    () => Array.from({ length: colCount }, (_, c) => clamp(sheet?.colWidths?.[c] ?? COL_W, 48, 360)),
    [sheet?.colWidths, colCount],
  );
  const colOffset = useCallback((c: number) => colWidths.slice(0, c).reduce((a, b) => a + b, 0), [colWidths]);
  const gridWidth = ROW_HEAD_W + colOffset(colCount);
  const gridHeight = HEAD_H + rowCount * ROW_H;

  const selKey = cellKey(sel.c, sel.r);
  const activeRaw = sheet?.cells[selKey] || '';
  const activeFmt: CellFormat = sheet?.formats[selKey] || {};
  const range = useMemo(() => {
    const r1 = Math.min(sel.r, anchor.r);
    const r2 = Math.max(sel.r, anchor.r);
    const c1 = Math.min(sel.c, anchor.c);
    const c2 = Math.max(sel.c, anchor.c);
    return { r1, r2, c1, c2 };
  }, [sel, anchor]);

  const selectedKeys = useMemo(() => {
    const keys: string[] = [];
    for (let r = range.r1; r <= range.r2; r += 1) for (let c = range.c1; c <= range.c2; c += 1) keys.push(cellKey(c, r));
    return keys;
  }, [range]);

  // Initial load.
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (initialised.current) return;
    initialised.current = true;
    const loaded = loadBook() || seedWorkbook();
    setDoc(loaded);
    // GSAP load-in
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      requestAnimationFrame(() => {
        const ctx = gsap.context(() => {
          gsap.fromTo('.sheet-topbar', { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'power3.out', clearProps: 'transform' });
          gsap.fromTo('.sheet-toolbar', { y: -10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, delay: 0.06, ease: 'power3.out', clearProps: 'transform' });
          gsap.fromTo('.sheet-formula-row', { y: -8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, delay: 0.1, ease: 'power3.out', clearProps: 'transform' });
          gsap.fromTo('.sheet-grid-wrap', { y: 20, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, delay: 0.14, ease: 'power3.out', clearProps: 'transform' });
          gsap.fromTo('.sheet-tabs', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, delay: 0.2, ease: 'power3.out', clearProps: 'transform' });
        }, rootRef);
        return () => ctx.revert();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  // Persist (debounced).
  useEffect(() => {
    if (!doc) return;
    setSaveState('saving');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...doc, updatedAt: Date.now() }));
      } catch {
        /* quota */
      }
      setSaveState('saved');
    }, 450);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [doc]);

  // Animated selection outline with GSAP.
  useEffect(() => {
    const el = selBoxRef.current;
    if (!el) return;
    const x = ROW_HEAD_W + colOffset(range.c1);
    const y = HEAD_H + range.r1 * ROW_H;
    const w = colOffset(range.c2 + 1) - colOffset(range.c1);
    const h = (range.r2 - range.r1 + 1) * ROW_H;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.set(el, { x, y, width: w, height: h });
    } else {
      gsap.to(el, { x, y, width: w, height: h, duration: 0.2, ease: 'power2.out' });
    }
  }, [range, colOffset]);

  // Focus cell editor when editing starts.
  useEffect(() => {
    if (editing) {
      const el = editorInputRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          /* noop */
        }
      }
    }
  }, [editing]);

  const pushHistory = useCallback((snap: SheetTab) => {
    const h = historyRef.current;
    h.past = [...h.past.slice(-39), snap];
    h.future = [];
  }, []);

  const mutateSheet = useCallback(
    (fn: (s: SheetTab) => SheetTab, record = true) => {
      setDoc((prev) => {
        if (!prev) return prev;
        const active = prev.sheets.find((s) => s.id === prev.activeId) || prev.sheets[0];
        if (record) pushHistory(cloneSheet(active));
        const next = fn(active);
        return { ...prev, sheets: prev.sheets.map((s) => (s.id === active.id ? next : s)) };
      });
    },
    [pushHistory],
  );

  const setCellValue = useCallback(
    (key: string, value: string) => {
      mutateSheet((s) => {
        const cells = { ...s.cells };
        if (value === '') delete cells[key];
        else cells[key] = value;
        return { ...s, cells };
      });
    },
    [mutateSheet],
  );

  const startEdit = useCallback(
    (initial?: string) => {
      setDraft(initial !== undefined ? initial : sheet?.cells[selKey] || '');
      setEditing(true);
    },
    [selKey, sheet],
  );

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setDraft('');
    gridRef.current?.focus();
  }, []);

  const moveSel = useCallback(
    (dr: number, dc: number, extend = false) => {
      setSel((prev) => {
        const next = {
          r: clamp(prev.r + dr, 0, (sheet?.rowCount || 100) - 1),
          c: clamp(prev.c + dc, 0, (sheet?.colCount || COLS) - 1),
        };
        if (!extend) setAnchor(next);
        return next;
      });
    },
    [sheet?.rowCount, sheet?.colCount],
  );

  const commitEdit = useCallback(
    (move: 'down' | 'right' | 'left' | 'up' | 'none' = 'down') => {
      const value = draft;
      if (value !== activeRaw) setCellValue(selKey, value);
      setEditing(false);
      setDraft('');
      if (move === 'down') moveSel(1, 0);
      else if (move === 'up') moveSel(-1, 0);
      else if (move === 'right') moveSel(0, 1);
      else if (move === 'left') moveSel(0, -1);
      requestAnimationFrame(() => gridRef.current?.focus());
    },
    [activeRaw, draft, moveSel, selKey, setCellValue],
  );

  const selectCell = useCallback(
    (r: number, c: number, extend = false) => {
      if (editing) {
        // commit current edit before moving
        commitEdit('none');
      }
      setSel({ r, c });
      if (!extend) setAnchor({ r, c });
      requestAnimationFrame(() => gridRef.current?.focus());
    },
    [commitEdit, editing],
  );

  const undo = useCallback(() => {
    const h = historyRef.current;
    if (!h.past.length) return;
    const prev = h.past[h.past.length - 1];
    h.past = h.past.slice(0, -1);
    setDoc((d) => {
      if (!d) return d;
      const active = d.sheets.find((s) => s.id === d.activeId) || d.sheets[0];
      h.future = [cloneSheet(active), ...h.future].slice(0, 40);
      return { ...d, sheets: d.sheets.map((s) => (s.id === active.id ? cloneSheet(prev) : s)) };
    });
  }, []);

  const redo = useCallback(() => {
    const h = historyRef.current;
    if (!h.future.length) return;
    const next = h.future[0];
    h.future = h.future.slice(1);
    setDoc((d) => {
      if (!d) return d;
      const active = d.sheets.find((s) => s.id === d.activeId) || d.sheets[0];
      h.past = [...h.past.slice(-39), cloneSheet(active)];
      return { ...d, sheets: d.sheets.map((s) => (s.id === active.id ? cloneSheet(next) : s)) };
    });
  }, []);

  // Formatting
  const updateFormat = useCallback(
    (patch: Partial<CellFormat>) => {
      const safePatch: Partial<CellFormat> = { ...patch };
      if (typeof safePatch.color === 'string' && safePatch.color) safePatch.color = monoColor(safePatch.color) as string;
      if (typeof safePatch.bg === 'string' && safePatch.bg) safePatch.bg = monoColor(safePatch.bg) as string;
      mutateSheet((s) => {
        const formats = { ...s.formats };
        selectedKeys.forEach((k) => {
          const cur = formats[k] || {};
          const nextFmt: CellFormat = { ...cur, ...safePatch };
          if (safePatch.bg === '' || safePatch.bg === null) delete nextFmt.bg;
          if (safePatch.color === '' || safePatch.color === null) delete nextFmt.color;
          formats[k] = nextFmt;
        });
        return { ...s, formats };
      });
      requestAnimationFrame(() => gridRef.current?.focus());
    },
    [mutateSheet, selectedKeys],
  );

  const toggleFmt = useCallback(
    (key: 'bold' | 'italic' | 'underline') => {
      updateFormat({ [key]: !activeFmt[key] } as Partial<CellFormat>);
    },
    [activeFmt, updateFormat],
  );

  const adjustDecimals = useCallback(
    (delta: number) => {
      const base = activeFmt.numFmt && activeFmt.numFmt !== 'general' && activeFmt.numFmt !== 'text' ? activeFmt.numFmt : 'number';
      const decimals = clamp((activeFmt.decimals ?? (base === 'currency' ? 2 : 0)) + delta, 0, 6);
      updateFormat({ numFmt: base, decimals });
    },
    [activeFmt, updateFormat],
  );

  const setNumberFormat = useCallback(
    (fmt: NumberFormat) => {
      updateFormat({
        numFmt: fmt,
        decimals: fmt === 'currency' ? 2 : fmt === 'percent' ? 0 : fmt === 'number' ? 2 : activeFmt.decimals,
      });
    },
    [activeFmt.decimals, updateFormat],
  );

  const clearFormat = useCallback(() => {
    mutateSheet((s) => {
      const formats = { ...s.formats };
      selectedKeys.forEach((k) => delete formats[k]);
      return { ...s, formats };
    });
  }, [mutateSheet, selectedKeys]);

  // Structure
  const insertRow = useCallback(
    (where: 'above' | 'below') => {
      const at = where === 'above' ? sel.r : sel.r + 1;
      mutateSheet((s) => {
        const cells: Record<string, string> = {};
        Object.entries(s.cells).forEach(([k, v]) => {
          const p = parseRef(k);
          if (!p) return;
          const row = p.row >= at ? p.row + 1 : p.row;
          if (row < s.rowCount) cells[cellKey(p.col, row)] = v;
        });
        const formats: Record<string, CellFormat> = {};
        Object.entries(s.formats).forEach(([k, v]) => {
          const p = parseRef(k);
          if (!p) return;
          const row = p.row >= at ? p.row + 1 : p.row;
          if (row < s.rowCount) formats[cellKey(p.col, row)] = v;
        });
        return { ...s, cells, formats };
      });
      toast({ tone: 'info', title: `Row inserted ${where}` });
    },
    [mutateSheet, sel.r, toast],
  );

  const deleteRow = useCallback(() => {
    const at = sel.r;
    if (sheet && sheet.rowCount <= 1) return;
    mutateSheet((s) => {
      const cells: Record<string, string> = {};
      Object.entries(s.cells).forEach(([k, v]) => {
        const p = parseRef(k);
        if (!p || p.row === at) return;
        cells[cellKey(p.col, p.row > at ? p.row - 1 : p.row)] = v;
      });
      const formats: Record<string, CellFormat> = {};
      Object.entries(s.formats).forEach(([k, v]) => {
        const p = parseRef(k);
        if (!p || p.row === at) return;
        formats[cellKey(p.col, p.row > at ? p.row - 1 : p.row)] = v;
      });
      return { ...s, cells, formats, rowCount: Math.max(1, s.rowCount - 1) };
    });
    if (sel.r >= (sheet?.rowCount || 1) - 1) setSel((p) => ({ ...p, r: Math.max(0, p.r - 1) }));
  }, [mutateSheet, sel.r, sheet]);

  const insertCol = useCallback(
    (where: 'left' | 'right') => {
      const at = where === 'left' ? sel.c : sel.c + 1;
      mutateSheet((s) => {
        if (s.colCount >= MAX_COLS) return s;
        const cells: Record<string, string> = {};
        Object.entries(s.cells).forEach(([k, v]) => {
          const p = parseRef(k);
          if (!p) return;
          const col = p.col >= at ? p.col + 1 : p.col;
          if (col < s.colCount + 1) cells[cellKey(col, p.row)] = v;
        });
        const formats: Record<string, CellFormat> = {};
        Object.entries(s.formats).forEach(([k, v]) => {
          const p = parseRef(k);
          if (!p) return;
          const col = p.col >= at ? p.col + 1 : p.col;
          if (col < s.colCount + 1) formats[cellKey(col, p.row)] = v;
        });
        return { ...s, cells, formats, colCount: Math.min(COLS, s.colCount + 1) };
      });
    },
    [mutateSheet, sel.c],
  );

  const deleteCol = useCallback(() => {
    const at = sel.c;
    if (sheet && sheet.colCount <= 1) return;
    mutateSheet((s) => {
      const cells: Record<string, string> = {};
      Object.entries(s.cells).forEach(([k, v]) => {
        const p = parseRef(k);
        if (!p || p.col === at) return;
        cells[cellKey(p.col > at ? p.col - 1 : p.col, p.row)] = v;
      });
      const formats: Record<string, CellFormat> = {};
      Object.entries(s.formats).forEach(([k, v]) => {
        const p = parseRef(k);
        if (!p || p.col === at) return;
        formats[cellKey(p.col > at ? p.col - 1 : p.col, p.row)] = v;
      });
      return { ...s, cells, formats, colCount: Math.max(1, s.colCount - 1) };
    });
  }, [mutateSheet, sel.c, sheet]);

  // Tabs
  const addSheet = useCallback(() => {
    setDoc((prev) => {
      if (!prev) return prev;
      const n = prev.sheets.length + 1;
      const blank: SheetTab = {
        id: `sheet-${Date.now().toString(36)}`,
        name: `Sheet ${n}`,
        rowCount: 100,
        colCount: COLS,
        cells: {},
        formats: {},
      };
      requestAnimationFrame(() => {
        const el = rootRef.current?.querySelector('.sheet-tab.is-active');
        if (el && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          gsap.fromTo(el, { scale: 0.85, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(2)' });
        }
      });
      return { ...prev, sheets: [...prev.sheets, blank], activeId: blank.id };
    });
    setSel({ r: 0, c: 0 });
    setAnchor({ r: 0, c: 0 });
  }, []);

  const removeSheet = useCallback(
    (id: string) => {
      setDoc((prev) => {
        if (!prev || prev.sheets.length <= 1) return prev;
        const sheets = prev.sheets.filter((s) => s.id !== id);
        const activeId = prev.activeId === id ? sheets[Math.max(0, prev.sheets.findIndex((s) => s.id === id) - 1)].id : prev.activeId;
        return { ...prev, sheets, activeId };
      });
    },
    [],
  );

  const switchSheet = useCallback((id: string) => {
    setDoc((prev) => (prev ? { ...prev, activeId: id } : prev));
    setSel({ r: 0, c: 0 });
    setAnchor({ r: 0, c: 0 });
    setEditing(false);
  }, []);

  // CSV
  const exportCsv = useCallback(() => {
    if (!sheet) return;
    const blob = new Blob([sheetToCsv(sheet)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sheet.name.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-') || 'sheet'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ tone: 'ok', title: 'CSV exported' });
  }, [sheet, toast]);

  const exportJson = useCallback(() => {
    if (!doc) return;
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'samhita-workbook.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ tone: 'ok', title: 'Workbook JSON exported' });
  }, [doc, toast]);

  const importFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        if (file.name.toLowerCase().endsWith('.json')) {
          try {
            const parsed = JSON.parse(text) as SheetDoc;
            if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length) {
              setDoc(parsed);
              toast({ tone: 'ok', title: 'Workbook imported', body: file.name });
              return;
            }
          } catch {
            /* fallthrough */
          }
        }
        const cells = csvToCells(text);
        mutateSheet((s) => ({ ...s, cells }));
        toast({ tone: 'ok', title: 'CSV imported', body: `${Object.keys(cells).length} cells` });
      };
      reader.readAsText(file);
    },
    [mutateSheet, toast],
  );

  // Find
  const runFind = useCallback(
    (q: string) => {
      setFindQuery(q);
      if (!q || !sheet) {
        setFindHits([]);
        return;
      }
      const low = q.toLowerCase();
      const hits: string[] = [];
      for (let r = 0; r < sheet.rowCount; r += 1) {
        for (let c = 0; c < sheet.colCount; c += 1) {
          const k = cellKey(c, r);
          const raw = (sheet.cells[k] || '').toLowerCase();
          const disp = (evaluated[k]?.display || '').toLowerCase();
          if (raw.includes(low) || disp.includes(low)) hits.push(k);
        }
      }
      setFindHits(hits);
      setFindIdx(0);
      if (hits.length) {
        const p = parseRef(hits[0]);
        if (p) selectCell(p.row, p.col);
      }
    },
    [evaluated, selectCell, sheet],
  );

  const stepFind = useCallback(
    (dir: 1 | -1) => {
      if (!findHits.length) return;
      const next = (findIdx + dir + findHits.length) % findHits.length;
      setFindIdx(next);
      const p = parseRef(findHits[next]);
      if (p) selectCell(p.row, p.col);
    },
    [findHits, findIdx, selectCell],
  );

  // Clipboard copy/cut/paste handled on grid keydown with navigator.clipboard
  const copySelection = useCallback(
    (cut = false) => {
      if (!sheet) return;
      const rows: string[] = [];
      for (let r = range.r1; r <= range.r2; r += 1) {
        const cols: string[] = [];
        for (let c = range.c1; c <= range.c2; c += 1) cols.push(sheet.cells[cellKey(c, r)] || '');
        rows.push(cols.join('\t'));
      }
      const text = rows.join('\n');
      void navigator.clipboard?.writeText(text).catch(() => undefined);
      if (cut) {
        mutateSheet((s) => {
          const cells = { ...s.cells };
          selectedKeys.forEach((k) => delete cells[k]);
          return { ...s, cells };
        });
      }
    },
    [mutateSheet, range, selectedKeys, sheet],
  );

  const handleGridKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (editing) return;
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (meta && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelection(false);
        return;
      }
      if (meta && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        copySelection(true);
        return;
      }
      if (meta && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void navigator.clipboard?.readText().then((text) => {
          if (!text) return;
          const rows = text.replace(/\r/g, '').split('\n');
          mutateSheet((s) => {
            const cells = { ...s.cells };
            rows.forEach((line, ri) => {
              line.split('\t').forEach((val, ci) => {
                const r = sel.r + ri;
                const c = sel.c + ci;
                if (r < s.rowCount && c < s.colCount) {
                  const key = cellKey(c, r);
                  if (val === '') delete cells[key];
                  else cells[key] = val;
                }
              });
            });
            return { ...s, cells };
          });
        });
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1, 0, e.shiftKey); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1, 0, e.shiftKey); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); moveSel(0, 1, e.shiftKey); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSel(0, -1, e.shiftKey); }
      else if (e.key === 'Tab') { e.preventDefault(); moveSel(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Enter') { e.preventDefault(); startEdit(); }
      else if (e.key === 'F2') { e.preventDefault(); startEdit(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        mutateSheet((s) => {
          const cells = { ...s.cells };
          selectedKeys.forEach((k) => delete cells[k]);
          return { ...s, cells };
        });
      } else if (e.key.length === 1 && !meta && !e.altKey) {
        e.preventDefault();
        startEdit(e.key);
      } else if (meta && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleFmt('bold');
      } else if (meta && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        toggleFmt('italic');
      }
    },
    [copySelection, editing, moveSel, mutateSheet, redo, selectedKeys, sel.c, sel.r, startEdit, toggleFmt, undo],
  );

  const startResize = useCallback(
    (c: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = colWidths[c] ?? COL_W;
      const onMove = (ev: MouseEvent) => {
        const nextW = clamp(startW + ev.clientX - startX, 48, 360);
        setDoc((prev) => {
          if (!prev) return prev;
          const active = prev.sheets.find((s) => s.id === prev.activeId) || prev.sheets[0];
          if (!active) return prev;
          const widths = Array.from({ length: active.colCount }, (_, i) => active.colWidths?.[i] ?? COL_W);
          widths[c] = nextW;
          return { ...prev, sheets: prev.sheets.map((s) => (s.id === active.id ? { ...s, colWidths: widths } : s)) };
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [colWidths],
  );

  const status = useMemo(() => {
    let sum = 0;
    let count = 0;
    let numeric = 0;
    selectedKeys.forEach((k) => {
      const r = evaluated[k];
      if (!r) return;
      if (r.value !== null && r.value !== '') count += 1;
      if (typeof r.value === 'number') {
        sum += r.value;
        numeric += 1;
      }
    });
    return { count, numeric, sum };
  }, [evaluated, selectedKeys]);

  if (!ready || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090909] text-ink-faint">
        <span className="text-[12px] uppercase tracking-[0.18em]">Opening Sheets…</span>
      </div>
    );
  }

  const tbBtn = 'sheet-tb-btn';

  return (
    <div ref={rootRef} className="sheet-root lg-shell">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />

      <div className="sheet-shell relative z-10 flex h-screen flex-col">
        {/* Top bar */}
        <header className="sheet-topbar flex items-center gap-2.5 px-3 py-2 sm:px-4">
          <Link href="/app" className="sheet-icon-btn" title="Back to workspace" aria-label="Back to workspace">
            <ArrowLeft size={17} />
          </Link>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#686868] to-[#898989] text-white shadow-[0_8px_20px_-6px_rgba(104, 104, 104, 0.65)]">
            <FileSpreadsheet size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="docs-title-input !cursor-default">Q2 Matter Workbook</span>
              <span className="rounded-full border border-white/11 bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-ink-faint">Google Sheets-style</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-faint">
              <span>{doc?.sheets.length || 1} sheet{(doc?.sheets.length || 1) === 1 ? '' : 's'}</span>
              <span>·</span>
              <span>{rowCount} rows × {colCount} columns</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-moss"><span className="dot bg-moss" /> Formulas live</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className={`docs-save-pill ${saveState === 'saving' ? 'is-saving' : ''}`}>
              {saveState === 'saving' ? 'Saving…' : 'Saved'}
            </span>
            <button type="button" className={tbBtn} onClick={exportCsv} title="Download CSV"><Download size={15} /></button>
            <button type="button" className={tbBtn} onClick={() => fileInputRef.current?.click()} title="Import CSV or JSON"><Upload size={15} /></button>
            <button type="button" className="docs-grammar-btn" onClick={() => { if (confirm('Reset the workbook to the seeded example?')) { const fresh = seedWorkbook(); setDoc(fresh); setSel({ r: 0, c: 0 }); setAnchor({ r: 0, c: 0 }); } }} title="Reset workbook">
              <RotateCcw size={13} /> <span>Reset</span>
            </button>
          </div>
        </header>

        {/* Toolbar */}
        <div className="sheet-toolbar flex flex-wrap items-center gap-1 px-3 py-1.5 sm:px-4">
          <button type="button" className={tbBtn} onClick={undo} title="Undo (⌘Z)"><Undo2 size={15} /></button>
          <button type="button" className={tbBtn} onClick={redo} title="Redo (⇧⌘Z)"><Redo2 size={15} /></button>
          <button type="button" className={tbBtn} onClick={() => { if (editing) commitEdit('none'); }} title="Save now"><Save size={15} /></button>
          <span className="docs-tb-sep" />
          <select className="docs-tb-select min-w-[112px]" value={activeFmt.numFmt || 'general'} onChange={(e) => setNumberFormat(e.target.value as NumberFormat)} aria-label="Number format">
            <option value="general">Automatic</option>
            <option value="number">Number (1,234.00)</option>
            <option value="currency">Currency (₹)</option>
            <option value="percent">Percent (%)</option>
            <option value="text">Plain text</option>
          </select>
          <span className="text-[11px] text-ink-faint">Format</span>
          <button type="button" className={tbBtn} onClick={() => adjustDecimals(-1)} title="Decrease decimal places"><Minus size={13} /></button>
          <button type="button" className={tbBtn} onClick={() => adjustDecimals(1)} title="Increase decimal places"><Plus size={13} /></button>
          <span className="docs-tb-sep" />
          <button type="button" className={`${tbBtn} ${activeFmt.bold ? 'is-on' : ''}`} onClick={() => toggleFmt('bold')} title="Bold (⌘B)"><Bold size={15} /></button>
          <button type="button" className={`${tbBtn} ${activeFmt.italic ? 'is-on' : ''}`} onClick={() => toggleFmt('italic')} title="Italic (⌘I)"><Italic size={15} /></button>
          <button type="button" className={`${tbBtn} ${activeFmt.underline ? 'is-on' : ''}`} onClick={() => toggleFmt('underline')} title="Underline"><Underline size={15} /></button>
          <label className="docs-color-btn" title="Text color">
            <span className="text-[12px] font-bold">A</span>
            <input type="color" defaultValue="#202020" onChange={(e) => updateFormat({ color: e.target.value })} aria-label="Text color" />
          </label>
          <label className="docs-color-btn" title="Fill color">
            <span className="inline-block h-3 w-3 rounded-sm border border-ink/20" style={{ background: activeFmt.bg || '#e0e0e0' }} />
            <input type="color" defaultValue="#e0e0e0" onChange={(e) => updateFormat({ bg: e.target.value })} aria-label="Fill color" />
          </label>
          <span className="docs-tb-sep" />
          <button type="button" className={`${tbBtn} ${activeFmt.align === 'left' ? 'is-on' : ''}`} onClick={() => updateFormat({ align: 'left' })} title="Align left"><AlignLeft size={15} /></button>
          <button type="button" className={`${tbBtn} ${activeFmt.align === 'center' ? 'is-on' : ''}`} onClick={() => updateFormat({ align: 'center' })} title="Align center"><AlignCenter size={15} /></button>
          <button type="button" className={`${tbBtn} ${activeFmt.align === 'right' ? 'is-on' : ''}`} onClick={() => updateFormat({ align: 'right' })} title="Align right"><AlignRight size={15} /></button>
          <button type="button" className={tbBtn} onClick={clearFormat} title="Clear formatting"><X size={14} /></button>
          <span className="docs-tb-sep" />
          <button type="button" className="sheet-text-btn" onClick={() => insertRow('above')}>+ Row above</button>
          <button type="button" className="sheet-text-btn" onClick={() => insertRow('below')}>+ Row below</button>
          <button type="button" className="sheet-text-btn" onClick={deleteRow}>− Delete row</button>
          <button type="button" className="sheet-text-btn" onClick={() => insertCol('left')}>+ Col left</button>
          <button type="button" className="sheet-text-btn" onClick={() => insertCol('right')}>+ Col right</button>
          <button type="button" className="sheet-text-btn" onClick={deleteCol}>− Delete col</button>
          <span className="docs-tb-sep" />
          <button type="button" className={`${tbBtn} ${finding ? 'is-on' : ''}`} onClick={() => setFinding((v) => !v)} title="Find in sheet"><Search size={15} /></button>
          <button type="button" className="sheet-text-btn" onClick={exportJson} title="Export full workbook JSON">JSON</button>
        </div>

        {finding && (
          <div className="docs-context-bar">
            <Search size={14} />
            <input
              autoFocus
              value={findQuery}
              onChange={(e) => runFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
                if (e.key === 'Escape') setFinding(false);
              }}
              placeholder="Find value or formula…"
              className="docs-context-input !max-w-[220px]"
            />
            <span className="text-[11px] text-ink-faint">{findHits.length ? `${findIdx + 1} of ${findHits.length}` : 'No matches'}</span>
            <button type="button" className="docs-mini-btn" onClick={() => stepFind(-1)}>Prev</button>
            <button type="button" className="docs-mini-btn" onClick={() => stepFind(1)}>Next</button>
            <button type="button" className="docs-icon-btn" onClick={() => setFinding(false)} aria-label="Close find"><X size={14} /></button>
          </div>
        )}

        {/* Formula bar */}
        <div className="sheet-formula-row flex items-center gap-2 px-3 py-1.5 sm:px-4">
          <div className="sheet-name-box" title="Selected cell">{selKey}</div>
          <span className="sheet-fx">fx</span>
          <input
            className="sheet-formula-input"
            value={editing ? draft : activeRaw}
            onChange={(e) => {
              setDraft(e.target.value);
              setEditing(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (editing) commitEdit('down');
                else moveSel(1, 0);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelEdit();
              }
            }}
            placeholder="Enter a value or formula, e.g. =SUM(C4:C7)"
            aria-label="Formula bar"
            spellCheck={false}
          />
          <span className="hidden items-center gap-1 text-[10.5px] text-ink-faint lg:flex">
            {editing ? <><Check size={12} className="text-moss" /> Editing — Enter to commit</> : <>Press F2 or double-click to edit</>}
          </span>
        </div>

        {/* Grid */}
        <div className="sheet-grid-wrap relative min-h-0 flex-1">
          <div ref={scrollRef} className="sheet-scroll thin-scroll h-full overflow-auto">
            <div
              ref={gridRef}
              tabIndex={0}
              role="grid"
              aria-label="Spreadsheet grid"
              className="sheet-grid relative outline-none"
              style={{ width: gridWidth, height: gridHeight }}
              onKeyDown={handleGridKey}
            >
              {/* Column headers */}
              <div className="sheet-head-row" style={{ height: HEAD_H, width: gridWidth }}>
                <button
                  type="button"
                  className="sheet-corner"
                  title="Select all"
                  onClick={() => { setAnchor({ r: 0, c: 0 }); setSel({ r: rowCount - 1, c: colCount - 1 }); }}
                  aria-label="Select all cells"
                />
                {Array.from({ length: colCount }, (_, c) => (
                  <button
                    key={c}
                    type="button"
                    className={`sheet-col-head ${sel.c === c && range.r1 === 0 && range.r2 === rowCount - 1 ? 'is-active' : ''} ${range.c1 <= c && range.c2 >= c ? 'in-range' : ''}`}
                    style={{ width: colWidths[c], height: HEAD_H }}
                    onClick={() => { setAnchor({ r: 0, c }); setSel({ r: rowCount - 1, c }); requestAnimationFrame(() => gridRef.current?.focus()); }}
                  >
                    {colName(c)}
                    <span
                      className="sheet-col-resize"
                      title="Drag to resize column"
                      onMouseDown={(e) => startResize(c, e)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </button>
                ))}
              </div>

              {/* Rows */}
              {Array.from({ length: rowCount }, (_, r) => (
                <div key={r} className="sheet-row" style={{ height: ROW_H }}>
                  <button
                    type="button"
                    className={`sheet-row-head ${sel.r === r && range.c1 === 0 && range.c2 === colCount - 1 ? 'is-active' : ''} ${range.r1 <= r && range.r2 >= r ? 'in-range' : ''}`}
                    style={{ width: ROW_HEAD_W, height: ROW_H }}
                    onClick={() => { setAnchor({ r, c: 0 }); setSel({ r, c: colCount - 1 }); requestAnimationFrame(() => gridRef.current?.focus()); }}
                  >
                    {r + 1}
                  </button>
                  {Array.from({ length: colCount }, (_, c) => {
                    const key = cellKey(c, r);
                    const res = evaluated[key];
                    const fmt = sheet?.formats[key];
                    const isSel = sel.r === r && sel.c === c;
                    const inRange = range.r1 <= r && range.r2 >= r && range.c1 <= c && range.c2 >= c;
                    const isFindHit = findHits.includes(key);
                    const isNum = typeof res?.value === 'number';
                    const align = fmt?.align || (isNum ? 'right' : 'left');
                    return (
                      <div
                        key={key}
                        role="gridcell"
                        aria-selected={inRange}
                        data-cell={key}
                        className={`sheet-cell ${isSel ? 'is-selected' : ''} ${inRange ? 'in-range' : ''} ${res?.error ? 'is-error' : ''} ${isFindHit ? 'is-find' : ''}`}
                        style={{
                          width: colWidths[c],
                          height: ROW_H,
                          textAlign: align,
                          fontWeight: fmt?.bold ? 700 : 400,
                          fontStyle: fmt?.italic ? 'italic' : 'normal',
                          textDecoration: fmt?.underline ? 'underline' : 'none',
                          color: fmt?.color || (res?.error ? '#515151' : undefined),
                          background: fmt?.bg || undefined,
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectCell(r, c, e.shiftKey);
                        }}
                        onDoubleClick={() => { setSel({ r, c }); setAnchor({ r, c }); startEdit(sheet?.cells[key] || ''); }}
                        title={sheet?.cells[key]?.startsWith('=') ? `${key}: ${sheet.cells[key]}` : undefined}
                      >
                        {res ? res.display : ''}
                      </div>
                    );
                  })}
                </div>
              ))}

              {/* Selection outline (GSAP-animated) */}
              <div ref={selBoxRef} className="sheet-sel-box" aria-hidden="true" style={{ width: COL_W, height: ROW_H, transform: `translate(${ROW_HEAD_W}px, ${HEAD_H}px)` }} />

              {/* In-cell editor overlay */}
              {editing && (
                <input
                  ref={editorInputRef}
                  className="sheet-cell-editor"
                  style={{
                    left: ROW_HEAD_W + colOffset(sel.c),
                    top: HEAD_H + sel.r * ROW_H,
                    width: colWidths[sel.c],
                    height: ROW_H,
                    textAlign: activeFmt.align || 'left',
                    fontWeight: activeFmt.bold ? 700 : 400,
                    fontStyle: activeFmt.italic ? 'italic' : 'normal',
                  }}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') { e.preventDefault(); commitEdit(e.shiftKey ? 'up' : 'down'); }
                    else if (e.key === 'Tab') { e.preventDefault(); commitEdit(e.shiftKey ? 'left' : 'right'); }
                    else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
                  }}
                  onBlur={() => { if (editing) commitEdit('none'); }}
                  spellCheck={false}
                  aria-label={`Edit cell ${selKey}`}
                />
              )}
            </div>
          </div>
        </div>

        {/* Sheet tabs + status */}
        <footer className="sheet-tabs flex flex-wrap items-center gap-2 px-3 py-1.5 sm:px-4">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {(doc?.sheets || []).map((s) => (
              <div key={s.id} className={`sheet-tab ${doc?.activeId === s.id ? 'is-active' : ''}`}>
                {renaming === s.id ? (
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      const name = renameDraft.trim().slice(0, 32) || s.name;
                      setDoc((prev) => (prev ? { ...prev, sheets: prev.sheets.map((x) => (x.id === s.id ? { ...x, name } : x)) } : prev));
                      setRenaming('');
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(''); }}
                    className="sheet-tab-input"
                    maxLength={32}
                    aria-label="Sheet name"
                  />
                ) : (
                  <button
                    type="button"
                    className="sheet-tab-btn"
                    onClick={() => switchSheet(s.id)}
                    onDoubleClick={() => { setRenaming(s.id); setRenameDraft(s.name); }}
                    title="Double-click to rename"
                  >
                    {s.name}
                  </button>
                )}
                {doc && doc.sheets.length > 1 && (
                  <button
                    type="button"
                    className="sheet-tab-x"
                    onClick={() => removeSheet(s.id)}
                    title={`Delete ${s.name}`}
                    aria-label={`Delete ${s.name}`}
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="sheet-add-tab" onClick={addSheet} title="Add sheet" aria-label="Add sheet"><Plus size={14} /></button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-faint">
            <span>Count: <strong className="text-ink-soft">{status.count}</strong></span>
            <span>Numeric: <strong className="text-ink-soft">{status.numeric}</strong></span>
            {status.numeric > 0 && (
              <>
                <span>Sum: <strong className="text-ink-soft">{status.sum.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong></span>
                <span>Avg: <strong className="text-ink-soft">{(status.sum / status.numeric).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong></span>
              </>
            )}
          </div>
        </footer>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}
