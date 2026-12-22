# Samhita — Vaidh Workspace

Local prototype for the Vaidh Workspace Developer Assignment (IIT Kanpur Exploration Lab). One application covering all five required tasks with the supplied Sahyadri, Aravali and Malabar matters.

## Stack

- **Frontend:** Next.js 15, React 19, TypeScript, Tailwind CSS; GSAP + anime.js for motion.
- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0, SQLite (WAL), Alembic-compatible schema bootstrap.
- **Auth:** JWT (HS256), server-side matter membership re-checked on every request.
- **Files:** Fernet encryption at rest, SHA-256 manifest verification.
- **Docs:** python-docx block model, pypdf text extraction, stable block IDs.

## Landing page & product documentation

- **`/`** — white-and-black pencil landing page (no colour or gradients). A handwritten title writes itself immediately above a pen-drawn crowd; scrolling with GSAP ScrollTrigger thins the crowd from full to empty before the product description begins. Three black-and-white library photographs from Pixabay (credited on the page) are placed with the copy they illustrate: the reading room in the idea section, an old library alcove beside “Draft with evidence”, and the Mafra volumes beside The Archive. Sections cover the idea, how it works, distinct features, implementation, use cases and About the builder (Aditya Dubey). Top-nav **Docs** opens `/documentation`.
- **`/documentation`** — product documentation matching the landing style: overview, quick start, accounts, workspace, editor, real time, Merge Studio, AI, open-law sources, admin portal, security, deployment, tests and the repository docs index. (This is separate from **`/docs`**, which is the evidence-linked document editor.)
- **Liquid glass** — the employee workspace is solid black-and-white on pure white paper (no WebGL field, tints, gradients or coloured surfaces) with transparent frosted glass panels, black hairline rims and solid black ink panels for contrast. `frontend/app/workspace-monochrome.css` applies the monochrome treatment across `/app`, `/updates`, matters, CoWork, Atlas, Studio, Research, Assistant, Docs and Sheets, plus `/login`, invite acceptance, `/mobile`, `/admin` and the Archive shelf; the landing/docs pages stay outside that shell. Scroll containers are split from the filtered shell so sticky sidebars, topbars, dialogs and the mobile bottom nav stay pinned.

## Quick start

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.cli seed          # reset + import supplied users/matters/documents
uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev                    # http://localhost:3000
```

Or use `make setup && make seed && make dev`.

## Demo accounts

The seven seeded employee accounts use the local demo password **`samhita-demo`**. The administrator uses a separate restricted portal at **`/admin/login`** with **`admin`** / `ADMIN_PASSWORD` (set locally in `backend/.env` as `ADMIN_PASSWORD`) — admin accounts are refused by the employee login and every `/api/admin/*` route requires an admin token. Passwords and tokens are local-only; no real credentials exist in this repository.

| User | Role | Matters |
|---|---|---|
| Maya Sen | partner | Sahyadri acquisition, Restricted review |
| Arjun Rao | editor | Sahyadri acquisition, Restricted review |
| Nisha Verma | editor | Sahyadri acquisition only |
| Kabir Das | invited reviewer | Sahyadri acquisition only |
| Leena Shah | partner | Separate supplier matter (Iyer & Menon) |

## Task map

1. **Workspace** — login, firms/clients/matters, role matrix, single-use expiring invitations, encrypted upload with nested folders, search, preview, authorised download, activity feed.
2. **Evidence-linked editor** — DOCX import/export with headings, lists, bold, italic and Hindi; PDF preview; stable block IDs; source panel; comment anchoring; rule-based review table with source references and lawyer corrections that are labelled as not partner approval.
3. **Realtime and recovery** — WebSocket presence and save state, server-confirmed saves, optimistic concurrency with three-way merge, conflict records, offline outbox, idempotent op IDs, access revocation propagated to open sockets.
4. **Revisions and merge** — immutable revisions, branches from saved revisions, restore-as-new, three-way clause merge, conflict resolution with reasons, review workflow, approval bound to both heads and combined hash, stale approval rejection, single-transaction merge with idempotency key.
5. **AI suggestions** — selected-text rewrite, demo engine for all eight `ai_cases.json` scenarios, queued/running/failed/waiting/completed/cancelled states, apply-time permission/version/selection/context/attempt checks, accept/reject/undo, versioned case context.

## Checks

```bash
make test                  # backend pytest suite (48 tests: pytest -q under backend/)
make check-spawn           # connected workflow over HTTP/WS as the supplied users, spawns uvicorn on a temp DB
make check                 # same, against a seeded backend already running on http://127.0.0.1:8000
python scripts/seed_demo.py            # reset DB + encrypted storage to the starting users/matters/documents
```

Backend details, API summary and design notes: `backend/README.md`.
`run_checks.py` prints PASS/FAIL per step and measures one edit-to-visible latency inside step 1
(`t_received_on_other_socket − t_http_send`): **12.3 ms** in the recorded run; ~15–27 ms across later local
runs (latest written to `docs/latency.json`: 19.5 ms). Nisha saves over HTTP; the `revision_saved` event
arrives on Arjun's open WebSocket.

## Design notes and limits

- SQLite WAL is used for zero-install local durability; one merge transaction gives all-or-nothing commit. Postgres equivalent: `SERIALIZABLE` plus `SELECT ... FOR UPDATE` on branch heads. See `docs/DESIGN.md`.
- Demo AI replies simulate model output only. Permission, version, context, cancellation and attempt logic is real.
- Invitation emails are not sent; the single-use token link is displayed locally.
- Access removal blocks new reads, writes and live updates. It cannot erase a file already downloaded.
- Word fidelity is limited to content and listed formatting; fonts, margins and page breaks may differ.
- Offline queue uses browser `localStorage`; IndexedDB would be the production upgrade.

## Deliverables

- `README.md` (this file)
- `docs/DESIGN.md` — data model, merge and security decisions
- `docs/VIDEO_SCRIPT.md` — 3–4 minute demo script
- `docs/ANSWERS_SHEET.md` — ten short answers to transcribe by hand
- `docs/SUBMISSION_CHECKLIST.md`
- Source-only ZIP via `make zip`
