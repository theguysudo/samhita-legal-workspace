# Samhita live demo runbook

A repeatable 25–30 minute walkthrough. The in-app version lives at **`/demo/scenario`** (also linked from the sidebar under *Connection → Demo scenario*); it tracks progress in the browser and shows live backend/engine status.

## Before the demo

1. **Clean seeded state**
   - In the app: sidebar → **Reset demo data**, or
   - On the server: `python scripts/seed_demo.py` (backend) — resets users, matters, documents, branches and encrypted storage.
2. **Start services**
   - Backend: `cd backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000`
   - Frontend: `cd frontend && npm run start -- -p 3000`
   - Or on the Oracle VM: `sudo systemctl restart vaidh-backend vaidh-frontend` (see `deploy/README.md`).
3. **Check the environment**
   - `python scripts/demo_smoke.py` (add `--url https://your.domain` on the VM) — verifies seeds, admin, research sources, user lifecycle, Assistant planner and invitation flow without calling external AI or sending email.
4. **Accounts** (employee accounts use password `samhita-demo` unless changed in Admin or `DEMO_PASSWORD`):
   - Administrator portal — open **`/admin/login`** and sign in with **`admin`** / `ADMIN_PASSWORD` ; the seeded admin email is `admin@mehtarao.example`). Administrators cannot use the employee sign-in page, and `/api/admin/*` rejects requests without an admin token.
   - Maya Sen, partner — `maya@mehtarao.example`
   - Arjun Rao, editor — `arjun@mehtarao.example`
   - Kabir Das, invited reviewer — `kabir@reviewer.example`
   - The employee sign-in page lists only the seven demo employees — the admin account is never shown there.
5. **Optional services**
   - **AI:** Admin → API services → NVIDIA NIM or Groq (free Groq key). With a key, the Assistant and drafting review use the model; without a key, the deterministic command planner and local grammar/review rules still work.
   - **Exa:** Admin → API services → Exa → paste key → Save & enable. Research/Information switch from DuckDuckGo to Exa.
   - **Email:** Admin → API services → Email → provider **Brevo** (free: 300 emails/day) or **Resend** (free: 3,000/month). Add API key, verified From email, Public base URL (`https://your-domain`), enable, then use **Send test email**.

## Demo script (with talking points)

### 1. Admin control room — 4 min
Open **`/admin/login`** (dedicated restricted section) and sign in as **`admin`** with the admin password. Unauthenticated visits to `/admin` redirect to `/admin/login`; API calls require a server-verified administrator token. Then open **Admin**.
- **Overview:** users, matters, pending invitations, configured services, recent email log.
- **Users:** create “Priya Shah / priya@mehtarao.example / Samhita@2027”, role editor, access Standard, assign Sahyadri acquisition. Optionally edit access or deactivate a user.
- **API services:** show keys are write-only (status only shows Configured / env). Configure Exa or email here. Test connection.
- **Workspace:** toggle a section (e.g. Studio) off, add a custom feature “Case Digest → `/research`”, save. Show the sidebar updating for everyone. Re-enable Studio before continuing.
- Talking point: every workspace feature, account, key and invitation is controlled from one panel; secrets are encrypted server-side and never returned to the browser.

### 2. Updates + exclusive invitation — 4 min
Switch to **Maya Sen**.
- **Updates:** matters, activity, recent docs.
- **Sahyadri acquisition → Team:** invite a reviewer with 24h expiry. Point out the delivery banner (email sent via Brevo/Resend, or link-only if not configured) and the exclusive link.
- Open the link in a private window (or as the matching account): peek shows invited email + role; accept; reopen link → *already used* (single-use, expiry enforced server-side). Wrong account is rejected.
- Talking point: links are stored hashed, never logged, and work only once.

