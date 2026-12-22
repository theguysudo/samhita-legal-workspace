"""Samhita Assistant: streaming multi-model AI chat with modes and live web grounding.

Samhita assistant service.
- model catalog with provider routing (demo / NVIDIA NIM / Groq) and automatic demo fallback
- streaming SSE answers with a separate reasoning channel for Thinking mode
- Normal / Thinking / Research modes
- DuckDuckGo-grounded Research answers with source citations
- search-intent refinement (auto / on / off)

Security: API keys stay server-side; only allowlisted providers that are configured may receive
text; upstream errors are sanitized; search queries respect the existing research guards.
"""
from __future__ import annotations

import json
import re
import time
from typing import Any, Iterator

import httpx

from . import exa_service, research_service
from .ai_providers import PROVIDERS, ProviderError, _cred, is_configured
from .config import Settings, get_settings

MODES: list[dict[str, str]] = [
    {"id": "normal", "label": "Normal", "description": "Direct answers for everyday drafting and questions."},
    {"id": "thinking", "label": "Thinking", "description": "Shows a reasoning trace before the final answer."},
    {"id": "research", "label": "Research", "description": "Searches the live web with DuckDuckGo and cites sources."},
]

WEB_SEARCH_OPTIONS = [
    {"id": "auto", "label": "Auto", "description": "Search when the question looks time-sensitive or lookup-based."},
    {"id": "on", "label": "On", "description": "Always ground the answer with live web results."},
    {"id": "off", "label": "Off", "description": "Answer without searching the web."},
]

MODEL_CHOICES: dict[str, list[dict[str, str]]] = {
    "demo": [
        {"model": "samhita-demo-v1", "label": "Samhita Demo",
         "description": "Local deterministic engine · no API key needed"},
    ],
    "nvidia": [
        {"model": "poolside/laguna-xs-2.1", "label": "Laguna XS 2.1",
         "description": "NVIDIA NIM · fast lightweight drafting and analysis"},
    ],
    "groq": [
        {"model": "qwen/qwen3.8-27b", "label": "Qwen 3.8 27B",
         "description": "Groq · fast general-purpose drafting and research"},
    ],
}

_SEARCH_HINTS = re.compile(
    r"\b(latest|current|currently|today|recent|recently|news|update|updated|amendment|amended|"
    r"judgment|judgement|verdict|case law|precedent|supreme court|high court|notification|circular|"
    r"202[4-9]|who is|when is|where is|price|rate|bsdl|gst rate|deadline|effective from)\b",
    re.I,
)
_SEARCH_PREFIX = re.compile(
    r"^(please\s+)?(can you\s+|could you\s+)?(search( the web)?( for)?|look up|google|find( me)?|"
    r"tell me( about)?|what is|what are|who is|when is|where is)\s+",
    re.I,
)


# ---- Model catalog ----------------------------------------------------------

def catalog(settings: Settings | None = None) -> dict[str, Any]:
    s = settings or get_settings()
    allowed = set(s.ai_allowed_services)
    models: list[dict[str, Any]] = []
    for pid, meta in PROVIDERS.items():
        _, default_model, _ = ("", "samhita-demo-v1", "") if pid == "demo" else _cred(pid, s)
        configured = True if pid == "demo" else is_configured(pid, s)
        choices = list(MODEL_CHOICES.get(pid, []))
        if default_model and all(c["model"] != default_model for c in choices):
            choices.insert(0, {"model": default_model, "label": default_model,
                               "description": f"{meta['label']} · server default"})
        for c in choices:
            models.append({
                "id": f"{pid}:{c['model']}",
                "provider": pid,
                "provider_label": meta["label"],
                "model": c["model"],
                "label": c["label"],
                "description": c["description"],
                "requires_key": pid != "demo",
                "configured": configured,
                "allowed": pid in allowed,
                "available": configured and (pid == "demo" or pid in allowed),
                "is_default": c["model"] == default_model and pid != "demo",
            })
    default_model = next(
        (m["id"] for m in models if m["available"] and m["provider"] != "demo" and m["is_default"]),
        next((m["id"] for m in models if m["available"] and m["provider"] != "demo"), "demo:samhita-demo-v1"),
    )
    return {
        "models": models,
        "modes": MODES,
        "web_search_options": WEB_SEARCH_OPTIONS,
        "default_model": default_model,
        "default_provider": default_model.split(":", 1)[0],
        "default_mode": "normal",
        "default_web_search": "auto",
        "note": "Only allowlisted providers with a configured server API key receive text. "
                "Missing keys or upstream failures fall back to the deterministic command planner (or the local demo engine for chat), and the response says so.",
    }


