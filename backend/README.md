# Samhita backend (Vaidh Workspace assignment)

FastAPI + SQLAlchemy 2.0 + SQLite (WAL). One local process, no external services, no API keys.

## Run

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.cli seed                 # reset DB + encrypted storage, import supplied users/matters/sources
uvicorn app.main:app --port 8000       # http://127.0.0.1:8000/docs
```

`scripts/seed_demo.py` (repo root) is the same as `python -m app.cli seed`. Re-run it to restore the starting state before any scenario.
All five seeded accounts use password `samhita-demo`:

| login | role | matters |
|---|---|---|
| maya@mehtarao.example | partner | A-ACQ-001, A-RESTRICTED-002 |
| arjun@mehtarao.example | editor | A-ACQ-001, A-RESTRICTED-002 |
| nisha@mehtarao.example | editor | A-ACQ-001 |
| kabir@reviewer.example | invited_reviewer | A-ACQ-001 |
| leena@iyermenon.example | partner | B-MATTER-001 |

## Tests and checks

```bash
pytest -q                              # 48 tests, isolated tmp DB/storage, no server needed
python ../scripts/run_checks.py --spawn   # spawns uvicorn on a temp DB and runs the connected workflow over HTTP + WS
python ../scripts/run_checks.py --base http://127.0.0.1:8000   # against a server you started + seeded
```

`run_checks.py` prints PASS/FAIL per step (privacy denials, presence + live edit, branches/comments, conflict +
approval + stale rejection + merge idempotency, late AI reply + access removal, history/activity).
Measured edit-to-visible latency: one edit saved by Nisha over HTTP arrives on Arjun's WebSocket in
**~12–27 ms** locally (12.3 ms recorded run; latest written to `docs/latency.json`, e.g. 19.5 ms). Measured in step 1 as
`t_received_on_other_socket − t_http_send`; server-confirm time is `t_http_response − t_http_send`.

## Code map

- `app/config.py` — env settings; auto-generates local JWT secret and Fernet key under `storage/` (0600).
- `app/models.py` — all tables (users, firms, clients, matters, memberships, invitations, folders, files,
  documents, branches, revisions, comments, review corrections, review requests, merge previews, approvals,
  merge records, edit conflicts, contexts, AI requests/proposals, activity, applied ops).
- `app/deps.py` — `require()` / `access()`: the single permission gate. Every resource route resolves the
  object, then checks firm match + matter membership + role capability. Denials are a generic 404.
  Also idempotency ledger helpers (`idem_lookup` / `idem_remember`).
- `app/security.py` — PBKDF2 passwords, HS256 JWT, Fernet file encryption, content hashing.
- `app/file_service.py`, `app/docx_io.py`, `app/pdf_io.py` — upload validation, immutable encrypted originals
  (archived on replacement, never rewritten), DOCX block model import/export, PDF text/pages.
- `app/review_rules.py` — rule-based extraction of effective date, liability cap, notice period with file +
  block + sentence anchors; lawyer corrections stay separate and labelled "not partner approval".
- `app/merge.py` — pure three-way merge: block-id alignment, span-level `difflib` text merge, conflict records
  (`text`, `add_add`, `modify_delete`, `delete_modify`, `type_change`), `apply_resolutions`.
- `app/doc_service.py` — revisions, branches, common ancestor, comment anchoring, edit conflict records,
  merge preview construction.
- `app/ai_service.py` — prepared demo rewriter + request state machine; `_staleness()` is re-run on delivery
  and again on accept (permission, branch head == input revision, selection text, context version/text, attempt).
- `app/realtime.py` — in-process WebSocket hub per branch (presence, broadcasts, `revoke()`).
- `app/routes_*.py` — HTTP endpoints; `app/main.py` — app wiring, error envelope, WS endpoint `/ws/branches/{id}`.
- `app/seed.py`, `app/cli.py` — seed/reset from `sample_data/`.

## API summary

Auth `POST /api/auth/login`, `GET /api/auth/me`. Firm `GET /api/firm`. Matter `GET /api/matters/{id}`
(documents, members, review requests, recent activity), `/members`, `/invitations`, `/folders`, `/files`,
`/tree`, `/search?q=`, `/sources`, `/review-table`, `/review-table/corrections`, `/context`, `/activity`,
`POST /import-later-agreement`. Files `POST /api/matters/{id}/files`, `GET /api/files/{id}/meta|preview|text|download|anchor`,
`PATCH /api/files/{id}`, `POST /api/files/{id}/move|archive`. Invitations `POST /api/invitations/{token}/accept`,
`GET /api/invitations/{token}`. Documents `GET /api/documents/{id}`, `/branches`, `/export`, `/timeline`,
`/review-requests`, `/merges`. Branches `GET /api/branches/{id}`, `/revisions`, `/comments`, `/conflicts`;
`POST /api/branches/{id}/revisions` (save; body `base_revision_id`, `blocks`, `note`, `op_id`),
`POST .../revisions/{rev}/restore`, comments create/reply/resolve/reopen. Conflicts `GET /api/conflicts/{id}`,
`POST /api/conflicts/{id}/resolve` (`current|incoming|custom|base` + `reason`). Review `POST /api/review-requests`,
`GET /api/review-requests/{id}`, `POST .../comments`, `.../request-changes`, `.../preview`,
`POST /api/previews/{id}/resolve|approve|merge` (`merge` takes `client_request_id`). AI `POST /api/ai/requests`
(`auto: complete|running|manual`), `GET /api/ai/requests?branch_id=`, `POST /api/ai/requests/{id}/run|deliver|cancel|retry`,
`POST /api/ai/proposals/{id}/accept|reject|undo|feedback`, `GET /api/ai/services`.

Error envelope: `{"error": {"code": "...", "message": "..."}}`. Denied resources return 404 `NOT_FOUND`
without names or metadata.

## Design choices

- **Permissions:** role on the per-matter membership row (`partner`, `editor`, `invited_reviewer`), firm
  checked on the matter. Alternative considered: global roles per user — rejected because Kabir is a reviewer
  on one matter only and Nisha must not see another matter in the same firm. Changing/removing a member closes
  their sockets (`access_revoked` / `role_changed`, close code 4403); old tokens keep failing because
  membership is re-read on every request and every WS message.
- **Save semantics:** the server keeps full immutable block snapshots. A save carries the `base_revision_id`
  the client edited from. If the branch moved since, the server three-way merges `(base, head, incoming)`.
  Disjoint changes combine automatically; clashing changes create an `edit_conflicts` row (both texts kept,
  head untouched) for explicit resolution. `op_id` retries return the stored response and create nothing.
- **Merge/approval:** a preview stores base/ours/theirs revision ids and the combined text hash. Approval binds
  `ours_revision_id`, `theirs_revision_id` and `combined_hash`. At merge the server recomputes the merge from
  saved history, re-applies recorded resolutions and compares hashes; any mismatch marks the approval `stale`
  and returns 409. Revision insert + branch head + merge record + approval/preview/review updates commit in one
  SQLite transaction; unique constraints on `merge_records.preview_id`, `approval_id` and `client_request_id`
  make retries idempotent. The shared starting copy is the newest revision reachable from both heads via parent
  links (`common_ancestor`); no ancestor → merge refused.
- **AI:** a deterministic local rewriter stands in for a model. Every request stores matter, branch, input
  revision, selection, context snapshot `[{id, version}]`, attempt and attempt token. Only allowlisted
  `AI_ALLOWED_SERVICES` (default `demo`) may be used. Late replies after cancel/retry are recorded in
  `last_late_reply` and ignored; replies invalidated by an edit/context change/access change are stored as
  `stale` proposals for visibility but cannot be accepted. Accepting creates a normal revision; undo creates a
  new revision if the AI revision is still the branch head.

## Limits / unfinished

- Single uvicorn process for the WS hub (`realtime.py`); multi-worker needs Redis pub/sub.
- No email delivery for invitations (token link is returned once to the partner).
- The demo AI rewriter is rule-based; no real model/API integration is wired.
- Merge conflict resolution picks whole clause variants or custom text for a conflicting paragraph; intra-paragraph formatting (bold/italic inside a merged paragraph) falls back to a plain run.
- Access removal cannot erase a file a user already downloaded.
