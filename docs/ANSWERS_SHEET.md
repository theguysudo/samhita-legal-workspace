# Ten handwritten answers

Write these briefly by hand, then scan into one PDF. The wording below is a guide, not a script.

1. **Backend stops during merge save.** The merged revision, both input links, approval state, branch head update and merge history are written in one SQL transaction. `merges.client_request_id` is unique and the server checks the approval hash first. SQLite WAL plus `BEGIN IMMEDIATE` gives either the complete merge or the untouched prior state; a retry cannot duplicate it.

2. **Nisha types offline then loses access.** After reconnect every write goes through `require_matter_access`, which re-reads her case membership. Her membership row was deleted, so the server returns 403/404 and the socket receives `access_revoked`; the client discards the queued edit and shows that it was not saved.

3. **Moved then deleted commented paragraph.** Comments are stored with a stable `block_id`, character offsets and quoted text. A move keeps the block ID, so it follows. If the block is deleted the comment remains with `location_unresolved`; the app never searches unrelated text and reattaches it.

4. **Later agreement and lawyer correction both INR 4,000,000.** Each value is a separate finding with its source document, source revision, clause/block anchor and author type. The later agreement is `document`; the lawyer correction is `lawyer_correction` and is explicitly not partner approval. Original values and references remain visible beside it.

5. **Arjun and Nisha edit the same sentence offline.** On reconnect the server runs `three_way_merge(base, head, incoming)`. Non-overlapping spans combine automatically. If both changed the same span differently, a conflict record keeps both candidates and the user chooses; nothing is silently discarded.

6. **Saved edit, lost reply, retry and restart.** Each operation has a client-generated `op_id` with a unique constraint in `applied_ops`. Retrying the same op returns the original result and does not create a second revision. The revision and op record are committed before the reply is sent, so a backend restart preserves both.

7. **Merging the same branches again after more edits.** `find_common_ancestor` walks each branch’s `parent_revision_id` history to the newest shared revision. The three-way merge uses that base, so already-merged changes are not applied again; if no common ancestor exists the merge stops.

8. **Wording changes but neither branch changes.** An approval stores `ours_revision_id`, `theirs_revision_id` and `combined_hash`. At merge time the server recomputes the combined hash from current heads and resolutions. A mismatch marks the approval stale and requires a fresh preview; the old approval remains in history.

9. **Old AI reply after cancel and retry.** Each attempt has an `attempt_token`. Cancelling invalidates the old token; retry creates a new token. A late reply carrying the old token is stored as stale and never becomes the current proposal, even if the selection text is unchanged.

10. **Extra feature and risk.** Suggested: bulk redaction across a case. Risk: a redaction could remove text from a document other users are editing or expose a hidden value through history. Test it with permission checks per document, immutable before/after revisions, conflict handling during concurrent edits, and a check that redacted text never appears in search or activity output.
