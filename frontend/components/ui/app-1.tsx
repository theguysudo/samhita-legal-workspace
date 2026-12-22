"use client";

import React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  BarChart3,
  Bell,
  ClipboardList,
  FileText,
  Search,
  Users,
} from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Progress } from "@/components/ui/progress";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/app-1-utils/sidebar";

import {
  app1Activity,
  app1Chart,
  app1ChartConfig,
  app1Projects,
  app1User,
  initialsOf,
  useApp1Data,
} from "@/components/ui/app-1-utils/app-1-data";
import { APP1_NAV, App1Sidebar } from "@/components/ui/app-1-utils/app-1-sidebar";
import { GradientCanvas } from "@/components/GradientCanvas";
import { useSamhita } from "@/lib/store";

const STATUS_VARIANT = {
  "In progress": "default",
  "In review": "secondary",
  Planning: "outline",
} as const;

function SearchPanel({ onClose }: { onClose: () => void }) {
  const { myMatters } = useSamhita();
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const matters = myMatters();
  const query = q.trim().toLowerCase();
  const navMatches = APP1_NAV.filter((n) => !query || n.label.toLowerCase().includes(query));
  const matterMatches = matters.filter((m) => !query || m.name.toLowerCase().includes(query) || m.client.toLowerCase().includes(query));

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <div className="fixed inset-0 z-40" onMouseDown={onClose}>
      <div
        className="absolute right-4 top-[68px] z-50 w-[min(92vw,360px)] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Search workspace"
      >
        <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search pages and matters…"
            className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter") {
                if (matterMatches[0]) go(`/matter/${matterMatches[0].id}`);
                else if (navMatches[0]) go(navMatches[0].href);
              }
            }}
          />
        </div>
        <div className="mt-2 max-h-[50vh] overflow-y-auto thin-scroll">
          {matterMatches.length > 0 && (
            <>
              <div className="px-1.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Matters</div>
              {matterMatches.slice(0, 5).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => go(`/matter/${m.id}`)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-primary" />
                  <span className="truncate">{m.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{m.ref}</span>
                </button>
              ))}
            </>
          )}
          {navMatches.length > 0 && (
            <>
              <div className="px-1.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Pages</div>
              {navMatches.map((n) => {
                const I = n.icon;
                return (
                  <button
                    key={n.href}
                    type="button"
                    onClick={() => go(n.href)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    <I className="size-4 text-muted-foreground" />
                    {n.label}
                  </button>
                );
              })}
            </>
          )}
          {navMatches.length === 0 && matterMatches.length === 0 && (
            <div className="px-2 py-4 text-center text-sm text-muted-foreground">No matches for “{q}”.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function BellPanel({ onClose }: { onClose: () => void }) {
  const data = useApp1Data();
  return (
    <div className="fixed inset-0 z-40" onMouseDown={onClose}>
      <div
        className="absolute right-4 top-[68px] z-50 w-[min(92vw,360px)] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Recent activity"
      >
        <div className="flex items-center justify-between px-1 pb-2">
          <span className="text-sm font-semibold">Recent activity</span>
          <Link href="/updates" onClick={onClose} className="text-xs font-medium text-primary hover:underline">
            View all
          </Link>
        </div>
        <ol className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto thin-scroll">
          {data.activity.slice(0, 6).map((a) => (
            <li key={a.id} className="flex gap-2.5">
              <Avatar className="size-7 shrink-0">
                <AvatarImage src={a.person.avatar} alt={a.person.name} className="object-[50%_15%]" />
                <AvatarFallback>{a.person.initials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="text-xs leading-snug">
                  <span className="font-medium">{a.person.name}</span> <span className="text-muted-foreground">{a.action}</span>
                </p>
                <p className="text-[11px] text-muted-foreground">{a.time}</p>
              </div>
            </li>
          ))}
          {data.activity.length === 0 && <li className="px-1 py-3 text-sm text-muted-foreground">No activity yet.</li>}
        </ol>
      </div>
    </div>
  );
}

function Dashboard() {
  const { user, ready, backendOnline, demoMode } = useSamhita();
  const router = useRouter();
  const params = useSearchParams();
  const denied = params.get("denied");
  const live = useApp1Data();
  const [panel, setPanel] = React.useState<"search" | "bell" | null>(null);

  React.useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <span className="size-5 animate-spin rounded-full border-2 border-muted border-t-primary" />
          <span className="text-[12px] uppercase tracking-[0.18em]">Opening Samhita…</span>
        </div>
      </div>
    );
  }
  if (!user) return null;

  // Live workspace data when a session is present; static exports keep the component previewable.
  const profile = live.user ?? app1User;
  const stats = live.stats;
  const chart = live.chart.length ? live.chart : app1Chart;
  const projects = live.projects.length ? live.projects : app1Projects;
  const activity = live.activity.length ? live.activity : app1Activity;

  return (
    <SidebarProvider>
      <App1Sidebar />
      {/*
        min-w-0: the inset is a flex item, and a flex item's min-width is `auto`, so it
        refuses to shrink below the min-content width of the widest thing inside it. At
        tablet widths, where the sidebar becomes permanent, that pushed the inset ~23px
        past the viewport and ate the right padding off every card.
      */}
      <SidebarInset className="app1-inset min-w-0">
        <header className="app1-topbar sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background px-4 sm:px-6">
          <SidebarTrigger aria-label="Toggle navigation" />
          <h1 className="truncate text-lg font-semibold">
            Welcome back, {profile.name.split(" ")[0]}
          </h1>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Search" aria-expanded={panel === "search"} onClick={() => setPanel((p) => (p === "search" ? null : "search"))}>
              <Search />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Notifications" aria-expanded={panel === "bell"} onClick={() => setPanel((p) => (p === "bell" ? null : "bell"))}>
              <Bell />
            </Button>
            <Avatar className="ml-1 size-8">
              <AvatarImage
                src={profile.avatar}
                alt={profile.name}
                className="object-[50%_15%]"
              />
              <AvatarFallback>{profile.initials}</AvatarFallback>
            </Avatar>
          </div>
        </header>
        {panel === "search" && <SearchPanel onClose={() => setPanel(null)} />}
        {panel === "bell" && <BellPanel onClose={() => setPanel(null)} />}

        {!backendOnline && (
          <div className="flex items-center justify-center gap-2 border-b border-border bg-secondary px-4 py-1.5 text-xs font-medium text-secondary-foreground">
            {demoMode
              ? "Running on local seeded demo data — start the FastAPI backend on localhost:8000 to switch to live API mode."
              : "Connected through /api proxy to the Samhita backend."}
          </div>
        )}

        <main className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
          {denied && (
            <div className="fade-up flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
              <div>
                <strong>Access removed.</strong> You no longer have access to that matter. New reads, edits and live updates are blocked. Any unsent text in the
                open tab <strong>was not saved</strong>.
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => (
              <Card key={stat.label}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-sm font-medium">
                    {stat.label}
                  </CardTitle>
                  <stat.icon
                    aria-hidden
                    className="size-5 text-muted-foreground"
                  />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-semibold tabular-nums">
                    {stat.value}
                  </p>
                  <p className="text-xs text-muted-foreground">{stat.hint}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Task throughput</CardTitle>
              <CardDescription>
                Tasks opened against tasks completed over the last eight weeks
              </CardDescription>
            </CardHeader>
            <CardContent>
              {/* ChartContainer supplies the responsive wrapper and the CSS variables the series read. */}
              <ChartContainer config={app1ChartConfig} className="h-64 w-full">
                <AreaChart
                  data={chart}
                  margin={{ left: 4, right: 4, top: 8 }}
                  accessibilityLayer
                >
                  <defs>
                    <linearGradient
                      id="app1Completed"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="var(--color-completed)"
                        stopOpacity={0.25}
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--color-completed)"
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="week"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                  />
                  <YAxis tickLine={false} axisLine={false} width={32} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {/* The two series separate by form, not by luminance, so they stay readable in both themes. */}
                  <Area
                    dataKey="opened"
                    type="monotone"
                    stroke="var(--color-opened)"
                    strokeDasharray="4 4"
                    fill="none"
                    strokeWidth={2}
                  />
                  <Area
                    dataKey="completed"
                    type="monotone"
                    stroke="var(--color-completed)"
                    fill="url(#app1Completed)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Active projects</CardTitle>
                <CardDescription>Your current project progress</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                {projects.map((project) => (
                  <Link key={project.id} href={project.href} className="flex flex-col gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-medium">
                        {project.name}
                      </h3>
                      <Badge variant={STATUS_VARIANT[project.status]}>
                        {project.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {project.description}
                    </p>
                    <div className="flex items-center gap-3">
                      <Progress
                        value={project.progress}
                        aria-label={`${project.name} progress`}
                      />
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {project.progress}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1">
                        {project.team.map((member) => (
                          <Avatar key={member.name} className="size-6">
                            <AvatarImage
                              src={member.avatar}
                              alt={member.name}
                              className="object-[50%_15%]"
                            />
                            <AvatarFallback className="text-[10px]">
                              {member.initials}
                            </AvatarFallback>
                          </Avatar>
                        ))}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Due {project.dueDate}
                      </span>
                    </div>
                  </Link>
                ))}
                {projects.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                    No matter is assigned to this account. Ask a partner for an invitation.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent activity</CardTitle>
                <CardDescription>Latest updates from your team</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="flex flex-col gap-4">
                  {activity.map((entry) => (
                    <li key={entry.id} className="flex items-start gap-3">
                      <Avatar className="size-8">
                        <AvatarImage
                          src={entry.person.avatar}
                          alt={entry.person.name}
                          className="object-[50%_15%]"
                        />
                        <AvatarFallback className="text-xs">
                          {entry.person.initials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug">
                          <span className="font-medium">
                            {entry.person.name}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            {entry.action}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {entry.time}
                        </p>
                      </div>
                    </li>
                  ))}
                  {activity.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No activity recorded yet.</li>}
                </ol>
              </CardContent>
            </Card>
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

export function App1() {
  const revealRef = React.useRef({ v: 0 });
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    revealRef.current.v = 1;
  }, []);
  // Dynamic specular highlights that follow the pointer across the glass cards.
  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    let px = 50;
    let py = 28;
    const paint = () => {
      raf = 0;
      root.style.setProperty('--lg-px', `${px.toFixed(1)}%`);
      root.style.setProperty('--lg-py', `${py.toFixed(1)}%`);
    };
    const onMove = (e: PointerEvent) => {
      px = (e.clientX / Math.max(1, window.innerWidth)) * 100;
      py = (e.clientY / Math.max(1, window.innerHeight)) * 100;
      if (!raf) raf = requestAnimationFrame(paint);
      const target = e.target instanceof Element
        ? e.target.closest<HTMLElement>('[data-slot="card"], .card, .lg-panel, .app1-card, .lg-panel-soft, .lg-glass-reactive')
        : null;
      if (target) {
        const r = target.getBoundingClientRect();
        target.style.setProperty('--lg-x', `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
        target.style.setProperty('--lg-y', `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div ref={rootRef} className="lg-shell relative flex min-h-screen bg-paper">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />
      <div className="relative z-10 flex min-h-screen w-full min-w-0">
        <Dashboard />
      </div>
    </div>
  );
}

export default App1;
