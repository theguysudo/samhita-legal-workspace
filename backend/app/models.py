"""SQLAlchemy 2.0 models. One SQLite file; JSON columns keep the prototype boring."""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def utcnow() -> datetime:
    # Naive UTC throughout: SQLite stores no offset, so one convention avoids aware/naive mixups.
    return datetime.now(timezone.utc).replace(tzinfo=None)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Firm(Base):
    __tablename__ = "firms"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)


class Client(Base):
    __tablename__ = "clients"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    firm_id: Mapped[str] = mapped_column(ForeignKey("firms.id"), index=True)
    name: Mapped[str] = mapped_column(String)


class Matter(Base, TimestampMixin):
    __tablename__ = "matters"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    firm_id: Mapped[str] = mapped_column(ForeignKey("firms.id"), index=True)
    client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"))
    name: Mapped[str] = mapped_column(String)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    firm_id: Mapped[str | None] = mapped_column(ForeignKey("firms.id"), nullable=True)
    name: Mapped[str] = mapped_column(String)
    email: Mapped[str] = mapped_column(String, unique=True, index=True)
    role: Mapped[str] = mapped_column(String)  # descriptive firm role: partner/editor/invited_reviewer
    password_hash: Mapped[str] = mapped_column(String, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Admin panel fields. Platform admins can manage users, API services and workspace features.
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    access_level: Mapped[str] = mapped_column(String, default="standard", nullable=False)
    username: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    designation: Mapped[str] = mapped_column(String, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MatterMembership(Base, TimestampMixin):
    __tablename__ = "matter_memberships"
    __table_args__ = (UniqueConstraint("user_id", "matter_id", name="uq_membership_user_matter"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    role: Mapped[str] = mapped_column(String)  # authoritative per-matter role
    added_by: Mapped[str | None] = mapped_column(String, nullable=True)


class Invitation(Base, TimestampMixin):
    __tablename__ = "invitations"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    firm_id: Mapped[str] = mapped_column(ForeignKey("firms.id"))
    email: Mapped[str] = mapped_column(String, index=True)
    role: Mapped[str] = mapped_column(String)
    token_hash: Mapped[str] = mapped_column(String, unique=True)
    created_by: Mapped[str] = mapped_column(String)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_by: Mapped[str | None] = mapped_column(String, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Folder(Base, TimestampMixin):
    __tablename__ = "folders"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("folders.id"), nullable=True)
    name: Mapped[str] = mapped_column(String)
    created_by: Mapped[str] = mapped_column(String)


class StoredFile(Base):
    """An immutable uploaded/imported original. Replaced versions are archived, never rewritten."""
    __tablename__ = "files"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    folder_id: Mapped[str | None] = mapped_column(ForeignKey("folders.id"), nullable=True)
    name: Mapped[str] = mapped_column(String)  # display name, renameable
    original_name: Mapped[str] = mapped_column(String)
    mime: Mapped[str] = mapped_column(String)
    kind: Mapped[str] = mapped_column(String)  # docx | pdf
    size: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String)
    enc_path: Mapped[str] = mapped_column(String)  # relative to storage_dir/files
    extracted_blocks: Mapped[list | None] = mapped_column(JSON, nullable=True)
    extracted_text: Mapped[str] = mapped_column(Text, default="")
    pages: Mapped[list | None] = mapped_column(JSON, nullable=True)
    source_id: Mapped[str | None] = mapped_column(String, index=True)
    source_revision: Mapped[int] = mapped_column(Integer, default=1)
    replaces_file_id: Mapped[str | None] = mapped_column(String, nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    uploaded_by: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Document(Base, TimestampMixin):
    __tablename__ = "documents"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    title: Mapped[str] = mapped_column(String)
    file_id: Mapped[str | None] = mapped_column(ForeignKey("files.id"), nullable=True)
    source_id: Mapped[str | None] = mapped_column(String, nullable=True)
    source_revision: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[str] = mapped_column(String)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class Branch(Base, TimestampMixin):
    __tablename__ = "branches"
    __table_args__ = (UniqueConstraint("document_id", "name", name="uq_branch_name"),)
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    name: Mapped[str] = mapped_column(String)
    head_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    base_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str] = mapped_column(String)


class Revision(Base):
    """Immutable saved version. Never updated after insert."""
    __tablename__ = "revisions"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer, default=0, index=True)
    parent_id: Mapped[str | None] = mapped_column(String, nullable=True)  # first parent
    parent2_id: Mapped[str | None] = mapped_column(String, nullable=True)  # merged input
    base_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    merged_from: Mapped[list | None] = mapped_column(JSON, nullable=True)
    merge_record_id: Mapped[str | None] = mapped_column(String, nullable=True)
    author_id: Mapped[str] = mapped_column(String)
    kind: Mapped[str] = mapped_column(String, default="edit")  # import/edit/merged_edit/restore/merge/ai_accept/ai_undo/conflict_resolution
    note: Mapped[str] = mapped_column(Text, default="")
    blocks: Mapped[list] = mapped_column(JSON)
    plain_text: Mapped[str] = mapped_column(Text, default="")
    content_hash: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DocumentSourceLink(Base):
    """Which uploaded file/revision a document was imported from (evidence link)."""
    __tablename__ = "document_source_links"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    file_id: Mapped[str] = mapped_column(ForeignKey("files.id"))
    source_id: Mapped[str | None] = mapped_column(String, nullable=True)
    source_revision: Mapped[int] = mapped_column(Integer, default=1)
    relation: Mapped[str] = mapped_column(String, default="initial")  # initial | replacement


class Comment(Base, TimestampMixin):
    __tablename__ = "comments"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"), index=True)
    origin_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    root_id: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_id: Mapped[str | None] = mapped_column(String, nullable=True)
    block_id: Mapped[str | None] = mapped_column(String, nullable=True)
    start: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quote: Mapped[str] = mapped_column(Text, default="")
    body: Mapped[str] = mapped_column(Text)
    author_id: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="open")  # open | resolved
    location_status: Mapped[str] = mapped_column(String, default="anchored")  # anchored | location_unresolved
    unresolved_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    unresolved_reason: Mapped[str | None] = mapped_column(String, nullable=True)
    resolved_by: Mapped[str | None] = mapped_column(String, nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ReviewCorrection(Base, TimestampMixin):
    __tablename__ = "review_corrections"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    detail: Mapped[str] = mapped_column(String)
    value: Mapped[str] = mapped_column(String)
    note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(String)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ReviewRequest(Base, TimestampMixin):
    __tablename__ = "review_requests"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    from_branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"))
    into_branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"))
    source_revision_id: Mapped[str] = mapped_column(String)
    target_revision_id: Mapped[str] = mapped_column(String)
    title: Mapped[str] = mapped_column(String, default="")
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String, default="In Review")
    requested_by: Mapped[str] = mapped_column(String)
    decided_by: Mapped[str | None] = mapped_column(String, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str] = mapped_column(Text, default="")
    superseded_by_id: Mapped[str | None] = mapped_column(String, nullable=True)
    merged_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)


