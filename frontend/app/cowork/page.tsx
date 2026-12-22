'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { AppShell, Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { ApiFailure } from '@/lib/api';
import {
  BackendCowork, FALLBACK_PROVIDERS, LocalCowork, canUseBackend, localAssist, subscribeLocal,
  type AiProvider, type AssistResponse, type CoworkMessage, type CoworkTask, type CoworkRoom, type RoomSnapshot,
} from '@/lib/cowork-client';

type AiMsg = { role: 'user' | 'assistant'; content: string; provider?: string; notice?: string | null; fallback?: boolean };

function roleLabel(role: string | null | undefined) {
  if (!role) return 'No access';
  return role === 'partner' ? 'Partner' : role === 'editor' ? 'Editor' : 'Reviewer';
}
function timeLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function dayLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function CoWorkInner() {
  const { user, state, myMatters, roleIn, backendOnline, users, toast } = useSamhita();
  const matters = useMemo(() => myMatters(), [myMatters, state.team, user]);
  const [matterId, setMatterId] = useState('');
  const [rooms, setRooms] = useState<CoworkRoom[]>([]);
  const [roomId, setRoomId] = useState('');
  const [snap, setSnap] = useState<RoomSnapshot | null>(null);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [localMode, setLocalMode] = useState(false);
  const [tab, setTab] = useState<'chat' | 'tasks'>('chat');

  const [showNewRoom, setShowNewRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomTopic, setNewRoomTopic] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);

  const [providers, setProviders] = useState<AiProvider[]>(FALLBACK_PROVIDERS);
  const [provider, setProvider] = useState('demo');
  const [aiMsgs, setAiMsgs] = useState<AiMsg[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const aiEndRef = useRef<HTMLDivElement | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const firstLoadRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const useBackend = backendOnline && canUseBackend() && !localMode;

  const matter = matters.find((m) => m.id === matterId) || null;
  const role = matter ? roleIn(matter.id) : null;
  const canWrite = Boolean(role);

  const members = useMemo(() => {
    if (!matter) return [] as { id: string; name: string; role: string }[];
    return state.team
      .filter((t) => t.matter_id === matter.id && t.status === 'Active')
      .map((t) => {
        const u = users.find((x) => x.id === t.user_id);
        return u ? { id: u.id, name: u.name, role: t.role } : { id: t.user_id, name: t.user_id, role: t.role };
      });
  }, [matter, state.team, users]);

  useEffect(() => {
    if (matters.length && !matters.some((m) => m.id === matterId)) setMatterId(matters[0].id);
  }, [matters, matterId]);

  const refreshSnapshot = useCallback(async (mid: string, rid: string, silent = false) => {
    if (!mid || !rid) return;
    try {
      const incoming = useBackend
        ? await BackendCowork.room(mid, rid)
        : LocalCowork.snapshot(mid, rid);
      setSnap((prev) => {
        if (!prev) return incoming;
        const unchanged =
          prev.seq === incoming.seq &&
          prev.room.message_count === incoming.room.message_count &&
          prev.room.online_count === incoming.room.online_count &&
          JSON.stringify(prev.tasks) === JSON.stringify(incoming.tasks) &&
          JSON.stringify(prev.presence) === JSON.stringify(incoming.presence);
        return unchanged ? prev : incoming;
      });
    } catch (e) {
      if (!silent && e instanceof ApiFailure) setApiError(e.message);
    } finally {
      if (!silent) setLoadingRoom(false);
    }
  }, [useBackend]);

  const loadRooms = useCallback(async (mid: string) => {
    if (!mid) return;
    setLoadingRooms(true);
    setApiError(null);
    try {
      let list: CoworkRoom[];
      if (useBackend) list = (await BackendCowork.listRooms(mid)).rooms;
      else list = LocalCowork.listRooms(mid);
      setRooms(list);
      setRoomId((cur) => (cur && list.some((r) => r.id === cur) ? cur : list[0]?.id || ''));
    } catch (e) {
      if (e instanceof ApiFailure && (e.offline || e.status === 0)) {
        setLocalMode(true);
        const list = LocalCowork.listRooms(mid);
        setRooms(list);
        setRoomId((cur) => (cur && list.some((r) => r.id === cur) ? cur : list[0]?.id || ''));
      } else if (e instanceof ApiFailure && (e.status === 403 || e.status === 404)) {
        setRooms([]); setRoomId(''); setSnap(null); setApiError('No CoWork access for this matter.');
      } else if (e instanceof ApiFailure) {
        setApiError(e.message);
      }
    } finally {
      setLoadingRooms(false);
    }
  }, [useBackend]);

  useEffect(() => {
    setRoomId(''); setSnap(null); setAiMsgs([]); setAiError(null); firstLoadRef.current = true; seenRef.current.clear();
    if (matterId) {
      setLoadingRoom(true);
      void loadRooms(matterId);
    }
  }, [matterId, useBackend, loadRooms]);

  useEffect(() => {
    if (!matterId || !roomId) return;
    setLoadingRoom(true);
    void refreshSnapshot(matterId, roomId);
  }, [matterId, roomId, refreshSnapshot]);

  useEffect(() => {
    if (!matterId || !roomId) return;
    if (useBackend) {
      timerRef.current = setInterval(() => {
        if (document.hidden) return;
        void refreshSnapshot(matterId, roomId, true);
      }, 3000);
      const hb = setInterval(() => {
        if (document.hidden) return;
        void BackendCowork.heartbeat(matterId, roomId, 'online').catch(() => {});
      }, 20000);
      void BackendCowork.heartbeat(matterId, roomId, 'online').catch(() => {});
      return () => { if (timerRef.current) clearInterval(timerRef.current); clearInterval(hb); };
    }
    return subscribeLocal(() => { void refreshSnapshot(matterId, roomId, true); });
  }, [matterId, roomId, useBackend, refreshSnapshot]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (backendOnline && canUseBackend()) {
        try {
          const res = await BackendCowork.providers();
          if (!alive) return;
          setProviders(res.providers);
          const usable = (p: AiProvider) => p.allowed && p.configured && p.id !== 'demo';
          const liveDefault =
            res.providers.find((p) => p.id === res.default && usable(p))?.id ||
            res.providers.find(usable)?.id ||
            'demo';
          setProvider((cur) => {
            const chosen = res.providers.find((p) => p.id === cur);
            if (cur !== 'demo' && chosen && usable(chosen)) return cur;
            return liveDefault;
          });
          return;
        } catch { /* fall through to defaults */ }
      }
      if (alive) setProviders(FALLBACK_PROVIDERS);
    })();
    return () => { alive = false; };
  }, [backendOnline]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [snap?.messages.length, tab]);
  useEffect(() => { aiEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [aiMsgs.length, aiBusy]);

  useEffect(() => {
    const msgs = snap?.messages || [];
    const fresh = msgs.filter((m) => !seenRef.current.has(m.id));
    fresh.forEach((m) => seenRef.current.add(m.id));
    if (firstLoadRef.current) {
      if (snap) firstLoadRef.current = false;
      return;
    }
    if (fresh.length) {
      const fromOther = fresh.filter((m) => m.kind === 'message' && m.author_id !== user?.id);
      if (fromOther.length) {
        toast({ tone: 'info', title: `${fromOther[fromOther.length - 1].author_name} in ${snap?.room.name || 'room'}`, body: fromOther[fromOther.length - 1].body.slice(0, 120) });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap?.messages]);

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matterId || creatingRoom) return;
    const name = newRoomName.trim();
    if (!name) return;
    setCreatingRoom(true);
    setApiError(null);
    try {
      const room = useBackend
        ? await BackendCowork.createRoom(matterId, name, newRoomTopic.trim())
        : LocalCowork.createRoom(matterId, name, newRoomTopic.trim());
      setRooms((prev) => [...prev, room]);
      setRoomId(room.id);
      setNewRoomName(''); setNewRoomTopic(''); setShowNewRoom(false);
      toast({ tone: 'ok', title: 'Room created', body: name });
    } catch (err) {
      setApiError(err instanceof ApiFailure ? err.message : 'Could not create the room.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !matterId || !roomId || sending) return;
    setSending(true);
    setDraft('');
    const clientId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      if (useBackend) await BackendCowork.postMessage(matterId, roomId, body, clientId);
      else LocalCowork.postMessage(matterId, roomId, body, clientId);
      await refreshSnapshot(matterId, roomId, true);
      void loadRooms(matterId);
    } catch (err) {
      setDraft(body);
      setApiError(err instanceof ApiFailure ? err.message : 'Message was not sent.');
    } finally {
      setSending(false);
    }
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = taskTitle.trim();
    if (!title || !matterId || !roomId || taskBusy) return;
    setTaskBusy(true);
    const assignee = members.find((m) => m.id === taskAssignee);
    try {
      const payload = assignee ? { id: assignee.id, name: assignee.name } : undefined;
      if (useBackend) await BackendCowork.createTask(matterId, roomId, title, payload);
      else LocalCowork.createTask(matterId, roomId, title, payload);
      setTaskTitle('');
      await refreshSnapshot(matterId, roomId, true);
      void loadRooms(matterId);
    } catch (err) {
      setApiError(err instanceof ApiFailure ? err.message : 'Could not add the task.');
    } finally {
      setTaskBusy(false);
    }
  };

  const setTaskStatus = async (task: CoworkTask, status: CoworkTask['status']) => {
    if (!matterId || !roomId || !canWrite) return;
    setSnap((prev) => (prev ? { ...prev, tasks: prev.tasks.map((t) => (t.id === task.id ? { ...t, status } : t)) } : prev));
    try {
      if (useBackend) await BackendCowork.updateTask(matterId, roomId, task.id, { status });
      else LocalCowork.updateTask(matterId, roomId, task.id, { status });
      await refreshSnapshot(matterId, roomId, true);
    } catch (err) {
      setApiError(err instanceof ApiFailure ? err.message : 'Could not update the task.');
      await refreshSnapshot(matterId, roomId, true);
    }
  };

  const sendAi = async (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault();
    const question = (preset ?? aiInput).trim();
    if (!question || aiBusy || !matter) return;
    setAiError(null);
    setAiInput('');
    const nextHistory = [...aiMsgs, { role: 'user' as const, content: question }];
    setAiMsgs(nextHistory);
    setAiBusy(true);
    const roomContext = (snap?.messages || []).slice(-8).map((m) => `${m.author_name}: ${m.body}`).join('\n');
    const historyForApi = nextHistory.slice(-10).map((m) => ({ role: m.role, content: m.content }));
    try {
      let res: AssistResponse;
      if (backendOnline && canUseBackend()) {
        try {
          res = await BackendCowork.assist(matter.id, provider, historyForApi, roomContext);
        } catch (err) {
          if (err instanceof ApiFailure && err.status === 429) throw err;
          res = localAssist(matter.name, matter.client, question, roomContext.split('\n'));
          if (err instanceof ApiFailure && err.status > 0) {
            res = { ...res, notice: `Server assistant unavailable (${err.message}). Answered locally in demo mode.` };
          }
        }
      } else {
        res = localAssist(matter.name, matter.client, question, roomContext.split('\n'));
      }
      setAiMsgs((prev) => [...prev, { role: 'assistant', content: res.reply, provider: res.provider, notice: res.notice, fallback: res.fallback }]);
    } catch (err) {
      setAiError(err instanceof ApiFailure ? err.message : 'The assistant could not answer.');
    } finally {
      setAiBusy(false);
    }
  };

  if (!user) return null;
  const activeProvider = providers.find((p) => p.id === provider);
  const onlinePresence = (snap?.presence || []).filter((p) => p.state !== 'offline');

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow flex items-center gap-1.5"><Icon.Users size={12} /> CoWork</div>
          <h1 className="display mt-1 text-[30px] leading-tight sm:text-[34px]">Work the matter together.</h1>
          <p className="mt-1 max-w-[640px] text-[13px] text-ink-soft">
            Matter-scoped rooms for the team: live chat, shared tasks, presence and an AI assistant that knows the case context.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="cowork-matter">Matter</label>
          <select id="cowork-matter" className="input h-9 max-w-[280px] text-[13px]" value={matterId} onChange={(e) => setMatterId(e.target.value)}>
            {matters.length === 0 && <option value="">No matter access</option>}
            {matters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <span className={`chip ${useBackend ? 'chip-moss' : 'chip-ochre'}`}>
            <span className={`dot ${useBackend ? 'bg-moss' : 'bg-ochre'}`} />
            {useBackend ? 'Live server sync' : 'Local demo sync'}
          </span>
        </div>
      </div>

      {matters.length === 0 && (
        <div className="card p-8 text-center">
          <Icon.Lock size={22} className="mx-auto text-ink-faint" />
          <div className="display mt-3 text-[22px]">No matter access</div>
          <p className="mt-1 text-[13px] text-ink-soft">Your account has not been added to a matter yet. Ask a partner to invite you.</p>
        </div>
      )}

      {matters.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)_330px] xl:grid-cols-[260px_minmax(0,1fr)_360px]">
          <aside className="card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b hairline px-3 py-2.5">
              <div>
                <div className="text-[12px] font-semibold text-ink">Rooms</div>
                <div className="text-[10.5px] text-ink-faint">{matter?.ref} · {roleLabel(role)}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setShowNewRoom((v) => !v)} disabled={!canWrite} aria-label="New room">
                <Icon.Plus size={13} /> Room
              </button>
            </div>

            {showNewRoom && (
              <form onSubmit={createRoom} className="border-b hairline bg-paper-soft p-3">
                <input className="input h-8 w-full text-[12.5px]" placeholder="Room name" value={newRoomName} onChange={(e) => setNewRoomName(e.target.value)} maxLength={80} autoFocus />
                <input className="input mt-2 h-8 w-full text-[12.5px]" placeholder="Topic (optional)" value={newRoomTopic} onChange={(e) => setNewRoomTopic(e.target.value)} maxLength={280} />
                <div className="mt-2 flex gap-1.5">
                  <button type="submit" className="btn btn-primary btn-sm flex-1" disabled={!newRoomName.trim() || creatingRoom}>
                    {creatingRoom ? <Icon.Spinner size={12} /> : <Icon.Plus size={12} />} Create
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setShowNewRoom(false)}>Cancel</button>
                </div>
              </form>
            )}

            <div className="flex-1 overflow-y-auto p-2 thin-scroll" style={{ maxHeight: '58vh' }}>
              {loadingRooms && <div className="flex items-center gap-2 px-2 py-3 text-[12px] text-ink-faint"><Icon.Spinner size={13} /> Loading rooms…</div>}
              {!loadingRooms && rooms.map((r) => {
                const active = r.id === roomId;
                return (
                  <button key={r.id} type="button" onClick={() => { setRoomId(r.id); setTab('chat'); }} className={`mb-1 w-full rounded-lg border px-2.5 py-2 text-left transition ${active ? 'border-cobalt/40 bg-cobalt-wash' : 'border-transparent hover:bg-ink/[0.04]'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`truncate text-[13px] ${active ? 'font-semibold text-cobalt-deep' : 'font-medium text-ink'}`}># {r.name}</span>
                      {r.online_count > 0 && <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-moss"><span className="dot bg-moss" /> {r.online_count}</span>}
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] text-ink-faint">
                      {r.last_message ? `${r.last_message.author_name}: ${r.last_message.preview}` : r.topic || 'No messages yet'}
                    </div>
                    {r.open_task_count > 0 && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded bg-paper px-1.5 py-0.5 text-[10px] font-medium text-ink-soft"><Icon.Check size={9} /> {r.open_task_count} open</div>
                    )}
                  </button>
                );
              })}
              {!loadingRooms && rooms.length === 0 && !apiError && <div className="px-2 py-4 text-[12px] text-ink-faint">No rooms yet. Create one to get started.</div>}
            </div>

            <div className="border-t hairline p-3">
              <div className="eyebrow mb-2">In this room</div>
              <div className="space-y-1.5">
                {onlinePresence.slice(0, 8).map((p) => (
                  <div key={p.user_id} className="flex items-center gap-2">
                    <span className="relative">
                      <Avatar name={p.name} size={22} tone={p.user_id === user.id ? 'cobalt' : 'paper'} />
                      <span className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-paper-soft ${p.state === 'online' ? 'bg-moss' : 'bg-ochre'}`} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink-soft">{p.name}{p.user_id === user.id ? ' (you)' : ''}</span>
                    <span className="text-[10px] text-ink-faint">{p.state}</span>
                  </div>
                ))}
                {onlinePresence.length === 0 && <div className="text-[11.5px] text-ink-faint">No one checked in yet.</div>}
              </div>
            </div>
          </aside>

          <section className="card flex min-h-[620px] min-w-0 flex-col overflow-hidden">
            {apiError && (
              <div className="flex items-start gap-2 border-b border-seal/30 bg-[#1d1d1d] px-3 py-2 text-[12px] text-seal" role="alert">
                <Icon.Alert size={14} className="mt-0.5 shrink-0" />
                <span className="flex-1">{apiError}</span>
                <button type="button" onClick={() => setApiError(null)} aria-label="Dismiss alert"><Icon.X size={12} /></button>
              </div>
            )}
            {roomId && snap ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-[15px] font-semibold text-ink"># {snap.room.name}</h2>
                      <Chip tone="neutral">{snap.room.message_count} messages</Chip>
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] text-ink-faint">{snap.room.topic || 'Matter coordination'} · Created by {snap.room.created_by_name}</div>
                  </div>
                  <div className="flex rounded-md border hairline bg-paper p-0.5">
                    {(['chat', 'tasks'] as const).map((t) => (
                      <button key={t} type="button" onClick={() => setTab(t)} className={`rounded px-3 py-1 text-[12px] font-medium capitalize transition ${tab === t ? 'bg-ink text-paper-soft' : 'text-ink-soft hover:text-ink'}`}>
                        {t === 'chat' ? 'Chat' : `Tasks (${snap.tasks.filter((x) => x.status !== 'done').length})`}
                      </button>
                    ))}
                  </div>
                </div>

                {tab === 'chat' ? (
                  <>
                    <div className="flex-1 space-y-3 overflow-y-auto bg-paper/40 px-4 py-4 thin-scroll" style={{ maxHeight: '48vh', minHeight: 300 }}>
                      {snap.messages.length === 0 && <div className="py-10 text-center text-[13px] text-ink-faint">No messages yet — say hello or post the first update on {matter?.name}.</div>}
                      {snap.messages.map((m: CoworkMessage, i: number) => {
                        const prev = snap.messages[i - 1];
                        const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at);
                        const mine = m.author_id === user.id;
                        if (m.kind === 'system') {
                          return (
                            <React.Fragment key={m.id}>
                              {newDay && <div className="text-center text-[10.5px] uppercase tracking-[0.14em] text-ink-faint">{dayLabel(m.created_at)}</div>}
                              <div className="text-center text-[11px] italic text-ink-faint">{m.body}</div>
                            </React.Fragment>
                          );
                        }
                        return (
                          <React.Fragment key={m.id}>
                            {newDay && <div className="text-center text-[10.5px] uppercase tracking-[0.14em] text-ink-faint">{dayLabel(m.created_at)}</div>}
                            <div className={`flex gap-2.5 ${mine ? 'flex-row-reverse' : ''}`}>
                              <Avatar name={m.author_name} size={28} tone={mine ? 'cobalt' : m.author_role === 'partner' ? 'ink' : 'paper'} />
                              <div className={`max-w-[78%] ${mine ? 'items-end text-right' : ''}`}>
                                <div className={`mb-1 flex items-center gap-1.5 text-[11px] text-ink-faint ${mine ? 'justify-end' : ''}`}>
                                  <span className="font-medium text-ink-soft">{mine ? 'You' : m.author_name}</span>
                                  <span className="rounded bg-ink/[0.06] px-1 py-0.5 text-[9.5px] uppercase tracking-wide">{roleLabel(m.author_role)}</span>
                                  <span>{timeLabel(m.created_at)}</span>
                                </div>
                                <div className={`inline-block whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-left text-[13px] leading-relaxed ${mine ? 'bg-cobalt text-white' : 'border hairline bg-paper-soft text-ink'}`}>{m.body}</div>
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </div>
                    <form onSubmit={sendMessage} className="border-t hairline bg-paper-soft p-3">
                      <div className="flex items-end gap-2">
                        <textarea
                          className="input min-h-[44px] flex-1 resize-none py-2 text-[13px]"
                          placeholder={canWrite ? `Message # ${snap.room.name}` : 'You have read-only access'}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(e as unknown as React.FormEvent); } }}
                          maxLength={2000}
                          rows={1}
                          disabled={!canWrite}
                          aria-label="Message"
                        />
                        <button type="submit" className="btn btn-primary h-[44px] px-4" disabled={!draft.trim() || sending || !canWrite}>
                          {sending ? <Icon.Spinner size={14} /> : <Icon.Send size={14} />} Send
                        </button>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-ink-faint">
                        <span>Enter to send · Shift+Enter for a new line · {draft.length}/2000</span>
                        <span className="inline-flex items-center gap-1"><Icon.Shield size={10} /> Matter members only</span>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="flex-1 overflow-y-auto p-4 thin-scroll" style={{ maxHeight: '54vh', minHeight: 320 }}>
                    <form onSubmit={addTask} className="mb-4 rounded-lg border hairline bg-paper-soft p-3">
                      <div className="flex flex-wrap gap-2">
                        <input className="input h-9 min-w-[200px] flex-1 text-[13px]" placeholder="Add a shared task…" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} maxLength={200} disabled={!canWrite} />
                        <select className="input h-9 max-w-[170px] text-[12.5px]" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} disabled={!canWrite}>
                          <option value="">Unassigned</option>
                          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                        <button type="submit" className="btn btn-primary h-9" disabled={!taskTitle.trim() || taskBusy || !canWrite}>
                          {taskBusy ? <Icon.Spinner size={13} /> : <Icon.Plus size={13} />} Add
                        </button>
                      </div>
                    </form>
                    {snap.tasks.length === 0 && <div className="py-10 text-center text-[13px] text-ink-faint">No shared tasks yet. Add one so nothing gets lost between rooms.</div>}
                    <div className="space-y-2">
                      {snap.tasks.map((t) => (
                        <div key={t.id} className={`flex items-start gap-3 rounded-lg border hairline bg-paper-soft px-3 py-2.5 ${t.status === 'done' ? 'opacity-65' : ''}`}>
                          <button type="button" className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${t.status === 'done' ? 'border-moss bg-moss text-white' : 'border-line-strong bg-paper'}`} onClick={() => void setTaskStatus(t, t.status === 'done' ? 'open' : 'done')} disabled={!canWrite} aria-label={t.status === 'done' ? 'Reopen task' : 'Complete task'}>
                            {t.status === 'done' && <Icon.Check size={10} />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className={`text-[13px] ${t.status === 'done' ? 'line-through text-ink-faint' : 'text-ink'}`}>{t.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-faint">
                              <span>Added by {t.created_by_name}</span>
                              {t.assignee_name && <Chip tone="neutral">{t.assignee_name}</Chip>}
                              {t.status === 'in_progress' && <Chip tone="cobalt">In progress</Chip>}
                            </div>
                          </div>
                          <select className="input h-7 w-auto text-[11.5px]" value={t.status} onChange={(e) => void setTaskStatus(t, e.target.value as CoworkTask['status'])} disabled={!canWrite} aria-label="Task status">
                            <option value="open">Open</option>
                            <option value="in_progress">In progress</option>
                            <option value="done">Done</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-ink-faint">
                {loadingRoom || loadingRooms ? <><Icon.Spinner size={20} /><span className="text-[12px] uppercase tracking-[0.16em]">Opening room…</span></> : <span className="text-[13px]">Pick a room to start collaborating.</span>}
              </div>
            )}
          </section>

          <aside className="card flex min-w-0 flex-col overflow-hidden">
            <div className="border-b hairline px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md bg-cobalt text-white"><Icon.Sparkle size={14} /></span>
                  <div>
                    <div className="text-[13px] font-semibold text-ink">Samhita Assist</div>
                    <div className="text-[10.5px] text-ink-faint">Knows this matter&apos;s context</div>
                  </div>
                </div>
                {aiMsgs.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAiMsgs([])} title="Clear conversation" aria-label="Clear conversation"><Icon.Refresh size={12} /></button>
                )}
              </div>
              <div className="mt-3">
                <label className="eyebrow" htmlFor="ai-provider">AI provider</label>
                <select id="ai-provider" className="input mt-1 h-8 w-full text-[12.5px]" value={provider} onChange={(e) => setProvider(e.target.value)}>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.allowed}>
                      {p.label}{p.id !== 'demo' ? (p.configured ? ' · key ready' : ' · no API key') : ''}
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-ink-faint">
                  <span className={`mt-1 dot shrink-0 ${activeProvider?.configured ? 'bg-moss' : 'bg-ochre'}`} />
                  <span>
                    {activeProvider?.description}
                    {activeProvider && activeProvider.id !== 'demo' && !activeProvider.configured && <> Without a key on the server it falls back to the local demo engine.</>}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto bg-paper/40 px-3.5 py-3 thin-scroll" style={{ maxHeight: '42vh', minHeight: 240 }}>
              {aiMsgs.length === 0 && (
                <div>
                  <div className="rounded-lg border hairline bg-paper-soft p-3 text-[12.5px] leading-relaxed text-ink-soft">
                    Ask about the matter, the current draft or the room conversation. Answers use the active case context and are drafts for a lawyer to verify.
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {['Summarise the current status', 'What are the open risks?', 'How should I tighten the liability clause?', 'Draft next steps for the team'].map((q) => (
                      <button key={q} type="button" className="rounded-full border hairline bg-paper-soft px-2.5 py-1 text-[11.5px] text-ink-soft hover:border-cobalt/40 hover:text-cobalt-deep" onClick={() => void sendAi(undefined, q)} disabled={aiBusy}>{q}</button>
                    ))}
                  </div>
                </div>
              )}
              {aiMsgs.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[92%] rounded-xl px-3 py-2 text-[12.5px] leading-relaxed ${m.role === 'user' ? 'bg-ink text-paper-soft' : 'border hairline bg-paper-soft text-ink'}`}>
                    <div className="whitespace-pre-wrap break-words">{m.content}</div>
                    {m.role === 'assistant' && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t hairline pt-1.5 text-[10px] text-ink-faint">
                        <span className="inline-flex items-center gap-1"><Icon.Sparkle size={9} /> {providers.find((p) => p.id === m.provider)?.label || m.provider}</span>
                        {m.fallback && <span className="rounded bg-ochre/15 px-1 py-0.5 text-ochre">fallback to demo</span>}
                      </div>
                    )}
                    {m.notice && <div className="mt-1.5 rounded border border-ochre/30 bg-[#232323] px-2 py-1 text-[10.5px] text-[#d7d7d7]">{m.notice}</div>}
                  </div>
                </div>
              ))}
              {aiBusy && <div className="flex items-center gap-2 text-[12px] text-ink-faint"><Icon.Spinner size={13} /> {activeProvider?.label || 'Assistant'} is thinking…</div>}
              {aiError && <div className="rounded border border-seal/30 bg-[#1d1d1d] px-2.5 py-2 text-[11.5px] text-seal" role="alert">{aiError}</div>}
              <div ref={aiEndRef} />
            </div>

            <form onSubmit={(e) => void sendAi(e)} className="border-t hairline bg-paper-soft p-3">
              <div className="flex items-end gap-2">
                <textarea
                  className="input min-h-[40px] flex-1 resize-none py-2 text-[12.5px]"
                  placeholder="Ask Samhita Assist about this matter…"
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendAi(e as unknown as React.FormEvent); } }}
                  rows={1}
                  maxLength={2000}
                  disabled={aiBusy}
                  aria-label="Ask Samhita Assist"
                />
                <button type="submit" className="btn btn-primary h-[40px] px-3" disabled={!aiInput.trim() || aiBusy}>
                  {aiBusy ? <Icon.Spinner size={13} /> : <Icon.Send size={13} />}
                </button>
              </div>
              <div className="mt-1.5 text-[10.5px] leading-snug text-ink-faint">AI output is a draft and must be checked by a qualified lawyer. Provider calls are rate limited.</div>
            </form>
          </aside>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-faint">
        <span>Jump to:</span>
        {matter && (
          <>
            <Link href={`/matter/${matter.id}`} className="underline decoration-line hover:text-ink">Matter workspace</Link>
            <span>·</span>
            <Link href={`/matter/${matter.id}/information`} className="underline decoration-line hover:text-ink">Information</Link>
            <span>·</span>
            <Link href={`/matter/${matter.id}/editor`} className="underline decoration-line hover:text-ink">Editor</Link>
          </>
        )}
      </div>
    </div>
  );
}

export default function CoWorkPage() {
  return (
    <AppShell wide>
      <CoWorkInner />
    </AppShell>
  );
}