def parse_model(model_id: str | None, s: Settings | None = None) -> dict[str, Any]:
    """Resolve 'provider:model' (or a bare provider) to a catalog entry. Unknown -> demo."""
    s = s or get_settings()
    cat = catalog(s)
    if not model_id or not isinstance(model_id, str):
        return next(m for m in cat["models"] if m["id"] == cat["default_model"])
    candidate = model_id.strip()[:160]
    for m in cat["models"]:
        if m["id"] == candidate:
            return m
    if ":" not in candidate and candidate in PROVIDERS:
        return next((m for m in cat["models"] if m["provider"] == candidate), cat["models"][0])
    return next(m for m in cat["models"] if m["id"] == "demo:samhita-demo-v1")


# ---- Search refinement ------------------------------------------------------

def refine_search(messages: list[dict[str, str]], latest: str | None = None) -> dict[str, str]:
    """Decide whether the latest user turn needs live web search and clean the query."""
    text = (latest or "").strip()
    if not text:
        text = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")
    text = " ".join(text.split())
    if not text or len(text) < 3:
        return {"action": "skip", "query": "", "reason": "No question to search for."}
    if text.lower() in ("hi", "hello", "hey", "thanks", "thank you", "ok", "okay"):
        return {"action": "skip", "query": "", "reason": "Small talk does not need a web search."}
    if not _SEARCH_HINTS.search(text):
        return {"action": "skip", "query": "", "reason": "The question does not look time-sensitive or lookup-based."}
    query = _SEARCH_PREFIX.sub("", text).strip(" ?.!")
    query = query[:180].strip() or text[:180]
    return {"action": "search", "query": query, "reason": "The question looks time-sensitive or lookup-based."}


def should_search(latest: str, mode: str, web_search: str) -> tuple[bool, str]:
    if web_search == "off":
        return False, ""
    refined = refine_search([], latest)
    query = refined["query"] or " ".join(latest.split())[:180]
    if web_search == "on":
        return True, query
    if mode == "research":
        return True, query
    return (refined["action"] == "search"), query


def _search_web(query: str, limit: int = 5) -> tuple[list[dict[str, str]], str | None]:
    """Prefer Exa when configured; otherwise fall back to the guarded DuckDuckGo search."""
    data: dict[str, Any] | None = None
    exa_notice: str | None = None
    if exa_service.is_configured():
        try:
            data = exa_service.search(query, limit=limit)
        except exa_service.ExaError as exc:
            exa_notice = exc.message
    if data is None:
        try:
            data = research_service.ddg_search(query, scope="web", limit=limit)
        except research_service.ResearchError as exc:
            return [], exc.message
        except Exception:
            return [], "Live web search did not respond. Answering from the model's own knowledge."
    if exa_notice:
        note = data.get("notice")
        data["notice"] = f"Exa unavailable ({exa_notice}); used DuckDuckGo fallback." + (f" {note}" if note else "")
    results = []
    for r in (data.get("results") or [])[:limit]:
        url = str(r.get("url") or "")
        if not url.startswith(("http://", "https://")):
            continue
        results.append({
            "title": str(r.get("title") or url)[:200],
            "url": url[:500],
            "snippet": " ".join(str(r.get("snippet") or "").split())[:400],
        })
    return results, data.get("notice")


