'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { gsap } from 'gsap';
import { AppShell } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { API_BASE, api, getToken, type ApiFailure } from '@/lib/api';
import { useSamhita } from '@/lib/store';

type ModeId = 'normal' | 'thinking' | 'research';
const MODE_IDS: ModeId[] = ['normal', 'thinking', 'research'];
const safeMode = (v: unknown): ModeId => (MODE_IDS.includes(v as ModeId) ? (v as ModeId) : 'normal');
type WebSearch = 'auto' | 'on' | 'off';

type AssistantModel = {
  id: string;
  provider: string;
  provider_label: string;
  model: string;
  label: string;
  description: string;
  requires_key: boolean;
  configured: boolean;
  allowed: boolean;
  available: boolean;
  is_default?: boolean;
};
type AssistantMode = { id: ModeId; label: string; description: string };
type WebSearchOption = { id: WebSearch; label: string; description: string };
type Catalog = {
  models: AssistantModel[];
  modes: AssistantMode[];
  web_search_options: WebSearchOption[];
  default_model: string;
  default_mode: ModeId;
  default_web_search: WebSearch;
  note?: string;
};

type Source = { title: string; url: string; snippet: string };
type AgentAction = { tool: string; args?: Record<string, unknown>; status?: string; result?: string; workspace?: unknown };

type ChatMsg = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  thinkingOpen?: boolean;
  provider?: string;
  model?: string;
  requestedProvider?: string;
  mode?: ModeId;
  fallback?: boolean;
  notice?: string | null;
  sources?: Source[];
  searchQuery?: string;
  searchStatus?: 'pending' | 'searching' | 'done' | 'empty' | 'skipped';
  searchNotice?: string | null;
  streaming?: boolean;
  error?: string | null;
  actions?: AgentAction[];
};

type StoredMsg = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  provider?: string;
  model?: string;
  requestedProvider?: string;
  mode?: ModeId;
  fallback?: boolean;
  notice?: string | null;
  sources?: Source[];
  searchQuery?: string;
  error?: string | null;
  actions?: AgentAction[];
};

type AssistantSession = {
  id: string;
  title: string;
  modelId: string;
  mode: ModeId;
  updatedAt: number;
  messages: StoredMsg[];
};

const SESSIONS_KEY = 'samhita_assistant_sessions_v1';
const ACTIVE_KEY = 'samhita_assistant_active_v1';

const CATEGORY_COLOR: Record<ModeId, string> = {
  normal: '#3b3b3b',
  thinking: '#5a5a5a',
  research: '#686868',
};

const MODE_ICON: Record<ModeId, (p: { size?: number; className?: string }) => React.ReactElement> = {
  normal: Icon.Sparkle,
  thinking: Icon.Clock,
  research: Icon.Globe,
};

const FALLBACK_CATALOG: Catalog = {
  models: [
    {
      id: 'demo:samhita-demo-v1', provider: 'demo', provider_label: 'Demo engine (local)', model: 'samhita-demo-v1',
      label: 'Samhita Demo', description: 'Local deterministic engine · no API key needed', requires_key: false,
      configured: true, allowed: true, available: true,
    },
  ],
  modes: [
    { id: 'normal', label: 'Normal', description: 'Direct answers for everyday drafting and questions.' },
    { id: 'thinking', label: 'Thinking', description: 'Shows a reasoning trace before the final answer.' },
    { id: 'research', label: 'Research', description: 'Searches the live web with DuckDuckGo and cites sources.' },
  ],
  web_search_options: [
    { id: 'auto', label: 'Auto', description: 'Search when the question looks time-sensitive or lookup-based.' },
    { id: 'on', label: 'On', description: 'Always ground the answer with live web results.' },
    { id: 'off', label: 'Off', description: 'Answer without searching the web.' },
  ],
  default_model: 'demo:samhita-demo-v1',
  default_mode: 'normal',
  default_web_search: 'auto',
};

const SUGGESTIONS: { label: string; prompt: string; mode?: ModeId }[] = [
  { label: 'Create a checklist document', prompt: 'Create a document titled Due Diligence Checklist in Sahyadri acquisition with content: Confirm corporate approvals and title.' },
  { label: 'Log a matter note', prompt: 'Add a note to Sahyadri acquisition: Client call scheduled for Monday' },
  { label: 'Open an Archive book', prompt: 'Open the book called The Indian Contract Act in the archive' },
  { label: 'Open Merge Studio', prompt: 'Open Merge Studio for Sahyadri acquisition' },
  { label: 'Research a question', prompt: 'Research consideration under Indian contract law', mode: 'research' },
];

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function timeLabel(ts: number) {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function toStored(m: ChatMsg): StoredMsg {
  return {
    id: m.id, role: m.role, content: m.content, reasoning: m.reasoning, provider: m.provider, model: m.model, actions: m.actions,
    requestedProvider: m.requestedProvider, mode: m.mode, fallback: m.fallback, notice: m.notice,
    sources: m.sources, searchQuery: m.searchQuery, error: m.error,
  };
}

function loadSessions(): AssistantSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages)) as AssistantSession[];
  } catch {
    return [];
  }
}

// ---- Lightweight markdown rendering with clickable citations ----------------

