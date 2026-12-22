"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FileText,
  Globe,
  House,
  Library,
  LogOut,
  Map as MapIcon,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Table2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useSamhita } from "@/lib/store";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/app-1-utils/sidebar";
import { cn } from "@/lib/utils";
import { featureEnabled, hrefEnabled } from "@/lib/workspaceConfig";

export const APP1_NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/app", label: "Updates", icon: House },
  { href: "/assistant", label: "Assistant", icon: Sparkles },
  { href: "/cowork", label: "CoWork", icon: Users },
  { href: "/docs", label: "Docs", icon: FileText },
  { href: "/sheet", label: "Sheets", icon: Table2 },
  { href: "/research", label: "Research", icon: Globe },
  { href: "/archive", label: "Archive", icon: Library },
  { href: "/atlas", label: "Atlas", icon: MapIcon },
  { href: "/studio", label: "Studio", icon: Play },
];

const ACCESS_LABEL: Record<string, string> = {
  full: "Full access",
  executive: "Executive",
  standard: "Standard",
  basic: "Basic",
  reviewer: "Reviewer",
};

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/**
 * Samhita workspace sidebar in the App1 dashboard shell.
 * Uses the real NAV, the signed-in employee's matters, connection state and sign-out.
 */
export function App1Sidebar({ onNavigate }: { onNavigate?: () => void } = {}) {
  const { user, myMatters, state, backendOnline, demoMode, resetDemo, logout, setAfterRevoke, workspaceConfig } = useSamhita();
  const pathname = usePathname();
  const router = useRouter();
  const { open, isMobile, setOpen } = useSidebar();
  const collapsed = !isMobile && !open;

  // Mirror the shell's revoked-access handler so the standalone dashboard route behaves the same.
  React.useEffect(() => {
    setAfterRevoke((userId, matterId) => {
      if (user && userId === user.id) {
        void matterId;
        router.replace(`/app?denied=${matterId}`);
      }
    });
    return () => setAfterRevoke(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (!user) return null;

  const matters = myMatters();
  const navItems: { href: string; label: string; icon: LucideIcon }[] = [
    ...APP1_NAV.filter((n) => hrefEnabled(workspaceConfig, n.href)),
    ...workspaceConfig.custom_features
      .filter((f) => f.enabled !== false)
      .map((f) => ({ href: f.href, label: f.label, icon: Sparkles as LucideIcon })),
    ...(user.isAdmin && featureEnabled(workspaceConfig, "admin")
      ? [{ href: "/admin", label: "Admin", icon: Shield as LucideIcon }]
      : []),
  ];
  const go = () => {
    if (isMobile) setOpen(false);
    onNavigate?.();
  };

  return (
    <Sidebar className="app1-sidebar">
      <SidebarHeader className={cn("px-3 pb-1 pt-3.5", collapsed && "items-center px-2")}>
        <Link href="/app" onClick={go} className={cn("flex items-center gap-2.5 rounded-lg px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50", collapsed && "justify-center px-0")}>
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black p-1 shadow-sm ring-1 ring-white/20">
            <img src="/samhita-emblem.png" alt="" className="h-full w-full object-contain" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="display block text-[18px] leading-none text-foreground">{workspaceConfig.workspace_name || "Samhita"}</span>
              <span className="mt-0.5 block text-[9px] uppercase tracking-[0.2em] text-muted-foreground">Legal workspace</span>
            </span>
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent className="thin-scroll pb-1">
        <SidebarGroup>
          {!collapsed && <SidebarGroupLabel>Workspace</SidebarGroupLabel>}
          <SidebarMenu>
            {navItems.map((n) => {
              const active = n.href === "/app" ? pathname === "/app" : pathname?.startsWith(n.href);
              const I = n.icon;
              return (
                <SidebarMenuItem key={n.href}>
                  <SidebarMenuButton
                    href={n.href}
                    active={active}
                    onClick={(e) => {
                      // Real navigation through next/link keeps client state; fall back to router for plain anchors.
                      e.preventDefault();
                      router.push(n.href);
                      go();
                    }}
                    title={collapsed ? n.label : undefined}
                    className={cn("w-full", collapsed && "justify-center px-0")}
                  >
                    <I />
                    {!collapsed && <span className="truncate">{n.label}</span>}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup>
          {!collapsed && <SidebarGroupLabel>Your matters</SidebarGroupLabel>}
          <SidebarMenu>
            {matters.map((m) => {
              const active = pathname?.startsWith(`/matter/${m.id}`);
              return (
                <SidebarMenuItem key={m.id}>
                  <SidebarMenuButton
                    href={`/matter/${m.id}`}
                    active={active}
                    onClick={(e) => {
                      e.preventDefault();
                      router.push(`/matter/${m.id}`);
                      go();
                    }}
                    title={collapsed ? m.name : undefined}
                    className={cn("w-full", collapsed && "justify-center px-0")}
                  >
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        m.id === "A-RESTRICTED-002" ? "bg-seal" : m.firm_id === "FIRM-B" ? "bg-ochre" : "bg-primary",
                      )}
                    />
                    {!collapsed && <span className="truncate">{m.name}</span>}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
            {matters.length === 0 && !collapsed && (
              <div className="px-2.5 py-1 text-xs text-muted-foreground">No matter access.</div>
            )}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className={cn("gap-2.5", collapsed && "items-center px-2")}>
        {!collapsed && (
          <div className="rounded-xl border border-border bg-card/60 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Connection</span>
              <span className={cn("size-2 rounded-full", backendOnline ? "bg-moss" : "bg-ochre")} />
            </div>
            <div className="mt-0.5 text-xs font-medium text-foreground">
              {backendOnline ? (demoMode ? "Backend reachable" : "Backend connected") : "Demo mode"}
            </div>
            <Button variant="outline" size="sm" className="mt-1.5 h-7 w-full text-xs" onClick={resetDemo} title="Restore seeded users, permissions, documents and branches">
              <RefreshCw className="size-3" /> Reset demo data
            </Button>
            <Button variant="ghost" size="sm" className="mt-1 h-7 w-full text-xs" asChild>
              <Link href="/demo/scenario" onClick={go} title="Open the guided demo scenario">
                Demo scenario
              </Link>
            </Button>
          </div>
        )}

        <div className={cn("flex items-center gap-2.5", collapsed ? "flex-col" : "w-full")}>
          <Avatar className="size-8 shrink-0">
            <AvatarFallback className="bg-primary text-primary-foreground">{initials(user.name)}</AvatarFallback>
          </Avatar>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold leading-tight text-foreground">{user.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">{user.designation || user.title}</div>
              <div className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-card px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground" title={user.powers}>
                <Shield className="size-2.5 shrink-0 text-primary" />
                <span className="truncate">{ACCESS_LABEL[user.accessLevel] || "Role access"}</span>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-muted-foreground"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              logout();
              router.replace("/login");
            }}
          >
            <LogOut className="size-4" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