# ---- Prompt construction ----------------------------------------------------

def build_system_prompt(
    *,
    mode: str,
    matter_name: str = "",
    client_name: str = "",
    context_items: list[dict[str, Any]] | None = None,
    search_results: list[dict[str, str]] | None = None,
) -> str:
    mode_note = {
        "normal": "Give a direct, well-structured answer.",
        "thinking": "Think the problem through carefully before answering. Keep the final answer concise and actionable.",
        "research": "Base the answer on the supplied live web results. Cite them as [1], [2] with their URLs. Say clearly if the results are thin or unclear.",
    }.get(mode, "")
    system = (
        "You are Samhita AI, an AI assistant inside a law-firm workspace. "
        "Help with legal research, drafting, summarising, issue-spotting, formulas and technical tasks. "
        "Be concise and practical. Never invent facts, figures, parties, sections or citations that are not in the supplied context "
        "or live search results; say clearly when something needs checking against source files. "
        "AI output is a draft and must be reviewed by a qualified lawyer, not treated as final legal advice.\n"
        f"{mode_note}\n"
    )
    if matter_name:
        system += f"Matter context: {matter_name} | Client: {client_name or 'unknown'}\n"
        lines = []
        for it in (context_items or [])[:8]:
            text = " ".join(str(it.get("text", "")).split())[:700]
            lines.append(f"- {it.get('title') or 'Case note'}: {text}")
        if lines:
            system += "Private case context:\n" + "\n".join(lines) + "\n"
    if search_results:
        lines = []
        for i, r in enumerate(search_results, 1):
            lines.append(f"[{i}] {r['title']} — {r['url']}\n{r['snippet']}")
        system += "Live web search results (cite as [n]):\n" + "\n\n".join(lines) + "\n"
    return system[:16000]


def build_messages(
    *,
    mode: str,
    history: list[dict[str, str]],
    matter_name: str = "",
    client_name: str = "",
    context_items: list[dict[str, Any]] | None = None,
    search_results: list[dict[str, str]] | None = None,
) -> list[dict[str, str]]:
    system = build_system_prompt(
        mode=mode, matter_name=matter_name, client_name=client_name,
        context_items=context_items, search_results=search_results,
    )
    msgs: list[dict[str, str]] = [{"role": "system", "content": system}]
    for turn in history[-12:]:
        role = turn.get("role")
        content = str(turn.get("content") or "").strip()[:6000]
        if role in ("user", "assistant") and content:
            msgs.append({"role": role, "content": content})
    return msgs


# ---- Streaming demo engine --------------------------------------------------

def _chunks(text: str, size: int = 3) -> Iterator[str]:
    """Split text into small word groups so the demo engine streams like a live model."""
    parts = re.findall(r"\S+\s*", text)
    for i in range(0, len(parts), size):
        yield "".join(parts[i:i + size])


def _demo_reasoning(question: str, mode: str) -> str:
    q = " ".join(question.split())[:160]
    if mode == "thinking":
        return (
            f"The user is asking: “{q}”.\n"
            "Step 1 — identify what kind of help is needed: explanation, drafting, research or a practical next step.\n"
            "Step 2 — check the available matter context and any live search results so figures, names and citations are grounded.\n"
            "Step 3 — separate settled points from items that need verification against the source documents.\n"
            "Step 4 — structure a concise answer with the key point first, then supporting bullets and a clear caveat.\n"
        )
    return ""


