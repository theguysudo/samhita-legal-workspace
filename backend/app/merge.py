"""Block-level three-way merge. Pure functions, no DB access.

Ladder choice: align blocks by stable id, then per-block difflib token merge inside a changed block.
A block changed on one side only wins. Same block changed both ways:
  - if edits are in distinct spans -> combine
  - else -> conflict record with both candidates (never silently dropped)
A block deleted on one side and edited on the other -> conflict.
Missing base (no ancestor) is caller's job to stop before calling this.
"""
import difflib
import hashlib
import re

_TOKEN = re.compile(r"\S+\s*")


def _txt(block) -> str:
    if block is None:
        return ""
    if isinstance(block, str):
        return block
    return "".join(r.get("text", "") for r in block.get("runs", []))


def _tokens(text: str) -> list[str]:
    return _TOKEN.findall(text)


def text_span(base: str, side: str):
    """Return the changed (i1, i2, j1, j2) opcode base[i1:i2] -> side[j1:j2], or None if identical."""
    if base == side:
        return None
    sm = difflib.SequenceMatcher(a=base, b=side, autojunk=False)
    ops = [op for op in sm.get_opcodes() if op[0] != "equal"]
    return ops[0][1], ops[-1][2], ops[0][3], ops[-1][4]


def merge_text(base: str, ours: str, theirs: str, ours_label: str = "ours", theirs_label: str = "theirs"):
    """Three-way merge of a single string. Returns (merged_text, conflict_or_None)."""
    o = text_span(base, ours)
    t = text_span(base, theirs)
    if o is None:
        return theirs, None
    if t is None:
        return ours, None
    if ours == theirs:
        return ours, None
    os_, oe, ojs, oje = o
    ts_, te, tjs, tje = t
    if oe <= ts_ or te <= os_:
        # Disjoint base spans: apply both replacements independently, in base order.
        edits = sorted([(os_, oe, ours[ojs:oje]), (ts_, te, theirs[tjs:tje])], key=lambda e: e[0])
        out, pos = [], 0
        for s, e, replacement in edits:
            out.append(base[pos:s])
            out.append(replacement)
            pos = e
        out.append(base[pos:])
        return "".join(out), None
    return None, {"kind": "text", "base": base, "ours": ours, "theirs": theirs,
                  "ours_label": ours_label, "theirs_label": theirs_label,
                  "span": [min(os_, ts_), max(oe, te)]}


def _norm(block: dict) -> dict:
    """Ignore empty runs: an empty DOCX paragraph imports as one empty run, JSON edits omit it."""
    return {**block, "runs": [r for r in block.get("runs", []) if r.get("text")]}


def _eq(x: dict | None, y: dict | None) -> bool:
    if x is None or y is None:
        return x is y
    return _txt(x) == _txt(y) and x.get("type") == y.get("type") and _norm(x)["runs"] == _norm(y)["runs"]


def _stable_new_id(text: str, occurrence: int) -> str:
    return "new_" + hashlib.sha1(f"{text}\x00{occurrence}".encode()).hexdigest()[:12]


def _align_side(base: list, side: list) -> list:
    """Align a side's blocks onto base ids, for drafts that do not share block ids.

    - A block whose id exists in base keeps it.
    - Otherwise the first unclaimed base block after the previous match with the same exact text
      takes that base id (in-order greedy). No fuzzy matching: unrelated text is never attached.
    - Unmatched blocks are insertions; id is derived from (text, occurrence) so the same new
      paragraph added on both sides unifies, and repeated identical inserts keep their multiplicity.
    """
    base_ids = {b["id"]: i for i, b in enumerate(base)}
    base_text = [_txt(b).strip() for b in base]
    used: set[int] = set()
    pos = 0
    occ: dict[str, int] = {}
    out = []
    for blk in side:
        bid = blk["id"]
        if bid in base_ids:
            used.add(base_ids[bid])
            pos = max(pos, base_ids[bid] + 1)
            out.append(blk)
            continue
        text = _txt(blk).strip()
        found = None
        if text:
            for i in range(pos, len(base)):
                if i not in used and base_text[i] == text:
                    found = i
                    break
        if found is not None:
            used.add(found)
            pos = found + 1
            out.append({**blk, "id": base[found]["id"]})
        else:
            n = occ.get(text, 0)
            occ[text] = n + 1
            out.append({**blk, "id": _stable_new_id(text, n)})
    return out


