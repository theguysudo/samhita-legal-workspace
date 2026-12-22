'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { gsap } from 'gsap';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  Check,
  ChevronDown,
  Download,
  Eraser,
  FileText,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  MessageSquare,
  Minus,
  Palette,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Strikethrough,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { GradientCanvas } from '@/components/GradientCanvas';
import { useSamhita } from '@/lib/store';
import {
  analyzeText,
  applyAllIssues,
  mergeReports,
  scoreTone,
  type GrammarIssue,
  type IssueCategory,
} from '@/lib/grammar';
import { requestWritingCheck } from '@/lib/writingApi';
import { monoColor } from '@/lib/utils';

type DocComment = {
  id: string;
  quote: string;
  body: string;
  author: string;
  createdAt: number;
  resolved: boolean;
};

type StoredDoc = {
  title: string;
  html: string;
  comments: DocComment[];
  starred: boolean;
  updatedAt: number;
  zoom: number;
  lineHeight: number;
};

type Template = { id: string; name: string; desc: string; title: string; html: string };

const STORAGE_KEY = 'samhita_docs_v1';

const SEED: StoredDoc = {
  title: 'Services Agreement — Draft 2',
  starred: true,
  zoom: 100,
  lineHeight: 1.6,
  updatedAt: Date.now(),
  comments: [
    {
      id: 'c-seed-1',
      quote: 'the Services',
      body: 'Define “Services” against Schedule A before we circulate this to the client.',
      author: 'Meera Krishnan',
      createdAt: Date.now() - 3600_000,
      resolved: false,
    },
  ],
  html: `
<h1>Services Agreement</h1>
<p><strong>This Services Agreement</strong> (“Agreement”) is made at Mumbai on this 14th day of June, 2027 between <strong>Mehta &amp; Rao Legal LLP</strong>, a law firm having its office at Nariman Point, Mumbai (the “Firm”) and <strong>Northstar Logistics Private Limited</strong>, a company incorporated under the Companies Act, 2013 (the “Client”).</p>
<h2>1. Scope of Services</h2>
<p>The Firm is hereby engaged to provide the legal advisory services described in Schedule A (the “Services”). The Services was discussed in detail at the kick-off meeting and the scope was agreed by both parties in order to ensure that all the deliverables are completed on time. The Firm shall be entitled to rely on the instructions of the Client’s authorised signatory.</p>
<p>It is important to note that the the Client shall provide complete and accurate information, documents and records within 3 business days of a written request. Due to the fact that certain filings are time sensitive, any delay may effect the delivery schedule.</p>
<h2>2. Fees and Payment</h2>
<p>In consideration of the Services, the Client shall pay the fees set out in Schedule B. Invoices are raised on a monthly basis and are payable within 15 days of receipt. Payments shall be made by wire transfer to the account nominated by the Firm.</p>
<ul>
<li>Professional fees are exclusive of applicable goods and services tax.</li>
<li>Disbursements are billed at actuals with supporting vouchers.</li>
</ul>
<h2>3. Confidentiality</h2>
<p>Each party shall keep confidential all non-public information received from the other party and shall not disclose it to any third party without prior written consent, except where disclosure is required by law or by a court of competent jurisdiction. The obligation of confidentiality shall survive the termination of this Agreement for a period of three years.</p>
<h2>4. Termination</h2>
<p>Either party may terminate this Agreement by giving thirty days written notice. The Client shall remain liable for all fees for Services rendered up to the effective date of termination.</p>
<p>IN WITNESS WHEREOF, the parties have executed this Agreement on the date first written above.</p>
<table><tbody><tr><th>For Mehta &amp; Rao Legal LLP</th><th>For Northstar Logistics Pvt. Ltd.</th></tr><tr><td>Name: Arjun Mehta</td><td>Name: Kavya Iyer</td></tr><tr><td>Designation: Partner</td><td>Designation: Director</td></tr></tbody></table>
`,
};

const TEMPLATES: Template[] = [
  {
    id: 'blank',
    name: 'Blank document',
    desc: 'Start from a clean page',
    title: 'Untitled document',
    html: '<p><br></p>',
  },
  {
    id: 'memo',
    name: 'Legal memo',
    desc: 'Privileged & confidential memo format',
    title: 'Memorandum — Legal Opinion',
    html: `<h1>Memorandum</h1><p><strong>PRIVILEGED &amp; CONFIDENTIAL — ATTORNEY WORK PRODUCT</strong></p><table><tbody><tr><td><strong>TO:</strong></td><td>Board of Directors, Northstar Logistics Private Limited</td></tr><tr><td><strong>FROM:</strong></td><td>Mehta &amp; Rao Legal LLP</td></tr><tr><td><strong>DATE:</strong></td><td>14 June 2027</td></tr><tr><td><strong>RE:</strong></td><td>Enforceability of the proposed exclusivity covenant</td></tr></tbody></table><h2>1. Question Presented</h2><p>Whether the exclusivity covenant proposed in clause 7 of the draft supply agreement is enforceable under Indian law.</p><h2>2. Brief Answer</h2><p>The covenant is likely to be enforced only if it is reasonable in duration, geography and scope, and protects a legitimate business interest.</p><h2>3. Discussion</h2><p>Section 27 of the Indian Contract Act, 1872 renders agreements in restraint of trade void, subject to statutory and common-law exceptions. Indian courts have upheld reasonable negative covenants that protect confidential information, client relationships or goodwill.</p><h2>4. Conclusion</h2><p>We recommend narrowing the covenant to eighteen months and the territories where the Client actually operates.</p>`,
  },
  {
    id: 'nda',
    name: 'Mutual NDA',
    desc: 'One-way / mutual confidentiality agreement',
    title: 'Mutual Non-Disclosure Agreement',
    html: `<h1>Mutual Non-Disclosure Agreement</h1><p>This Mutual Non-Disclosure Agreement is entered into between the parties identified in Schedule 1.</p><h2>1. Confidential Information</h2><p>“Confidential Information” means all information disclosed by one party to the other, whether orally, in writing or in electronic form, that is marked confidential or would reasonably be understood to be confidential.</p><h2>2. Obligations</h2><p>The Receiving Party shall use the Confidential Information solely for the Purpose and shall protect it with at least the same degree of care it uses for its own confidential information.</p><h2>3. Term</h2><p>This Agreement shall remain in force for two years from the Effective Date. The confidentiality obligations shall survive for three years thereafter.</p>`,
  },
  {
    id: 'letter',
    name: 'Demand letter',
    desc: 'Formal notice and demand for payment',
    title: 'Demand Notice',
    html: `<h1>Demand Notice</h1><p><strong>By Registered Post and Email</strong></p><p>Date: 14 June 2027</p><p>To,<br/>The Managing Director,<br/>Northstar Logistics Private Limited</p><p><strong>Subject: Outstanding invoices amounting to INR 18,40,000</strong></p><p>Under instructions from our client, Mehta &amp; Rao Legal LLP, we hereby call upon you to pay the outstanding amount together with interest within 15 days of receipt of this notice, failing which our client will be constrained to initiate appropriate legal proceedings.</p>`,
  },
];

const FONT_FAMILIES = [
  { label: 'Inter', value: 'Inter, Arial, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Newsreader', value: 'var(--font-display), Georgia, serif' },
  { label: 'DM Mono', value: 'var(--font-mono), monospace' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
];

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

const SEVERITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

const CHECK_STEPS = [
  { label: 'Reading your document', detail: 'Parsing sentences and structure' },
  { label: 'Checking correctness', detail: 'Spelling, grammar and punctuation' },
  { label: 'Reviewing clarity', detail: 'Wordiness, passive voice and long sentences' },
  { label: 'Tuning delivery', detail: 'Tone, readability and flow' },
] as const;
const CATEGORY_COLOR: Record<IssueCategory, string> = {
  Correctness: '#515151',
  Clarity: '#5f5f5f',
  Engagement: '#616161',
  Delivery: '#656565',
};
const PROVIDER_LABEL: Record<string, string> = { groq: 'Groq', nvidia: 'NVIDIA NIM', local: 'Local rules', demo: 'Demo engine' };
const providerLabel = (id: string) => PROVIDER_LABEL[id] || id;

function buildPlain(root: HTMLElement): { text: string; segs: { node: Text; start: number; end: number }[] } {
  let text = '';
  const segs: { node: Text; start: number; end: number }[] = [];
  const walk = (node: Node, isRoot = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      const v = t.nodeValue || '';
      if (!v) return;
      segs.push({ node: t, start: text.length, end: text.length + v.length });
      text += v;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'BR') {
      text += '\n';
      return;
    }
    const block = /^(P|DIV|H1|H2|H3|H4|LI|BLOCKQUOTE|PRE|TR)$/.test(tag);
    if (block && text.length > 0 && !text.endsWith('\n')) text += '\n';
    el.childNodes.forEach((c) => walk(c));
    if (block && !isRoot && !text.endsWith('\n')) text += '\n';
    if (tag === 'TD' || tag === 'TH') text += '\t';
  };
  walk(root, true);
  return { text, segs };
}


/** Shift cached AI offsets after local edits so suggestions stay live until the next AI re-check. */
function reanchorAiIssues(
  issues: GrammarIssue[],
  edits: { offset: number; length: number; replacementLength: number }[],
): GrammarIssue[] {
  if (edits.length === 0) return issues;
  const sorted = [...edits].sort((a, b) => a.offset - b.offset);
  const out: GrammarIssue[] = [];
  for (const it of issues) {
    let shift = 0;
    let stale = false;
    for (const e of sorted) {
      const eEnd = e.offset + e.length;
      if (it.offset >= eEnd) {
        shift += e.replacementLength - e.length;
      } else if (it.offset + it.length > e.offset) {
        stale = true;
        break;
      }
    }
    if (!stale) out.push({ ...it, offset: it.offset + shift });
  }
  return out;
}

