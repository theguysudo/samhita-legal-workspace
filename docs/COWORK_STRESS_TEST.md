# CoWork + AI Assist — feature notes and stress test (21 Dec 2026)

## AI providers
- `backend/app/ai_providers.py` implements an OpenAI-compatible chat client for **NVIDIA NIM** (`https://integrate.api.nvidia.com/v1`, default model `meta/llama-3.3-70b-instruct`) and **Groq** (`https://api.groq.com/openai/v1`, default model `llama-3.3-70b-versatile`), plus the local deterministic **demo** engine.
- Configure in `backend/.env` (see `backend/.env.example`):
  - `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `NVIDIA_BASE_URL`
  - `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_BASE_URL`
  - `AI_ALLOWED_SERVICES=demo,nvidia,groq`, `AI_TIMEOUT_SECONDS=30`, `AI_MAX_TOKENS=800`
- Endpoints:
  - `GET /api/ai/providers` — auth required; lists each provider with `configured`, `allowed`, `model`, `base_url`.
  - `POST /api/ai/assist` — `{matter_id, provider, messages:[{role,content}], selection?, room_context?}`; requires matter `view`; uses active case context; falls back to demo with `fallback: true` and a `notice` if the provider is unconfigured/disabled/errors.
  - Rewrite requests (`POST /api/ai/requests`) now honour `service: "nvidia" | "groq"`; provider failures surface as a failed request with a sanitized message.
- UI: **CoWork → Samhita Assist** panel (provider selector, provider readiness note, chat transcript showing which provider answered and any fallback notice).

## CoWork
- Backend: `backend/app/cowork_service.py` + `backend/app/routes_cowork.py`, in-memory store with sequence numbers per room and hard caps.
- Routes under `/api/matters/{matter_id}/cowork`: `GET/POST rooms`, `GET rooms/{id}?since_seq=`, `POST rooms/{id}/messages`, `POST rooms/{id}/presence`, `POST rooms/{id}/tasks`, `PATCH rooms/{id}/tasks/{task_id}`.
- Frontend: `frontend/app/cowork/page.tsx` + `frontend/lib/cowork-client.ts`; sidebar nav **CoWork**. Uses live backend when a real JWT is present, otherwise local seeded store synced across tabs via `localStorage` + `BroadcastChannel`.
- Polling snapshot every 2.5 s and presence heartbeat every 15 s in live mode.

## Stress test results (live server, 2026-12-21)
Command: `cd backend && .venv/bin/python ../scripts/stress_cowork.py`

```
clients=12 msgs/client=30 elapsed=0.97s
messages ok=360 throughput=372.4 msg/s unique_seqs=360
final snapshot messages=361 tasks=36 room_seq=433
message   n=360 avg=19.4 ms p50=17.9 p95=33.2 p99=73.3 max=96.3
presence  n=72  avg=24.8 ms p50=22.0 p95=48.0 p99=82.2 max=103.0
task      n=36  avg=15.4 ms p50=16.0 p95=25.1 p99=28.3
snapshot  n=24  avg=29.4 ms p50=22.1 p95=108.6 p99=126.1
assist    n=4   avg=20.3 ms p50=24.4 p95=32.6
errors: 0
access checks: unauth 401, outsider get/post 404, unknown room 404, empty/huge message 400, bad provider 400
RESULT: PASS
```

Rate limit probes (live server): CoWork write burst returned 429 once the per-user bucket was exhausted; AI assist returned 429 on the 40th request within a minute.

Backend test-level concurrency: `test_cowork_store_concurrency_and_bounds` runs 16 threads × 40 messages (640 posts) and asserts all stored sequence numbers are unique and storage is capped at 500 messages per room.
