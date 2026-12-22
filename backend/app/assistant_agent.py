"""Workspace agent for the Samhita Assistant.

Turns natural-language instructions into validated tool calls. The LLM plans when a live provider
is configured; a deterministic command parser guarantees the common workspace/admin actions work
even without an LLM key. Admin tools execute server-side only when the caller is an administrator;
workspace/UI tools are returned to the signed-in browser to execute against local state.
"""
from __future__ import annotations

import json
import re
from typing import Any

from sqlalchemy.orm import Session

from . import ai_providers, services_config
from .models import AppSetting, Matter, User
from .config import get_settings

# Tools the browser executes (workspace state, navigation, Archive/Studio).
CLIENT_TOOLS: dict[str, str] = {
    "ui.navigate": "Navigate the workspace to a route path such as /app, /docs, /archive, /atlas, /studio, /admin.",
    "workspace.open_matter": "Open a matter's workspace. args: {matter_id}",
    "workspace.log_activity": "Record an activity/note on a matter's Updates/activity feed. args: {matter_id, action, detail}",
    "docs.create_document": "Create a new editable document in a matter (creates main branch + revision). args: {matter_id, title, content}",
    "docs.append_text": "Append a paragraph to an existing document. args: {doc_id, text}",
    "docs.open": "Open a document in the editor. args: {matter_id, doc_id?}",
    "archive.search": "Search the Archive real legal library for a query and open results. args: {query}",
    "archive.open": "Pick a book/volume in the Archive matching a title/query and open its detail card. args: {query}",
    "atlas.open": "Open the Atlas, optionally focusing a matter. args: {matter_id?}",
    "merge.open": "Open Merge Studio for a matter/document. args: {matter_id, doc_id?}",
    "research.search": "Run a Research desk search. args: {query, scope?}",
    "studio.open": "Open Studio, optionally selecting a template or instruction. args: {template?, instruction?}",
}

ADMIN_TOOLS: dict[str, str] = {
    "admin.create_user": "Create a workspace user with credentials and access. args: {name, email, password, username?, role? (partner|editor|invited_reviewer), access_level? (full|executive|standard|basic|reviewer), designation?, is_admin?, matters? [{matter_id, role}]}",
    "admin.update_user": "Update a user by id or email. args: {email?|user_id?, name?, password?, role?, access_level?, designation?, is_admin?, active?, matters?}",
    "admin.deactivate_user": "Deactivate a user account by email or user_id. args: {email?|user_id?}",
    "admin.set_service": "Configure an API service. service: nvidia|groq|exa|email. args: {service, api_key?, enabled?, model?, provider? (brevo|resend), from_email?, from_name?, public_base_url?}",
    "admin.toggle_feature": "Enable or disable a workspace feature. args: {feature (updates|assistant|cowork|docs|sheet|research|archive|atlas|studio|admin), enabled}",
    "admin.add_feature": "Add a custom workspace feature to the navigation. args: {label, href, description?, icon?, enabled?}",
    "admin.remove_feature": "Remove a custom workspace feature by id. args: {feature_id}",
    "admin.set_workspace": "Update workspace settings. args: {features?: {..}, custom_features?: [...], workspace_name?, welcome_note?}",
}

ALL_TOOLS = {**CLIENT_TOOLS, **ADMIN_TOOLS}

_SERVICE_ALIASES = {
    "updates": "/app", "dashboard": "/app", "app": "/app", "home": "/app",
    "assistant": "/assistant", "cowork": "/cowork", "docs": "/docs", "documents": "/docs",
    "sheets": "/sheet", "sheet": "/sheet", "research": "/research", "archive": "/archive",
    "atlas": "/atlas", "studio": "/studio", "admin": "/admin", "admin panel": "/admin",
    "settings": "/admin",
}
_ROLE_WORDS = {"partner": "partner", "editor": "editor", "reviewer": "invited_reviewer",
               "invited reviewer": "invited_reviewer", "viewer": "invited_reviewer"}