def demo_answer(
    *,
    history: list[dict[str, str]],
    mode: str,
    matter_name: str = "",
    client_name: str = "",
    context_items: list[dict[str, Any]] | None = None,
    search_results: list[dict[str, str]] | None = None,
    search_notice: str | None = None,
) -> str:
    """Deterministic, useful local answer used when no external provider is configured/available."""
    question = next((m["content"] for m in reversed(history) if m.get("role") == "user"), "")
    q = question.lower()
    lines: list[str] = []

    if search_results:
        lines.append(f"Here is what the live web shows for “{question.strip()[:80]}”:")
        lines.append("")
        for i, r in enumerate(search_results[:5], 1):
            snippet = r["snippet"][:220] + ("…" if len(r["snippet"]) > 220 else "")
            lines.append(f"[{i}] {r['title']}")
            if snippet:
                lines.append(f"    {snippet}")
            lines.append(f"    {r['url']}")
        if search_notice:
            lines.append("")
            lines.append(f"Search note: {search_notice}")
        lines.append("")
        lines.append("How to use this: verify the sources above and pull the operative text from the primary document before relying on it.")
    elif any(k in q for k in ("formula", "excel", "sheet", "regex", "python", "script", "code", "json", "csv")):
        lines.append("Technical approach:")
        lines.append("1. Define the input format and the exact output you expect; write one small example first.")
        lines.append("2. Handle empty values and errors explicitly so failures are visible rather than silent.")
        lines.append("3. Test on a small sample before applying it to a whole sheet, document or dataset.")
        lines.append("")
        if any(k in q for k in ("formula", "excel", "sheet", "sum", "lookup")):
            lines.append("Example spreadsheet pattern:")
            lines.append("```")
            lines.append("=IFERROR(VLOOKUP(A2, Rates!A:D, 4, FALSE), \"Not found\")")
            lines.append("=SUMIF(Status!B:B, \"Open\", Status!E:E)")
            lines.append("```")
            lines.append("Replace the ranges with your own columns and check the lookup key is unique.")
        else:
            lines.append("Example structure:")
            lines.append("```")
            lines.append("def process(items):")
            lines.append("    return [item.strip() for item in items if item and item.strip()]")
            lines.append("```")
            lines.append("Share the exact input sample if you want this adapted to your data.")
    elif any(k in q for k in ("confidential", "non-disclosure", " nda", "nda ")):
        lines.append("Draft clause — mutual confidentiality:")
        lines.append("")
        lines.append("“Each Party must keep the other Party’s Confidential Information confidential, use it only for the purposes of this Agreement, and protect it with at least reasonable care. A Party may disclose Confidential Information only to its personnel and advisers who need to know it and are bound by equivalent obligations, or where disclosure is required by law or a competent authority. These obligations survive for three (3) years after termination, except for trade secrets, which remain protected for as long as they qualify as such.”")
        lines.append("")
        lines.append("Before inserting it, check:")
        lines.append("• Definition of “Confidential Information” and any exclusions (public domain, independently developed, lawfully received).")
        lines.append("• Whether the client wants mutual or one-way protection, and the survival period.")
        lines.append("• Any mandatory disclosure or regulator-notice carve-out required by the client’s policy.")
    elif "draft" in q or "rewrite" in q or "improve" in q or "clause" in q or "tighten" in q:
        lines.append("Drafting approach:")
        lines.append("• Put the obligation in the active voice, one idea per sentence, and define each commercial term once.")
        lines.append("• Keep the legal effect identical unless the instruction explicitly changes it; flag any substantive change as a comment for the partner.")
        lines.append("• Prefer plain verbs — for example use “must” for “shall” and “if” for “in the event that” when the register allows.")
        lines.append("• Check that amounts, dates, notice periods and cross-references still match the rest of the agreement after editing.")
        lines.append("")
        lines.append("Suggested shape: “The Supplier must deliver the Services by the Delivery Date. If the Supplier fails to do so, the Client may terminate this Agreement with written notice.”")
    elif "summar" in q or "brief" in q or "status" in q or "position" in q:
        lines.append(f"Summary for {matter_name or 'the request'} ({client_name or 'client'}):")
        lines.append("• Status: work is in progress; open commercial points should be resolved before partner approval.")
        for it in (context_items or [])[:3]:
            text = " ".join(str(it.get("text", "")).split())[:200]
            lines.append(f"• {it.get('title') or 'Case note'}: {text}")
        if not context_items:
            lines.append("• No stored case instructions yet — add the key commercial points so answers stay grounded in the matter.")
        lines.append("• Next step: confirm the controlling deadline and route the combined draft to the approving partner.")
    elif "risk" in q or "issue" in q or "open" in q or "review" in q or "check" in q:
        lines.append("Potential open points to check:")
        lines.append("• Confirm figures (dates, caps, notice periods) against the latest client instruction and flag mismatches in the review table.")
        lines.append("• Make sure nothing is recorded as final until the partner approves the exact combined version.")
        lines.append("• Check confidentiality, term and termination clauses survive the proposed amendments.")
        lines.append("• Verify defined terms are used consistently and cross-references point at the right clause numbers.")
    elif "research" in q or "search" in q or "find" in q or "look up" in q or "law" in q or "section" in q or "act" in q:
        lines.append(f"Research starting point for “{question.strip()[:140]}”:")
        lines.append("• Start from the primary source: the bare Act or regulation text, then any amending notification or applicable rules.")
        lines.append("• Check the latest binding judgment from the relevant High Court or Supreme Court before relying on an older view.")
        lines.append("• Note the date up to which the position is current and whether the clause or transaction predates an amendment.")
        lines.append("• Turn on Research mode or Web search to pull live DuckDuckGo results with clickable sources.")
    else:
        lines.append(f"Here is a structured way to approach “{question.strip()[:140]}”:")
        lines.append("1. Pin down the exact question and the document or facts it relates to.")
        lines.append("2. Separate what the supplied material establishes from what still needs verification.")
        lines.append("3. Decide the next practical step — draft wording, raise a comment, or run a live web search for current authority.")
        lines.append("")
        lines.append("Ask a more specific question (for example “Draft a termination clause for this agreement” or “What are the open risks?”) for a sharper answer.")

    if mode == "research" and not search_results:
        lines.append("")
        lines.append("Research mode is on, but no live results came back for this question. Try rephrasing with a specific Act, section or case name.")

    lines.append("")
    lines.append("AI assistance — verify wording and citations against the source files before applying or relying on it.")
    return "\n".join(lines)