### 3. Docs — drafting, clarity, correctness, engagement — 5 min
Open **Docs** as Arjun or Maya.
- Editor sits on a plain square A4 sheet (no capsule/door selection border). Select text and run **Review / Rewrite**: findings align with the text.
- Show the three review lenses — correctness, clarity, engagement.
- **Offline test:** temporarily clear the AI key or disable it in Admin → API services, then run local review/grammar. Rule-based local assistance still returns suggestions and is clearly labelled local; re-enable the key afterwards if using AI.
- Apply a suggestion, add a comment, show revision history.

### 4. Merge Studio — GitHub-style three-way merge — 4 min
Open Sahyadri acquisition → **Merge Studio**.
- Compare header (`base ← compare`), file summary, unified/split toggle, green additions / red deletions.
- Conflicts: Accept current / Accept incoming / Accept both / Edit combined, plus reason. Status chips update as each conflict is resolved.
- Submit for approval, approve, merge. Stale approvals are rejected if a head changes.
- Confirm the “Reconcile three versions” heading is aligned with content (wide shell padding).

### 5. Archive + Research + Information — 4 min
- **Archive:** black-and-white only background; no green dot beside “Real legal library”; the library directory shows 70% Indian (14) / 30% international (6) public legal sources (Indian Kanoon, India Code, eCourts, SCI, Open Library, Internet Archive, Wikisource, CourtListener, WorldLII, BAILII, AustLII, CanLII, Cornell LII, etc.). Open a volume and follow its real source link.
- **Research:** engine badge shows Exa if configured, otherwise DuckDuckGo. With Exa key saved in Admin, badge becomes “Exa live search”; search returns Exa results plus legal library collections.
- **Matter → Information:** live public updates show the active engine badge.

### 6. Atlas — 3 min
Open **Atlas** as Maya.
- Click the firm hub, **Sahyadri acquisition**, a document, and a team member.
- Every node expands the side panel: short summary, facts, links (Open matter / Information / Merge) and **What people did** timeline with names, actions and timestamps.
- Selected node is highlighted; keyboard Enter/Space also works.

### 7. Assistant autonomy — 5 min
Open **Assistant** as admin (and note non-admin limits).
Paste prompts from `/demo/scenario` or try:
- `Create a document titled Due Diligence Checklist in Sahyadri acquisition with content: Confirm corporate approvals and title.` → creates doc + opens editor.
- `Add a note to Sahyadri acquisition: Client call scheduled for Monday` → logs activity.
- `Open the book called The Indian Contract Act in the archive` → opens the matching Archive volume detail.
- `Open Merge Studio for Sahyadri acquisition` → navigates to Merge.
- `Create a user named Demo User, email demo.user@mehtarao.example, password Samhita@2027, role editor, standard access` (admin only) → executes server-side.
Each reply lists **Actions taken** chips (done/error + result). With an LLM key the planner is model-driven; without one, the deterministic command planner handles the same actions. Admin tool results mask API keys.
- Talking point: non-admin callers cannot execute admin tools; server re-checks authentication/authorization.

### 8. CoWork, Studio, theme and wrap-up — 2 min
- Open **CoWork** and **Studio**: same glass theme and monochrome background as the matter workspace; Archive stays its own monochrome look. Logo badge is black everywhere.
- Reset demo data before the next run.

## Reset and repeat
- App: sidebar → **Reset demo data**.
- CLI: `cd backend && .venv/bin/python -m app.cli seed` or `python scripts/seed_demo.py`.
- Run `python scripts/demo_smoke.py` after reset to confirm everything is demo-ready.

## Troubleshooting
- **Backend unreachable:** check `curl http://127.0.0.1:8000/api/health` and `journalctl -u vaidh-backend -f`.
- **Emails not sent:** Admin → API services → Email must have provider, API key, verified From address, Public base URL, enabled; check Admin → Overview recent email log. Brevo requires a verified sender/domain.
- **Exa not active:** save key with Enabled on; check `/api/research/sources` shows `"engine": "Exa"`.
- **Assistant shows Command planner:** no AI provider key is configured/enabled; add NVIDIA/Groq in Admin → API services. Workspace actions still run.
- **HTTPS invite links:** set `PUBLIC_BASE_URL` in `/etc/samhita/backend.env` and restart backend.