function renderInline(text: string, sources?: Source[]) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\]|https?:\/\/[^\s)]+)/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (tok.startsWith('**') && tok.endsWith('**')) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`')) {
      return <code key={i} className="as-inline-code">{tok.slice(1, -1)}</code>;
    }
    const cite = /^\[(\d+)\]$/.exec(tok);
    if (cite) {
      const idx = Number(cite[1]) - 1;
      const src = sources?.[idx];
      if (src) {
        return (
          <a key={i} className="as-cite" href={src.url} target="_blank" rel="noreferrer noopener" title={src.title}>
            [{idx + 1}]
          </a>
        );
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>;
    }
    if (/^https?:\/\//.test(tok)) {
      const known = sources?.some((s) => s.url === tok);
      return (
        <a key={i} className="as-link" href={tok} target="_blank" rel="noreferrer noopener">
          {known ? hostOf(tok) : tok}
        </a>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function renderBlocks(content: string, sources?: Source[]) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(
        <pre key={`c${key++}`} className="as-pre">
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    if (/^\s*([•\-*])\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && ((ordered && /^\s*\d+[.)]\s+/.test(lines[i])) || (!ordered && /^\s*([•\-*])\s+/.test(lines[i])))) {
        items.push(lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*([•\-*])\s+/, ''));
        i += 1;
      }
      const ListTag = ordered ? 'ol' : 'ul';
      out.push(
        <ListTag key={`l${key++}`} className={ordered ? 'as-ol' : 'as-ul'}>
          {items.map((it, n) => (
            <li key={n}>{renderInline(it, sources)}</li>
          ))}
        </ListTag>,
      );
      continue;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      out.push(
        <div key={`h${key++}`} className={`as-heading level-${heading[1].length}`}>
          {renderInline(heading[2], sources)}
        </div>,
      );
      i += 1;
      continue;
    }
    const para: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^\s*([•\-*])\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^#{1,3}\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    out.push(
      <p key={`p${key++}`} className="as-p">
        {para.map((pl, n) => (
          <React.Fragment key={n}>
            {n > 0 && <br />}
            {renderInline(pl, sources)}
          </React.Fragment>
        ))}
      </p>,
    );
  }
  return out;
}

// ---- Page -------------------------------------------------------------------

function AssistantInner() {
  const { user, ready, myMatters, backendOnline, toast, state, createDocument, appendTextToDoc, logActivity, refreshWorkspace } = useSamhita();
  const router = useRouter();
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [catalog, setCatalog] = useState<Catalog>(FALLBACK_CATALOG);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [modelId, setModelId] = useState('demo:samhita-demo-v1');
  const [mode, setMode] = useState<ModeId>('normal');
  const [webSearch, setWebSearch] = useState<WebSearch>('auto');
  const [matterId, setMatterId] = useState('');
  const [incognito, setIncognito] = useState(false);

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [sessions, setSessions] = useState<AssistantSession[]>([]);
  const [activeId, setActiveId] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const modelIdRef = useRef(modelId);
  const modeRef = useRef(mode);
  const incognitoRef = useRef(incognito);
  const activeIdRef = useRef('');
  const messagesRef = useRef<ChatMsg[]>([]);

  useEffect(() => { modelIdRef.current = modelId; }, [modelId]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { incognitoRef.current = incognito; }, [incognito]);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);

  const matters = useMemo(() => (ready ? myMatters() : []), [ready, myMatters]);
  const activeMatter = matters.find((m) => m.id === matterId) || null;
  const currentModel = catalog.models.find((m) => m.id === modelId) || catalog.models[0];
  const currentMode = catalog.modes.find((m) => m.id === mode) || catalog.modes[0];
  const currentSearch = catalog.web_search_options.find((o) => o.id === webSearch) || catalog.web_search_options[0];
  const visibleSessions = useMemo(
    () => sessions.filter((s) => s.modelId === modelId).sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions, modelId],
  );
  const modelsByProvider = useMemo(() => {
    const groups: { provider: string; label: string; models: AssistantModel[] }[] = [];
    for (const m of catalog.models) {
      let g = groups.find((x) => x.provider === m.provider);
      if (!g) {
        g = { provider: m.provider, label: m.provider_label, models: [] };
        groups.push(g);
      }
      g.models.push(m);
    }
    return groups;
  }, [catalog.models]);

  // Load catalog + saved sessions.
  useEffect(() => {
    let alive = true;
    setSessions(loadSessions());
    (async () => {
      let cat = FALLBACK_CATALOG;
      try {
        cat = await api<Catalog>('/assistant/models', { silent: true, timeoutMs: 8000 });
      } catch {
        cat = FALLBACK_CATALOG;
      }
      if (!alive) return;
      setCatalog(cat);
      setCatalogLoaded(true);
      const saved = loadSessions();
      setSessions(saved);
      const defaultModel = cat.models.some((m) => m.id === cat.default_model) ? cat.default_model : cat.models[0]?.id || 'demo:samhita-demo-v1';
      setModelId(defaultModel);
      modelIdRef.current = defaultModel;
      setMode(cat.default_mode || 'normal');
      setWebSearch(cat.default_web_search || 'auto');
      // Restore the last active saved session for this model, if any.
      try {
        const active = localStorage.getItem(ACTIVE_KEY);
        const found = active ? saved.find((s) => s.id === active) : null;
        if (found && cat.models.some((m) => m.id === found.modelId)) {
          const restored: ChatMsg[] = found.messages.map((m) => ({ ...m, streaming: false, thinkingOpen: false }));
          // Keep restored chats usable: if the saved model was the demo fallback but a live
          // model is configured, continue on the live model.
          const savedModelOk = cat.models.some((m) => m.id === found.modelId && m.available);
          const preferLive =
            found.modelId.startsWith('demo:') && !defaultModel.startsWith('demo:')
              ? defaultModel
              : savedModelOk
                ? found.modelId
                : defaultModel;
          setMessages(restored);
          setActiveId(found.id);
          activeIdRef.current = found.id;
          setModelId(preferLive);
          modelIdRef.current = preferLive;
          setMode(safeMode(found.mode));
          modeRef.current = found.mode || 'normal';
        }
      } catch {
        /* ignore corrupt active key */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // GSAP entrance.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.as-reveal', { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, stagger: 0.07, ease: 'power3.out', clearProps: 'transform,opacity' });
    }, root);
    return () => ctx.revert();
  }, [catalogLoaded]);

  // Auto-scroll during streaming.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  // Auto-grow composer.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const persistSession = useCallback((list: ChatMsg[], opts?: { sessionId?: string }) => {
    if (incognitoRef.current) return;
    const sid = opts?.sessionId || activeIdRef.current;
    if (!sid) return;
    const stored = list.filter((m) => m.content || m.reasoning || m.error).map(toStored);
    if (stored.length === 0) return;
    const firstUser = list.find((m) => m.role === 'user');
    const title = firstUser ? firstUser.content.replace(/\s+/g, ' ').slice(0, 58) : 'New chat';
    const session: AssistantSession = {
      id: sid, title, modelId: modelIdRef.current, mode: modeRef.current, updatedAt: Date.now(), messages: stored,
    };
    setSessions((prev) => {
      const next = [session, ...prev.filter((s) => s.id !== sid)].slice(0, 80);
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
      } catch {
        /* storage full or private mode */
      }
      return next;
    });
    activeIdRef.current = sid;
    setActiveId(sid);
    try {
      localStorage.setItem(ACTIVE_KEY, sid);
    } catch {
      /* ignore */
    }
  }, []);

  const newChat = useCallback(() => {
    if (sending) abortRef.current?.abort();
    setMessages([]);
    setActiveId('');
    activeIdRef.current = '';
    setInput('');
    setError(null);
    setHistoryOpen(false);
    try {
      localStorage.removeItem(ACTIVE_KEY);
    } catch {
      /* ignore */
    }
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  }, [sending]);

  const openSession = useCallback((s: AssistantSession) => {
    if (sending) abortRef.current?.abort();
    setMessages(s.messages.map((m) => ({ ...m, streaming: false, thinkingOpen: false })));
    setActiveId(s.id);
    activeIdRef.current = s.id;
    setModelId(s.modelId);
    modelIdRef.current = s.modelId;
    setMode(safeMode(s.mode));
    modeRef.current = s.mode || 'normal';
    setError(null);
    setHistoryOpen(false);
    try {
      localStorage.setItem(ACTIVE_KEY, s.id);
    } catch {
      /* ignore */
    }
  }, [sending]);

  const deleteSession = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    if (activeIdRef.current === id) {
      setMessages([]);
      setActiveId('');
      activeIdRef.current = '';
    }
  }, []);

  const clearHistory = useCallback(() => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.modelId !== modelIdRef.current);
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    if (activeIdRef.current) {
      setMessages([]);
      setActiveId('');
      activeIdRef.current = '';
    }
  }, []);

  const changeModel = useCallback((next: string) => {
    if (sending) return;
    setModelId(next);
    modelIdRef.current = next;
    // Switching models starts a fresh conversation saved under the newly chosen model.
    if (messagesRef.current.length > 0) {
      setMessages([]);
      setActiveId('');
      activeIdRef.current = '';
      try {
        localStorage.removeItem(ACTIVE_KEY);
      } catch {
        /* ignore */
      }
    }
  }, [sending]);

  const toggleIncognito = useCallback(() => {
    setIncognito((v) => {
      const next = !v;
      incognitoRef.current = next;
      if (next) {
        // Incognito chats never touch history; start with a clean conversation.
        setMessages([]);
        setActiveId('');
        activeIdRef.current = '';
        try {
          localStorage.removeItem(ACTIVE_KEY);
        } catch {
          /* ignore */
        }
      }
      return next;
    });
  }, []);

  const sendMessage = useCallback(async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || sending) return;
    setInput('');
    setError(null);

    const historyBefore = messagesRef.current;
    const uid = `u-${Date.now().toString(36)}`;
    const aid = `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const userMsg: ChatMsg = { id: uid, role: 'user', content: text };
    let acc: ChatMsg = {
      id: aid, role: 'assistant', content: '', reasoning: '', streaming: true,
      thinkingOpen: false, mode,
    };
    const baseMessages = [...historyBefore, userMsg, { ...acc }];
    setMessages(baseMessages);
    messagesRef.current = baseMessages;

    if (!activeIdRef.current) {
      const sid = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      activeIdRef.current = sid;
      setActiveId(sid);
      if (!incognitoRef.current) {
        try {
          localStorage.setItem(ACTIVE_KEY, sid);
        } catch {
          /* ignore */
        }
      }
    }
    const sidForTurn = activeIdRef.current;
    persistSession([...historyBefore, userMsg], { sessionId: sidForTurn });

    const apiMessages = [...historyBefore, userMsg]
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .filter((m) => m.content.trim().length > 0)
      .slice(-16)
      .map((m) => ({ role: m.role, content: m.content }));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSending(true);

    const updateAcc = (partial: Partial<ChatMsg>) => {
      acc = { ...acc, ...partial };
      setMessages((prev) => prev.map((m) => (m.id === aid ? { ...m, ...partial } : m)));
    };
    const finalize = () => {
      const finalMsg: ChatMsg = { ...acc, streaming: false };
      const all = [...historyBefore, userMsg, finalMsg];
      setMessages(all);
      messagesRef.current = all;
      persistSession(all, { sessionId: sidForTurn });
    };

    // Execute workspace tools returned by the backend agent against browser state.
    const runClientActions = (incoming: AgentAction[]): AgentAction[] => {
      const out: AgentAction[] = [];
      let adminChanged = false;
      const visibleMatters = matters;
      const visibleIds = new Set(visibleMatters.map((m) => m.id));
      const findDoc = (docId?: unknown) => state.files.find((f) => f.id === String(docId || ''));
      const resolveMatterId = (args: Record<string, unknown>) => {
        const rawId = typeof args.matter_id === 'string' ? args.matter_id : '';
        if (rawId && visibleIds.has(rawId)) return rawId;
        if (matterId && visibleIds.has(matterId)) return matterId;
        if (rawId === '' || !rawId) return activeMatter?.id || visibleMatters[0]?.id || '';
        return '';
      };

      for (const rawAction of incoming) {
        const action: AgentAction = { ...rawAction, args: { ...(rawAction.args || {}) } };
        const args = action.args || {};
        if (action.tool.startsWith('admin.')) {
          if (action.status === 'done') adminChanged = true;
          out.push(action);
          continue;
        }
        try {
          switch (action.tool) {
            case 'ui.navigate': {
              const path = String(args.path || '/app');
              const safe = path.startsWith('/') && !path.startsWith('//') && !path.includes('://') ? path : '/app';
              router.push(safe);
              action.status = 'done';
              action.result = `Opened ${safe}`;
              break;
            }
            case 'workspace.open_matter': {
              const mid = resolveMatterId(args);
              if (!mid) throw new Error('No accessible matter found.');
              router.push(`/matter/${mid}`);
              action.status = 'done';
              action.result = `Opened ${visibleMatters.find((m) => m.id === mid)?.name || mid}`;
              break;
            }
            case 'workspace.log_activity': {
              const mid = resolveMatterId(args);
              if (!mid) throw new Error('No accessible matter found.');
              const actionLabel = String(args.action || 'Assistant note').slice(0, 120);
              const detail = String(args.detail || 'Updated by the workspace assistant.').slice(0, 1000);
              logActivity(mid, actionLabel, detail, 'ai', user?.id);
              action.status = 'done';
              action.result = `Logged “${actionLabel}” on ${visibleMatters.find((m) => m.id === mid)?.name || mid}`;
              break;
            }
            case 'docs.create_document': {
              const mid = resolveMatterId(args);
              if (!mid) throw new Error('No accessible matter found.');
              const title = String(args.title || 'Assistant draft').slice(0, 180);
              const content = String(args.content || 'Draft prepared by the Samhita Assistant.').slice(0, 12000);
              const docId = createDocument({ title, matterId: mid, content });
              if (!docId) throw new Error('Could not create the document.');
              action.status = 'done';
              action.result = `Created “${title}” in ${visibleMatters.find((m) => m.id === mid)?.name || mid} (${docId})`;
              break;
            }
            case 'docs.append_text': {
              const docId = String(args.doc_id || '');
              const textToAdd = String(args.text || '').slice(0, 4000);
              if (!docId || !textToAdd) throw new Error('Document and paragraph text are required.');
              const ok = appendTextToDoc(docId, textToAdd);
              if (!ok) throw new Error('Document not found.');
              action.status = 'done';
              action.result = `Appended a paragraph to ${state.files.find((f) => f.id === docId)?.name || docId}`;
              break;
            }
            case 'docs.open': {
              const doc = findDoc(args.doc_id);
              const mid = String(args.matter_id || doc?.matter_id || resolveMatterId({}));
              if (!mid) throw new Error('No accessible matter found.');
              router.push(`/matter/${mid}/editor${doc ? `?doc=${doc.id}` : ''}`);
              action.status = 'done';
              action.result = `Opened ${doc?.name || 'the editor'}`;
              break;
            }
            case 'archive.search': {
              const q = String(args.query || '').slice(0, 160);
              router.push(`/archive?q=${encodeURIComponent(q)}&source=open&libraries=1`);
              action.status = 'done';
              action.result = `Searching the Archive for “${q}”`;
              break;
            }
            case 'archive.open': {
              const q = String(args.query || '').slice(0, 160);
              try { sessionStorage.setItem('samhita_archive_open_query', q); } catch { /* ignore */ }
              router.push(`/archive?q=${encodeURIComponent(q)}&source=open&open=1`);
              action.status = 'done';
              action.result = `Opening the Archive volume matching “${q}”`;
              break;
            }
            case 'atlas.open': {
              const mid = typeof args.matter_id === 'string' && args.matter_id ? args.matter_id : '';
              router.push(mid ? `/atlas?matter=${encodeURIComponent(mid)}` : '/atlas');
              action.status = 'done';
              action.result = mid ? `Opened Atlas on ${visibleMatters.find((m) => m.id === mid)?.name || mid}` : 'Opened the Atlas';
              break;
            }
            case 'merge.open': {
              const mid = resolveMatterId(args);
              if (!mid) throw new Error('No accessible matter found.');
              router.push(`/matter/${mid}/merge${args.doc_id ? `?doc=${encodeURIComponent(String(args.doc_id))}` : ''}`);
              action.status = 'done';
              action.result = `Opened Merge Studio for ${visibleMatters.find((m) => m.id === mid)?.name || mid}`;
              break;
            }
            case 'research.search': {
              const q = String(args.query || '').slice(0, 200);
              const sc = args.scope === 'library' ? 'library' : 'web';
              router.push(`/research?q=${encodeURIComponent(q)}&scope=${sc}`);
              action.status = 'done';
              action.result = `Running a research search for “${q}”`;
              break;
            }
            case 'studio.open': {
              const params = new URLSearchParams();
              if (args.template) params.set('template', String(args.template).slice(0, 80));
              if (args.instruction) params.set('instruction', String(args.instruction).slice(0, 500));
              const qs = params.toString();
              router.push(`/studio${qs ? `?${qs}` : ''}`);
              action.status = 'done';
              action.result = 'Opened Studio';
              break;
            }
            default:
              action.status = 'error';
              action.result = `Unsupported workspace tool: ${action.tool}`;
          }
        } catch (err) {
          action.status = 'error';
          action.result = err instanceof Error ? err.message : 'Action failed.';
        }
        out.push(action);
      }
      if (adminChanged) void refreshWorkspace();
      return out;
    };

    try {
      const token = getToken();
      const context = {
        route: pathname,
        selected_matter_id: matterId || activeMatter?.id || undefined,
        model: mode,
        matters: matters.map((m) => ({ id: m.id, name: m.name, client: m.client })),
        docs: state.files
          .filter((f) => f.kind === 'docx' && !f.archived && matters.some((m) => m.id === f.matter_id))
          .map((f) => ({ id: f.id, name: f.name, matter_id: f.matter_id, rev: f.rev })),
      };
      const res = await fetch(`${API_BASE}/assistant/agent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: apiMessages,
          model: modelIdRef.current,
          context,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        let message = `Request failed (HTTP ${res.status}).`;
        try {
          const j = (await res.json()) as { error?: { code?: string; message?: string }; detail?: { message?: string } | string };
          message = j.error?.message || (typeof j.detail === 'string' ? j.detail : j.detail?.message) || message;
        } catch {
          /* keep default */
        }
        throw new Error(message);
      }
      const data = (await res.json()) as {
        reply?: string; actions?: AgentAction[]; used_llm?: boolean; provider?: string; model?: string;
        fallback?: boolean; notice?: string | null; admin_authenticated?: boolean;
      };
      const executed = runClientActions(Array.isArray(data.actions) ? data.actions : []);
      updateAcc({
        content: String(data.reply || 'Done.'),
        provider: String(data.provider || (data.used_llm ? 'assistant' : 'rules')),
        model: String(data.model || ''),
        requestedProvider: modelIdRef.current.split(':')[0],
        fallback: Boolean(data.fallback),
        notice: data.notice || null,
        actions: executed,
        streaming: false,
      });
      finalize();
    } catch (err) {
      if (ctrl.signal.aborted) {
        updateAcc({ streaming: false, notice: acc.notice || 'Generation stopped.' });
        finalize();
      } else {
        const msg = err instanceof Error ? err.message : 'The assistant could not answer.';
        updateAcc({ streaming: false, error: msg });
        finalize();
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  }, [input, sending, mode, matterId, persistSession, matters, activeMatter, state.files, user, pathname, router, createDocument, appendTextToDoc, logActivity, refreshWorkspace]);

  const stop = () => {
    abortRef.current?.abort();
  };

  const copyMessage = async (m: ChatMsg) => {
    try {
      await navigator.clipboard.writeText(m.content);
      toast({ tone: 'ok', title: 'Copied', body: 'Answer copied to clipboard.' });
    } catch {
      toast({ tone: 'warn', title: 'Could not copy', body: 'Clipboard is unavailable in this browser.' });
    }
  };

  const sendSuggestion = (s: (typeof SUGGESTIONS)[number]) => {
    if (s.mode) {
      setMode(safeMode(s.mode));
      modeRef.current = s.mode;
    }
    void sendMessage(s.prompt);
  };

  const applyMode = (next: ModeId) => {
    setMode(next);
    modeRef.current = next;
  };

  return (
    <div ref={rootRef} className="flex h-[calc(100vh-56px)] min-h-[560px] flex-col">
      {/* Top strip */}
      <header className="as-reveal flex flex-wrap items-center gap-2.5 px-4 py-3 sm:px-6">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#3b3b3b] to-[#5e5e5e] text-white shadow-[0_8px_20px_-6px_rgba(59, 59, 59, 0.7)]">
          <Icon.Sparkle size={17} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="display text-[21px] leading-none">Samhita Assistant</h1>
            <span className="lg-glass-badge"><span className="dot bg-[#838383]" /> Streaming</span>
            {!backendOnline && <span className="lg-glass-badge"><span className="dot bg-ochre" /> Backend offline</span>}
          </div>
          <p className="mt-0.5 hidden text-[11.5px] text-ink-faint sm:block">
            Multi-model chat with thinking traces, live web research and saved sessions.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={`as-toggle ${incognito ? 'is-on' : ''}`}
            onClick={toggleIncognito}
            title={incognito ? 'Incognito is on — chats are not saved' : 'Turn on incognito to keep this chat out of history'}
            aria-pressed={incognito}
          >
            <Icon.Eye size={13} /> Incognito
          </button>
          <button type="button" className="as-toggle lg:hidden" onClick={() => setHistoryOpen((v) => !v)}>
            <Icon.Clock size={13} /> History
          </button>
          <button type="button" className="btn btn-primary !h-8 !px-3.5 !text-[12px]" onClick={newChat}>
            <Icon.Plus size={13} /> New chat
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-0 px-4 pb-4 sm:px-6 sm:pb-5">
        {/* History sidebar */}
        <aside
          className={`as-side as-reveal ${historyOpen ? 'is-open' : ''} lg:flex`}
          aria-label="Chat history"
        >
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="eyebrow">Chat history</span>
            <button
              type="button"
              className="as-link-btn"
              onClick={clearHistory}
              disabled={visibleSessions.length === 0}
              title="Delete saved chats for this model"
            >
              <Icon.Trash size={11} /> Clear
            </button>
          </div>
          <div className="mb-2 truncate px-1 text-[11px] text-ink-faint">
            {currentModel?.provider_label} · {currentModel?.label}
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5 thin-scroll">
            {visibleSessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => openSession(s)}
                className={`as-session ${activeId === s.id ? 'is-active' : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold">{s.title}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-ink-faint">
                    <span>{timeLabel(s.updatedAt)}</span>
                    <span>·</span>
                    <span>{s.messages.length} message{s.messages.length === 1 ? '' : 's'}</span>
                  </span>
                </span>
                <span
                  role="button"
                  tabIndex={0}
                  className="as-session-x"
                  onClick={(e) => deleteSession(s.id, e)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); deleteSession(s.id, e as unknown as React.MouseEvent); } }}
                  title="Delete chat"
                  aria-label={`Delete chat ${s.title}`}
                >
                  <Icon.X size={11} />
                </span>
              </button>
            ))}
            {visibleSessions.length === 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-[11.5px] leading-relaxed text-ink-faint">
                No saved chats for this model yet. Every conversation is stored in this browser, per model.
              </div>
            )}
          </div>
          <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-[10.5px] leading-relaxed text-ink-faint">
            {incognito
              ? 'Incognito is on — new messages will not be saved to history.'
              : 'Sessions are saved locally per model. Use Incognito for off-the-record chats.'}
          </div>
        </aside>

        {/* Chat card */}
        <section className="lg-panel as-reveal flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-3xl">
          {/* Controls */}
          <div className="as-controls">
            <div className="flex flex-wrap items-center gap-2">
              <label className="as-field">
                <span className="eyebrow">Model</span>
                <select
                  className="as-select"
                  value={modelId}
                  onChange={(e) => changeModel(e.target.value)}
                  disabled={sending}
                  aria-label="Model"
                >
                  {modelsByProvider.map((g) => (
                    <optgroup key={g.provider} label={g.label}>
                      {g.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} · {m.provider_label}{m.available ? '' : ' · needs API key'}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              <div className="as-field">
                <span className="eyebrow">Mode</span>
                <div className="as-seg" role="tablist" aria-label="Chat mode">
                  {catalog.modes.map((m) => {
                    const I = MODE_ICON[m.id] || Icon.Sparkle;
                    const active = mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`as-seg-btn ${active ? 'is-active' : ''}`}
                        onClick={() => applyMode(m.id)}
                        title={m.description}
                        style={active ? { color: CATEGORY_COLOR[m.id], borderColor: `${CATEGORY_COLOR[m.id]}55` } : undefined}
                      >
                        <I size={12} /> {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="as-field">
                <span className="eyebrow">Web search</span>
                <div className="as-seg" role="group" aria-label="Web search">
                  {catalog.web_search_options.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className={`as-seg-btn ${webSearch === o.id ? 'is-active' : ''}`}
                      onClick={() => setWebSearch(o.id)}
                      title={o.description}
                    >
                      {o.id === 'off' ? <Icon.X size={11} /> : <Icon.Globe size={11} />} {o.label}
                    </button>
                  ))}
                </div>
              </div>

              {matters.length > 0 && (
                <label className="as-field">
                  <span className="eyebrow">Matter context</span>
                  <select
                    className="as-select !max-w-[210px]"
                    value={matterId}
                    onChange={(e) => setMatterId(e.target.value)}
                    aria-label="Matter context"
                  >
                    <option value="">No matter context</option>
                    {matters.map((m) => (
                      <option key={m.id} value={m.id}>{m.ref} · {m.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-ink-faint">
              <span><strong className="text-ink-soft">{currentMode?.label}:</strong> {currentMode?.description}</span>
              <span><strong className="text-ink-soft">Search:</strong> {currentSearch?.description}</span>
              {currentModel && !currentModel.available && currentModel.provider !== 'demo' && (
                <span className="rounded-full border border-ochre/25 bg-[#232323] px-2 py-0.5 font-semibold text-[#d7d7d7]">
                  No API key for {currentModel.provider_label} — direct workspace commands still run; add a key in Admin → API services for LLM answers.
                </span>
              )}
              {activeMatter && (
                <span className="rounded-full border border-moss/25 bg-[#1e1e1e] px-2 py-0.5 font-semibold text-[#d0d0d0]">
                  Grounded in {activeMatter.ref}
                </span>
              )}
              {incognito && (
                <span className="rounded-full border border-cobalt/25 bg-[#1c1c1c] px-2 py-0.5 font-semibold text-[#c1c1c1]">
                  Incognito — not saved
                </span>
              )}
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="as-messages thin-scroll" aria-live="polite">
            {messages.length === 0 ? (
              <div className="mx-auto flex max-w-[720px] flex-col items-center px-4 py-10 text-center">
                <span className="as-orb">
                  <Icon.Sparkle size={26} />
                </span>
                <h2 className="display mt-4 text-[30px] leading-tight sm:text-[36px]">Ask Samhita anything.</h2>
                <p className="mt-2 max-w-[540px] text-[13px] leading-relaxed text-ink-soft">
                  Draft clauses, review risks, research the latest position with live DuckDuckGo sources, or work through a spreadsheet
                  formula — with a streaming answer that says which model actually answered.
                </p>
                <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s, idx) => {
                    const I = MODE_ICON[s.mode || 'normal'] || Icon.Sparkle;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        className="as-suggestion"
                        style={{ animationDelay: `${idx * 55}ms` }}
                        onClick={() => sendSuggestion(s)}
                      >
                        <span className="as-suggestion-icon" style={{ color: CATEGORY_COLOR[s.mode || 'normal'] }}>
                          <I size={14} />
                        </span>
                        <span className="min-w-0 text-left">
                          <span className="block text-[12.5px] font-semibold text-ink">{s.label}</span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-ink-faint">{s.prompt}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-[11px] text-ink-faint">
                  <Link href="/research" className="as-link-btn"><Icon.Globe size={11} /> Research desk</Link>
                  <span>·</span>
                  <Link href="/cowork" className="as-link-btn"><Icon.Users size={11} /> CoWork AI</Link>
                  <span>·</span>
                  <Link href="/docs" className="as-link-btn"><Icon.Doc size={11} /> Docs assist</Link>
                </div>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-[860px] space-y-4 px-3 py-5 sm:px-5">
                {messages.map((m) =>
                  m.role === 'user' ? (
                    <div key={m.id} className="as-msg as-msg-user">
                      <div className="as-bubble-user">{m.content}</div>
                    </div>
                  ) : (
                    <div key={m.id} className="as-msg as-msg-assistant">
                      <div className="as-avatar"><Icon.Sparkle size={13} /></div>
                      <div className="as-assistant-card">
                        <div className="as-msg-head">
                          <span className="as-msg-name">Samhita AI</span>
                          {m.provider && (
                            <span className={`as-chip ${m.fallback ? 'is-warn' : ''}`} title={`Answered by ${m.provider}`}>
                              {m.provider === 'rules' ? 'Command planner' : m.fallback ? 'Fallback planner' : (catalog.models.find((x) => x.provider === m.provider)?.provider_label || m.provider)}
                              {m.model ? ` · ${m.model.split('/').pop()}` : ''}
                            </span>
                          )}
                          {m.mode && (
                            <span className="as-chip" style={{ color: CATEGORY_COLOR[m.mode], borderColor: `${CATEGORY_COLOR[m.mode]}33` }}>
                              {m.mode}
                            </span>
                          )}
                          {m.content && !m.streaming && (
                            <button type="button" className="as-msg-act ml-auto" onClick={() => copyMessage(m)} title="Copy answer">
                              <Icon.Copy size={12} />
                            </button>
                          )}
                        </div>

                        {(m.notice || (m.fallback && m.requestedProvider && m.requestedProvider !== 'demo')) && (
                          <div className="as-notice">
                            <Icon.Info size={12} />
                            <span>
                              {m.notice || `${m.requestedProvider} was unavailable — used the deterministic command planner.`}
                            </span>
                          </div>
                        )}

                        {m.searchStatus === 'searching' && (
                          <div className="as-search-row">
                            <Icon.Spinner size={12} />
                            <span>Searching the web for “{m.searchQuery}”…</span>
                          </div>
                        )}
                        {m.searchStatus === 'done' && (m.sources?.length || 0) > 0 && (
                          <div className="as-search-row is-done">
                            <Icon.Globe size={12} />
                            <span>Searched “{m.searchQuery}” · {m.sources?.length} live source{m.sources?.length === 1 ? '' : 's'}</span>
                          </div>
                        )}

                        {!!m.reasoning && (
                          <div className="as-thinking">
                            <button
                              type="button"
                              className="as-thinking-toggle"
                              onClick={() => setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, thinkingOpen: !x.thinkingOpen } : x)))}
                              aria-expanded={!!m.thinkingOpen}
                            >
                              <Icon.ChevronDown size={12} className={m.thinkingOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                              {m.streaming && !m.content ? 'Thinking…' : 'Reasoning trace'}
                              {m.streaming && !m.content && <span className="as-dots"><i /><i /><i /></span>}
                            </button>
                            {m.thinkingOpen && (
                              <div className="as-thinking-body">{m.reasoning}</div>
                            )}
                          </div>
                        )}

                        {m.content && (
                          <div className="as-content">
                            {renderBlocks(m.content, m.sources)}
                            {m.streaming && <span className="as-caret" aria-hidden="true" />}
                          </div>
                        )}

                        {!!m.actions?.length && (
                          <div className="mt-2.5 space-y-1.5">
                            <div className="mono text-[9px] font-semibold uppercase tracking-[0.1em] text-ink-faint">Actions taken</div>
                            {m.actions.map((a, i) => (
                              <div key={`${a.tool}-${i}`} className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] leading-snug ${a.status === 'error' ? 'border-seal/35 bg-seal/[0.06] text-seal' : 'border-line bg-paper-soft text-ink-soft'}`}>
                                <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${a.status === 'error' ? 'bg-seal text-white' : 'bg-cobalt text-white'}`}>
                                  {a.status === 'error' ? <Icon.X size={9} /> : <Icon.Check size={9} />}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-ink-faint">{a.tool}</span>
                                  <span className="block text-[11.5px] text-ink-soft">{a.result || (a.status === 'done' ? 'Completed.' : 'No result')}</span>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {!m.content && m.streaming && !m.reasoning && (
                          <div className="as-typing-row">
                            <span className="as-dots"><i /><i /><i /></span>
                            <span>{m.searchStatus === 'searching' ? 'Looking things up…' : 'Writing'}</span>
                          </div>
                        )}

                        {m.error && (
                          <div className="as-error">
                            <Icon.Alert size={12} />
                            <span>{m.error}</span>
                          </div>
                        )}

                        {m.sources && m.sources.length > 0 && (
                          <div className="as-sources">
                            <div className="eyebrow">Sources</div>
                            <div className="mt-1.5 space-y-1">
                              {m.sources.map((s, i) => (
                                <a
                                  key={`${s.url}-${i}`}
                                  href={s.url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="as-source"
                                >
                                  <span className="as-source-num">[{i + 1}]</span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[11.5px] font-semibold text-ink">{s.title}</span>
                                    <span className="block truncate text-[10.5px] text-ink-faint">{hostOf(s.url)}{s.snippet ? ` · ${s.snippet}` : ''}</span>
                                  </span>
                                </a>
                              ))}
                            </div>
                            {m.searchNotice && <div className="mt-1.5 text-[10.5px] italic text-ink-faint">{m.searchNotice}</div>}
                          </div>
                        )}
                      </div>
                    </div>
                  ),
                )}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="as-composer-wrap">
            {error && (
              <div className="as-error mb-2 !mt-0">
                <Icon.Alert size={12} />
                <span>{error}</span>
              </div>
            )}
            {!backendOnline && messages.length === 0 && (
              <div className="as-notice mb-2 !mt-0">
                <Icon.Info size={12} />
                <span>Backend is unreachable. Start FastAPI on localhost:8000 to stream answers; the page still works once it reconnects.</span>
              </div>
            )}
            <form
              className="as-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={1}
                placeholder={`Message Samhita AI… (${mode}${webSearch !== 'off' ? ` · web ${webSearch}` : ''}${activeMatter ? ` · ${activeMatter.ref}` : ''})`}
                className="as-textarea"
                aria-label="Message"
                disabled={sending && !input}
              />
              {sending ? (
                <button type="button" className="as-stop" onClick={stop} title="Stop generating">
                  <Icon.Stop size={13} /> Stop
                </button>
              ) : (
                <button type="submit" className="as-send" disabled={!input.trim()} title="Send (Enter)">
                  <Icon.Send size={15} />
                </button>
              )}
            </form>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-ink-faint">
              <span>
                <Icon.Shield size={10} className="mr-1 inline" />
                AI answers are a draft — verify wording, figures and citations against the source files.
                {!currentModel?.available && currentModel?.provider !== 'demo' ? ' No API key configured — the command planner can still operate the workspace.' : ''}
              </span>
              <span>Enter to send · Shift+Enter for a new line</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function AssistantPage() {
  return (
    <AppShell wide>
      <AssistantInner />
    </AppShell>
  );
}
