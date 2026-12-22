"use client";

import * as React from "react";
import { useSamhita } from "@/lib/store";
import { USERS, type Matter } from "@/lib/demo";
import { TASK_META, taskProgress, type TaskMeta } from "@/lib/workspace-data";
import { BarChart3, ClipboardList, FileText, Users, type LucideIcon } from "lucide-react";

export type App1User = {
  name: string;
  email: string;
  avatar?: string;
  initials: string;
  designation?: string;
};

export type App1Stat = {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
};

export type App1ChartPoint = {
  week: string;
  opened: number;
  completed: number;
};

export type App1ProjectStatus = "In progress" | "In review" | "Planning";

export type App1Project = {
  id: string;
  name: string;
  status: App1ProjectStatus;
  description: string;
  progress: number;
  dueDate: string;
  team: App1User[];
  href: string;
};

export type App1ActivityItem = {
  id: string;
  person: App1User;
  action: string;
  time: string;
  href?: string;
};

export type App1Data = {
  user: App1User;
  stats: App1Stat[];
  chart: App1ChartPoint[];
  projects: App1Project[];
  activity: App1ActivityItem[];
  hasMatters: boolean;
};

/** Chart series config — consumed by <ChartContainer config={app1ChartConfig} />. */
export const app1ChartConfig = {
  opened: { label: "Opened", color: "#8a8a8a" },
  completed: { label: "Completed", color: "#f2f2f2" },
} as const;

/** Unsplash stock portraits (fall back to initials if the network blocks them). */
const AVATARS: Record<string, string> = {
  "Maya Sen": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=128&h=128&q=80",
  "Arjun Rao": "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=128&h=128&q=80",
  "Priya Iyer": "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=128&h=128&q=80",
  "Rohan Mehta": "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=128&h=128&q=80",
  "Kavya Menon": "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=128&h=128&q=80",
  "Dev Sharma": "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=128&h=128&q=80",
  "Ananya Nair": "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=128&h=128&q=80",
};

export function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Static fallbacks keep the component previewable with the original API. */
export const app1User: App1User = {
  name: "Maya Sen",
  email: "maya@mehtarao.example",
  avatar: AVATARS["Maya Sen"],
  initials: initialsOf("Maya Sen"),
  designation: "Senior Partner",
};

export const app1Chart: App1ChartPoint[] = [
  { week: "26 Apr", opened: 0, completed: 0 },
  { week: "3 May", opened: 0, completed: 0 },
  { week: "10 May", opened: 0, completed: 0 },
  { week: "17 May", opened: 0, completed: 0 },
  { week: "24 May", opened: 0, completed: 0 },
  { week: "31 May", opened: 0, completed: 0 },
  { week: "7 Jun", opened: 0, completed: 0 },
  { week: "14 Jun", opened: 0, completed: 0 },
];

export const app1Projects: App1Project[] = [];

export const app1Activity: App1ActivityItem[] = [];

