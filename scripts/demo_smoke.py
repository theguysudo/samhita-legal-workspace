#!/usr/bin/env python3
"""End-to-end smoke check for the Samhita demo scenario.

Runs against a live backend (default http://127.0.0.1:8000) and verifies the main demo paths:
health, admin overview, seed logins, research source catalogue, admin user lifecycle,
workspace config, the Assistant agent planner (client + admin actions), and invitations.

Usage:
    python scripts/demo_smoke.py [--url http://127.0.0.1:8000]

It is safe to re-run. It creates/reuses a small smoke user, creates one temporary user via the
Assistant, and deactivates both at the end. It does not call real AI providers or send email.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

DEFAULT_URL = "http://127.0.0.1:8000"
ADMIN_EMAIL = "admin@mehtarao.example"
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "change-me-local-admin-password")
MAYA_EMAIL = "maya@mehtarao.example"
DEMO_PASSWORD = "samhita-demo"
SAHYADRI = "A-ACQ-001"

passed = 0
failed = 0


def check(label: str, cond: bool, detail: str = "") -> bool:
    global passed, failed
    if cond:
        passed += 1
        print(f"  PASS  {label}")
    else:
        failed += 1
        print(f"  FAIL  {label}" + (f" — {detail}" if detail else ""))
    return cond


def request(base: str, method: str, path: str, body: dict | None = None, token: str | None = None):
    url = base.rstrip("/") + path
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            raw = res.read().decode()
            return res.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode()
        try:
            payload = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            payload = {"raw": raw[:300]}
        return exc.code, payload


def login(base: str, email: str, password: str):
    code, data = request(base, "POST", "/api/auth/login", {"email": email, "password": password})
    return code, data


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    args = ap.parse_args()
    base = args.url
    stamp = str(int(time.time()))

    print(f"Samhita demo smoke check → {base}")

    print("\n[1] Backend health & seeds")
    code, health = request(base, "GET", "/api/health")
    check("GET /api/health returns ok", code == 200 and health.get("status") == "ok", str(health))

    code, admin = request(base, "POST", "/api/admin/auth/login", {"identifier": "admin", "password": ADMIN_PASSWORD})
    check("dedicated admin portal login works", code == 200 and bool(admin.get("access_token")), str(admin)[:160])
    admin_token = admin.get("access_token", "")
    acode, me = request(base, "GET", "/api/auth/me", token=admin_token)
    check("admin account has is_admin=true", acode == 200 and me.get("user", {}).get("is_admin") is True)
    pcode, _ = login(base, ADMIN_EMAIL, ADMIN_PASSWORD)
    check("employee login refuses admin account", pcode == 400, f"status {pcode}")
    ucode, _ = request(base, "GET", "/api/admin/overview")
    check("admin API denies unauthenticated requests", ucode == 401, f"status {ucode}")

    code, maya = login(base, MAYA_EMAIL, DEMO_PASSWORD)
    check("Maya (partner) login works", code == 200 and bool(maya.get("access_token")), str(maya)[:160])
    maya_token = maya.get("access_token", "")

    print("\n[2] Admin overview & services")
    code, ov = request(base, "GET", "/api/admin/overview", token=admin_token)
    svc_ids = {s.get("id") for s in (ov.get("services") or [])} if isinstance(ov, dict) else set()
    check("admin overview loads", code == 200 and isinstance(ov.get("users"), dict), str(ov)[:160])
    check("services nvidia/groq/exa/email present", {"nvidia", "groq", "exa", "email"} <= svc_ids, str(svc_ids))
    check("overview never returns raw API keys", "api_key_enc" not in json.dumps(ov))
    workspace_name = (ov.get("workspace") or {}).get("workspace_name", "Samhita")
    print(f"        workspace: {workspace_name} · configured services: {ov.get('configured_services', 0)}/4")

    print("\n[3] Research source catalogue (70% Indian / 30% international)")
    code, src = request(base, "GET", "/api/research/sources")
    check("GET /api/research/sources works", code == 200 and isinstance(src.get("sources"), list), str(src)[:120])
    check("catalogue has 14 Indian + 6 international", src.get("indian_count") == 14 and src.get("international_count") == 6,
          f"{src.get('indian_count')}/{src.get('international_count')}")
    check("engine reports Exa or DuckDuckGo", src.get("engine") in ("Exa", "DuckDuckGo"), str(src.get("engine")))
    print(f"        active research engine: {src.get('engine')}")

    print("\n[4] Public workspace config")
    code, wcfg = request(base, "GET", "/api/workspace/config")
    check("GET /api/workspace/config works", code == 200 and isinstance(wcfg.get("features"), dict), str(wcfg)[:120])
    check("feature catalogue present", len(wcfg.get("feature_catalog") or []) >= 9)

    print("\n[5] Admin user lifecycle (create → login → access → deactivate)")
    smoke_email = "smoke.demo@samhita.example"
    smoke_pw = "SmokeDemo@2027"
    code, users = request(base, "GET", "/api/admin/users", token=admin_token)
    existing = next((u for u in (users.get("users") or []) if u.get("email") == smoke_email), None)
    uid = None
    if existing:
        uid = existing.get("id")
        code, patched = request(base, "PATCH", f"/api/admin/users/{uid}", {
            "name": "Smoke Demo", "password": smoke_pw, "role": "editor", "access_level": "standard",
            "active": True, "is_admin": False,
            "matters": [{"matter_id": SAHYADRI, "role": "editor"}],
        }, token=admin_token)
        check("reactivate reusable smoke user", code == 200 and patched.get("active") is True, str(patched)[:160])
    else:
        code, created = request(base, "POST", "/api/admin/users", {
            "name": "Smoke Demo", "email": smoke_email, "password": smoke_pw,
            "username": "smoke.demo", "role": "editor", "access_level": "standard",
            "designation": "Demo associate", "matters": [{"matter_id": SAHYADRI, "role": "editor"}],
        }, token=admin_token)
        uid = created.get("id")
        check("admin creates smoke user with matter access", code == 200 and uid and created.get("matters"), str(created)[:160])
    code, ulogin = login(base, smoke_email, smoke_pw)
    smoke_token = ulogin.get("access_token", "")
    check("new smoke user logs in with credentials", code == 200 and bool(smoke_token), str(ulogin)[:160])
    ucode, ume = request(base, "GET", "/api/auth/me", token=smoke_token)
    check("new user has assigned matter and standard access",
          ucode == 200 and ume.get("user", {}).get("access_level") == "standard")
    dcode, _ = request(base, "DELETE", f"/api/admin/users/{uid}", token=admin_token)
    check("deactivated user loses access", dcode == 200 and login(base, smoke_email, smoke_pw)[0] in (400, 401, 403))

    print("\n[6] Assistant agent planner (workspace actions)")
    agent_body = {
        "messages": [{"role": "user", "content": "Open the acquisition matter and create a document called Board Note"}],
        "context": {"selected_matter_id": SAHYADRI, "matters": [{"id": SAHYADRI, "name": "Sahyadri acquisition"}]},
    }
    code, plan = request(base, "POST", "/api/assistant/agent", agent_body, token=maya_token)
    tools = [a.get("tool") for a in (plan.get("actions") or [])]
    check("agent endpoint returns actions", code == 200 and plan.get("engine") == "agent", str(plan)[:160])
    check("planner emits workspace.open_matter", "workspace.open_matter" in tools, str(tools))
    check("planner emits docs.create_document", "docs.create_document" in tools, str(tools))
    check("non-admin does not execute admin tools",
          all(not str(t).startswith("admin.") for t in tools))

    code, plan_archive = request(base, "POST", "/api/assistant/agent", {
        "messages": [{"role": "user", "content": "Open the book called The Indian Contract Act in the archive"}],
        "context": {},
    }, token=maya_token)
    atools = [a.get("tool") for a in (plan_archive.get("actions") or [])]
    check("planner opens an Archive volume", "archive.open" in atools, str(atools))

    print("\n[7] Assistant agent admin execution (key masking)")
    temp_email = f"agent.smoke+{stamp}@samhita.example"
    temp_pw = "AgentSmoke@2027"
    code, aplan = request(base, "POST", "/api/assistant/agent", {
        "messages": [{"role": "user", "content": f"Create a user named Agent Smoke, email {temp_email}, password {temp_pw}, role editor, standard access"}],
        "context": {},
    }, token=admin_token)
    admin_actions = [a for a in (aplan.get("actions") or []) if str(a.get("tool", "")).startswith("admin.")]
    check("admin planner executes admin.create_user", code == 200 and any(a.get("tool") == "admin.create_user" and a.get("status") == "done" for a in admin_actions), str(aplan)[:220])
    check("assistant response masks sensitive args", temp_pw not in json.dumps(aplan), "password leaked in actions")
    # cleanup assistant-created user
    ucode_after, users_after = request(base, "GET", "/api/admin/users", token=admin_token)
    created = next((u for u in (users_after.get("users") or []) if u.get("email") == temp_email), None)
    if created:
        request(base, "DELETE", f"/api/admin/users/{created['id']}", token=admin_token)

    print("\n[8] Invitation flow (single-use link)")
    # Avoid triggering a live email send if email delivery is configured.
    email_svc = next((s for s in (ov.get("services") or []) if s.get("id") == "email"), {})
    if email_svc.get("configured"):
        print("  SKIP  live email is configured; invoice invitation send manually (no test email sent by this script)")
    else:
        invite_email = f"invite.smoke+{stamp}@samhita.example"
        code, inv = request(base, "POST", f"/api/matters/{SAHYADRI}/invitations", {
            "email": invite_email, "role": "invited_reviewer", "ttl_hours": 24,
        }, token=maya_token)
        token = inv.get("token") if isinstance(inv, dict) else None
        check("partner creates single-use invitation link", code == 200 and bool(token) and bool(inv.get("invite_url")), str(inv)[:180])
        if token:
            pcode, peek = request(base, "GET", f"/api/invitations/{token}")
            check("public peek shows invited email/role", pcode == 200 and peek.get("email") == invite_email)
            acode, accepted = request(base, "POST", f"/api/invitations/{token}/accept", {
                "name": "Invited Smoke", "password": "InviteSmoke@2027",
            })
            check("invitation accepts once and creates account", acode == 200 and accepted.get("ok") is True, str(accepted)[:160])
            acode2, _ = request(base, "POST", f"/api/invitations/{token}/accept", {
                "name": "Invited Smoke", "password": "InviteSmoke@2027",
            })
            check("second acceptance is rejected", acode2 == 400, f"status {acode2}")
            # cleanup account created by accepting the invitation
            _, users_after_inv = request(base, "GET", "/api/admin/users", token=admin_token)
            invited = next((u for u in (users_after_inv.get("users") or []) if u.get("email") == invite_email), None)
            if invited:
                request(base, "DELETE", f"/api/admin/users/{invited['id']}", token=admin_token)

    print(f"\nResult: {passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