_ACCESS_WORDS = {"full": "full", "full access": "full", "executive": "executive", "standard": "standard",
                 "basic": "basic", "reviewer": "reviewer", "review": "reviewer"}


def _clean(value: Any, limit: int = 240) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _matter_for(text: str, context: dict[str, Any]) -> dict[str, Any] | None:
    matters = [m for m in (context.get("matters") or []) if isinstance(m, dict) and m.get("id")]
    low = text.lower()
    best = None
    for m in matters:
        name = str(m.get("name") or "")
        if (name and name.lower() in low) or str(m.get("id") or "").lower() in low:
            if best is None or len(name) > len(str(best.get("name") or "")):
                best = m
    if not best and once(text, r"\bmatter\b") and matters:
        # "open the matter" with no explicit name -> selected matter or first matter.
        sid = context.get("selected_matter_id")
        best = next((m for m in matters if m.get("id") == sid), matters[0])
    return best or (matters[0] if any(k in low for k in ("the matter", "current matter", "this matter")) else None)


def once(text: str, pattern: str, flags: int = re.I) -> re.Match[str] | None:
    return re.search(pattern, text, flags)


def _quoted(text: str) -> str | None:
    m = re.search(r"[\"“”']([^\"“”']{2,400})[\"“”']", text)
    return m.group(1).strip() if m else None


def _split_list(value: str) -> list[str]:
    return [x.strip() for x in re.split(r"[,;]|\band\b", value) if x.strip()]