def _conflict_block(c: dict) -> dict:
    """Preview placeholder so an unresolved conflict is visible in the combined text."""
    o_txt = c["ours"] if isinstance(c["ours"], str) else (_txt(c["ours"]) if c.get("ours") else "[deleted]")
    t_txt = c["theirs"] if isinstance(c["theirs"], str) else (_txt(c["theirs"]) if c.get("theirs") else "[deleted]")
    marker = f"[[CONFLICT {c['id']} | {c.get('ours_label')}: {o_txt} | {c.get('theirs_label')}: {t_txt}]]"
    return {"id": c["block_id"], "type": "paragraph", "conflict_id": c["id"],
            "runs": [{"text": marker, "bold": False, "italic": False}]}


def three_way_merge(base_blocks: list, ours_blocks: list, theirs_blocks: list,
                    ours_label: str = "ours", theirs_label: str = "theirs",
                    align_by_text: bool = False) -> dict:
    """Returns {"blocks", "draft_blocks", "conflicts"}.

    blocks: merged output; unresolved conflicts temporarily keep `ours` text.
    draft_blocks: merged output; unresolved conflicts show an explicit [[CONFLICT ...]] marker.
    conflicts: [{id, block_id, kind, base, ours, theirs, ours_blocks, theirs_blocks}]
    """
    if align_by_text:
        ours_blocks = _align_side(base_blocks, ours_blocks)
        theirs_blocks = _align_side(base_blocks, theirs_blocks)

    bmap = {b["id"]: b for b in base_blocks}
    omap = {}
    for b in ours_blocks:
        omap.setdefault(b["id"], b)
    tmap = {}
    for b in theirs_blocks:
        tmap.setdefault(b["id"], b)
    all_ids: list[str] = []
    for b in ours_blocks + theirs_blocks + base_blocks:
        if b["id"] not in all_ids:
            all_ids.append(b["id"])

    out, draft_out, conflicts = [], [], []

    def add_conflict(c, provisional, draft_blk):
        conflicts.append(c)
        if provisional is not None:
            out.append(provisional)
        draft_out.append(draft_blk)

    for bid in all_ids:
        b, o, t = bmap.get(bid), omap.get(bid), tmap.get(bid)

        if b is None:  # block not in base -> insertion(s)
            if o is not None and t is None:
                out.append(o); draft_out.append(o)
            elif t is not None and o is None:
                out.append(t); draft_out.append(t)
            elif o is not None and t is not None:
                if _eq(o, t):
                    out.append(o); draft_out.append(o)
                else:
                    c = {"id": f"c_{len(conflicts) + 1}", "block_id": bid, "kind": "add_add",
                         "base": None, "ours": o, "theirs": t, "ours_text": _txt(o), "theirs_text": _txt(t),
                         "ours_blocks": [o], "theirs_blocks": [t],
                         "ours_label": ours_label, "theirs_label": theirs_label}
                    add_conflict(c, o, _conflict_block(c))
            continue

        btxt = _txt(b)
        if o is None and t is None:
            continue
        if o is None:  # deleted on ours
            if _txt(t) == btxt:
                continue  # theirs unchanged -> delete
            c = {"id": f"c_{len(conflicts) + 1}", "block_id": bid, "kind": "delete_modify",
                 "base": btxt, "ours": None, "theirs": t, "ours_text": None, "theirs_text": _txt(t),
                 "ours_blocks": [], "theirs_blocks": [t],
                 "ours_label": ours_label, "theirs_label": theirs_label}
            add_conflict(c, t, _conflict_block(c))
            continue
        if t is None:  # deleted on theirs
            if _txt(o) == btxt:
                continue  # ours unchanged -> delete
            c = {"id": f"c_{len(conflicts) + 1}", "block_id": bid, "kind": "modify_delete",
                 "base": btxt, "ours": o, "theirs": None, "ours_text": _txt(o), "theirs_text": None,
                 "ours_blocks": [o], "theirs_blocks": [],
                 "ours_label": ours_label, "theirs_label": theirs_label}
            add_conflict(c, o, _conflict_block(c))
            continue

        o, t = _norm(o), _norm(t)
        o_changed, t_changed = not _eq(b, o), not _eq(b, t)
        if not o_changed and not t_changed:
            out.append(b); draft_out.append(b)
        elif not o_changed:
            out.append(t); draft_out.append(t)
        elif not t_changed:
            out.append(o); draft_out.append(o)
        elif _eq(o, t):
            out.append(o); draft_out.append(o)
        elif b.get("type") != o.get("type") or b.get("type") != t.get("type"):
            c = {"id": f"c_{len(conflicts) + 1}", "block_id": bid, "kind": "type_change",
                 "base": btxt, "ours": o, "theirs": t, "ours_text": _txt(o), "theirs_text": _txt(t),
                 "ours_blocks": [o], "theirs_blocks": [t],
                 "ours_label": ours_label, "theirs_label": theirs_label}
            add_conflict(c, o, _conflict_block(c))
        else:
            merged, conflict = merge_text(btxt, _txt(o), _txt(t), ours_label, theirs_label)
            if conflict is not None:
                c = {"id": f"c_{len(conflicts) + 1}", "block_id": bid, "kind": "text",
                     "base": btxt, "ours": _txt(o), "theirs": _txt(t),
                     "ours_text": _txt(o), "theirs_text": _txt(t),
                     "ours_blocks": [o], "theirs_blocks": [t],
                     "ours_label": ours_label, "theirs_label": theirs_label}
                add_conflict(c, o, _conflict_block(c))
            elif merged == _txt(o):
                out.append(o); draft_out.append(o)
            elif merged == _txt(t):
                out.append(t); draft_out.append(t)
            else:
                # Combined text has parts of both: keep plain runs (formatting merge inside one block unsupported).
                mb = {"id": bid, "type": o.get("type", "paragraph"),
                      "runs": [{"text": merged, "bold": False, "italic": False}]}
                if "page" in o:
                    mb["page"] = o["page"]
                out.append(mb); draft_out.append(mb)

    return {"blocks": out, "draft_blocks": draft_out, "conflicts": conflicts}


