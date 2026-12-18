# Samhita Design Notes

## Data model

The backend uses SQLAlchemy 2.0 models in `backend/app/db/models.py`. Key entities:

- `firm`, `client`, `matter`, `user`, `matter_membership`
- `invitation` — store only a hash of the single-use token, with `expires_at` and `used_at`
- `folder`, `file` — encrypted blob path, MIME, size, SHA-256; original bytes never rewritten
- `document`, `document_source`, `branch`, `revision`
- `comment`, `finding`, `finding_value`, `finding_correction`
- `review_request`, `merge_preview`, `approval`, `merge`, `conflict`
- `ai_request`, `ai_proposal`, `case_context`, `activity_log`

## Permissions

`require_matter_access(user, matter_id, capability)` checks firm membership and the membership row for the matter on every read, mutation, search, preview, download and WebSocket subscription. Unauthorised requests return a generic `404 NOT_FOUND_OR_FORBIDDEN` with no filename or object metadata.

Capabilities: partner may approve/merge and manage members; editor may edit, branch, comment and request review; invited reviewer may view, comment, resolve and reopen only. Revocation deletes the membership row. Open sockets receive `access_revoked` and are closed; the next HTTP/WS request fails the same check.

## Block model

A document revision stores an ordered list of blocks:

```json
{"id": "uuid", "type": "paragraph", "order_key": 3, "runs": [{"text": "hello", "bold": false, "italic": false}]}
```

Stable block IDs let comments survive moves. DOCX paragraphs map one-to-one to blocks. Character offsets and quoted text are stored with each comment; if a block is edited the quote is searched inside the block, and if the block is deleted the comment remains with `location_unresolved`.

## Merge engine

`three_way_merge(base, ours, theirs)` aligns blocks by stable ID. Non-overlapping changes combine. A block changed on one side only takes that side. Different blocks changed on both sides combine. Within a block, `difflib`-level opcode merge combines non-clashing spans. Same span changed differently creates a conflict record containing both candidates and reason. Nothing is silently discarded.

`find_common_ancestor(rev_a, rev_b)` walks `parent_revision_id` chains. If no common ancestor exists the merge stops with an explicit error.

## Approval binding and atomicity

A merge preview stores base, ours and theirs revision IDs plus the merged blocks and `preview_hash`. An approval stores `preview_id`, `ours_revision_id`, `theirs_revision_id`, `combined_hash` and status. At merge time the server recomputes the hash from current branch heads and resolutions. A mismatch marks the approval stale, preserves it in history and requires a fresh preview. The merge revision, branch head update, approval state and merge row are written in one SQL transaction; `merge.client_request_id` is unique so retries cannot merge twice. SQLite WAL plus `BEGIN IMMEDIATE` prevents a partial commit.

## AI safety checks

Every request stores matter, branch, document, input revision, selection block/offset/text, instruction, source context and case-context version. On delivery and again on acceptance the server checks current permission, branch head equals input revision, selection still matches, request is not cancelled, attempt token is current and proposal is not already applied. Late replies become `stale`; duplicate replies are ignored; an older attempt token is rejected. Accepting creates a normal revision subject to the same rules as a human edit. Undo creates a new revision.

## Demo data and privacy

The supplied documents are fictional. The seed command builds a fresh local database and copies encrypted originals into `backend/storage/`. Activity logs record actor, matter, action and object IDs only — no document text and no secrets. Error payloads for denied resources never include names.


## Backend verification (as implemented under backend/)

- Run `cd backend && pytest -q` (48 tests). Config `backend/.env.example`: `VAIDH_DB_PATH`, `VAIDH_STORAGE_DIR`,
  `JWT_SECRET`, `JWT_EXPIRE_MINUTES`, `FERNET_KEY`, `MAX_UPLOAD_BYTES`, `INVITATION_TTL_HOURS`,
  `AI_ALLOWED_SERVICES` (demo only), `DEMO_PASSWORD`, `CORS_ORIGINS`. Empty secrets are generated once into
  `backend/storage/` with 0600 permissions.
- Connected check: `make check-spawn` (or `python scripts/run_checks.py --base http://127.0.0.1:8000` against a
  seeded server). Five steps: privacy/presence/live edit, branches/comments, conflict + approval + stale
  rejection + merge idempotency, late AI reply + access removal, recovery/history/activity. Measured
  edit-to-visible latency: 12.3 ms recorded run (15–27 ms on later local runs), measured in step 1 from HTTP
  send to the other user's WebSocket `revision_saved` event.
- Implementation notes vs. the sketch above: revision inserts + head update + merge record + approval/preview/
  review updates share one SQLite transaction (`routes_merge.merge_preview`); `common_ancestor` walks both
  `parent_id` and `parent2_id`; edit conflicts are stored in `edit_conflicts` and resolved with
  `POST /api/conflicts/{id}/resolve` (`current|incoming|custom|base` + reason). AI requests also carry
  `attempt_token`; an OpenAI-style callback uses `POST /api/ai/requests/{id}/deliver` with `attempt` and
  `attempt_token`. Fonts/margins/page breaks are not preserved by DOCX export (listed formatting and text are).
  Presence and sync state are exposed over `/ws/branches/{branch_id}`; PDF preview serves the original bytes
  inline (no server-side rasterisation).