def _dedupe_actions(actions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for a in actions:
        key = a["tool"] + json.dumps(a["args"], sort_keys=True, default=str)
        if key in seen:
            continue
        seen.add(key)
        deduped.append(a)
    return deduped


def rule_plan(text: str, context: dict[str, Any]) -> dict[str, Any]:
    """Deterministic parser for common workspace & admin commands."""
    raw = _clean(text, 2000)
    low = raw.lower()
    actions: list[dict[str, Any]] = []
    notes: list[str] = []

    def add(tool: str, args: dict[str, Any]) -> None:
        if tool in ALL_TOOLS:
            actions.append({"tool": tool, "args": args})

    # ---- Admin: create user -------------------------------------------------
    if re.search(r"\b(create|add|make|invite)\b.{0,30}\b(user|account|employee|colleague)\b", low):
        email_m = re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", raw, re.I)
        pw_m = re.search(r"\bpassword\s*(?:is|to|=|:)?\s*[\"']?([^\s\"',;]{8,128})", raw, re.I)
        name_m = re.search(r"\b(?:named|called|name(?:d)?\s*:?)\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){0,3})", raw)
        if not name_m:
            name_m = re.search(r"\b(?:user|account|employee)\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){0,3})", raw)
        role = "editor"
        for word, val in _ROLE_WORDS.items():
            if re.search(rf"\b(role\s*(?:is|:)?\s*|as\s+(?:an?\s+)?){re.escape(word)}\b", low):
                role = val
                break
        access = "standard"
        for word, val in _ACCESS_WORDS.items():
            if re.search(rf"\b(access(?: level)?\s*(?:is|:)?\s*|with\s+){re.escape(word)}\b", low):
                access = val
                break
        is_admin = "admin" in low and not re.search(r"\b(non[- ]admin|not an admin)\b", low)
        if email_m and pw_m:
            name = _clean(name_m.group(1) if name_m else (email_m.group(0).split("@")[0].replace(".", " ").title()), 120)
            add("admin.create_user", {
                "name": name,
                "email": email_m.group(0).lower(),
                "password": pw_m.group(1),
                "role": role,
                "access_level": access,
                "is_admin": bool(is_admin),
            })
            notes.append(f"Prepared account for {email_m.group(0)}.")
        else:
            notes.append("To create a user I need an email address and a password of at least 8 characters.")

    # ---- Admin: disable / enable feature -----------------------------------
    m = re.search(r"\b(disable|hide|remove|turn off|subtract)\s+(?:the\s+)?([a-z ]{2,30}?)(?:\s+(?:feature|section|tab|from the workspace|from workspace))?$", low)
    if m:
        feature = services_config.normalize_feature_id(m.group(2))
        if feature in services_config.DEFAULT_WORKSPACE["features"]:
            add("admin.toggle_feature", {"feature": feature, "enabled": False})
            notes.append(f"Disabling {feature}.")
    m = re.search(r"\b(enable|show|restore|turn on|add back)\s+(?:the\s+)?([a-z ]{2,30}?)(?:\s+(?:feature|section|tab))?$", low)
    if m:
        feature = services_config.normalize_feature_id(m.group(2))
        if feature in services_config.DEFAULT_WORKSPACE["features"]:
            add("admin.toggle_feature", {"feature": feature, "enabled": True})
            notes.append(f"Enabling {feature}.")

    # ---- Admin: custom feature ---------------------------------------------
    m = re.search(r"\badd (?:a )?custom feature\s+[\"']?(.+?)[\"']?(?:\s+(?:linking to|going to|at|pointing to|link:|href:?)\s+(\S+))?$", raw, re.I)
    if m and m.group(2) and (m.group(2).startswith("/") or m.group(2).startswith("https://")):
        add("admin.add_feature", {"label": _clean(m.group(1).strip("\"' "), 60), "href": m.group(2).strip(),
                                  "description": f"Custom feature added by the assistant"})
        notes.append(f"Adding custom feature “{_clean(m.group(1).strip(chr(34) + chr(39) + ' '), 60)}”.")

    # ---- Admin: services ----------------------------------------------------
    m = re.search(r"\b(?:set|configure|update|save)\s+(?:the\s+)?exa(?:\s+api)?\s*(?:key|api key)?\s*(?:to|as|=|:)?\s*[\"']?([A-Za-z0-9_\-]{12,200})", raw, re.I)
    if m:
        add("admin.set_service", {"service": "exa", "api_key": m.group(1), "enabled": True})
        notes.append("Saving the Exa API key.")
    for svc, pattern in (("nvidia", r"\bnvidia(?:\s+nim)?\b"), ("groq", r"\bgroq\b"), ("email", r"\bemail\b|\bbrevo\b|\bresend\b")):
        if svc == "exa":
            continue
        m = re.search(pattern + r".{0,40}\b(?:api\s*key|key)\b\s*(?:to|as|=|:)?\s*[\"']?([A-Za-z0-9_\-]{12,220})", raw, re.I)
        if m:
            args: dict[str, Any] = {"service": svc, "api_key": m.group(1), "enabled": True}
            if svc == "email":
                if "resend" in low:
                    args["provider"] = "resend"
                elif "brevo" in low:
                    args["provider"] = "brevo"
                fm = re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", raw, re.I)
                if fm:
                    args["from_email"] = fm.group(0).lower()
            add("admin.set_service", args)
            notes.append(f"Saving the {svc} credentials.")

    # ---- Workspace open matter ---------------------------------------------
    if re.search(r"\b(open|go to|show|launch)\b.{0,25}\bmatter\b", low) or re.search(r"\bopen\s+(?:the\s+)?(?:sahyadri|malabar|restricted|acquisition)", low):
        matter = _matter_for(raw, context)
        if matter:
            add("workspace.open_matter", {"matter_id": matter["id"]})
            notes.append(f"Opening {matter.get('name') or matter['id']}.")

    # ---- Log activity / note ------------------------------------------------
    if re.search(r"\b(add|log|record|post|create)\b.{0,30}\b(note|activity|update|task|reminder)\b", low):
        matter = _matter_for(raw, context)
        detail = _quoted(raw)
        if not detail:
            detail = re.sub(r"^.{0,60}?\b(?:note|activity|update|task|reminder)\b\s*(?:on|to|for|in|saying|that|:)?\s*", "", raw, flags=re.I).strip()
            detail = re.sub(r"\b(?:on|in|for)\s+(?:the\s+)?matter\b.*$", "", detail, flags=re.I).strip() or detail
        if matter and detail:
            add("workspace.log_activity", {
                "matter_id": matter["id"],
                "action": "Assistant note",
                "detail": _clean(detail, 400),
            })
            notes.append(f"Logging a note on {matter.get('name') or matter['id']}.")

    # ---- Docs create / append / open ---------------------------------------
    if re.search(r"\b(create|make|draft|add|new)\b.{0,25}\b(document|doc|draft)\b", low):
        matter = _matter_for(raw, context)
        title_m = re.search(r"\b(?:titled|named|called)\s+[\"'“”]?(.+?)[\"'“”]?(?:\s+(?:in|on|with|for|saying|containing)\b|$)", raw, re.I)
        title = _clean(title_m.group(1) if title_m else "Assistant draft", 120).strip(" \"'“”")
        body = _quoted(raw)
        if not body:
            body_m = re.search(r"\b(?:with text|with content|saying|containing|text:?)\s+(.+)$", raw, re.I)
            body = body_m.group(1).strip() if body_m else "Draft prepared by the Samhita Assistant."
        if matter:
            add("docs.create_document", {"matter_id": matter["id"], "title": title, "content": _clean(body, 6000)})
            add("docs.open", {"matter_id": matter["id"]})
            notes.append(f"Creating “{title}” in {matter.get('name') or matter['id']}.")
    if re.search(r"\b(append|add|insert|write)\b.{0,30}\b(paragraph|text|clause|line)\b.{0,30}\b(to|into|in)\b.{0,20}\b(document|doc|draft)\b", low):
        text_m = re.search(r"\b(?:paragraph|text|clause|line)\s*[:\-]?\s*[\"']?(.+?)[\"']?(?:\s+(?:to|into)\b|$)", raw, re.I)
        add_text = _clean(text_m.group(1) if text_m else (_quoted(raw) or raw), 2000)
        docs = [d for d in (context.get("docs") or []) if isinstance(d, dict) and d.get("id")]
        target = None
        for d in docs:
            if str(d.get("name") or "").lower() in low:
                target = d
                break
        matter = _matter_for(raw, context)
        if matter and not target:
            target = next((d for d in docs if d.get("matter_id") == matter["id"]), None)
        if not target and docs:
            target = docs[0]
        if target and add_text:
            add("docs.append_text", {"doc_id": target["id"], "text": add_text})
            notes.append(f"Appending text to {target.get('name') or target['id']}.")

    # ---- Archive ------------------------------------------------------------
    m = re.search(r"\bsearch\b.{0,25}\barchive\b(?:\s+(?:for|about|on))?\s*(.+)$", raw, re.I)
    if m:
        add("archive.search", {"query": _clean(m.group(1), 120)})
        notes.append(f"Searching the Archive for “{_clean(m.group(1), 120)}”.")
    else:
        m = re.search(r"\b(?:open|pick|find|show|get)\b.{0,30}\b(?:book|volume|title|case)\b(?:\s+(?:called|titled|named|about|on|for))?\s+(.+?)(?:\s+in\s+(?:the\s+)?archive)?$", raw, re.I)
        if m:
            q = _clean(m.group(1).strip(" \"'“”"), 120)
            add("archive.open", {"query": q})
            notes.append(f"Opening the Archive volume matching “{q}”.")
        elif "archive" in low and re.search(r"\b(open|go to|show|launch|visit)\b", low):
            add("ui.navigate", {"path": "/archive"})
            notes.append("Opening the Archive.")

    # ---- Merge / Atlas / Research / Studio ---------------------------------
    if re.search(r"\bmerge\b", low) and re.search(r"\b(open|go to|show|launch|merge)\b", low):
        matter = _matter_for(raw, context)
        add("merge.open", {**({"matter_id": matter["id"]} if matter else {})})
        notes.append("Opening Merge Studio.")
    if re.search(r"\batlas\b", low) and re.search(r"\b(open|go to|show|launch|visit|modify)\b", low):
        matter = _matter_for(raw, context) if re.search(r"\bmatter\b|for\b|of\b", low) else None
        add("atlas.open", {**({"matter_id": matter["id"]} if matter else {})})
        notes.append("Opening the Atlas" + (f" on {matter.get('name')}" if matter else "") + ".")
    if re.search(r"\bstudio\b", low) and re.search(r"\b(open|go to|show|launch|modify|use)\b", low):
        add("studio.open", {"instruction": raw})
        notes.append("Opening Studio.")
    m = re.search(r"\b(?:research|search (?:the )?web|look up)\b(?:\s+(?:for|about|on))?\s+(.+)$", raw, re.I)
    if m and not re.search(r"\barchive\b", low):
        q = _clean(m.group(1), 160)
        scope = "library" if "library" in low or "books" in low else "web"
        add("research.search", {"query": q, "scope": scope})
        notes.append(f"Running a research search for “{q}”.")

    # ---- Catch-up: where was I / recent changes ------------------------------
    if re.search(r"\b(where was i|last time|recent changes?|what(?:'s| has)? *(?:changed|happened)|catch me up|recap|bring me up to speed|status of)\b", low):
        acts = [r for r in (context.get("workspace_activity") or [])
                if isinstance(r, dict) and r.get("matter_name")]
        if acts:
            lines = []
            for row in acts[:4]:
                last = (row.get("recent") or [{}])[0]
                actor = str(last.get("actor") or "someone").split("@")[0]
                verb = str(last.get("action") or "activity").replace("_", " ")
                when = str(last.get("at") or "")[:16].replace("T", " ")
                head = f"{row.get('matter_name')} ({row.get('matter_id')})"
                lines.append(f"• {head}: last entry — {actor} · {verb}" + (f" · {when}" if when else ""))
            rules_reply = "Here's where you left off:\n" + "\n".join(lines)
            if re.search(r"\b(go to|open|show|take me|jump to)\b", low):
                add("workspace.open_matter", {"matter_id": acts[0].get("matter_id")})
            return {"actions": _dedupe_actions(actions), "notes": notes, "reply": rules_reply}

    # ---- Plain navigation ---------------------------------------------------
    if not any(a["tool"] in ("workspace.open_matter", "docs.create_document", "archive.open") for a in actions):
        m = re.search(r"\b(?:go to|open|navigate to|take me to|show(?: me)?)\s+(?:the\s+)?(" + "|".join(
            re.escape(k) for k in sorted(_SERVICE_ALIASES, key=len, reverse=True)) + r")\b", low)
        if m:
            path = _SERVICE_ALIASES[m.group(1)]
            if not any(a["tool"] == "docs.open" and path == "/docs" for a in actions):
                add("ui.navigate", {"path": path})
            notes.append(f"Navigating to {path}.")
    if re.search(r"\bupdates\b", low) and not any(a["tool"] == "ui.navigate" and a["args"].get("path") == "/app" for a in actions):
        if re.search(r"\b(go|open|navigate|show|back to)\b.{0,15}\bupdates\b", low):
            add("ui.navigate", {"path": "/app"})

    # Deduplicate
    deduped = _dedupe_actions(actions)

    return {"actions": deduped, "notes": notes}


def _extract_json(text: str) -> dict[str, Any] | None:
    if not text:
        return None
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    for candidate in (cleaned, cleaned[cleaned.find("{"): cleaned.rfind("}") + 1] if "{" in cleaned else ""):
        if not candidate:
            continue
        try:
            obj = json.loads(candidate)
            if isinstance(obj, dict):
                return obj
        except Exception:
            continue
    return None


def _sanitize_action(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    tool = str(raw.get("tool") or raw.get("name") or "").strip()
    if tool not in ALL_TOOLS:
        return None
    args = raw.get("args") if isinstance(raw.get("args"), dict) else raw.get("arguments")
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except Exception:
            args = {}
    if not isinstance(args, dict):
        args = {}
    return {"tool": tool, "args": args}


def _tool_prompt(context: dict[str, Any]) -> str:
    tools_txt = "\n".join(f"- {name}: {desc}" for name, desc in ALL_TOOLS.items())
    ctx = {
        "route": context.get("route"),
        "selected_matter_id": context.get("selected_matter_id"),
        "matters": (context.get("matters") or [])[:30],
        "docs": (context.get("docs") or [])[:60],
        "workspace_activity": (context.get("workspace_activity") or [])[:12],
    }
    return (
        "You are Samhita Workspace Agent, the in-app assistant with access to the whole workspaces "
        "and, for administrators, the admin panel. Plan concrete tool calls for the user's request.\n\n"
        "Reply with ONE JSON object only, no markdown:\n"
        '{"reply": "<concise answer to the user>", "actions": [{"tool": "<tool name>", "args": {...}}]}\n\n'
        "Available tools:\n" + tools_txt + "\n\n"
        "Rules:\n"
        "- Use only tools from the list. If no action is needed, return an empty actions array and answer normally.\n"
        "- workspace_activity lists the caller's matters with their latest activity entries (actor, action, time). "
        "Use it to answer questions like “where was I last time”, “what changed recently” or “catch me up” — cite matter ids and names.\n"
        "- For destructive/sensitive changes, summarise what you did and which account was affected; never echo API keys or passwords back.\n"
        "- Use matter/document ids from the workspace context when available.\n"
        "- Keep reply under 120 words.\n\n"
        "Workspace context JSON:\n" + json.dumps(ctx, ensure_ascii=False)[:4000]
    )


def plan(messages: list[dict[str, str]], context: dict[str, Any], model_entry: dict[str, Any],
         settings=None) -> dict[str, Any]:
    """Return {reply, actions, used_llm, provider, model, notice}. Never raises."""
    s = settings or get_settings()
    latest = next((str(m.get("content") or "") for m in reversed(messages) if m.get("role") == "user"), "")
    rules = rule_plan(latest, context)
    provider = model_entry.get("provider") or "demo"
    model = model_entry.get("model") or "samhita-demo-v1"
    used_llm = False
    reply = ""
    actions: list[dict[str, Any]] = list(rules["actions"])
    notice: str | None = None

    live_providers: list[tuple[str, str]] = []
    if provider != "demo" and provider in (s.ai_allowed_services or []) and ai_providers.is_configured(provider, s):
        live_providers.append((provider, model))
    for alt in ("groq", "nvidia"):
        if alt != provider and alt in (s.ai_allowed_services or []) and ai_providers.is_configured(alt, s):
            live_providers.append((alt, ai_providers._cred(alt, s)[1]))

    if live_providers:
        used_provider, used_model = live_providers[0]
        history_msgs: list[dict[str, str]] = [{"role": "system", "content": _tool_prompt(context)}]
        for turn in messages[-10:]:
            role = turn.get("role")
            content = str(turn.get("content") or "").strip()[:3000]
            if role in ("user", "assistant") and content:
                history_msgs.append({"role": role, "content": content})
        history_msgs.append({
            "role": "system",
            "content": "Return only the JSON object with reply and actions. Do not include markdown fences.",
        })
        try:
            text, model_used = ai_providers._chat_completion(
                used_provider, history_msgs, s, model_override=used_model,
                temperature=0.1, max_tokens=900,
            )
            parsed = _extract_json(text)
            if parsed is not None:
                used_llm = True
                provider, model = used_provider, model_used
                reply = _clean(parsed.get("reply"), 1800)
                llm_actions = []
                for raw_a in parsed.get("actions") or []:
                    a = _sanitize_action(raw_a)
                    if a:
                        llm_actions.append(a)
                if llm_actions:
                    # Prefer LLM actions, keeping deterministic navigation/creation only when LLM omitted them.
                    actions = llm_actions
                    existing = {a["tool"] + json.dumps(a["args"], sort_keys=True) for a in actions}
                    for a in rules["actions"]:
                        key = a["tool"] + json.dumps(a["args"], sort_keys=True)
                        if key not in existing:
                            actions.append(a)
                            existing.add(key)
            else:
                notice = "The model reply was not structured JSON; used the deterministic planner."
        except ai_providers.ProviderError as exc:
            notice = f"{ai_providers.PROVIDERS.get(used_provider, {}).get('label', used_provider)}: {exc.message}"
        except Exception:
            notice = "The AI provider failed; used the deterministic planner."

    if not reply:
        if rules.get("reply"):
            reply = rules["reply"]
            if actions:
                reply += " I've opened the most recently active matter for you."
        elif actions:
            labels = rules["notes"] or [a["tool"] for a in actions]
            reply = " ".join(labels)
            reply += " I've queued the workspace action" + ("s" if len(actions) > 1 else "") + " below."
        elif not used_llm:
            if live_providers:
                reply = (
                    "I couldn't plan that request reliably just now. Try a direct command such as "
                    "“open the Sahyadri matter”, “create a document titled …”, "
                    "“search the archive for contract law”, or ask about your recent activity."
                )
            else:
                reply = (
                    "No live AI provider is connected yet. Add an NVIDIA, Groq or Exa API key in "
                    "Admin → API services to chat with the LLM. I can still run direct workspace commands "
                    "such as “open docs”, “create a document titled …”, “open the Sahyadri matter”, "
                    "“search the archive for contract law”, or “disable studio”."
                )
        else:
            reply = "I'm ready to help with the workspace."
    if not used_llm and provider == "demo":
        notice = notice or "Using the deterministic command planner (no live LLM key configured)."
    return {
        "reply": reply,
        "actions": actions,
        "used_llm": used_llm,
        "provider": provider if used_llm else "rules",
        "model": model if used_llm else "workspace-agent-rules",
        "fallback": not used_llm,
        "notice": notice,
        "planner_notes": rules["notes"],
    }


# ---- Server-side execution of admin actions --------------------------------

def execute_admin_actions(actions: list[dict[str, Any]], admin: User | None, db: Session) -> list[dict[str, Any]]:
    """Execute admin.* tools for an authenticated administrator; annotate every action with a result."""
    from fastapi import HTTPException
    from . import routes_admin

    def _safe_args(raw: dict[str, Any]) -> dict[str, Any]:
        return {k: ("••••" if k in ("api_key", "password", "token", "secret") else v) for k, v in raw.items()}

    out: list[dict[str, Any]] = []
    for action in actions:
        tool = action["tool"]
        args = dict(action.get("args") or {})
        if not tool.startswith("admin."):
            out.append(action)
            continue
        entry = {"tool": tool, "args": _safe_args(args)}
        if admin is None or not getattr(admin, "is_admin", False):
            entry["status"] = "error"
            entry["result"] = "Administrator sign-in is required for admin actions."
            out.append(entry)
            continue
        try:
            if tool == "admin.create_user":
                data = routes_admin.create_user(args, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = f"Created user {data.get('name')} ({data.get('email')}) · role {data.get('role')} · access {data.get('access_level')}"
            elif tool == "admin.update_user":
                uid = args.get("user_id")
                if not uid and args.get("email"):
                    from sqlalchemy import select
                    u = db.scalar(select(User).where(User.email == str(args["email"]).lower()))
                    uid = u.id if u else None
                if not uid:
                    raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "User not found"})
                patch = {k: v for k, v in args.items() if k in ("name", "email", "username", "password", "role", "access_level", "designation", "is_admin", "active", "matters")}
                data = routes_admin.update_user(uid, patch, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = f"Updated {data.get('name')} ({data.get('email')})"
            elif tool == "admin.deactivate_user":
                uid = args.get("user_id")
                if not uid and args.get("email"):
                    from sqlalchemy import select
                    u = db.scalar(select(User).where(User.email == str(args["email"]).lower()))
                    uid = u.id if u else None
                if not uid:
                    raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "User not found"})
                routes_admin.deactivate_user(uid, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = "User deactivated and sessions revoked."
            elif tool == "admin.set_service":
                svc = args.pop("service", None)
                if svc not in services_config.SERVICES:
                    raise HTTPException(status_code=400, detail={"code": "INVALID SERVICE", "message": "Unknown service"})
                saved = routes_admin.update_service(svc, args, admin=admin, db=db)["service"]
                # Never echo the key back in the result.
                masked_args = {k: ("••••" if k == "api_key" else v) for k, v in (action.get("args") or {}).items()}
                entry["args"] = masked_args
                entry["status"] = "done"
                entry["result"] = f"{saved.get('label', svc)} updated · configured={saved.get('configured')} enabled={saved.get('enabled')}"
            elif tool == "admin.toggle_feature":
                feature = services_config.normalize_feature_id(args.get("feature"))
                if feature not in services_config.DEFAULT_WORKSPACE["features"]:
                    raise HTTPException(status_code=400, detail={"code": "UNKNOWN_FEATURE", "message": "Unknown feature"})
                args["feature"] = feature
                entry["args"] = _safe_args(args)
                ws = services_config.get_workspace_config(db)
                ws["features"][feature] = bool(args.get("enabled", True))
                routes_admin.update_workspace({"features": ws["features"], "custom_features": ws["custom_features"]}, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = f"Feature {feature} {'enabled' if args.get('enabled', True) else 'disabled'}."
            elif tool == "admin.add_feature":
                ws = services_config.get_workspace_config(db)
                ws["custom_features"].append({
                    "id": args.get("id") or f"custom-{_clean(args.get('label'), 30).lower().replace(' ', '-')}",
                    "label": _clean(args.get("label"), 60),
                    "description": _clean(args.get("description"), 240),
                    "href": str(args.get("href") or "/app")[:240],
                    "icon": str(args.get("icon") or "sparkles")[:24],
                    "enabled": True,
                })
                routes_admin.update_workspace({"features": ws["features"], "custom_features": ws["custom_features"]}, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = f"Custom feature “{_clean(args.get('label'), 60)}” added to the workspace."
            elif tool == "admin.remove_feature":
                fid = str(args.get("feature_id") or args.get("id") or "").strip()
                ws = services_config.get_workspace_config(db)
                ws["custom_features"] = [f for f in ws["custom_features"] if f["id"] != fid]
                routes_admin.update_workspace({"features": ws["features"], "custom_features": ws["custom_features"]}, admin=admin, db=db)
                entry["status"] = "done"
                entry["result"] = f"Custom feature {fid} removed."
            elif tool == "admin.set_workspace":
                ws = routes_admin.update_workspace(args, admin=admin, db=db)["workspace"]
                entry["status"] = "done"
                entry["result"] = "Workspace settings updated."
                entry["workspace"] = ws
            else:
                entry["status"] = "error"
                entry["result"] = "Unknown admin tool."
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {"message": str(exc.detail)}
            entry["status"] = "error"
            entry["result"] = detail.get("message") or "Admin action failed."
        except Exception:
            entry["status"] = "error"
            entry["result"] = "Admin action failed."
        out.append(entry)
    return out
