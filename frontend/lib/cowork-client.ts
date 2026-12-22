// CoWork client: talks to /api/matters/:id/cowork + /api/ai/* when the backend is reachable,
// and falls back to a local seeded store (localStorage + BroadcastChannel) in demo mode.
import { api, getToken, getStoredUser } from './api';

export type CoworkRoom = {
  id: string;
  matter_id: string;
  name: string;
  topic: string;
  created_by: string;
  created_by_name: string;
  created_at: string;
  seq: number;
  message_count: number;
  task_count: number;
  open_task_count: number;
  online_count: number;
  last_message: { seq: number; author_name: string; preview: string; created_at: string } | null;
};

export type CoworkMessage = {
  id: string;
  seq: number;
  room_id: string;
  author_id: string;
  author_name: string;
  author_role: string;
  kind: 'message' | 'system';
  body: string;
  created_at: string;
  ts?: number;
  client_id?: string | null;
};

export type CoworkTask = {
  id: string;
  room_id: string;
  title: string;
  status: 'open' | 'in_progress' | 'done';
  assignee_id: string | null;
  assignee_name: string | null;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};

export type CoworkPresence = { user_id: string; name: string; role: string; state: 'online' | 'away' | 'offline'; last_seen: string };

export type RoomSnapshot = {
  room: CoworkRoom;
  messages: CoworkMessage[];
  tasks: CoworkTask[];
  presence: CoworkPresence[];
  seq: number;
};

export type AiProvider = {
  id: string;
  label: string;
  description: string;
  requires_key: boolean;
  configured: boolean;
  allowed: boolean;
  model: string;
  base_url: string | null;
};

export type AssistResponse = {
  reply: string;
  provider: string;
  model: string;
  requested_provider: string;
  fallback: boolean;
  notice: string | null;
};

export const canUseBackend = () => {
  if (typeof window === 'undefined') return false;
  const t = getToken();
  return Boolean(t) && !t!.startsWith('demo-');
};

const enc = (s: string) => encodeURIComponent(s);

// ---- backend calls ---------------------------------------------------------
export const BackendCowork = {
  listRooms: (matterId: string) => api<{ rooms: CoworkRoom[] }>(`/matters/${enc(matterId)}/cowork/rooms`),
  createRoom: (matterId: string, name: string, topic: string) =>
    api<CoworkRoom>(`/matters/${enc(matterId)}/cowork/rooms`, { body: { name, topic } }),
  room: (matterId: string, roomId: string, sinceSeq?: number) =>
    api<RoomSnapshot>(`/matters/${enc(matterId)}/cowork/rooms/${enc(roomId)}${sinceSeq !== undefined ? `?since_seq=${sinceSeq}` : ''}`),
  postMessage: (matterId: string, roomId: string, body: string, clientId?: string) =>
    api<{ message: CoworkMessage; seq: number }>(`/matters/${enc(matterId)}/cowork/rooms/${enc(roomId)}/messages`, {
      body: { body, client_id: clientId },
    }),
  heartbeat: (matterId: string, roomId: string, state: 'online' | 'away' = 'online') =>
    api<{ room_id: string; presence: CoworkPresence[]; seq: number }>(`/matters/${enc(matterId)}/cowork/rooms/${enc(roomId)}/presence`, {
      body: { state },
    }),
  createTask: (matterId: string, roomId: string, title: string, assignee?: { id: string; name: string }) =>
    api<{ task: CoworkTask }>(`/matters/${enc(matterId)}/cowork/rooms/${enc(roomId)}/tasks`, {
      body: { title, assignee_id: assignee?.id, assignee_name: assignee?.name },
    }),
  updateTask: (matterId: string, roomId: string, taskId: string, changes: Partial<Pick<CoworkTask, 'status' | 'title'>> & { assignee_id?: string | null; assignee_name?: string | null }) =>
    api<{ task: CoworkTask }>(`/matters/${enc(matterId)}/cowork/rooms/${enc(roomId)}/tasks/${enc(taskId)}`, {
      method: 'PATCH', body: changes,
    }),
  providers: () => api<{ providers: AiProvider[]; default: string }>('/ai/providers', { timeoutMs: 8000, silent: true }),
  assist: (matterId: string, provider: string, messages: { role: 'user' | 'assistant'; content: string }[], roomContext = '', selection = '') =>
    api<AssistResponse>('/ai/assist', {
      body: { matter_id: matterId, provider, messages, room_context: roomContext, selection },
      timeoutMs: 45000,
    }),
};

