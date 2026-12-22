# Samhita demo video — recording guide

Goal: a 6–8 minute product walkthrough (or cut a 3–4 min short from the starred ★ shots).
Everything below runs on `http://localhost:3000` with the seeded demo data.

---

## Part 0 — One-time setup before recording

1. **Clean state (done 2026-12-22, redo before each take):**
   ```bash
   cd backend && .venv/bin/python -m app.cli seed        # resets DB + encrypted storage
   pkill -f "uvicorn app.main:app"; .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 &   # clears CoWork rooms
   backend/.venv/bin/python scripts/demo_smoke.py        # should print: 29 passed, 0 failed
   ```
2. **Browser:** fresh Chrome profile (or clear localStorage: keys `samhita_state_v4`, `samhita_session_v1`, `samhita_token`, `samhita_assistant_*`, `samhita_docs_v1`, `samhita_sheets_v1`). 100% zoom.
3. **Window:** 1440×900 (or 1280×720), hide bookmarks bar, close other tabs. Do **two** browser profiles/windows if you want the two-firm shot (Shot 2).
4. **Recorder:** macOS — QuickTime (⌘⇧5, "Record selected portion") or OBS (1920×1080 canvas). Record system mic; do a 10 s audio test. Optional: `iates`-style cursor highlight.
5. **Pages to have open as bookmarks:** `/login`, `/app`, `/matter/A-ACQ-001/overview`, `/matter/A-ACQ-001/editor`, `/matter/A-ACQ-001/merge`, `/docs`, `/sheet`, `/research`, `/archive`, `/atlas`, `/studio`, `/cowork`, `/assistant`, `/demo/scenario`, `/admin/login`, `/admin`, `/documentation`.

### Credentials cheat-sheet

| Who | Where | Login |
|---|---|---|
| Admin | `/admin/login` | `admin` / the `ADMIN_PASSWORD` value from `backend/.env` |
| Maya Sen — Senior Partner (full access, firm A) | `/login` | `maya.sen` / `Maya@2027` |
| Arjun Rao — Higher Executive (editor) | `/login` | `arjun.rao` / `Arjun@2027` |
| Nisha Verma — Executive (standard) | `/login` | `nisha.verma` / `Nisha@2027` |
| Kabir Das — Invited Reviewer | `/login` | `kabir.das` / `Kabir@2027` |
| Rohan Iyer — Basic Clerk (read-only editor) | `/login` | `rohan.iyer` / `Rohan@2027` |
| Leena Shah — Senior Partner (firm B) | `/login` | `leena.shah` / `Leena@2027` |
| Priya Menon — Higher Executive (firm B) | `/login` | `priya.menon` / `Priya@2027` |

Backend API logins (only if you demo the API): username `arjun`, password `samhita-demo`.

---

## Part 1 — Shot list (order = recording order)

### ★ Shot 1 — Landing + Docs (60 s) — no login needed
1. `http://localhost:3000/` — scroll slowly: pencil-written hero, crowd thinning as you scroll, B&W library photos.
2. Stop at the black **Docs band** ("Everything the workspace does, written down.") → click **Open Docs**.
3. On `/documentation`: scroll through a few sections (01 Overview, 04 Workspace, 07 Merge, 12 Security) — the blended library image sits behind the text.
   **Say:** "Everything the workspace does is written down — the same docs ship in the repo as Markdown."

### ★ Shot 2 — Sign-in + isolation (45 s)
1. `/login` — show the seven demo rows, point at the new **Admin login** card at the bottom ("administrators have a separate restricted console").
2. Sign in as **Maya Sen** → lands on the dashboard (stat cards, task-throughput chart, active matters).
3. In a second window sign in as **Leena Shah** (firm B): her sidebar shows only *Supplier agreement* — Sahyadri is invisible. **Say:** "Cross-firm lookups return 404, not 'forbidden' — the server never confirms a resource exists."

### ★ Shot 3 — Admin control room (60 s)
1. Sign out Maya (`aside button[aria-label="Sign out"]`), go to `/admin/login`, sign in `admin` / the `ADMIN_PASSWORD` value from `backend/.env`.
2. **Overview:** user/matter/invitation counts, configured services, email log.
3. **Users & access:** create user "Priya Shah / priya@mehtarao.example / Samhita@2027", role Editor, access Standard, matter = Sahyadri acquisition.
4. **API services:** show AI / Exa / Email rows report only *Configured / env* — never key values. **Say:** "Keys are Fernet-encrypted server-side and write-only from the browser."
5. **Workspace features:** toggle **Studio** off → save → open employee view and show the sidebar item disappear → toggle back on.
6. Sign out. **Say:** "Administration is deliberately not a tab inside the employee workspace."

### ★ Shot 4 — Dashboard + matter overview (45 s)
1. Sign in as **Arjun Rao** → Updates dashboard (counters, chart, progress cards, activity).
2. Open **Sahyadri acquisition** overview: team, files, activity, access chip in the sidebar.