class MergePreview(Base, TimestampMixin):
    __tablename__ = "merge_previews"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    review_request_id: Mapped[str] = mapped_column(ForeignKey("review_requests.id"), index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    base_revision_id: Mapped[str] = mapped_column(String)
    ours_revision_id: Mapped[str] = mapped_column(String)  # into-branch head
    theirs_revision_id: Mapped[str] = mapped_column(String)  # from-branch head
    draft_blocks: Mapped[list] = mapped_column(JSON)
    raw_blocks: Mapped[list] = mapped_column(JSON)  # provisional merge output, conflicts keep ours text
    all_conflicts: Mapped[list] = mapped_column(JSON, default=list)  # every conflict the merge found
    conflicts: Mapped[list] = mapped_column(JSON, default=list)  # still unresolved
    resolutions: Mapped[list] = mapped_column(JSON, default=list)
    blocks: Mapped[list] = mapped_column(JSON)  # combined text (resolutions applied)
    combined_hash: Mapped[str] = mapped_column(String)
    open_comments: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String, default="open")  # open | approved | merged | superseded
    created_by: Mapped[str] = mapped_column(String)


class Approval(Base, TimestampMixin):
    __tablename__ = "approvals"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    preview_id: Mapped[str] = mapped_column(ForeignKey("merge_previews.id"), index=True)
    review_request_id: Mapped[str] = mapped_column(String, index=True)
    base_revision_id: Mapped[str] = mapped_column(String)
    ours_revision_id: Mapped[str] = mapped_column(String)
    theirs_revision_id: Mapped[str] = mapped_column(String)
    combined_hash: Mapped[str] = mapped_column(String)
    approved_by: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="approved")  # approved | stale | used
    stale_reason: Mapped[str | None] = mapped_column(String, nullable=True)


class MergeRecord(Base, TimestampMixin):
    __tablename__ = "merge_records"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    review_request_id: Mapped[str] = mapped_column(String)
    preview_id: Mapped[str] = mapped_column(String, unique=True)
    approval_id: Mapped[str] = mapped_column(String, unique=True)
    base_revision_id: Mapped[str] = mapped_column(String)
    ours_revision_id: Mapped[str] = mapped_column(String)
    theirs_revision_id: Mapped[str] = mapped_column(String)
    merged_revision_id: Mapped[str] = mapped_column(String)
    resolutions: Mapped[list] = mapped_column(JSON, default=list)
    merged_by: Mapped[str] = mapped_column(String)
    client_request_id: Mapped[str | None] = mapped_column(String, unique=True, nullable=True)


class EditConflict(Base, TimestampMixin):
    """Stored non-fast-forward edit that clashed with the current head. Nothing is discarded."""
    __tablename__ = "edit_conflicts"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"), index=True)
    base_revision_id: Mapped[str] = mapped_column(String)
    head_revision_id: Mapped[str] = mapped_column(String)
    author_id: Mapped[str] = mapped_column(String)
    op_id: Mapped[str | None] = mapped_column(String, nullable=True)
    draft_blocks: Mapped[list] = mapped_column(JSON)  # merge output with provisional (head) values
    incoming_blocks: Mapped[list] = mapped_column(JSON)  # the editor's snapshot, kept for conflict resolution
    conflicts: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String, default="open")  # open | resolved | superseded
    resolved_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)