// ---- local demo store (used when the backend is not connected) -------------
const LS_KEY = 'samhita_cowork_v1';
type LocalState = { rooms: Record<string, CoworkRoom[]>; messages: Record<string, CoworkMessage[]>; tasks: Record<string, CoworkTask[]> };
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-2)}`;
const iso = (ts: number) => new Date(ts).toISOString().replace('.000Z', 'Z');

function readLocal(): LocalState {
  if (typeof window === 'undefined') return { rooms: {}, messages: {}, tasks: {} };
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as LocalState;
      if (p && p.rooms && p.messages && p.tasks) return p;
    }
  } catch { /* reset */ }
  return { rooms: {}, messages: {}, tasks: {} };
}
function writeLocal(s: LocalState) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch { /* quota */ }
  try { new BroadcastChannel('samhita-cowork').postMessage({ at: Date.now() }); } catch { /* unsupported */ }
}
const CHANNEL_EVENT = 'samhita:cowork-local';
export function subscribeLocal(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('samhita-cowork') : null;
  const onMsg = () => fn();
  const onStorage = (e: StorageEvent) => { if (e.key === LS_KEY) fn(); };
  bc?.addEventListener('message', onMsg);
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANNEL_EVENT, onMsg);
  return () => { bc?.close(); window.removeEventListener('storage', onStorage); window.removeEventListener(CHANNEL_EVENT, onMsg); };
}
function notifyLocal() { if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANNEL_EVENT)); }

function me() {
  const u = getStoredUser<{ id: string; name: string; role?: string }>();
  return { id: u?.id || 'local', name: u?.name || 'You', role: u?.role || 'editor' };
}

function localEnsureMatter(s: LocalState, matterId: string): CoworkRoom[] {
  if (!s.rooms[matterId] || s.rooms[matterId].length === 0) {
    const rid = uid('room');
    const now = Date.now();
    s.rooms[matterId] = [{
      id: rid, matter_id: matterId, name: 'Matter room', topic: 'Matter-wide coordination', created_by: 'system',
      created_by_name: 'Samhita', created_at: iso(now), seq: 0, message_count: 0, task_count: 0, open_task_count: 0,
      online_count: 1, last_message: null,
    }];
    s.messages[rid] = [];
    s.tasks[rid] = [];
  }
  return s.rooms[matterId];
}
function localRefreshRoom(s: LocalState, room: CoworkRoom) {
  const msgs = s.messages[room.id] || [];
  const tasks = s.tasks[room.id] || [];
  room.message_count = msgs.length;
  room.task_count = tasks.length;
  room.open_task_count = tasks.filter((t) => t.status !== 'done').length;
  room.seq = Math.max(room.seq, ...msgs.map((m) => m.seq), 0);
  const last = msgs[msgs.length - 1];
  room.last_message = last ? { seq: last.seq, author_name: last.author_name, preview: last.body.slice(0, 140), created_at: last.created_at } : null;
  return room;
}

export const LocalCowork = {
  listRooms(matterId: string): CoworkRoom[] {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    rooms.forEach((r) => localRefreshRoom(s, r));
    writeLocal(s);
    return rooms;
  },
  createRoom(matterId: string, name: string, topic: string): CoworkRoom {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    const u = me();
    const rid = uid('room');
    const now = Date.now();
    const room: CoworkRoom = {
      id: rid, matter_id: matterId, name, topic, created_by: u.id, created_by_name: u.name, created_at: iso(now),
      seq: 1, message_count: 1, task_count: 0, open_task_count: 0, online_count: 1, last_message: null,
    };
    rooms.push(room);
    s.messages[rid] = [{
      id: uid('msg'), seq: 1, room_id: rid, author_id: 'system', author_name: 'Samhita', author_role: 'system',
      kind: 'system', body: `Room created by ${u.name}.`, created_at: iso(now), ts: now,
    }];
    s.tasks[rid] = [];
    localRefreshRoom(s, room);
    writeLocal(s);
    return room;
  },
  snapshot(matterId: string, roomId: string): RoomSnapshot {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    localRefreshRoom(s, room);
    const u = me();
    return {
      room, messages: s.messages[room.id] || [], tasks: s.tasks[room.id] || [],
      presence: [{ user_id: u.id, name: u.name, role: u.role, state: 'online', last_seen: iso(Date.now()) }],
      seq: room.seq,
    };
  },
  postMessage(matterId: string, roomId: string, body: string, clientId?: string): CoworkMessage {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    const u = me();
    const now = Date.now();
    const msg: CoworkMessage = {
      id: uid('msg'), seq: room.seq + 1, room_id: room.id, author_id: u.id, author_name: u.name, author_role: u.role,
      kind: 'message', body, created_at: iso(now), ts: now, client_id: clientId,
    };
    s.messages[room.id] = [...(s.messages[room.id] || []), msg].slice(-500);
    room.seq += 1;
    localRefreshRoom(s, room);
    writeLocal(s);
    return msg;
  },
  createTask(matterId: string, roomId: string, title: string, assignee?: { id: string; name: string }): CoworkTask {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    const u = me();
    const now = iso(Date.now());
    const task: CoworkTask = {
      id: uid('task'), room_id: room.id, title, status: 'open', assignee_id: assignee?.id || null,
      assignee_name: assignee?.name || null, created_by: u.id, created_by_name: u.name, created_at: now, updated_at: now,
    };
    s.tasks[room.id] = [...(s.tasks[room.id] || []), task];
    localRefreshRoom(s, room);
    writeLocal(s);
    return task;
  },
  updateTask(matterId: string, roomId: string, taskId: string, changes: Partial<CoworkTask>): CoworkTask | null {
    const s = readLocal();
    const rooms = localEnsureMatter(s, matterId);
    const room = rooms.find((r) => r.id === roomId) || rooms[0];
    const list = s.tasks[room.id] || [];
    const idx = list.findIndex((t) => t.id === taskId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...changes, updated_at: iso(Date.now()) };
    localRefreshRoom(s, room);
    writeLocal(s);
    return list[idx];
  },
};

// ---- local demo assistant fallback ----------------------------------------
export function localAssist(matterName: string, clientName: string, question: string, context: string[]): AssistResponse {
  const q = question.toLowerCase();
  const lines: string[] = [`Samhita Assist — demo engine (backend assistant unavailable).`];
  if (context.length) lines.push(`Room context: ${context.slice(-3).join(' | ').slice(0, 300)}`);
  if (/summar|status|brief|position/.test(q)) {
    lines.push(`Summary for ${matterName} (${clientName}):`, '• Work is in progress; confirm open points before partner approval.', '• Next step: check the controlling deadline and route the combined draft to the approving partner.');
  } else if (/risk|issue|open/.test(q)) {
    lines.push(`Open points to check in ${matterName}:`, '• Verify dates, caps and notice periods against the latest client instruction.', '• Nothing is final until the partner approves the exact combined version.');
  } else if (/draft|rewrite|clause|improve/.test(q)) {
    lines.push('Drafting approach:', '• Active voice, one idea per sentence, define commercial terms once.', '• Preserve legal effect and flag substantive changes as comments for the partner.');
  } else {
    lines.push(`I can help with ${matterName}: summarise status, spot open issues, review clauses or draft clearer wording.`);
  }
  lines.push('', 'AI assistance — verify wording against the source files before applying it.');
  return { reply: lines.join('\n'), provider: 'demo', model: 'samhita-demo-v1', requested_provider: 'demo', fallback: false, notice: null };
}

export const FALLBACK_PROVIDERS: AiProvider[] = [
  { id: 'demo', label: 'Demo engine (local)', description: 'Prepared local replies. No case text leaves the server and no API key is needed.', requires_key: false, configured: true, allowed: true, model: 'samhita-demo-v1', base_url: null },
  { id: 'nvidia', label: 'NVIDIA NIM', description: 'NVIDIA hosted inference (integrate.api.nvidia.com). Needs NVIDIA_API_KEY.', requires_key: true, configured: false, allowed: true, model: 'poolside/laguna-xs-2.1', base_url: 'https://integrate.api.nvidia.com/v1' },
  { id: 'groq', label: 'Groq', description: 'Groq LPU inference (api.groq.com). Needs GROQ_API_KEY.', requires_key: true, configured: false, allowed: true, model: 'qwen/qwen3.8-27b', base_url: 'https://api.groq.com/openai/v1' },
];