def _demo_stream(
    *,
    history: list[dict[str, str]],
    mode: str,
    matter_name: str,
    client_name: str,
    context_items: list[dict[str, Any]],
    search_results: list[dict[str, str]],
    search_notice: str | None,
    sleep: bool = True,
) -> Iterator[tuple[str, str]]:
    if mode == "thinking":
        reasoning = _demo_reasoning(history[-1]["content"] if history else "", mode)
        for chunk in _chunks(reasoning, 4):
            yield ("reasoning", chunk)
            if sleep:
                time.sleep(0.008)
    answer = demo_answer(
        history=history, mode=mode, matter_name=matter_name, client_name=client_name,
        context_items=context_items, search_results=search_results, search_notice=search_notice,
    )
    for chunk in _chunks(answer, 3):
        yield ("delta", chunk)
        if sleep:
            time.sleep(0.012)


# ---- External provider streaming -------------------------------------------

def _stream_provider(
    provider: str,
    model: str,
    messages: list[dict[str, str]],
    mode: str,
    s: Settings,
) -> Iterator[tuple[str, str]]:
    if provider not in PROVIDERS:
        raise ProviderError("UNKNOWN_PROVIDER", "Unknown AI provider.")
    if provider not in s.ai_allowed_services:
        raise ProviderError("PROVIDER_NOT_ALLOWED", "AI provider is not in the server allowlist.")
    key, default_model, base_url = _cred(provider, s)
    if not key:
        raise ProviderError("PROVIDER_NOT_CONFIGURED", "AI provider is not configured on the server.")
    payload = {
        "model": model or default_model,
        "messages": messages,
        "temperature": 0.3 if mode == "research" else 0.7,
        "max_tokens": max(s.ai_max_tokens, 1400 if mode in ("thinking", "research") else s.ai_max_tokens),
        "stream": True,
    }
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "User-Agent": "Samhita-Workspace/1.0",
    }
    try:
        with httpx.Client(timeout=s.ai_timeout_seconds) as client:
            with client.stream("POST", f"{base_url}/chat/completions", headers=headers, json=payload) as res:
                if res.status_code in (401, 403):
                    raise ProviderError("PROVIDER_AUTH_FAILED", "The AI provider rejected the server credentials.")
                if res.status_code == 429:
                    raise ProviderError("PROVIDER_RATE_LIMITED", "The AI provider is rate limiting requests. Try again shortly.")
                if res.status_code >= 400:
                    raise ProviderError("PROVIDER_ERROR", f"The AI provider returned an error (HTTP {res.status_code}).")
                saw_content = False
                for raw in res.iter_lines():
                    line = raw.strip() if isinstance(raw, str) else ""
                    if not line or line.startswith(":") or not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        obj = json.loads(data)
                    except Exception:
                        continue
                    choices = obj.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    reasoning = delta.get("reasoning_content") or delta.get("reasoning") or delta.get("thinking")
                    if isinstance(reasoning, str) and reasoning:
                        yield ("reasoning", reasoning)
                    content = delta.get("content")
                    if isinstance(content, str) and content:
                        saw_content = True
                        yield ("delta", content)
                if not saw_content:
                    raise ProviderError("PROVIDER_BAD_RESPONSE", "The AI provider returned an empty answer.")
    except httpx.TimeoutException as exc:
        raise ProviderError("PROVIDER_TIMEOUT", "The AI provider did not answer in time.") from exc
    except httpx.HTTPError as exc:
        raise ProviderError("PROVIDER_UNREACHABLE", "The AI provider could not be reached.") from exc


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def chat_stream(
    *,
    messages: list[dict[str, str]],
    model_entry: dict[str, Any],
    mode: str,
    web_search: str,
    matter_name: str = "",
    client_name: str = "",
    context_items: list[dict[str, Any]] | None = None,
    settings: Settings | None = None,
) -> Iterator[str]:
    """Yield SSE frames for one assistant turn, with search grounding and demo fallback."""
    s = settings or get_settings()
    requested_provider = model_entry["provider"]
    requested_model = model_entry["model"]
    requested_id = model_entry["id"]
    latest = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")

    notice: str | None = None
    fallback = False
    caught: ProviderError | None = None

    # Build the provider chain: requested provider first, then the other configured live
    # provider, then the local demo engine. If the requested provider is unavailable, start
    # with the first working live provider so the answer is still LLM-powered.
    available: list[tuple[str, str]] = []
    if requested_provider != "demo":
        if requested_provider in s.ai_allowed_services and is_configured(requested_provider, s):
            available.append((requested_provider, requested_model))
        for alt in ("groq", "nvidia"):
            if alt == requested_provider:
                continue
            if alt in s.ai_allowed_services and is_configured(alt, s):
                available.append((alt, _cred(alt, s)[1]))

    use_demo = not available
    provider, model = available[0] if available else ("demo", "samhita-demo-v1")

    if requested_provider != "demo" and provider != requested_provider:
        fallback = True
        if requested_provider not in s.ai_allowed_services:
            reason = "is disabled on this server"
        elif not is_configured(requested_provider, s):
            reason = "is not configured on the server (missing API key)"
        else:
            reason = "could not be used"
        if use_demo:
            notice = f"{PROVIDERS[requested_provider]['label']} {reason}. Answered with the local demo engine."
        else:
            notice = f"{PROVIDERS[requested_provider]['label']} {reason}. Answered with {PROVIDERS[provider]['label']}."

    yield _sse("meta", {
        "model_id": requested_id,
        "provider": provider,
        "requested_provider": requested_provider,
        "model": model if not use_demo else "samhita-demo-v1",
        "requested_model": requested_model,
        "mode": mode,
        "web_search": web_search,
        "fallback": fallback,
        "notice": notice,
        "matter": matter_name or None,
    })

    # Live search grounding.
    sources: list[dict[str, str]] = []
    search_query = ""
    if web_search != "off":
        do_search, query = should_search(latest, mode, web_search)
        if do_search and query:
            search_query = query
            yield _sse("search", {"status": "searching", "query": query})
            sources, search_notice = _search_web(query, limit=5)
            yield _sse("search", {
                "status": "done" if sources else "empty",
                "query": query,
                "results": sources,
                "notice": search_notice,
            })
    if web_search == "off" or not search_query:
        yield _sse("search", {"status": "skipped", "query": "", "results": []})

    # Prompt history includes the live search results (when any).
    history = [{"role": m["role"], "content": m["content"]} for m in messages]
    prompt_messages = build_messages(
        mode=mode, history=history, matter_name=matter_name, client_name=client_name,
        context_items=context_items or [], search_results=sources or None,
    )

    content_parts: list[str] = []
    reasoning_parts: list[str] = []

    def _emit_demo() -> Iterator[str]:
        for kind, chunk in _demo_stream(
            history=history, mode=mode, matter_name=matter_name, client_name=client_name,
            context_items=context_items or [], search_results=sources, search_notice=None,
        ):
            if kind == "reasoning":
                reasoning_parts.append(chunk)
                yield _sse("reasoning", {"delta": chunk})
            else:
                content_parts.append(chunk)
                yield _sse("delta", {"delta": chunk})

    if use_demo:
        yield from _emit_demo()
    else:
        emitted = False
        for idx, (cand_provider, cand_model) in enumerate(available):
            try:
                for kind, chunk in _stream_provider(cand_provider, cand_model, prompt_messages, mode, s):
                    emitted = True
                    if kind == "reasoning":
                        reasoning_parts.append(chunk)
                        yield _sse("reasoning", {"delta": chunk})
                    else:
                        content_parts.append(chunk)
                        yield _sse("delta", {"delta": chunk})
                provider, model = cand_provider, cand_model
                caught = None
                if cand_provider != requested_provider:
                    fallback = True
                    if notice is None:
                        notice = f"Answered with {PROVIDERS[cand_provider]['label']}."
                break
            except ProviderError as exc:
                caught = exc
                if emitted:
                    notice = f"{PROVIDERS[cand_provider]['label']} stopped mid-stream ({exc.code}). The partial answer is shown."
                    yield _sse("notice", {"code": exc.code, "message": notice, "fallback": False})
                    provider, model = cand_provider, cand_model
                    break
                if idx + 1 < len(available):
                    nxt_provider, nxt_model = available[idx + 1]
                    provider, model = nxt_provider, nxt_model
                    fallback = True
                    notice = (
                        f"{PROVIDERS[cand_provider]['label']} failed ({exc.code}). "
                        f"Trying {PROVIDERS[nxt_provider]['label']}."
                    )
                    yield _sse("notice", {
                        "code": exc.code,
                        "message": notice,
                        "fallback": True,
                        "provider": nxt_provider,
                    })
                    continue
                provider, model = "demo", "samhita-demo-v1"
                use_demo = True
                fallback = True
                notice = f"{PROVIDERS[cand_provider]['label']} failed ({exc.code}). Answered with the local demo engine."
                yield _sse("notice", {"code": exc.code, "message": notice, "fallback": True, "provider": "demo"})
                yield from _emit_demo()
                break

    yield _sse("done", {
        "content": "".join(content_parts),
        "reasoning": "".join(reasoning_parts),
        "provider": "demo" if use_demo else provider,
        "requested_provider": requested_provider,
        "model": "samhita-demo-v1" if use_demo else model,
        "requested_model": requested_model,
        "mode": mode,
        "web_search": web_search,
        "search_query": search_query,
        "sources": sources,
        "fallback": fallback,
        "notice": notice,
        "error": caught.code if caught else None,
    })