def apply_resolutions(merged: dict, resolutions: list) -> dict:
    """Apply lawyer resolutions [{conflict_id, choice: ours|theirs|custom|base, text?, reason?}].

    Returns {"blocks", "conflicts" (still unresolved), "resolved": [...]}. Unresolved conflicts keep
    their provisional `ours` text in `blocks`, and `conflicts` still lists them (callers must refuse to
    approve/merge while non-empty). Re-resolving simply re-runs on the same merged dict.
    """
    by_id = {c["id"]: c for c in merged["conflicts"]}
    res_by_id = {r["conflict_id"]: r for r in resolutions if r.get("conflict_id") in by_id}

    def chosen(c, r):
        choice = r.get("choice", "ours")
        if choice == "ours":
            return c.get("ours_blocks") or []
        if choice == "theirs":
            return c.get("theirs_blocks") or []
        if choice == "custom":
            tpl = (c.get("ours_blocks") or c.get("theirs_blocks") or
                   [{"id": c["block_id"], "type": "paragraph"}])[0]
            return [{**tpl, "runs": [{"text": r.get("text", ""), "bold": False, "italic": False}]}]
        if choice == "base":
            if c.get("base") is None:
                return []
            tpl = (c.get("ours_blocks") or c.get("theirs_blocks") or
                   [{"id": c["block_id"], "type": "paragraph"}])[0]
            return [{**tpl, "runs": [{"text": c["base"], "bold": False, "italic": False}]}]
        return None

    conflict_by_block: dict[str, list] = {}
    for c in merged["conflicts"]:
        conflict_by_block.setdefault(c["block_id"], []).append(c)

    out_blocks, remaining, resolved = [], [], []
    handled = set()
    for blk in merged["blocks"]:
        cs = conflict_by_block.get(blk["id"])
        if not cs:
            out_blocks.append(blk)
            continue
        replacement = None
        for c in cs:
            r = res_by_id.get(c["id"])
            if r is None:
                remaining.append(c)
                continue
            handled.add(c["id"])
            ch = chosen(c, r)
            if ch is not None:
                replacement = ch
            resolved.append({"conflict_id": c["id"], "choice": r.get("choice"), "text": r.get("text"),
                             "reason": r.get("reason", ""), "by": r.get("by"), "at": r.get("at")})
        if replacement is not None:
            out_blocks.extend(dict(b) for b in replacement)
        elif any(c["id"] not in handled for c in cs):
            out_blocks.append(blk)
    remaining.extend(c for c in merged["conflicts"]
                     if c["id"] not in handled and c["id"] not in {x["id"] for x in remaining})
    return {"blocks": out_blocks, "conflicts": remaining, "resolved": resolved}
