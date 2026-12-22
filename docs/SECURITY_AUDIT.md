# Samhita security audit — 21 December 2026

Scope: Next.js frontend (`frontend/`), FastAPI backend (`backend/`), auth/session flow, role-based matter access, AI endpoints, CoWork endpoints, archive external-image proxy.

## Fixes applied in this pass

| # | Finding | Severity | Fix |
|---|---------|----------|-----|
| 1 | No rate limiting on `POST /api/auth/login` — password guessing / credential stuffing possible | High | Sliding-window limiter (`backend/app/rate_limit.py`): 8 failed attempts / 5 min per IP+account and 40 failed / 5 min per IP; returns HTTP 429 with `retry_after`; successful login resets the account bucket. Password length capped at 1024 chars. |
| 2 | No brute-force protection on AI assistance | Medium | `ai_assist_limiter`: 40 requests/min/user on `POST /api/ai/assist` → 429. |
| 3 | No write throttling on collaboration rooms | Medium | `cowork_write_limiter`: 120 writes/min/user on CoWork mutations → 429. |
| 4 | Missing browser security headers on frontend responses | Medium | `frontend/next.config.ts`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` disabling camera/mic/geo/payment, `Cross-Origin-Opener-Policy: same-origin`, `poweredByHeader: false`. Backend already sent `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy` and a `default-src 'none'` CSP on API responses. |
| 5 | Archive cover proxy accepted arbitrary `id` / `ia` values in upstream URLs | Medium (SSRF/URL injection class) | `frontend/app/api/archive/cover/route.ts` now validates `id` as `^\d{1,12}$` and `ia` as `^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$`, clamps `title` (120) and `author` (80), and only builds fixed-host Open Library / Internet Archive URLs. |
| 6 | AI provider credentials / upstream bodies could leak through errors | Medium | New `backend/app/ai_providers.py` keeps keys server-side only, maps every upstream failure to a small sanitized code (`PROVIDER_AUTH_FAILED`, `PROVIDER_TIMEOUT`, …) and never forwards upstream response bodies. `/api/ai/providers` exposes only id/label/model/base_url/configured/allowed — never keys. |
| 7 | CoWork could leak rooms across matters or accept unbounded input | High if missed | Every CoWork route resolves access via `require(db, user, matter_id, cap)` and looks up rooms scoped to the path `matter_id`; a room id from another matter returns 404. Inputs validated (required/non-empty, max lengths, task status allowlist), arrays bounded (24 rooms/matter, 500 messages/room, 120 tasks/room, 60 presence entries/room), text limited to 2,000 chars/message. |
| 8 | AI providers were demo-only; no way to audit which service saw case text | Low/Medium | Provider allowlist `AI_ALLOWED_SERVICES` (default `demo,nvidia,groq`), external providers require both allowlist entry **and** API key; disallowed provider returns 400 `PROVIDER_NOT_ALLOWED`. `ai.assist` activity log records only `provider`, `model`, `fallback`. |

## Existing controls verified

- Passwords hashed with PBKDF2 (200k iterations) in `backend/app/security.py`; JWT HS256 with `token_version` revocation; auth failure messages do not reveal whether the account exists.
- Every matter route checks membership + capability via `deps.require` (`ROLE_CAPS`: partner, editor, invited_reviewer); cross-matter and unauthorised lookups return 404 (tested).
- `Activity` metadata is filtered through `_SAFE_LOG_KEYS` (added `provider`, `model`, `fallback`, `room_id`, `message_id`, `task_id`, `online`) so free-form user content does not enter audit metadata.
- Frontend stores the session token in `localStorage` (XSS risk is mitigated by React escaping + no `dangerouslySetInnerHTML` in the new pages); CORS origins are explicit in backend settings.
- Demo accounts use per-employee credentials under the shared demo password `samhita-demo`; frontend demo mode (no backend token) is clearly marked in the UI and CoWork/assistant mark responses as demo/fallback.
- **Admin separation:** the administrator account uses its own password (`ADMIN_PASSWORD`) and a dedicated `POST /api/admin/auth/login` endpoint that only issues tokens for active `is_admin` users. The public `POST /api/auth/login` rejects admin accounts (`USE_ADMIN_LOGIN`); `/api/admin/*` requires an admin JWT; `/admin` redirects to `/admin/login` and verifies the session against the backend before rendering; the admin account is not listed on the employee sign-in page. Admin login is rate-limited like employee login.

## Verification (this pass)

- Backend: `pytest` — 65 tests pass (58 existing + 7 new provider/CoWork tests + 1 updated allowlist expectation).
- Frontend: `npx tsc --noEmit` clean.
- CoWork/AI stress test (`scripts/stress_cowork.py`): 12 concurrent clients, 360 messages + 72 heartbeats + 36 tasks + 36 task updates + 24 snapshots + 4 AI assist calls in 0.97 s (~372 msg/s), 0 errors, all sequence numbers unique; access probes: unauth 401, outsider 404, cross-room 404, invalid payloads 400.
- Rate-limit probes on live server: CoWork write burst → 429 after bucket exhausted; AI assist burst → 429 on 40th request in a minute.

## Residual risks / follow-ups

- `npm audit --omit=dev` reports 2 transitive issues in Next 15's bundled `postcss` (1 high, 1 moderate). Fix requires a breaking Next major upgrade (`next@16.5.3`); these are build-time dependencies and the app does not process attacker-supplied CSS. Tracked for a planned framework upgrade.
- CoWork rooms/messages/tasks/presence are in-process memory (single Uvicorn worker) and reset on restart; move to Redis/Postgres before multi-worker deployment.
- External AI providers (NVIDIA NIM, Groq) are disabled until `NVIDIA_API_KEY` / `GROQ_API_KEY` are configured in `backend/.env`; requests for an unconfigured provider transparently fall back to the local demo engine and say so in the response. When enabling, review data-residency terms before sending client matter text.
- No CSRF issue for state-changing API calls because auth uses a bearer token rather than cookies; if cookie auth is introduced, add CSRF protection.