function loadStored(): StoredDoc | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDoc;
    if (typeof parsed.html !== 'string') return null;
    return {
      title: parsed.title || 'Untitled document',
      html: parsed.html,
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      starred: !!parsed.starred,
      updatedAt: parsed.updatedAt || Date.now(),
      zoom: parsed.zoom || 100,
      lineHeight: parsed.lineHeight || 1.6,
    };
  } catch {
    return null;
  }
}

export default function DocsPage() {
  const router = useRouter();
  const { user, ready, toast } = useSamhita();
  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef({ v: 1 });
  const savedRange = useRef<Range | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialised = useRef(false);
  const checkTimers = useRef<number[]>([]);
  const checkRun = useRef(0);
  const fixTimers = useRef<number[]>([]);
  const aiAbort = useRef<AbortController | null>(null);
  const aiRun = useRef(0);
  const lastAiText = useRef<string | null>(null);
  const lastLiveAiAt = useRef(0);
  const plainRef = useRef('');

  const [title, setTitle] = useState(SEED.title);
  const [starred, setStarred] = useState(true);
  const [comments, setComments] = useState<DocComment[]>([]);
  const [plain, setPlain] = useState('');
  const [headings, setHeadings] = useState<{ idx: number; level: number; text: string }[]>([]);
  const [zoom, setZoom] = useState(100);
  const [lineHeight, setLineHeight] = useState(1.6);
  const [fontFamily, setFontFamily] = useState(FONT_FAMILIES[0].value);
  const [fontSize, setFontSize] = useState('16');

  const [menu, setMenu] = useState<string | null>(null);
  const [panel, setPanel] = useState<'grammar' | 'comments'>('grammar');
  const [panelOpen, setPanelOpen] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [wordCountOpen, setWordCountOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [commentText, setCommentText] = useState('');
  const [commentQuote, setCommentQuote] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [savedAt, setSavedAt] = useState<string>('');
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [focusCategory, setFocusCategory] = useState<IssueCategory | 'all'>('all');
  const [checkPhase, setCheckPhase] = useState<'idle' | 'scanning' | 'applying' | 'done'>('idle');
  const [scanStep, setScanStep] = useState(0);
  const [orbOpen, setOrbOpen] = useState(false);
  const [liveChecking, setLiveChecking] = useState(false);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [aiIssues, setAiIssues] = useState<GrammarIssue[]>([]);
  const [aiMeta, setAiMeta] = useState<{
    provider: string;
    model: string;
    status: 'idle' | 'loading' | 'ok' | 'fallback';
    notice: string | null;
    latencyMs: number;
  }>({ provider: 'local', model: 'local-rules', status: 'idle', notice: null, latencyMs: 0 });

  const localReport = useMemo(() => analyzeText(plain), [plain]);
  const report = useMemo(() => mergeReports(localReport, aiIssues, plain), [localReport, aiIssues, plain]);
  const visibleIssues = useMemo(
    () =>
      report.issues
        .filter((i) => !dismissed.has(i.id))
        .filter((i) => focusCategory === 'all' || i.category === focusCategory)
        .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]),
    [report.issues, dismissed, focusCategory],
  );
  const scoreInfo = scoreTone(report.score);

  const clearCheckTimers = useCallback(() => {
    checkTimers.current.forEach((t) => window.clearTimeout(t));
    checkTimers.current = [];
  }, []);

  // Ask the server-side writing model (keys stay on the backend). Never throws:
  // a fallback result leaves the local rule engine in charge.
  const runAiCheck = useCallback(async (text: string): Promise<void> => {
    lastAiText.current = text;
    lastLiveAiAt.current = Date.now();
    aiAbort.current?.abort();
    const run = ++aiRun.current;
    if (!text.trim()) {
      setAiIssues([]);
      setAiMeta((m) => ({ ...m, status: 'idle', notice: null }));
      return;
    }
    const ctrl = new AbortController();
    aiAbort.current = ctrl;
    setAiMeta((m) => ({ ...m, status: 'loading', notice: null }));
    try {
      const res = await requestWritingCheck(text, ctrl.signal);
      if (aiRun.current !== run) return;
      setAiIssues(res.issues);
      setAiMeta({
        provider: res.provider,
        model: res.model,
        status: res.fallback ? 'fallback' : 'ok',
        notice: res.notice,
        latencyMs: res.latencyMs,
      });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || aiRun.current !== run) return;
      setAiIssues([]);
      setAiMeta({
        provider: 'local',
        model: 'local-rules',
        status: 'fallback',
        notice: 'AI writing analysis is unavailable right now. Using local rules.',
        latencyMs: 0,
      });
    } finally {
      if (aiRun.current === run && aiAbort.current === ctrl) aiAbort.current = null;
    }
  }, []);

  // Grammarly-style animated check sequence: scanning → AI analysis + step progress → done.
  const runCheck = useCallback(
    (auto = false) => {
      clearCheckTimers();
      const run = ++checkRun.current;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setPanel('grammar');
      setOrbOpen(true);
      setCheckPhase('scanning');
      setScanStep(0);
      const stepMs = reduce ? 110 : 440;
      const minScanMs = CHECK_STEPS.length * stepMs + (reduce ? 60 : 220);
      const startedAt = performance.now();
      let settled = false;
      const finish = () => {
        if (checkRun.current !== run) return;
        setScanStep(CHECK_STEPS.length);
        setCheckPhase('done');
        setPanelOpen(true);
        if (auto) {
          checkTimers.current.push(
            window.setTimeout(() => {
              if (checkRun.current !== run) return;
              setCheckPhase('idle');
              setOrbOpen(false);
            }, 2800),
          );
        }
      };
      CHECK_STEPS.forEach((_, i) => {
        if (i === 0) return;
        checkTimers.current.push(
          window.setTimeout(() => {
            if (checkRun.current === run) setScanStep(i);
          }, i * stepMs),
        );
      });
      const aiPromise = runAiCheck(plainRef.current);
      const timeout = new Promise<void>((resolve) => {
        checkTimers.current.push(window.setTimeout(resolve, 18000));
      });
      Promise.race([aiPromise, timeout])
        .then(() => {
          if (checkRun.current !== run || settled) return;
          settled = true;
          const remaining = Math.max(0, minScanMs - (performance.now() - startedAt));
          checkTimers.current.push(window.setTimeout(finish, remaining));
        })
        .catch(() => {
          if (checkRun.current !== run || settled) return;
          settled = true;
          checkTimers.current.push(window.setTimeout(finish, 0));
        });
    },
    [clearCheckTimers, runAiCheck],
  );

  const persist = useCallback(
    (immediate = false) => {
      const doSave = () => {
        const ed = editorRef.current;
        if (!ed) return;
        const data: StoredDoc = {
          title,
          html: ed.innerHTML,
          comments,
          starred,
          updatedAt: Date.now(),
          zoom,
          lineHeight,
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch {
          /* storage full or private mode */
        }
        setSaveState('saved');
        setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      };
      setSaveState('saving');
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (immediate) doSave();
      else saveTimer.current = setTimeout(doSave, 500);
    },
    [title, comments, starred, zoom, lineHeight],
  );

  const refreshDerived = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const { text } = buildPlain(ed);
    plainRef.current = text;
    setPlain(text);
    const hs = Array.from(ed.querySelectorAll('h1, h2, h3'))
      .map((el, idx) => ({
        idx,
        level: Number(el.tagName[1]),
        text: (el.textContent || '').trim(),
      }))
      .filter((h) => h.text.length > 0);
    setHeadings(hs);
  }, []);

  const syncFromEditor = useCallback(() => {
    refreshDerived();
    persist();
  }, [refreshDerived, persist]);

  // Initial load from localStorage or the seeded draft.
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!initialised.current) {
      initialised.current = true;
      const loaded = loadStored() || SEED;
      setTitle(loaded.title);
      setStarred(loaded.starred);
      setComments(loaded.comments);
      setZoom(loaded.zoom || 100);
      setLineHeight(loaded.lineHeight || 1.6);
      if (editorRef.current) editorRef.current.innerHTML = loaded.html;
      refreshDerived();
      setSavedAt(new Date(loaded.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    }
    // Schedule one animated check per mount/login. Cleaning up the timer prevents duplicate
    // AI requests when React StrictMode re-runs effects in development.
    const auto = window.setTimeout(() => runCheck(true), 420);
    return () => window.clearTimeout(auto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  // Lightweight "checking as you type" pulse + debounced AI re-check (Grammarly-style live feedback).
  useEffect(() => {
    if (!ready || !user || !plain) {
      if (!plain) setAiIssues([]);
      return;
    }
    setLiveChecking(true);
    const pulse = window.setTimeout(() => setLiveChecking(false), 700);
    if (lastAiText.current === plain) {
      return () => window.clearTimeout(pulse);
    }
    // Debounce typing and keep automatic live checks throttled (Groq free tier has an 8k TPM cap).
    const sinceLast = Date.now() - lastLiveAiAt.current;
    const wait = Math.max(1500, 12000 - sinceLast);
    const t = window.setTimeout(() => {
      if (lastAiText.current === plain) return;
      void runAiCheck(plain);
    }, wait);
    return () => {
      window.clearTimeout(pulse);
      window.clearTimeout(t);
    };
  }, [plain, ready, user, runAiCheck]);

  // GSAP load-in for the Docs workspace.
  useEffect(() => {
    if (!ready || !user) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.docs-topbar', { y: -18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, ease: 'power3.out', clearProps: 'transform' });
      gsap.fromTo('.docs-toolbar', { y: -12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, delay: 0.08, ease: 'power3.out', clearProps: 'transform' });
      gsap.fromTo('.docs-page-sheet', { y: 26, opacity: 0, scale: 0.985 }, { y: 0, opacity: 1, scale: 1, duration: 0.7, delay: 0.12, ease: 'power3.out', clearProps: 'transform' });
      gsap.fromTo('.docs-side', { x: 22, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, delay: 0.18, ease: 'power3.out', clearProps: 'transform' });
    }, rootRef);
    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  // Close menus on outside click / Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menu && !(e.target as HTMLElement).closest('.docs-menubar')) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
        setTemplateOpen(false);
        setWordCountOpen(false);
        setLinkOpen(false);
        setFindOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        persist(true);
        toast({ tone: 'ok', title: 'Document saved', body: 'Stored locally in this browser.' });
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, persist, toast]);

  // Persist on unmount.
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      checkTimers.current.forEach((t) => window.clearTimeout(t));
      fixTimers.current.forEach((t) => window.clearTimeout(t));
      aiAbort.current?.abort();
    },
    [],
  );

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current && editorRef.current.contains(range.commonAncestorContainer)) {
      savedRange.current = range.cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus();
    const range = savedRange.current;
    if (range) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  }, []);

  const exec = useCallback(
    (cmd: string, value?: string) => {
      restoreSelection();
      try {
        document.execCommand('styleWithCSS', false, 'true');
      } catch {
        /* older browsers */
      }
      document.execCommand(cmd, false, value);
      saveSelection();
      syncFromEditor();
    },
    [restoreSelection, saveSelection, syncFromEditor],
  );

  const setBlock = useCallback(
    (tag: string) => {
      exec('formatBlock', `<${tag}>`);
    },
    [exec],
  );

  const setFontSizePx = useCallback(
    (px: string) => {
      setFontSize(px);
      restoreSelection();
      try {
        document.execCommand('styleWithCSS', false, 'false');
      } catch {
        /* noop */
      }
      document.execCommand('fontSize', false, '7');
      editorRef.current?.querySelectorAll('font[size="7"]').forEach((f) => {
        const span = document.createElement('span');
        span.style.fontSize = `${px}px`;
        span.innerHTML = f.innerHTML;
        f.replaceWith(span);
      });
      saveSelection();
      syncFromEditor();
    },
    [restoreSelection, saveSelection, syncFromEditor],
  );

  const setFont = useCallback(
    (family: string) => {
      setFontFamily(family);
      restoreSelection();
      try {
        document.execCommand('styleWithCSS', false, 'true');
      } catch {
        /* noop */
      }
      document.execCommand('fontName', false, family);
      saveSelection();
      syncFromEditor();
    },
    [restoreSelection, saveSelection, syncFromEditor],
  );

  const applyLineHeight = useCallback(
    (val: number) => {
      setLineHeight(val);
      restoreSelection();
      const ed = editorRef.current;
      const sel = window.getSelection();
      if (!ed) return;
      const blocks = new Set<HTMLElement>();
      if (sel && sel.rangeCount > 0 && ed.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        ed.querySelectorAll<HTMLElement>('p, div, h1, h2, h3, li, blockquote').forEach((el) => {
          if (range.intersectsNode(el) && !Array.from(el.children).some((c) => c.contains(sel.anchorNode) && /^(P|DIV|H[1-6]|LI)$/.test(c.tagName))) {
            blocks.add(el);
          }
        });
      }
      if (blocks.size === 0) {
        ed.querySelectorAll<HTMLElement>('p, div, h1, h2, h3, li, blockquote').forEach((el) => blocks.add(el));
      }
      blocks.forEach((el) => {
        el.style.lineHeight = String(val);
      });
      syncFromEditor();
    },
    [restoreSelection, syncFromEditor],
  );

  // ---- Grammar fixes -------------------------------------------------------
  const markDirty = useCallback(() => {
    setDismissed(new Set());
  }, []);

  const applyGrammarFix = useCallback(
    (issue: GrammarIssue) => {
      const ed = editorRef.current;
      if (!ed || !issue.fixable) return;
      const { segs } = buildPlain(ed);
      const startSeg = segs.find((s) => issue.offset >= s.start && issue.offset < s.end);
      const endOffset = issue.offset + issue.length;
      const endSeg = segs.find((s) => endOffset > s.start && endOffset <= s.end);
      if (startSeg && endSeg) {
        const range = document.createRange();
        range.setStart(startSeg.node, issue.offset - startSeg.start);
        range.setEnd(endSeg.node, endOffset - endSeg.start);
        try {
          range.deleteContents();
          const node = document.createTextNode(issue.replacement);
          range.insertNode(node);
          // normalize() can merge the newly inserted text node into its neighbour, so locate the
          // caret again on the normalized DOM instead of holding a stale reference to `node`.
          ed.normalize();
          const sel = window.getSelection();
          if (sel) {
            const afterOffset = issue.offset + issue.replacement.length;
            const caretSeg = buildPlain(ed).segs.find((x) => afterOffset > x.start && afterOffset <= x.end);
            if (caretSeg) {
              const after = document.createRange();
              after.setStart(caretSeg.node, afterOffset - caretSeg.start);
              after.collapse(true);
              sel.removeAllRanges();
              sel.addRange(after);
              savedRange.current = after.cloneRange();
            }
          }
          setDismissed(new Set());
          setAiIssues((prev) => reanchorAiIssues(prev, [{ offset: issue.offset, length: issue.length, replacementLength: issue.replacement.length }]));
          lastLiveAiAt.current = 0;
          syncFromEditor();
          return;
        } catch {
          /* fall through to plain fallback */
        }
      }
      // Fallback: replace inside the plain text and re-render the document text.
      const next = applyAllIssues(plain, [issue]);
      ed.innerText = next;
      setDismissed(new Set());
      setAiIssues((prev) => reanchorAiIssues(prev, [{ offset: issue.offset, length: issue.length, replacementLength: issue.replacement.length }]));
      lastLiveAiAt.current = 0;
      syncFromEditor();
    },
    [plain, syncFromEditor],
  );

  const applyWithAnimation = useCallback(
    (issue: GrammarIssue) => {
      if (!issue.fixable) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyGrammarFix(issue);
        return;
      }
      setFixingId(issue.id);
      const t = window.setTimeout(() => {
        setFixingId(null);
        applyGrammarFix(issue);
      }, 280);
      fixTimers.current.push(t);
    },
    [applyGrammarFix],
  );

  const performFixAll = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return 0;
    const fixable = report.issues.filter((i) => i.fixable && !dismissed.has(i.id)).sort((a, b) => b.offset - a.offset);
    if (fixable.length === 0) return 0;
    let count = 0;
    const applied: { offset: number; length: number; replacementLength: number }[] = [];
    for (const issue of fixable) {
      const { segs } = buildPlain(ed);
      const startSeg = segs.find((s) => issue.offset >= s.start && issue.offset < s.end);
      const endOffset = issue.offset + issue.length;
      const endSeg = segs.find((s) => endOffset > s.start && endOffset <= s.end);
      if (!startSeg || !endSeg) continue;
      try {
        const range = document.createRange();
        range.setStart(startSeg.node, issue.offset - startSeg.start);
        range.setEnd(endSeg.node, endOffset - endSeg.start);
        range.deleteContents();
        range.insertNode(document.createTextNode(issue.replacement));
        applied.push({ offset: issue.offset, length: issue.length, replacementLength: issue.replacement.length });
        count += 1;
      } catch {
        /* skip conflicting overlap */
      }
    }
    // Clean up filler-deletion double spaces.
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    nodes.forEach((n) => {
      if (n.nodeValue) n.nodeValue = n.nodeValue.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1');
    });
    ed.normalize();
    setDismissed(new Set());
    setAiIssues((prev) => reanchorAiIssues(prev, applied));
    lastLiveAiAt.current = 0;
    syncFromEditor();
    if (count > 0) {
      toast({ tone: 'ok', title: `Applied ${count} correction${count === 1 ? '' : 's'}`, body: 'Grammar and clarity suggestions were written into the document.' });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo('.docs-page-sheet', { boxShadow: '0 0 0 3px rgba(104, 104, 104, 0.55)' }, { boxShadow: '0 24px 70px rgba(41, 41, 41, 0.2)', duration: 0.9, ease: 'power2.out', clearProps: 'boxShadow' });
        gsap.fromTo('.docs-fixall-btn', { scale: 0.96 }, { scale: 1, duration: 0.35, ease: 'back.out(2.2)', clearProps: 'transform' });
      }
    }
    return count;
  }, [dismissed, report.issues, syncFromEditor, toast]);

  const fixAll = useCallback(() => {
    const fixable = report.issues.filter((i) => i.fixable && !dismissed.has(i.id));
    if (fixable.length === 0 || checkPhase === 'applying') return;
    setPanel('grammar');
    setPanelOpen(true);
    setOrbOpen(true);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      performFixAll();
      return;
    }
    clearCheckTimers();
    const run = ++checkRun.current;
    setCheckPhase('applying');
    setScanStep(CHECK_STEPS.length);
    const t = window.setTimeout(() => {
      const applied = performFixAll();
      if (checkRun.current !== run) return;
      if (applied === 0) {
        setCheckPhase('idle');
        return;
      }
      setCheckPhase('done');
      checkTimers.current.push(
        window.setTimeout(() => {
          if (checkRun.current !== run) return;
          setCheckPhase('idle');
          setOrbOpen(false);
        }, 2400),
      );
    }, 1050);
    checkTimers.current.push(t);
  }, [checkPhase, clearCheckTimers, dismissed, performFixAll, report.issues]);

  const locateIssue = useCallback((issue: GrammarIssue) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { segs } = buildPlain(ed);
    const s = segs.find((x) => issue.offset >= x.start && issue.offset < x.end);
    const e = segs.find((x) => issue.offset + issue.length > x.start && issue.offset + issue.length <= x.end);
    if (!s || !e) return;
    const range = document.createRange();
    try {
      range.setStart(s.node, issue.offset - s.start);
      range.setEnd(e.node, issue.offset + issue.length - e.start);
      ed.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      savedRange.current = range.cloneRange();
      const rect = range.getBoundingClientRect();
      wrapRef.current?.scrollBy({ top: rect.top - window.innerHeight / 2, behavior: 'smooth' });
    } catch {
      /* noop */
    }
  }, []);

  // ---- Comments ------------------------------------------------------------
  const startComment = useCallback(() => {
    saveSelection();
    const sel = window.getSelection();
    const quote = sel && !sel.isCollapsed ? sel.toString().trim().slice(0, 180) : '';
    setCommentQuote(quote);
    setCommentOpen(true);
    setPanel('comments');
    setPanelOpen(true);
  }, [saveSelection]);

  const submitComment = useCallback(() => {
    const body = commentText.trim();
    if (!body) return;
    const id = `c-${Date.now().toString(36)}`;
    const next: DocComment = {
      id,
      quote: commentQuote,
      body,
      author: user?.name || 'You',
      createdAt: Date.now(),
      resolved: false,
    };
    const done = () => {
      setComments((prev) => [next, ...prev]);
      setCommentText('');
      setCommentQuote('');
      setCommentOpen(false);
      setDismissed(new Set());
      syncFromEditor();
    };
    const ed = editorRef.current;
    if (ed && commentQuote && savedRange.current && !savedRange.current.collapsed) {
      try {
        restoreSelection();
        const range = savedRange.current;
        const mark = document.createElement('mark');
        mark.className = 'doc-comment-mark';
        mark.dataset.cid = id;
        mark.appendChild(range.cloneContents());
        range.deleteContents();
        range.insertNode(mark);
        ed.normalize();
        done();
        return;
      } catch {
        /* range may cross blocks — still attach the comment without an anchor */
      }
    }
    done();
  }, [commentText, commentQuote, restoreSelection, syncFromEditor, user?.name]);

  const locateComment = useCallback((c: DocComment) => {
    const ed = editorRef.current;
    if (!ed) return;
    const mark = ed.querySelector<HTMLElement>(`[data-cid="${c.id}"]`);
    if (mark) {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo(mark, { backgroundColor: 'rgba(199, 199, 199, 0.85)' }, { backgroundColor: 'rgba(215, 215, 215, 0.45)', duration: 0.9 });
      }
    } else if (c.quote) {
      const w = window as unknown as { find?: (s: string) => boolean };
      w.find?.(c.quote);
    }
  }, []);

  const toggleResolve = useCallback(
    (c: DocComment) => {
      setComments((prev) => prev.map((x) => (x.id === c.id ? { ...x, resolved: !x.resolved } : x)));
      const ed = editorRef.current;
      const mark = ed?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`);
      if (mark && !c.resolved) {
        const parent = mark.parentNode;
        if (parent) {
          while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
          parent.removeChild(mark);
        }
      }
      syncFromEditor();
    },
    [syncFromEditor],
  );

  const deleteComment = useCallback(
    (c: DocComment) => {
      setComments((prev) => prev.filter((x) => x.id !== c.id));
      const ed = editorRef.current;
      const mark = ed?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`);
      if (mark) {
        const parent = mark.parentNode;
        if (parent) {
          while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
          parent.removeChild(mark);
        }
      }
      syncFromEditor();
    },
    [syncFromEditor],
  );

  // ---- File actions --------------------------------------------------------
  const loadTemplate = useCallback(
    (tpl: Template) => {
      const ed = editorRef.current;
      if (!ed) return;
      ed.innerHTML = tpl.html;
      setTitle(tpl.title);
      setStarred(false);
      setComments([]);
      setDismissed(new Set());
      setTemplateOpen(false);
      refreshDerived();
      persist(true);
      setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    },
    [persist, refreshDerived],
  );

  const downloadFile = useCallback(
    (kind: 'html' | 'txt' | 'doc') => {
      const ed = editorRef.current;
      if (!ed) return;
      const name = (title || 'document').replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-') || 'document';
      let blob: Blob;
      let filename: string;
      if (kind === 'txt') {
        blob = new Blob([`${title}\n\n${plain}`], { type: 'text/plain;charset=utf-8' });
        filename = `${name}.txt`;
      } else {
        const body = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, '')}</title><style>body{font-family:Georgia,serif;max-width:780px;margin:48px auto;line-height:1.7;color:#202020}h1{font-size:32px}h2{font-size:22px;margin-top:28px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbbbbb;padding:8px;text-align:left}mark{background:#e0e0e0}</style></head><body>${ed.innerHTML}</body></html>`;
        blob = new Blob([body], { type: kind === 'doc' ? 'application/msword' : 'text/html;charset=utf-8' });
        filename = `${name}.${kind}`;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ tone: 'ok', title: 'Download started', body: filename });
    },
    [plain, title, toast],
  );

  const printDoc = useCallback(() => {
    persist(true);
    window.print();
  }, [persist]);

  // ---- Find & replace ------------------------------------------------------
  const matchCount = useMemo(() => {
    if (!findQuery.trim()) return 0;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (plain.match(new RegExp(escaped, 'gi')) || []).length;
  }, [findQuery, plain]);

  const findNext = useCallback(() => {
    if (!findQuery) return;
    const w = window as unknown as { find?: (s: string, c?: boolean, b?: boolean, u?: boolean) => boolean };
    if (w.find && !w.find(findQuery, false, false, true)) {
      w.find(findQuery, false, false, true);
    }
    saveSelection();
  }, [findQuery, saveSelection]);

  const replaceOne = useCallback(() => {
    if (!findQuery) return;
    const sel = window.getSelection();
    if (sel && sel.toString().toLowerCase() === findQuery.toLowerCase() && editorRef.current?.contains(sel.anchorNode)) {
      restoreSelection();
      document.execCommand('insertText', false, replaceWith);
      syncFromEditor();
    }
    findNext();
  }, [findNext, findQuery, replaceWith, restoreSelection, syncFromEditor]);

  const replaceAll = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || !findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    let count = 0;
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    nodes.forEach((n) => {
      if (!n.nodeValue) return;
      n.nodeValue = n.nodeValue.replace(re, () => {
        count += 1;
        return replaceWith;
      });
    });
    if (count > 0) {
      syncFromEditor();
      toast({ tone: 'ok', title: `Replaced ${count} occurrence${count === 1 ? '' : 's'}` });
    } else {
      toast({ tone: 'info', title: 'No matches to replace' });
    }
  }, [findQuery, replaceWith, syncFromEditor, toast]);

  // ---- Links ---------------------------------------------------------------
  const applyLink = useCallback(() => {
    const raw = linkUrl.trim();
    if (!raw) return;
    const url = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;
    restoreSelection();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      /* noop */
    }
    const ok = document.execCommand('createLink', false, url);
    if (!ok) {
      document.execCommand('insertHTML', false, `<a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">${url}</a>`);
    }
    setLinkUrl('');
    setLinkOpen(false);
    syncFromEditor();
  }, [linkUrl, restoreSelection, syncFromEditor]);

  const scrollToHeading = useCallback((idx: number) => {
    const el = editorRef.current?.querySelectorAll('h1, h2, h3')[idx] as HTMLElement | undefined;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(el, { backgroundColor: 'rgba(215, 215, 215, 0.6)' }, { backgroundColor: 'rgba(215, 215, 215, 0)', duration: 1.1, ease: 'power2.out', clearProps: 'backgroundColor' });
    }
  }, []);

  if (!ready || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090909] text-ink-faint">
        <span className="text-[12px] uppercase tracking-[0.18em]">Opening Docs…</span>
      </div>
    );
  }

  type MenuItem = { label: string; shortcut?: string; action?: () => void; divider?: boolean; disabled?: boolean };
  const menus: Record<string, MenuItem[]> = {
    File: [
      { label: 'New blank document', action: () => loadTemplate(TEMPLATES[0]) },
      { label: 'New from template…', action: () => setTemplateOpen(true) },
      { divider: true, label: '' },
      { label: 'Make a copy', action: () => { persist(true); toast({ tone: 'ok', title: 'Copy saved', body: 'The current document is stored in this browser.' }); } },
      { label: 'Save', shortcut: '⌘S', action: () => { persist(true); toast({ tone: 'ok', title: 'Document saved' }); } },
      { divider: true, label: '' },
      { label: 'Download as HTML', action: () => downloadFile('html') },
      { label: 'Download as plain text (.txt)', action: () => downloadFile('txt') },
      { label: 'Download as Word (.doc)', action: () => downloadFile('doc') },
      { label: 'Print', shortcut: '⌘P', action: printDoc },
    ],
    Edit: [
      { label: 'Undo', shortcut: '⌘Z', action: () => exec('undo') },
      { label: 'Redo', shortcut: '⇧⌘Z', action: () => exec('redo') },
      { divider: true, label: '' },
      { label: 'Find and replace', shortcut: '⌘F', action: () => setFindOpen(true) },
      { label: 'Select all', shortcut: '⌘A', action: () => exec('selectAll') },
      { label: 'Clear formatting', shortcut: '⌘\\', action: () => exec('removeFormat') },
    ],
    View: [
      { label: outlineOpen ? 'Hide document outline' : 'Show document outline', action: () => setOutlineOpen((v) => !v) },
      { label: panelOpen ? 'Hide side panel' : 'Show side panel', action: () => setPanelOpen((v) => !v) },
      { divider: true, label: '' },
      { label: 'Zoom in', action: () => setZoom((z) => Math.min(200, z + 10)) },
      { label: 'Zoom out', action: () => setZoom((z) => Math.max(50, z - 10)) },
      { label: 'Reset zoom (100%)', action: () => setZoom(100) },
      { divider: true, label: '' },
      { label: 'Full screen', action: () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => undefined); } },
    ],
    Insert: [
      { label: 'Heading 1', action: () => setBlock('h1') },
      { label: 'Heading 2', action: () => setBlock('h2') },
      { label: 'Heading 3', action: () => setBlock('h3') },
      { label: 'Normal paragraph', action: () => setBlock('p') },
      { divider: true, label: '' },
      { label: 'Link…', shortcut: '⌘K', action: () => setLinkOpen(true) },
      { label: 'Comment…', shortcut: '⌘M', action: startComment },
      { label: 'Horizontal line', action: () => exec('insertHorizontalRule') },
      { label: 'Table (3 × 3)', action: () => exec('insertHTML', '<table><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>') },
      { label: 'Page break', action: () => exec('insertHTML', '<div class="doc-page-break" contenteditable="false"></div><p><br></p>') },
      { divider: true, label: '' },
      { label: 'Signature block', action: () => exec('insertHTML', '<p><br></p><p>_____________________________<br/><strong>Name:</strong><br/><strong>Designation:</strong><br/><strong>Date:</strong></p>') },
    ],
    Format: [
      { label: 'Bold', shortcut: '⌘B', action: () => exec('bold') },
      { label: 'Italic', shortcut: '⌘I', action: () => exec('italic') },
      { label: 'Underline', shortcut: '⌘U', action: () => exec('underline') },
      { label: 'Strikethrough', action: () => exec('strikeThrough') },
      { divider: true, label: '' },
      { label: 'Uppercase', action: () => { const sel = window.getSelection()?.toString(); if (sel) exec('insertText', sel.toUpperCase()); } },
      { label: 'Lowercase', action: () => { const sel = window.getSelection()?.toString(); if (sel) exec('insertText', sel.toLowerCase()); } },
      { label: 'Title Case', action: () => { const sel = window.getSelection()?.toString(); if (sel) exec('insertText', sel.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())); } },
      { divider: true, label: '' },
      { label: 'Align left', action: () => exec('justifyLeft') },
      { label: 'Align center', action: () => exec('justifyCenter') },
      { label: 'Align right', action: () => exec('justifyRight') },
      { label: 'Justify', action: () => exec('justifyFull') },
      { divider: true, label: '' },
      { label: 'Single line spacing', action: () => applyLineHeight(1.2) },
      { label: '1.15 line spacing', action: () => applyLineHeight(1.4) },
      { label: 'Double line spacing', action: () => applyLineHeight(2) },
      { divider: true, label: '' },
      { label: 'Clear formatting', action: () => exec('removeFormat') },
    ],
    Tools: [
      { label: 'Word count', action: () => setWordCountOpen(true) },
      { label: 'Grammar & writing check', action: () => runCheck(false) },
      { label: 'Fix all writing issues', action: fixAll, disabled: visibleIssues.every((i) => !i.fixable) },
      { divider: true, label: '' },
      { label: 'Readability report', action: () => setWordCountOpen(true) },
    ],
    Help: [
      { label: 'Use source citations in the matter Editor', action: () => router.push('/app') },
      { label: 'Open Sheets', action: () => router.push('/sheet') },
      { label: 'Open Research', action: () => router.push('/research') },
    ],
  };

  const openIssues = comments.filter((c) => !c.resolved).length;
  const fixableCount = visibleIssues.filter((i) => i.fixable).length;
  const orbBusy = checkPhase === 'scanning' || checkPhase === 'applying';
  const toolbarBtn = 'docs-tb-btn';

  return (
    <div ref={rootRef} className="docs-root lg-shell">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />

      <div className="docs-shell relative z-10 flex min-h-screen flex-col">
        {/* Top bar */}
        <header className="docs-topbar flex items-center gap-2.5 px-3 py-2 sm:px-4">
          <Link href="/app" className="docs-icon-btn" title="Back to workspace" aria-label="Back to workspace">
            <ArrowLeft size={17} />
          </Link>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#3b3b3b] to-[#5e5e5e] text-white shadow-[0_8px_20px_-6px_rgba(59, 59, 59, 0.7)]">
            <FileText size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  persist();
                }}
                className="docs-title-input"
                aria-label="Document title"
                maxLength={120}
              />
              <button
                type="button"
                className={`docs-icon-btn ${starred ? 'is-on' : ''}`}
                onClick={() => { setStarred((s) => !s); persist(); }}
                title={starred ? 'Remove from starred' : 'Star document'}
                aria-pressed={starred}
              >
                <Star size={15} fill={starred ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="docs-menubar flex flex-wrap items-center gap-0.5">
              {Object.keys(menus).map((name) => (
                <div key={name} className="relative">
                  <button
                    type="button"
                    className={`docs-menu-btn ${menu === name ? 'is-open' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setMenu(menu === name ? null : name)}
                    onMouseEnter={() => { if (menu) setMenu(name); }}
                    aria-haspopup="menu"
                    aria-expanded={menu === name}
                  >
                    {name}
                  </button>
                  {menu === name && (
                    <div className="docs-menu" role="menu">
                      {menus[name].map((item, i) =>
                        item.divider ? (
                          <div key={`d${i}`} className="docs-menu-sep" />
                        ) : (
                          <button
                            key={item.label}
                            type="button"
                            role="menuitem"
                            disabled={item.disabled}
                            className="docs-menu-item"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              item.action?.();
                              setMenu(null);
                            }}
                          >
                            <span>{item.label}</span>
                            {item.shortcut && <kbd>{item.shortcut}</kbd>}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className={`docs-save-pill ${saveState === 'saving' ? 'is-saving' : ''}`} title="This document autosaves to this browser">
              {saveState === 'saving' ? 'Saving…' : `Saved${savedAt ? ` · ${savedAt}` : ''}`}
            </span>
            <button
              type="button"
              className={`docs-icon-btn ${panelOpen && panel === 'comments' ? 'is-on' : ''}`}
              onClick={() => { setPanel('comments'); setPanelOpen(true); }}
              title="Comments"
            >
              <MessageSquare size={16} />
              {openIssues > 0 && <span className="docs-badge">{openIssues}</span>}
            </button>
            <button
              type="button"
              className={`docs-grammar-btn ${panelOpen && panel === 'grammar' ? 'is-on' : ''} ${checkPhase === 'scanning' || checkPhase === 'applying' ? 'is-checking' : ''}`}
              onClick={() => {
                setPanel('grammar');
                setPanelOpen(true);
                setOrbOpen(true);
                if (checkPhase === 'idle' || checkPhase === 'done') runCheck(false);
              }}
              title="Open Grammarly-style writing assistant"
            >
              <Sparkles size={14} />
              <span>Writing</span>
              {checkPhase === 'scanning' || checkPhase === 'applying' ? (
                <span className="docs-btn-dots" aria-label="Checking"><i /><i /><i /></span>
              ) : (
                <span className="docs-score-dot" style={{ background: scoreInfo.color }}>{report.score}</span>
              )}
            </button>
            <button type="button" className="docs-icon-btn" onClick={() => setTemplateOpen(true)} title="New from template">
              <Plus size={17} />
            </button>
          </div>
        </header>

        {/* Toolbar */}
        <div className="docs-toolbar flex flex-wrap items-center gap-1 px-3 py-1.5 sm:px-4">
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('undo')} title="Undo (⌘Z)"><Undo2 size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('redo')} title="Redo (⇧⌘Z)"><Redo2 size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={printDoc} title="Print"><Printer size={15} /></button>
          <span className="docs-tb-sep" />
          <button type="button" className={`${toolbarBtn} w-auto px-2`} onMouseDown={(e) => e.preventDefault()} onClick={() => setZoom((z) => Math.max(50, z - 10))} title="Zoom out"><Minus size={13} /></button>
          <select
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="docs-tb-select"
            aria-label="Zoom"
          >
            {[50, 75, 90, 100, 110, 125, 150, 200].map((z) => (
              <option key={z} value={z}>{z}%</option>
            ))}
          </select>
          <button type="button" className={`${toolbarBtn} w-auto px-2`} onMouseDown={(e) => e.preventDefault()} onClick={() => setZoom((z) => Math.min(200, z + 10))} title="Zoom in"><Plus size={13} /></button>
          <span className="docs-tb-sep" />
          <select
            className="docs-tb-select min-w-[116px]"
            defaultValue="p"
            onChange={(e) => setBlock(e.target.value)}
            onMouseDown={saveSelection}
            aria-label="Paragraph style"
          >
            <option value="p">Normal text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="blockquote">Quote</option>
            <option value="pre">Code block</option>
          </select>
          <select
            className="docs-tb-select min-w-[126px]"
            value={fontFamily}
            onChange={(e) => setFont(e.target.value)}
            onMouseDown={saveSelection}
            aria-label="Font family"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f.label} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select
            className="docs-tb-select w-[64px]"
            value={fontSize}
            onChange={(e) => setFontSizePx(e.target.value)}
            onMouseDown={saveSelection}
            aria-label="Font size"
          >
            {FONT_SIZES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <span className="docs-tb-sep" />
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')} title="Bold (⌘B)"><Bold size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')} title="Italic (⌘I)"><Italic size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')} title="Underline (⌘U)"><Underline size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('strikeThrough')} title="Strikethrough"><Strikethrough size={15} /></button>
          <label className="docs-color-btn" title="Text color" onMouseDown={saveSelection}>
            <Palette size={15} />
            <input type="color" defaultValue="#202020" onChange={(e) => exec('foreColor', monoColor(e.target.value) || e.target.value)} aria-label="Text color" />
          </label>
          <label className="docs-color-btn" title="Highlight color" onMouseDown={saveSelection}>
            <Highlighter size={15} />
            <input type="color" defaultValue="#e0e0e0" onChange={(e) => exec('hiliteColor', monoColor(e.target.value) || e.target.value)} aria-label="Highlight color" />
          </label>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('removeFormat')} title="Clear formatting"><Eraser size={15} /></button>
          <span className="docs-tb-sep" />
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')} title="Bulleted list"><List size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertOrderedList')} title="Numbered list"><ListOrdered size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('outdent')} title="Decrease indent">⇤</button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('indent')} title="Increase indent">⇥</button>
          <span className="docs-tb-sep" />
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyLeft')} title="Align left"><AlignLeft size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyCenter')} title="Align center"><AlignCenter size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyRight')} title="Align right"><AlignRight size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('justifyFull')} title="Justify"><AlignJustify size={15} /></button>
          <select
            className="docs-tb-select w-[72px]"
            value={lineHeight}
            onChange={(e) => applyLineHeight(Number(e.target.value))}
            onMouseDown={saveSelection}
            aria-label="Line spacing"
          >
            <option value={1.2}>1.0</option>
            <option value={1.4}>1.15</option>
            <option value={1.6}>1.3</option>
            <option value={2}>2.0</option>
          </select>
          <span className="docs-tb-sep" />
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => setLinkOpen((v) => !v)} title="Insert link (⌘K)"><Link2 size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={startComment} title="Add comment (⌘M)"><MessageSquare size={15} /></button>
          <button type="button" className={`${toolbarBtn} ${findOpen ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setFindOpen((v) => !v)} title="Find and replace (⌘F)"><Search size={15} /></button>
          <button type="button" className={toolbarBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => downloadFile('doc')} title="Download"><Download size={15} /></button>
          <span className="ml-auto hidden items-center gap-1 pr-1 text-[11px] text-ink-faint sm:flex">
            <span>{report.stats.words} words</span>
            <span>·</span>
            <span>{report.stats.readingTimeMin} min read</span>
          </span>
        </div>

        {/* Contextual bars */}
        {linkOpen && (
          <div className="docs-context-bar">
            <Link2 size={14} />
            <input
              autoFocus
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyLink(); }}
              placeholder="Paste or type a URL, then press Enter"
              className="docs-context-input"
            />
            <button type="button" className="docs-mini-btn is-primary" onClick={applyLink}>Apply</button>
            <button type="button" className="docs-icon-btn" onClick={() => setLinkOpen(false)} aria-label="Close link bar"><X size={14} /></button>
          </div>
        )}
        {findOpen && (
          <div className="docs-context-bar">
            <Search size={14} />
            <input
              autoFocus
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') findNext(); }}
              placeholder="Find in document"
              className="docs-context-input !max-w-[190px]"
            />
            <span className="text-[11px] text-ink-faint">{matchCount} match{matchCount === 1 ? '' : 'es'}</span>
            <input
              value={replaceWith}
              onChange={(e) => setReplaceWith(e.target.value)}
              placeholder="Replace with"
              className="docs-context-input !max-w-[170px]"
            />
            <button type="button" className="docs-mini-btn" onClick={findNext}>Next</button>
            <button type="button" className="docs-mini-btn" onClick={replaceOne}>Replace</button>
            <button type="button" className="docs-mini-btn is-primary" onClick={replaceAll}>Replace all</button>
            <button type="button" className="docs-icon-btn" onClick={() => setFindOpen(false)} aria-label="Close find bar"><X size={14} /></button>
          </div>
        )}

        {/* Workspace */}
        <div className="docs-workspace flex min-h-0 flex-1">
          {outlineOpen && (
            <aside className="docs-outline docs-side hidden w-[212px] shrink-0 flex-col p-3 xl:flex">
              <div className="flex items-center justify-between px-1 pb-2">
                <span className="eyebrow">Document outline</span>
                <button type="button" className="docs-icon-btn !h-6 !w-6" onClick={() => setOutlineOpen(false)} aria-label="Hide outline"><X size={12} /></button>
              </div>
              {headings.length === 0 ? (
                <p className="px-1 text-[11.5px] leading-relaxed text-ink-faint">Headings you add with Heading 1–3 will appear here for quick navigation.</p>
              ) : (
                <nav className="space-y-0.5 overflow-y-auto thin-scroll">
                  {headings.map((h) => (
                    <button
                      key={`${h.idx}-${h.text}`}
                      type="button"
                      onClick={() => scrollToHeading(h.idx)}
                      className={`docs-outline-item level-${h.level}`}
                    >
                      {h.text}
                    </button>
                  ))}
                </nav>
              )}
              <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="eyebrow">Writing score</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="display text-[24px] leading-none" style={{ color: scoreInfo.color }}>{report.score}</span>
                  <span className="text-[11px] font-semibold" style={{ color: scoreInfo.color }}>{scoreInfo.label}</span>
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-ink-faint">{report.stats.words} words · {report.stats.sentences} sentences · readability {report.stats.readability}</div>
              </div>
              <div className="mt-auto space-y-1 pt-3">
                <button type="button" className="docs-side-link" onClick={() => setTemplateOpen(true)}><Plus size={13} /> New from template</button>
                <button type="button" className="docs-side-link" onClick={() => setWordCountOpen(true)}><FileText size={13} /> Word count</button>
              </div>
            </aside>
          )}

          <div ref={wrapRef} className="docs-canvas flex-1 overflow-auto">
            <div
              ref={pageRef}
              className="docs-page-wrap"
              style={{ zoom: (zoom / 100) as unknown as number }}
            >
              <div
                ref={editorRef}
                className="docs-page-sheet doc-nav-target"
                contentEditable
                suppressContentEditableWarning
                spellCheck
                role="textbox"
                aria-multiline="true"
                aria-label="Document body"
                style={{ fontFamily, lineHeight }}
                onInput={() => {
                  markDirty();
                  syncFromEditor();
                }}
                onKeyUp={saveSelection}
                onMouseUp={saveSelection}
                onBlur={saveSelection}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                    e.preventDefault();
                    saveSelection();
                    setLinkOpen(true);
                  }
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'm') {
                    e.preventDefault();
                    startComment();
                  }
                }}
              />
              {(checkPhase === 'scanning' || checkPhase === 'applying') && (
                <div className={`docs-scan-overlay ${checkPhase === 'applying' ? 'is-applying' : ''}`} aria-hidden="true">
                  <span className="docs-scan-beam" />
                </div>
              )}
              <div className="docs-page-footer">
                <span>{title || 'Untitled document'} · Samhita Docs</span>
                <span>Page 1</span>
              </div>
            </div>
          </div>

          {panelOpen && (
            <aside className="docs-side docs-panel flex w-[330px] max-w-[86vw] shrink-0 flex-col">
              <div className="flex items-center gap-1 border-b border-white/10 px-3 py-2">
                <button
                  type="button"
                  className={`docs-panel-tab ${panel === 'grammar' ? 'is-active' : ''}`}
                  onClick={() => setPanel('grammar')}
                >
                  <Sparkles size={13} /> Writing
                </button>
                <button
                  type="button"
                  className={`docs-panel-tab ${panel === 'comments' ? 'is-active' : ''}`}
                  onClick={() => setPanel('comments')}
                >
                  <MessageSquare size={13} /> Comments {openIssues > 0 ? `(${openIssues})` : ''}
                </button>
                <button type="button" className="docs-icon-btn ml-auto !h-7 !w-7" onClick={() => setPanelOpen(false)} aria-label="Close side panel">
                  <X size={14} />
                </button>
              </div>

              {panel === 'grammar' ? checkPhase === 'scanning' ? (
                <div className="docs-panel-body thin-scroll docs-loading-panel" aria-live="polite" aria-busy="true">
                  <div className="docs-loading-head">
                    <span className="docs-loading-orb"><Sparkles size={15} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="eyebrow">AI writing check</div>
                      <div className="docs-loading-title">
                        {CHECK_STEPS[Math.min(scanStep, CHECK_STEPS.length - 1)].label}
                        <span className="docs-btn-dots"><i /><i /><i /></span>
                      </div>
                    </div>
                  </div>
                  <div className="docs-loading-track"><span /></div>
                  <div className="docs-loading-steps">
                    {CHECK_STEPS.map((s, i) => (
                      <div
                        key={s.label}
                        className={`docs-loading-step ${i < scanStep ? 'is-done' : ''} ${i === scanStep ? 'is-active' : ''}`}
                      >
                        <span className="docs-loading-step-dot">
                          {i < scanStep ? <Check size={10} /> : i + 1}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11.5px] font-semibold text-ink">{s.label}</span>
                          <span className="block text-[10.5px] text-ink-faint">{s.detail}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="docs-score-card mt-3">
                    <div className="docs-skeleton !h-[72px] !w-[72px] !rounded-full" />
                    <div className="min-w-0 flex-1">
                      <div className="docs-skeleton h-3 w-24" />
                      <div className="docs-skeleton mt-2 h-5 w-32" />
                      <div className="docs-skeleton mt-2 h-2.5 w-full" />
                      <div className="docs-skeleton mt-1.5 h-2.5 w-3/4" />
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    {CHECK_STEPS.map((s, i) => (
                      <div key={s.label} className="docs-skeleton !h-[58px] !rounded-[13px]" style={{ animationDelay: `${i * 110}ms` }} />
                    ))}
                  </div>
                  <div className="mt-3 space-y-2">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="docs-skeleton !h-[86px] !rounded-2xl" style={{ animationDelay: `${i * 130}ms` }} />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="docs-panel-body thin-scroll">
                  {/* Live analysis status */}
                  <div className="docs-analysis-strip">
                    <span className={`docs-analysis-live ${liveChecking && checkPhase !== 'applying' ? 'is-on' : ''}`}>
                      <span className="docs-analysis-dot" />
                      {checkPhase === 'applying' ? 'Applying fixes…' : liveChecking ? 'Re-checking as you type…' : 'Suggestions update live as you type'}
                    </span>
                    <button
                      type="button"
                      className="docs-analysis-recheck"
                      onClick={() => runCheck(false)}
                      disabled={checkPhase === 'applying'}
                      title="Re-run the writing check"
                    >
                      <RefreshCw size={11} /> Re-check
                    </button>
                  </div>
                  <div className={`docs-ai-row ${aiMeta.status === 'ok' ? 'is-ai' : aiMeta.status === 'fallback' ? 'is-fallback' : ''}`}>
                    <span className="docs-ai-badge">
                      {aiMeta.status === 'loading' ? (
                        <><span className="docs-btn-spinner" /> AI analysis running…</>
                      ) : aiMeta.status === 'ok' ? (
                        <><Sparkles size={10} /> AI · {providerLabel(aiMeta.provider)} · {aiMeta.model}</>
                      ) : aiMeta.status === 'fallback' ? (
                        <>Local rules · AI unavailable</>
                      ) : (
                        <>Local rules</>
                      )}
                    </span>
                    {aiMeta.status === 'ok' && aiMeta.latencyMs > 0 && (
                      <span className="docs-ai-latency">{(aiMeta.latencyMs / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                  {aiMeta.notice && aiMeta.status !== 'ok' && (
                    <div className="docs-ai-notice" role="status">{aiMeta.notice}</div>
                  )}
                  {checkPhase === 'applying' && (
                    <div className="docs-applying-bar" role="status">
                      <span className="docs-btn-dots"><i /><i /><i /></span>
                      <span>Applying grammar and clarity fixes</span>
                      <span className="docs-applying-track"><i /></span>
                    </div>
                  )}
                  {/* Score card */}
                  <div className="docs-score-card">
                    <div className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
                      <svg width="72" height="72" className="-rotate-90">
                        <circle cx="36" cy="36" r="30" fill="none" stroke="rgba(32, 32, 32, 0.1)" strokeWidth="7" />
                        <circle
                          className="docs-score-ring"
                          cx="36" cy="36" r="30" fill="none"
                          stroke={scoreInfo.color}
                          strokeWidth="7"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 30}
                          strokeDashoffset={2 * Math.PI * 30 * (1 - report.score / 100)}
                          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22,1,0.36,1), stroke 300ms ease' }}
                        />
                      </svg>
                      <span className="display absolute text-[23px] leading-none" style={{ color: scoreInfo.color }}>{report.score}</span>
                    </div>
                    <div className="min-w-0">
                      <div className="eyebrow">{aiMeta.status === 'ok' ? 'AI writing check' : 'Grammarly-style check'}</div>
                      <div className="display mt-0.5 text-[21px] leading-tight" style={{ color: scoreInfo.color }}>{scoreInfo.label}</div>
                      <p className="mt-1 text-[11.5px] leading-snug text-ink-soft">
                        {visibleIssues.length === 0
                          ? 'No writing issues found. Your draft reads cleanly.'
                          : `${visibleIssues.length} suggestion${visibleIssues.length === 1 ? '' : 's'} across correctness, clarity, engagement and delivery.`}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    {(['Correctness', 'Clarity', 'Engagement', 'Delivery'] as IssueCategory[]).map((cat) => {
                      const n = visibleIssues.filter((i) => i.category === cat).length;
                      const active = focusCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setFocusCategory(active ? 'all' : cat)}
                          className={`docs-cat-pill ${active ? 'is-active' : ''}`}
                          title={`Filter by ${cat}`}
                        >
                          <span className="text-[15px] font-semibold leading-none" style={{ color: CATEGORY_COLOR[cat] }}>{n}</span>
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button type="button" className="docs-fixall-btn flex-1" onClick={fixAll} disabled={fixableCount === 0 || checkPhase === 'applying'}>
                      {checkPhase === 'applying' ? (
                        <>
                          <span className="docs-btn-spinner" /> Applying…
                        </>
                      ) : (
                        <>
                          <Sparkles size={13} /> Fix all ({fixableCount})
                        </>
                      )}
                    </button>
                    <button type="button" className="docs-mini-btn" onClick={() => { setDismissed(new Set()); setFocusCategory('all'); }}>
                      Reset
                    </button>
                  </div>

                  <div className="mt-3 space-y-2">
                    {(showAllIssues ? visibleIssues : visibleIssues.slice(0, 8)).map((issue, idx) => (
                      <article key={issue.id} className="docs-issue" style={{ animationDelay: `${Math.min(idx, 6) * 35}ms` }}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <span className="docs-issue-cat" style={{ color: CATEGORY_COLOR[issue.category], borderColor: `${CATEGORY_COLOR[issue.category]}33`, background: `${CATEGORY_COLOR[issue.category]}14` }}>
                              {issue.category}
                            </span>
                            {issue.source === 'ai' && (
                              <span className="docs-issue-source" title="Suggested by the AI writing model">
                                <Sparkles size={9} /> AI
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            className="docs-icon-btn !h-6 !w-6"
                            onClick={() => setDismissed((prev) => new Set(prev).add(issue.id))}
                            title="Dismiss suggestion"
                            aria-label="Dismiss suggestion"
                          >
                            <X size={12} />
                          </button>
                        </div>
                        <button type="button" className="mt-1.5 block w-full text-left" onClick={() => locateIssue(issue)}>
                          <div className="text-[12.5px] font-semibold leading-snug text-ink">{issue.message}</div>
                          <div className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">{issue.explanation}</div>
                        </button>
                        {issue.fixable && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="docs-diff-old">{issue.original.length > 34 ? `${issue.original.slice(0, 34)}…` : issue.original || '(space)'}</span>
                            <span className="text-ink-faint">→</span>
                            <span className="docs-diff-new">{issue.replacement || '(remove)'}</span>
                            <button
                              type="button"
                              className="docs-fix-btn ml-auto"
                              onClick={() => applyWithAnimation(issue)}
                              disabled={fixingId === issue.id}
                            >
                              {fixingId === issue.id ? <span className="docs-btn-spinner" /> : <Check size={12} />}
                              {fixingId === issue.id ? 'Fixing' : 'Fix'}
                            </button>
                          </div>
                        )}
                        {!issue.fixable && (
                          <div className="mt-2 text-[10.5px] italic text-ink-faint">Manual revision suggested — select the text and rewrite it.</div>
                        )}
                      </article>
                    ))}
                    {visibleIssues.length === 0 && (
                      <div className="rounded-2xl border border-moss/25 bg-moss/5 p-4 text-center">
                        <Check size={18} className="mx-auto text-moss" />
                        <div className="mt-1.5 text-[12.5px] font-semibold text-moss">Clean draft</div>
                        <div className="mt-0.5 text-[11.5px] text-ink-soft">Keep writing — suggestions appear as you type.</div>
                      </div>
                    )}
                    {visibleIssues.length > 8 && (
                      <button type="button" className="w-full rounded-full border border-white/11 bg-white/[0.05] py-1.5 text-[11.5px] font-semibold text-ink-soft hover:bg-white/[0.08]" onClick={() => setShowAllIssues((v) => !v)}>
                        {showAllIssues ? 'Show fewer suggestions' : `Show all ${visibleIssues.length} suggestions`}
                      </button>
                    )}
                  </div>

                  <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                    <div className="eyebrow">Readability snapshot</div>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px] text-ink-soft">
                      <span className="flex justify-between gap-2"><span>Words</span><strong>{report.stats.words}</strong></span>
                      <span className="flex justify-between gap-2"><span>Characters</span><strong>{report.stats.chars}</strong></span>
                      <span className="flex justify-between gap-2"><span>Sentences</span><strong>{report.stats.sentences}</strong></span>
                      <span className="flex justify-between gap-2"><span>Paragraphs</span><strong>{report.stats.paragraphs}</strong></span>
                      <span className="flex justify-between gap-2"><span>Avg sentence</span><strong>{report.stats.avgSentence}w</strong></span>
                      <span className="flex justify-between gap-2"><span>Reading time</span><strong>{report.stats.readingTimeMin} min</strong></span>
                      <span className="flex justify-between gap-2"><span>Passive voice</span><strong>{report.stats.passiveCount}</strong></span>
                      <span className="flex justify-between gap-2"><span>Readability</span><strong>{report.stats.readability}</strong></span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="docs-panel-body thin-scroll">
                  {commentOpen && (
                    <div className="docs-comment-composer">
                      <div className="eyebrow">New comment</div>
                      {commentQuote && <blockquote className="mt-1.5 border-l-2 border-[#3b3b3b]/40 pl-2 text-[11.5px] italic text-ink-soft">“{commentQuote}”</blockquote>}
                      <textarea
                        autoFocus
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        rows={3}
                        placeholder="Leave a note for the team…"
                        className="input mt-2 !rounded-xl text-[12px]"
                        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submitComment(); }}
                      />
                      <div className="mt-2 flex justify-end gap-1.5">
                        <button type="button" className="docs-mini-btn" onClick={() => { setCommentOpen(false); setCommentText(''); setCommentQuote(''); }}>Cancel</button>
                        <button type="button" className="docs-mini-btn is-primary" onClick={submitComment} disabled={!commentText.trim()}>Post comment</button>
                      </div>
                    </div>
                  )}
                  {!commentOpen && (
                    <button type="button" className="docs-fixall-btn w-full" onClick={startComment}>
                      <MessageSquare size={13} /> Add a comment on selected text
                    </button>
                  )}
                  <div className="mt-3 space-y-2.5">
                    {comments.map((c) => (
                      <article key={c.id} className={`docs-comment ${c.resolved ? 'is-resolved' : ''}`}>
                        {c.quote && (
                          <button type="button" className="block w-full border-l-2 border-ochre/50 pl-2 text-left text-[11.5px] italic text-ink-soft hover:text-ink" onClick={() => locateComment(c)}>
                            “{c.quote.length > 90 ? `${c.quote.slice(0, 90)}…` : c.quote}”
                          </button>
                        )}
                        <div className="mt-2 flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#3b3b3b] to-[#5e5e5e] text-[10px] font-semibold text-white">{c.author.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
                          <span className="text-[11.5px] font-semibold">{c.author}</span>
                          <span className="text-[10.5px] text-ink-faint">{new Date(c.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{c.body}</p>
                        <div className="mt-2 flex items-center gap-1.5">
                          <button type="button" className="docs-mini-btn" onClick={() => locateComment(c)}>Locate</button>
                          <button type="button" className="docs-mini-btn" onClick={() => toggleResolve(c)}>{c.resolved ? 'Reopen' : 'Resolve'}</button>
                          <button type="button" className="docs-icon-btn ml-auto !h-7 !w-7" onClick={() => deleteComment(c)} title="Delete comment" aria-label="Delete comment"><X size={12} /></button>
                        </div>
                      </article>
                    ))}
                    {comments.length === 0 && (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center text-[12px] text-ink-faint">
                        No comments yet. Select text in the document and click the comment icon.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* Grammarly-style floating writing assistant */}
      <div className={`docs-orb-wrap ${orbOpen ? 'is-open' : ''}`}>
        {orbOpen && (
          <div className="docs-assistant-card" role="status" aria-live="polite">
            <div className="docs-assistant-head">
              <span className={`docs-card-orb ${orbBusy ? 'is-busy' : ''}`}>
                <Sparkles size={13} />
              </span>
              <span className="docs-assistant-title">Writing assistant</span>
              <span className={`docs-assistant-pill ${orbBusy ? 'is-busy' : checkPhase === 'done' ? 'is-done' : ''}`}>
                {checkPhase === 'scanning'
                  ? 'Checking'
                  : checkPhase === 'applying'
                    ? 'Applying'
                    : checkPhase === 'done'
                      ? 'Complete'
                      : liveChecking
                        ? 'Live'
                        : 'Ready'}
              </span>
              <button
                type="button"
                className="docs-icon-btn ml-auto !h-6 !w-6"
                onClick={() => setOrbOpen(false)}
                aria-label="Close writing assistant"
              >
                <X size={12} />
              </button>
            </div>

            {checkPhase === 'scanning' && (
              <>
                <div className="docs-assistant-line">
                  <span>{CHECK_STEPS[Math.min(scanStep, CHECK_STEPS.length - 1)].label}</span>
                  <span className="docs-btn-dots" aria-hidden="true"><i /><i /><i /></span>
                </div>
                <div className="docs-loading-track"><span /></div>
                <div className="docs-assistant-steps">
                  {CHECK_STEPS.map((s, i) => (
                    <div
                      key={s.label}
                      className={`docs-assistant-step ${i < scanStep ? 'is-done' : ''} ${i === scanStep ? 'is-active' : ''}`}
                    >
                      <span className="docs-assistant-step-dot">
                        {i < scanStep ? <Check size={9} /> : <span />}
                      </span>
                      <span>{s.label}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {checkPhase === 'applying' && (
              <>
                <div className="docs-assistant-line">
                  <span>Applying grammar &amp; clarity fixes</span>
                  <span className="docs-btn-dots" aria-hidden="true"><i /><i /><i /></span>
                </div>
                <div className="docs-loading-track is-apply"><span /></div>
                <p className="docs-assistant-note">Rewriting sentences and formatting your document…</p>
              </>
            )}

            {(checkPhase === 'done' || (checkPhase === 'idle' && !orbBusy)) && (
              <>
                <div className="docs-assistant-summary">
                  <span className="docs-assistant-score" style={{ color: scoreInfo.color }}>{report.score}</span>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-ink">
                      {visibleIssues.length === 0
                        ? checkPhase === 'done'
                          ? 'Looks clean — nice work!'
                          : scoreInfo.label
                        : `${visibleIssues.length} suggestion${visibleIssues.length === 1 ? '' : 's'} ${checkPhase === 'done' ? 'ready' : 'found'}`}
                    </div>
                    <div className="text-[11px] leading-snug text-ink-soft">
                      {visibleIssues.length === 0
                        ? 'No writing issues found in this draft.'
                        : `${visibleIssues.filter((i) => i.fixable).length} can be fixed automatically.`}
                    </div>
                  </div>
                </div>
                <div className="docs-assistant-actions">
                  <button
                    type="button"
                    className="docs-mini-btn is-primary"
                    onClick={() => {
                      setPanel('grammar');
                      setPanelOpen(true);
                    }}
                  >
                    Review suggestions
                  </button>
                  {visibleIssues.some((i) => i.fixable) && (
                    <button type="button" className="docs-mini-btn" onClick={fixAll}>
                      Fix all ({visibleIssues.filter((i) => i.fixable).length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="docs-icon-btn ml-auto !h-7 !w-7"
                    onClick={() => runCheck(false)}
                    title="Run check again"
                    aria-label="Run check again"
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        <button
          type="button"
          className={`docs-orb ${checkPhase === 'scanning' ? 'is-scanning' : ''} ${checkPhase === 'applying' ? 'is-applying' : ''} ${liveChecking && !orbBusy ? 'is-live' : ''}`}
          onClick={() => {
            if (orbOpen && checkPhase === 'idle') {
              setOrbOpen(false);
              return;
            }
            runCheck(false);
          }}
          aria-label="Open writing assistant and check writing"
          aria-expanded={orbOpen}
        >
          <span className="docs-orb-ring" aria-hidden="true" />
          <Sparkles size={22} />
          <span className={`docs-orb-badge ${orbBusy ? 'is-busy' : visibleIssues.length === 0 ? 'is-clean' : ''}`}>
            {orbBusy ? (
              <span className="docs-btn-spinner" />
            ) : visibleIssues.length === 0 ? (
              <Check size={12} />
            ) : (
              visibleIssues.length
            )}
          </span>
          <span className="docs-orb-tip">
            {checkPhase === 'applying' ? 'Applying fixes…' : checkPhase === 'scanning' ? 'Checking writing…' : 'Check writing'}
          </span>
        </button>
      </div>

      {/* Word count dialog */}
      {wordCountOpen && (
        <div className="docs-modal-backdrop" role="dialog" aria-modal="true" aria-label="Word count" onClick={() => setWordCountOpen(false)}>
          <div className="docs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="display text-[22px]">Word count</h2>
              <button type="button" className="docs-icon-btn" onClick={() => setWordCountOpen(false)} aria-label="Close"><X size={15} /></button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {[
                ['Words', report.stats.words],
                ['Characters', report.stats.chars],
                ['Sentences', report.stats.sentences],
                ['Paragraphs', report.stats.paragraphs],
                ['Avg. sentence', `${report.stats.avgSentence} words`],
                ['Reading time', `${report.stats.readingTimeMin} min`],
                ['Readability', `${report.stats.readability} / 100`],
                ['Passive constructions', report.stats.passiveCount],
              ].map(([label, val]) => (
                <div key={String(label)} className="docs-stat">
                  <div className="eyebrow">{label}</div>
                  <div className="display mt-1 text-[22px] leading-none">{val}</div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-[11.5px] leading-relaxed text-ink-faint">
              Readability follows the Flesch reading-ease scale. Higher scores mean plainer prose — legal drafting usually lands between 30 and 50.
            </p>
          </div>
        </div>
      )}

      {/* Template picker */}
      {templateOpen && (
        <div className="docs-modal-backdrop" role="dialog" aria-modal="true" aria-label="New from template" onClick={() => setTemplateOpen(false)}>
          <div className="docs-modal !max-w-[620px]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="display text-[22px]">Start a new document</h2>
                <p className="mt-0.5 text-[12px] text-ink-faint">Loading a template replaces the current editor contents (your last autosave is overwritten).</p>
              </div>
              <button type="button" className="docs-icon-btn" onClick={() => setTemplateOpen(false)} aria-label="Close"><X size={15} /></button>
            </div>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {TEMPLATES.map((tpl) => (
                <button key={tpl.id} type="button" className="docs-template-card" onClick={() => loadTemplate(tpl)}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.08] text-[#d0d0d0] shadow-sm"><FileText size={17} /></span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-ink">{tpl.name}</span>
                    <span className="mt-0.5 block text-[11.5px] text-ink-faint">{tpl.desc}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