class CaseContext(Base, TimestampMixin):
    __tablename__ = "case_context"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    root_id: Mapped[str] = mapped_column(String, index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    title: Mapped[str] = mapped_column(String)
    text: Mapped[str] = mapped_column(Text)
    source_ref: Mapped[str] = mapped_column(String, default="")
    status: Mapped[str] = mapped_column(String, default="active")  # active | superseded | deleted
    created_by: Mapped[str] = mapped_column(String)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AIRequest(Base, TimestampMixin):
    __tablename__ = "ai_requests"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"), index=True)
    branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id"))
    input_revision_id: Mapped[str] = mapped_column(String)
    instruction: Mapped[str] = mapped_column(Text)
    selection: Mapped[dict] = mapped_column(JSON)  # {block_id, start, end, text}
    context_snapshot: Mapped[list] = mapped_column(JSON, default=list)  # [{id, version}]
    service: Mapped[str] = mapped_column(String, default="demo")
    requested_by: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="queued")
    # queued | running | failed | waiting_review | completed | cancelled | stale
    attempt: Mapped[int] = mapped_column(Integer, default=1)
    attempt_token: Mapped[str] = mapped_column(String)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    status_reason: Mapped[str | None] = mapped_column(String, nullable=True)
    outcome: Mapped[str | None] = mapped_column(String, nullable=True)  # accepted | rejected | undone
    last_late_reply: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class AIProposal(Base, TimestampMixin):
    __tablename__ = "ai_proposals"
    __table_args__ = (UniqueConstraint("request_id", "attempt", name="uq_ai_proposal_attempt"),)
    id: Mapped[str] = mapped_column(String, primary_key=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("ai_requests.id"), index=True)
    attempt: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String, default="proposed")
    # proposed | accepted | rejected | undone | stale
    block_id: Mapped[str] = mapped_column(String)
    start: Mapped[int] = mapped_column(Integer)
    end: Mapped[int] = mapped_column(Integer)
    old_text: Mapped[str] = mapped_column(Text)
    proposed_text: Mapped[str] = mapped_column(Text)
    input_revision_id: Mapped[str] = mapped_column(String)
    context_snapshot: Mapped[list] = mapped_column(JSON, default=list)
    source_refs: Mapped[list] = mapped_column(JSON, default=list)
    stale_reason: Mapped[str | None] = mapped_column(String, nullable=True)
    applied_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    undo_revision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)


class Activity(Base):
    __tablename__ = "activity"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    matter_id: Mapped[str] = mapped_column(ForeignKey("matters.id"), index=True)
    actor_id: Mapped[str | None] = mapped_column(String, nullable=True)
    action: Mapped[str] = mapped_column(String)
    entity_type: Mapped[str] = mapped_column(String, default="")
    entity_id: Mapped[str] = mapped_column(String, default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)  # ids and statuses only, never document text
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppliedOp(Base, TimestampMixin):
    """Idempotency ledger: a retried op_id returns the original stored response."""
    __tablename__ = "applied_ops"
    op_id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String)
    matter_id: Mapped[str] = mapped_column(String)
    kind: Mapped[str] = mapped_column(String)
    request_hash: Mapped[str] = mapped_column(String)
    response: Mapped[dict] = mapped_column(JSON)


class ServiceCredential(Base):
    """Encrypted third-party API credentials managed from the Admin panel.

    Only ciphertext is stored. The API key is decrypted server-side when a provider is called
    and is never returned to clients (the admin API exposes only has_key / source metadata).
    """
    __tablename__ = "service_credentials"
    service: Mapped[str] = mapped_column(String, primary_key=True)  # nvidia | groq | exa | email
    api_key_enc: Mapped[str] = mapped_column(Text, default="")
    provider: Mapped[str] = mapped_column(String, default="")  # e.g. brevo | resend for email
    model: Mapped[str] = mapped_column(String, default="")
    from_email: Mapped[str] = mapped_column(String, default="")
    from_name: Mapped[str] = mapped_column(String, default="")
    public_base_url: Mapped[str] = mapped_column(String, default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_by: Mapped[str | None] = mapped_column(String, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSetting(Base):
    """Small JSON workspace settings (feature flags, custom features, branding)."""
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_by: Mapped[str | None] = mapped_column(String, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EmailLog(Base):
    """Outbound invitation-email audit trail (recipient + status only; never tokens or keys)."""
    __tablename__ = "email_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    to_email: Mapped[str] = mapped_column(String, index=True)
    subject: Mapped[str] = mapped_column(String, default="")
    kind: Mapped[str] = mapped_column(String, default="invitation")
    provider: Mapped[str] = mapped_column(String, default="")
    status: Mapped[str] = mapped_column(String, default="sent")  # sent | skipped | failed
    detail: Mapped[str] = mapped_column(String, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