const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parse the demo date strings ("19 June, 11:40" · "14 June 2027" · "14 June 2027, 10:00"). */
function parseDemoDate(input: string): number | null {
  const m = input.match(/(\d{1,2})\s+([A-Za-z]+)(?:,?\s*(\d{4}))?(?:,?\s*(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const mon = MONTHS[m[2].toLowerCase()];
  if (mon === undefined) return null;
  const day = Number(m[1]);
  const year = m[3] ? Number(m[3]) : 2027;
  const hh = m[4] ? Number(m[4]) : 12;
  const mm = m[5] ? Number(m[5]) : 0;
  const d = new Date(year, mon, day, hh, mm);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function startOfWeek(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

function weekLabel(ms: number): string {
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function fallbackMeta(m: Matter): TaskMeta {
  return {
    matterId: m.id,
    title: m.name,
    category: m.kind,
    due: "This week",
    priority: "Normal",
    focus: m.summary,
    milestones: [
      { id: "g1", label: "Matter opened & team assigned", ownerRole: "partner", state: 2, weight: 1 },
      { id: "g2", label: "Documents indexed", ownerRole: "editor", state: 1, weight: 1 },
      { id: "g3", label: "Draft review in progress", ownerRole: "editor", state: 1, weight: 1 },
      { id: "g4", label: "Partner sign-off", ownerRole: "partner", state: 0, weight: 1 },
    ],
    memberFocus: {},
    brief: [{ heading: "Matter", body: m.summary }],
    facts: [
      { label: "Client", value: m.client },
      { label: "Firm", value: m.firm },
      { label: "Reference", value: m.ref },
    ],
    openIssues: [],
  };
}

function toUser(name: string, extra?: Partial<App1User>): App1User {
  const known = USERS.find((u) => u.name === name);
  return {
    name,
    email: known?.email || "",
    avatar: AVATARS[name],
    initials: initialsOf(name),
    designation: known?.designation,
    ...extra,
  };
}

function statusFor(m: Matter): App1ProjectStatus {
  if (m.status === "Review") return "In review";
  if (m.status === "Closing") return "Planning";
  return "In progress";
}

function shortDue(due: string): string {
  // "30 June 2027 · 17:00 IST" → "30 June 2027"
  return due.split("·")[0].trim();
}

type Bucket = { opened: number; completed: number };

/**
 * Derive the dashboard from the signed-in employee's own matters only.
 * Nothing from matters outside `myMatters()` is read, so private work never leaks.
 */
export function useApp1Data(): App1Data {
  const { user, state, myMatters, users } = useSamhita();

  return React.useMemo<App1Data>(() => {
    const matters = myMatters();
    const matterIds = new Set(matters.map((m) => m.id));
    const metaFor = (m: Matter) => TASK_META[m.id] || fallbackMeta(m);

    const docs = state.files.filter((f) => matterIds.has(f.matter_id) && !f.archived);
    const docIds = new Set(docs.map((d) => d.id));
    const comments = state.comments.filter((c) => docIds.has(c.doc_id));
    const branchIds = new Set(state.branches.filter((b) => docIds.has(b.doc_id)).map((b) => b.id));
    const revisions = state.revisions.filter((r) => branchIds.has(r.branchId));
    const activity = state.activity.filter((a) => (a.matterId ? matterIds.has(a.matterId) : true));

    // ---- Stats -------------------------------------------------------------
    const milestones = matters.flatMap((m) => metaFor(m).milestones);
    const doneMilestones = milestones.filter((ms) => ms.state === 2).length;
    const openMilestones = milestones.filter((ms) => ms.state !== 2).length;
    const inProgress = milestones.filter((ms) => ms.state === 1).length;
    const avgProgress = matters.length ? Math.round(matters.reduce((a, m) => a + taskProgress(metaFor(m)), 0) / matters.length) : 0;
    const activeMembers = state.team.filter((t) => matterIds.has(t.matter_id) && t.status === "Active");
    const memberIds = new Set(activeMembers.map((t) => t.user_id));
    const reviewCount = matters.filter((m) => m.status === "Review").length;

    const stats: App1Stat[] = [
      {
        label: "Total projects",
        value: String(matters.length),
        hint: matters.length ? `${reviewCount} in review · ${matters.length - reviewCount} active` : "No matters assigned yet",
        icon: FileText,
      },
      {
        label: "Active tasks",
        value: String(openMilestones),
        hint: inProgress ? `${inProgress} moving this week` : "milestones still to close",
        icon: ClipboardList,
      },
      {
        label: "Team members",
        value: String(memberIds.size),
        hint: activeMembers.length ? `${activeMembers.length} seats across matters` : "across your matters",
        icon: Users,
      },
      {
        label: "Completion rate",
        value: `${avgProgress}%`,
        hint: `${doneMilestones}/${milestones.length} milestones completed`,
        icon: BarChart3,
      },
    ];

    // ---- Chart: work opened vs completed per week (8 weeks ending at the latest event)
    type Dated = { at: number; opened: number; completed: number };
    const events: Dated[] = [];
    const push = (raw: string, opened = 0, completed = 0) => {
      const at = parseDemoDate(raw);
      if (at !== null) events.push({ at, opened, completed });
    };
    // Live timestamps are epoch ms; clamp anything beyond the seeded 2027 timeline to its week.
    const fromEpoch = (ms: number, opened = 0, completed = 0) => {
      if (Number.isFinite(ms)) events.push({ at: ms, opened, completed });
    };

    activity.forEach((a) => push(a.at, 1, 0));
    docs.forEach((d) => push(d.issued, 1, 0));
    comments.forEach((c) => push(c.created, 1, c.resolved ? 1 : 0));
    revisions.forEach((r) => fromEpoch(r.created, r.kind === "merge" ? 0 : 1, r.kind === "merge" ? 1 : 0));
    state.reviewRequests
      .filter((r) => docIds.has(r.docId))
      .forEach((r) => {
        fromEpoch(r.requestedAt, 1, 0);
        if (r.mergedAt) fromEpoch(r.mergedAt, 0, 1);
      });
    state.approvals.filter((a) => docIds.has(a.docId)).forEach((a) => fromEpoch(a.approvedAt, 0, 1));
    state.merges.filter((m) => docIds.has(m.docId)).forEach((m) => fromEpoch(m.mergedAt, 0, 1));
    state.ai
      .filter((r) => matterIds.has(r.matterId))
      .forEach((r) => fromEpoch(r.createdAt, 1, r.appliedRevId ? 1 : 0));

    const anchor = events.length ? Math.max(...events.map((e) => e.at)) : Date.now();
    const anchorWeek = startOfWeek(anchor);
    const weekStarts: number[] = [];
    for (let i = 7; i >= 0; i--) {
      const d = new Date(anchorWeek);
      d.setDate(d.getDate() - i * 7);
      weekStarts.push(d.getTime());
    }
    const buckets = new Map<number, Bucket>(weekStarts.map((w) => [w, { opened: 0, completed: 0 }]));
    events.forEach((e) => {
      // Events newer than the anchor (e.g. live edits stamped with the real clock) roll into the latest week.
      const at = e.at > anchorWeek + 6 * 86400000 ? anchorWeek : e.at;
      const w = startOfWeek(at);
      const b = buckets.get(w);
      if (!b) return;
      b.opened += e.opened;
      b.completed += e.completed;
    });
    const chart: App1ChartPoint[] = weekStarts.map((w) => ({
      week: weekLabel(w),
      opened: buckets.get(w)?.opened ?? 0,
      completed: buckets.get(w)?.completed ?? 0,
    }));

    // ---- Active projects (matters)
    const projects: App1Project[] = matters.map((m) => {
      const meta = metaFor(m);
      const members: App1User[] = activeMembers
        .filter((t) => t.matter_id === m.id)
        .flatMap((t) => {
          const u = users.find((x) => x.id === t.user_id) || USERS.find((x) => x.id === t.user_id);
          return u ? [toUser(u.name, { email: u.email, designation: u.designation })] : [];
        });
      return {
        id: m.id,
        name: m.name,
        status: statusFor(m),
        description: meta.focus,
        progress: taskProgress(meta),
        dueDate: shortDue(meta.due),
        team: members,
        href: `/matter/${m.id}`,
      };
    });

    // ---- Recent activity (newest first)
    const recent: App1ActivityItem[] = [...activity]
      .reverse()
      .slice(0, 7)
      .map((a) => ({
        id: a.id,
        person: toUser(a.actor),
        action: `${a.action} · ${a.detail}`,
        time: a.at,
        href: a.matterId && matterIds.has(a.matterId) ? `/matter/${a.matterId}/activity` : undefined,
      }));

    const displayUser: App1User = user
      ? toUser(user.name, { email: user.email, avatar: AVATARS[user.name], designation: user.designation || user.title })
      : app1User;

    return {
      user: displayUser,
      stats,
      chart,
      projects,
      activity: recent,
      hasMatters: matters.length > 0,
    };
  }, [user, state, myMatters, users]);
}