### ★ Shot 5 — Editor (75 s)
`/matter/A-ACQ-001/editor`:
1. Type a paragraph — watch autosave flip to **Saved** (server-confirmed).
2. Toolbar: bold/italic, **underline / strike / highlight / quote**, superscript/subscript, a text colour, undo/redo.
3. **Insert → More:** signature block, today's date, special characters.
4. Find & replace: replace "consideration" → "aggregate consideration", Replace all.
5. Right panel: source panel, anchored comment, review findings.
6. **Contrast cut (optional):** sign in as **Rohan Iyer** (Basic Clerk) → the same editor is read-only, zero editable regions. **Say:** "Role is enforced in the UI *and* re-checked server-side on every save."

### ★ Shot 6 — Docs clone + writing assistant (60 s)
`/docs`:
1. Templates menu → pick a template; outline; comments.
2. The floating orb runs a Grammarly-style scan (scan beam sweeps, card shows checking → applying → done).
3. Fix one issue, then **Fix all**. Show the AI badge (provider/model or "Local rules").
   **Say:** "The writing check calls a real LLM when a key is configured, and falls back to local rules offline — the badge always says which."

### Shot 7 — Sheets (30 s)
`/sheet`: type `=SUM(B2:B5)`, then `=B6*0.18`; edit one input and the totals recalc; undo (⌘Z). Export CSV.

### ★ Shot 8 — Merge Studio (60 s)
`/matter/A-ACQ-001/merge`:
1. Header `base ← compare`, unified/split diff, green/red clause highlights.
2. Resolve a conflict: **Accept incoming** + type a reason; status chip flips.
3. Submit for approval → approve → merge. **Say:** "Approvals are bound to both branch heads — change either head afterwards and the merge is rejected as stale."

### ★ Shot 9 — Real-time CoWork (45 s)
Two windows, Arjun + Nisha, `/cowork` same room:
1. Arjun posts a message → appears in Nisha's window (live presence).
2. Nisha asks the room AI a question → streamed reply (live provider: NVIDIA NIM / Groq).

### ★ Shot 10 — AI Assistant with actions (60 s)
Sign in as **admin** (or Arjun), `/assistant`. Paste, one at a time:
1. `Create a document titled Due Diligence Checklist in Sahyadri acquisition with content: Confirm corporate approvals and title.` → doc created, editor opens.
2. `Add a note to Sahyadri acquisition: Client call scheduled for Monday` → activity logged.
3. `Open the book called The Indian Contract Act in the archive` → Archive modal opens.
4. `Open Merge Studio for Sahyadri acquisition` → navigates.
5. (admin only) `Create a user named Demo User, email demo.user@mehtarao.example, password Samhita@2027, role editor, standard access` → done chip; secrets in tool results are masked.
   **Say:** "The agent plans tools with an LLM when a key exists, deterministically offline otherwise; admin tools execute server-side only for admins."

### ★ Shot 11 — Research + Archive (45 s)
1. `/research` → search "recent SEBI listing regulations" → live results (Exa if configured, else DuckDuckGo/Google News); switch scope web ↔ library.
2. `/archive` → drag the WebGL shelf, hover a volume (lift), click → detail modal with **Brief summary** and the real source link (Open Library / Internet Archive) → click it.

### Shot 12 — Atlas + Studio (30 s)
`/atlas` as Maya: click firm hub → matter → document → person; side panel shows facts + "What people did" timeline. `/studio`: revisions/branches/reviews/merge queue in one view.

### ★ Shot 13 — Mobile companion (20 s)
Dev-tools responsive mode 390×844 → `/mobile`: compact matters, docs, review, merge, AI; bottom tab bar.

### ★ Shot 14 — Close (20 s)
Back on `/` or `/documentation`. **Say:** "Samhita: one agreement, two firms, every word accounted for — roles, evidence, merge semantics, AI with guardrails, and an admin portico. Built as a working prototype by Aditya Dubey for the Vaidh assignment."

---

## Part 2 — Recording workflow tips

- **Rehearse each shot once**, then record shot-by-shot and stitch (iMovie/Descript/CapCut) — mistakes cost 30 s, not 8 minutes.
- **Reset between takes:** sidebar → **Reset demo data** (or `app.cli seed`); it restores users, matters, docs, branches.
- **Zoom, don't hover:** pause, zoom to the region, then talk. Never circle with the mouse.
- **Keyboard path** beats clicking on camera: ⌘K/quick-nav if available, or paste URLs into the omnibox.
- **Keep the IAB quirk in mind** if recording via automation: unfocused tabs pause rAF — always record a real, focused browser window.
- **Cut list for the 3–4 min short:** Shots 1 → 2 → 5 → 8 → 10 → 11 → 14.

## Troubleshooting during recording
- Backend down → `curl localhost:8000/api/health`; restart uvicorn.
- Assistant says "Command planner" → no AI key configured; actions still work (deterministic planner).
- Sidebar item missing → admin Workspace-features toggle still off; re-enable it.
- Data looks wrong → **Reset demo data**, redo the shot.
