import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  FileText,
  GitMerge,
  KeyRound,
  Layers,
  Lock,
  Search,
  Server,
  ShieldCheck,
  Users,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Documentation — Samhita',
  description: 'How Samhita works: quick start, accounts, workspace, editor, real-time recovery, Merge Studio, AI, Archive, admin portal, security and deployment.',
};

const TOC = [
  { id: 'overview', n: '01', label: 'Overview' },
  { id: 'quick-start', n: '02', label: 'Quick start' },
  { id: 'accounts', n: '03', label: 'Accounts & access' },
  { id: 'workspace', n: '04', label: 'Workspace core' },
  { id: 'editor', n: '05', label: 'Evidence-linked editor' },
  { id: 'realtime', n: '06', label: 'Real-time & recovery' },
  { id: 'merge', n: '07', label: 'Revisions & Merge Studio' },
  { id: 'ai', n: '08', label: 'AI & Assistant' },
  { id: 'library', n: '09', label: 'Archive, Research, Information' },
  { id: 'cowork', n: '10', label: 'CoWork, Atlas, Studio' },
  { id: 'admin', n: '11', label: 'Admin portal' },
  { id: 'security', n: '12', label: 'Security' },
  { id: 'deploy', n: '13', label: 'Deployment' },
  { id: 'demo', n: '14', label: 'Demo, tests & limits' },
  { id: 'files', n: '15', label: 'Documentation files' },
];

const ROLES = [
  { role: 'Partner', can: 'Full matter access: edit, branch, review, approve, merge, invite, manage the matter.' },
  { role: 'Editor', can: 'Draft and edit, comment, create revisions and branches, request review and propose merges.' },
  { role: 'Invited reviewer', can: 'Read the shared matter, leave comments and complete an assigned review; cannot alter unrelated matters.' },
];

const DOC_FILES = [
  ['README.md', 'Product overview, stack, demo accounts, assignment task map and checks.'],
  ['docs/DESIGN.md', 'Data model, real-time protocol, three-way merge, security and deployment decisions.'],
  ['docs/DEMO_RUNBOOK.md', 'A repeatable 25–30 minute walkthrough of every section and role.'],
  ['docs/SECURITY_AUDIT.md', 'Findings, fixes, controls verified and residual risks.'],
  ['docs/VIDEO_SCRIPT.md', 'A 3–4 minute narrated demo script.'],
  ['docs/ANSWERS_SHEET.md', 'Ten short written answers to the assignment questions.'],
  ['docs/SUBMISSION_CHECKLIST.md', 'Deliverables checklist and packaging notes.'],
  ['docs/COWORK_STRESS_TEST.md', 'Concurrency test setup and results for CoWork.'],
  ['backend/README.md', 'Backend layout, routes, schema and design notes.'],
];

export default function DocumentationPage() {
  return (
    <div className="docpage-root">
      <div className="docpage-bg" aria-hidden="true" />
      <header className="landing-nav docpage-nav">
        <Link href="/" className="landing-brand" aria-label="Samhita home">
          <span className="landing-mark" aria-hidden="true">S</span>
          <span className="landing-brand-name">Samhita</span>
          <span className="docpage-nav-slash">/</span>
          <span className="docpage-nav-label">Docs</span>
        </Link>
        <nav className="landing-nav-links" aria-label="Documentation links">
          <Link href="/" className="landing-nav-link">
            <ArrowLeft size={13} aria-hidden="true" /> Home
          </Link>
          <Link href="/archive" className="landing-nav-link landing-nav-hide-sm">Archive</Link>
          <Link href="/login" className="landing-nav-cta">
            Workspace <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <section className="docpage-hero">
        <div className="landing-wrap">
          <p className="landing-kicker">Samhita documentation</p>
          <h1 className="landing-hand docpage-title">Docs</h1>
          <p className="docpage-lead">
            Everything needed to understand, run, demonstrate and extend the workspace — from the first sign-in to the merge transaction,
            the admin portico, the security model and the deployment scripts.
          </p>
          <div className="docpage-meta">
            <span>Version 1.0</span>
            <span>Updated 22 December 2026</span>
            <span>Local prototype · fictional legal workspace</span>
          </div>
        </div>
      </section>

      <div className="landing-wrap docpage-layout">
        <aside className="docpage-toc" aria-label="On this page">
          <p className="docpage-toc-title">Contents</p>
          <nav>
            {TOC.map((item) => (
              <a key={item.id} href={`#${item.id}`} className="docpage-toc-link">
                <span>{item.n}</span>
                {item.label}
              </a>
            ))}
          </nav>
          <div className="docpage-toc-cta">
            <p>Want to see it running?</p>
            <Link href="/login" className="landing-btn landing-btn-line">
              Sign in to the workspace
            </Link>
          </div>
        </aside>

        <article className="docpage-body">
          <section id="overview" className="docpage-section">
            <p className="landing-kicker">01 — Overview</p>
            <h2 className="docpage-h2">What Samhita is</h2>
            <p>
              Samhita is a shared legal workspace for two fictional firms, Mehta &amp; Rao Legal and Iyer &amp; Menon Associates, built around the
              supplied Sahyadri, Aravali and Malabar matters. It is a local prototype for the Vaidh Workspace Developer Assignment from IIT Kanpur
              Exploration Lab, and it covers all five required tasks in one application:
            </p>
            <ol className="docpage-list">
              <li><strong>Workspace</strong> — login, firms, clients, matters, role matrix, single-use expiring invitations, encrypted uploads and activity.</li>
              <li><strong>Evidence-linked editor</strong> — DOCX import/export, PDF preview, stable block IDs, source panel, anchored comments and a review table.</li>
              <li><strong>Real-time and recovery</strong> — WebSocket presence and saves, optimistic concurrency and three-way merge, conflict records, offline outbox.</li>
              <li><strong>Revisions and merge</strong> — immutable revisions, branches, clause-level three-way merge, reasoned conflict resolution and bound approvals.</li>
              <li><strong>AI suggestions</strong> — selected-text rewrite and review, all eight AI cases, a full request state machine and apply-time permission checks.</li>
            </ol>
            <p>
              Around those tasks sit the working surfaces that make it feel like a product: Updates, Docs, Merge Studio, CoWork, Atlas, Studio,
              Research, Information, the Archive, the Assistant, a mobile companion view and a separate restricted admin portal.
            </p>
          </section>

          <section id="quick-start" className="docpage-section">
            <p className="landing-kicker">02 — Quick start</p>
            <h2 className="docpage-h2">Run it locally</h2>
            <div className="docpage-code">
              <pre>{`# 1. Backend (FastAPI + SQLite)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.cli seed
uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Frontend (Next.js)
cd frontend
npm install
npm run dev        # http://localhost:3000

# Production
npm run build && npm run start -- -p 3000`}</pre>
            </div>
            <p>
              The seed step resets the database and encrypted storage to the supplied users, matters and documents. The same reset is available
              inside the app from <strong>Sidebar → Reset demo data</strong>, or from the server with <code>python scripts/seed_demo.py</code>.
            </p>
            <p>
              The frontend proxies <code>/api</code> and <code>/ws</code> to <code>127.0.0.1:8000</code>, so only port 3000 needs to be open in
              local development.
            </p>
          </section>

          <section id="accounts" className="docpage-section">
            <p className="landing-kicker">03 — Accounts &amp; access</p>
            <h2 className="docpage-h2">Seven employees, one restricted administrator</h2>
            <p>
              Every employee has an individual username/email and password. The seven local demo accounts use the per-seat credentials shown on the
              sign-in page at <code>/login</code>, which also lets you fill or copy any row. Accounts seeded through the backend CLI use the
              configured <code>DEMO_PASSWORD</code> (local default <code>samhita-demo</code>). Administrators are never listed on the employee page.
            </p>
            <div className="docpage-table-wrap">
              <table className="docpage-table">
                <thead>
                  <tr><th>Account</th><th>Role</th><th>Matters</th></tr>
                </thead>
                <tbody>
                  <tr><td>Maya Sen</td><td>Partner</td><td>Sahyadri acquisition, Restricted review</td></tr>
                  <tr><td>Arjun Rao</td><td>Editor</td><td>Sahyadri acquisition, Restricted review</td></tr>
                  <tr><td>Nisha Verma</td><td>Editor</td><td>Sahyadri acquisition only</td></tr>
                  <tr><td>Kabir Das</td><td>Invited reviewer</td><td>Sahyadri acquisition only</td></tr>
                  <tr><td>Leena Shah</td><td>Partner</td><td>Separate supplier matter (Iyer &amp; Menon)</td></tr>
                  <tr><td colSpan={3}>Two further seeded employees cover additional firm and access combinations; all seven are shown at <code>/login</code>.</td></tr>
                </tbody>
              </table>
            </div>
            <h3 className="docpage-h3">Role capabilities</h3>
            <ul className="docpage-list">
              {ROLES.map((r) => <li key={r.role}><strong>{r.role}</strong> — {r.can}</li>)}
            </ul>
            <div className="docpage-callout">
              <Lock size={17} strokeWidth={1.5} aria-hidden="true" />
              <p>
                <strong>Administrator portal.</strong> The admin account uses its own password set by <code>ADMIN_PASSWORD</code> and signs in only
                at <Link href="/admin/login">/admin/login</Link>. The public employee login rejects admin accounts with <code>USE_ADMIN_LOGIN</code>,
                every <code>/api/admin/*</code> route requires an admin token, and <code>/admin</code> verifies the session against the backend before
                rendering. Local default credentials are intentionally not printed here.
              </p>
            </div>
          </section>

          <section id="workspace" className="docpage-section">
            <p className="landing-kicker">04 — Workspace core</p>
            <h2 className="docpage-h2">Firms, matters, members and files</h2>
            <p>
              A matter belongs to a firm and a client, and carries an explicit membership list. Every backend request resolves access with the
              same server-side check: the member must exist for that matter and hold the capability the route requires. Cross-matter lookups
              return 404 rather than leaking that a resource exists.
            </p>
            <ul className="docpage-list">
              <li><strong>Updates</strong> — the landing dashboard for a signed-in employee: active matters, recent activity, documents awaiting attention and workspace sections.</li>
              <li><strong>Matter overview</strong> — team, files, information, activity, editor and Merge Studio for a single matter.</li>
              <li><strong>Invitations</strong> — partners create a single-use link with an expiry. Tokens are stored hashed, are never written to logs, and the acceptance endpoint answers identically for unknown, expired, revoked and used links.</li>
              <li><strong>Files</strong> — uploads up to the configured size limit with nested folders, search, preview, authorised download and activity records. Files are encrypted at rest and verified with a SHA-256 manifest.</li>
              <li><strong>Activity feed</strong> — audit entries carry structured metadata only; free-form user content is filtered out of log metadata.</li>
            </ul>
          </section>

          <section id="editor" className="docpage-section">
            <p className="landing-kicker">05 — Evidence-linked editor</p>
            <h2 className="docpage-h2">A document with a memory</h2>
            <p>
              The editor at <code>/docs</code> is a block-based document model. DOCX files are imported with headings, lists, bold, italic and
              Hindi text, and exported back to DOCX; PDFs are extracted with pypdf for preview. Each block receives a stable ID, so comments,
              review findings and suggested edits point at the same paragraph even after the text around it changes.
            </p>
            <ul className="docpage-list">
              <li><strong>Source panel</strong> — open the source material beside the draft and jump between a finding and the blocks that support it.</li>
              <li><strong>Review lenses</strong> — correctness, clarity and engagement. Rule-based local checks always work; when an AI provider is configured, the same surface uses the model and labels fallback responses clearly.</li>
              <li><strong>Comments &amp; suggestions</strong> — comments anchor to block IDs; suggested rewrites are applied only after permission, version, selection, context and attempt checks pass.</li>
              <li><strong>Review table</strong> — findings reference source blocks; lawyer corrections are explicitly marked as corrections, not partner approval.</li>
            </ul>
          </section>

          <section id="realtime" className="docpage-section">
            <p className="landing-kicker">06 — Real-time &amp; recovery</p>
            <h2 className="docpage-h2">Live collaboration without silent overwrites</h2>
            <p>
              Open documents subscribe to a WebSocket channel for the matter. Presence and save states are visible to collaborators, and saves
              are confirmed by the server before the editor treats them as durable.
            </p>
            <ul className="docpage-list">
              <li><strong>Optimistic concurrency</strong> — every save carries the version it was based on. If the head moved, the server performs a three-way merge and records any conflicts instead of overwriting.</li>
              <li><strong>Offline outbox</strong> — edits made while disconnected queue in <code>localStorage</code> with idempotent operation IDs, then replay in order when the connection returns.</li>
              <li><strong>Revocation propagation</strong> — removing a member closes their live access as well as blocking future reads and writes; open sockets are notified immediately.</li>
              <li><strong>Conflict records</strong> — each conflict is stored with both sides and its resolution, so the history can be inspected later.</li>
            </ul>
          </section>

          <section id="merge" className="docpage-section">
            <p className="landing-kicker">07 — Revisions &amp; Merge Studio</p>
            <h2 className="docpage-h2">Branch, review, approve, commit</h2>
            <p>
              Merge Studio at <code>/matter/[id]/merge</code> treats a document like source code without making lawyers learn Git. The header
              always names the comparison (<code>base ← compare</code>), and the view switches between unified and split diffs.
            </p>
            <ul className="docpage-list">
              <li><strong>Immutable revisions</strong> — saving a revision snapshots the document. Branches are created from a saved revision, and restoring an old revision creates a new head rather than rewriting history.</li>
              <li><strong>Three-way clause merge</strong> — the system compares base, current and incoming versions clause by clause and presents each conflict with <em>Accept current</em>, <em>Accept incoming</em>, <em>Accept both</em> or <em>Edit combined</em>, each with a reason.</li>
              <li><strong>Approval bound to heads</strong> — an approval records both branch heads and their combined hash. If either head changes afterwards, the approval is stale and the merge is rejected.</li>
              <li><strong>One transaction</strong> — the winning merge commits atomically with an idempotency key, so retries cannot create duplicate merges.</li>
            </ul>
          </section>

          <section id="ai" className="docpage-section">
            <p className="landing-kicker">08 — AI &amp; Assistant</p>
            <h2 className="docpage-h2">Helpful, bounded, and honest about its source</h2>
            <p>
              Samhita ships with a deterministic demo engine and can be connected to an allow-listed external provider (NVIDIA NIM or Groq) from
              the admin portal. Provider keys live server-side only; <code>/api/ai/providers</code> returns status metadata and never a key.
            </p>
            <ul className="docpage-list">
              <li><strong>Rewrite and review</strong> — selected-text operations cover all eight scenarios in the supplied <code>ai_cases.json</code>, with queued, running, failed, waiting, completed and cancelled states.</li>
              <li><strong>Apply-time checks</strong> — a completed suggestion is applied only if the user still has permission and the document version, selection, context and attempt all still match.</li>
              <li><strong>Accept / reject / undo</strong> — responses remain versioned so a suggestion can be reviewed or reversed without losing the original text.</li>
              <li><strong>Assistant</strong> — at <code>/assistant</code>, a command planner (deterministic offline, model-driven with a key) can create documents, log notes, open Archive volumes and navigate to Merge Studio. Admin tools are executed only for admin callers; returned values mask secrets.</li>
            </ul>
          </section>

          <section id="library" className="docpage-section">
            <p className="landing-kicker">09 — Archive, Research, Information</p>
            <h2 className="docpage-h2">Open legal sources, properly attributed</h2>
            <p>
              The Archive shelf at <code>/archive</code> is a separate monochrome reading room of public legal and reference volumes. Covers and
              records come from Open Library and the Internet Archive, with text links to Project Gutenberg and Wikisource. Research and Information
              use a web engine (Exa when configured, DuckDuckGo otherwise) plus a public legal directory that is roughly 70% Indian and 30%
              international: Indian Kanoon, India Code, eCourts, Supreme Court of India, Open Library, Internet Archive, Wikisource, CourtListener,
              WorldLII, BAILII, AustLII, CanLII and Cornell LII.
            </p>
            <div className="docpage-callout">
              <ShieldCheck size={17} strokeWidth={1.5} aria-hidden="true" />
              <p>
                <strong>Source policy.</strong> Samhita does not integrate shadow libraries or copyright-infringing repositories. Every source in the
                directory is a public or open-access legal resource. The cover proxy accepts only validated identifiers and fixed upstream hosts, and
                the crawler respects <code>robots.txt</code>, rate limits and the site’s own terms.
              </p>
            </div>
          </section>

          <section id="cowork" className="docpage-section">
            <p className="landing-kicker">10 — CoWork, Atlas, Studio</p>
            <h2 className="docpage-h2">The rest of the working surface</h2>
            <div className="docpage-cards">
              <div className="docpage-card">
                <Users size={18} strokeWidth={1.5} aria-hidden="true" />
                <h3>CoWork</h3>
                <p>Matter-scoped rooms with live presence, messages, tasks and snapshots. Rooms are isolated per matter and bounded in size; writes and AI calls are rate-limited.</p>
              </div>
              <div className="docpage-card">
                <Layers size={18} strokeWidth={1.5} aria-hidden="true" />
                <h3>Atlas</h3>
                <p>A map of the practice: firms, matters, documents and people as selectable nodes. Each node opens a side panel with facts, links and a timeline of who did what.</p>
              </div>
              <div className="docpage-card">
                <GitMerge size={18} strokeWidth={1.5} aria-hidden="true" />
                <h3>Studio</h3>
                <p>The overview that gathers revisions, branches, reviews and merges for a matter in one place, so draft history is visible before opening a diff.</p>
              </div>
              <div className="docpage-card">
                <BookOpen size={18} strokeWidth={1.5} aria-hidden="true" />
                <h3>Demo scenario &amp; mobile</h3>
                <p><code>/demo/scenario</code> walks through the assignment with live status; <code>/mobile</code> is a compact companion view for matters, docs, review, merge and AI.</p>
              </div>
            </div>
          </section>

          <section id="admin" className="docpage-section">
            <p className="landing-kicker">11 — Admin portal</p>
            <h2 className="docpage-h2">A separate control room</h2>
            <p>
              Administration is deliberately not a tab inside the employee workspace. It has its own sign-in page, visual shell, API mount and
              session checks.
            </p>
            <ul className="docpage-list">
              <li><strong>Overview</strong> — user, matter and invitation counts, configured services and the latest email delivery log entries.</li>
              <li><strong>Users &amp; access</strong> — create users, assign roles, access levels and matters, edit access, deactivate accounts.</li>
              <li><strong>API services</strong> — configure providers for AI, Exa and email. Keys are write-only from the browser’s perspective: the API returns only whether a key is configured, never the value.</li>
              <li><strong>Workspace features</strong> — toggle sections on or off for everyone and add custom links to existing routes; the employee sidebar updates accordingly.</li>
              <li><strong>Invitations &amp; email</strong> — send a single-use invitation through Brevo or Resend when configured, or copy the link directly; delivery status is recorded.</li>
            </ul>
          </section>

          <section id="security" className="docpage-section">
            <p className="landing-kicker">12 — Security</p>
            <h2 className="docpage-h2">Controls that ship with the product</h2>
            <ul className="docpage-list">
              <li><strong>Identity</strong> — PBKDF2 password hashing (200k iterations), JWT HS256 access tokens with <code>token_version</code> revocation, and generic credential errors that do not reveal whether an account exists.</li>
              <li><strong>Authorization</strong> — membership and capability are re-checked server-side on every matter route and WebSocket action; cross-matter and unauthorised resource lookups return 404.</li>
              <li><strong>Secrets</strong> — provider, Exa and email keys stay server-side, encrypted at rest with Fernet. Admin API responses expose only <code>has_key</code>, <code>configured</code> and <code>source</code> metadata; assistant tool results mask secret values.</li>
              <li><strong>Rate limiting &amp; abuse</strong> — login is limited per account and per IP; AI assistance and CoWork writes have their own quotas; uploads are size-capped.</li>
              <li><strong>Proxy &amp; headers</strong> — the archive cover proxy validates IDs and restricts upstream hosts; the frontend sends <code>X-Frame-Options</code>, <code>nosniff</code>, referrer, permissions and opener policies; API responses use a restrictive content-security policy.</li>
              <li><strong>Errors &amp; logs</strong> — upstream provider failures map to small sanitized codes and never forward response bodies; audit metadata is filtered through an allow-list of safe keys.</li>
            </ul>
            <p className="docpage-small">
              The full findings table, verified controls and remaining risks live in <code>docs/SECURITY_AUDIT.md</code>.
            </p>
          </section>

          <section id="deploy" className="docpage-section">
            <p className="landing-kicker">13 — Deployment</p>
            <h2 className="docpage-h2">One VM, two services, nginx in front</h2>
            <p>
              <code>deploy/setup.sh</code> provisions an Ubuntu 22.04/24.04 VM (for example on Oracle Cloud): it installs Python, Node, nginx and
              certbot prerequisites, creates a <code>samhita</code> system user, builds the frontend, writes systemd units for the FastAPI and
              Next.js services, generates <code>JWT_SECRET</code>, <code>FERNET_KEY</code> and a random <code>ADMIN_PASSWORD</code>, seeds an empty
              database and configures nginx to route <code>/api/</code> and <code>/ws/</code> to the backend.
            </p>
            <ul className="docpage-list">
              <li><strong>Configuration</strong> — <code>/etc/samhita/backend.env</code> holds secrets and provider settings; <code>deploy/backend.env.example</code> documents each one. Runtime settings such as feature toggles and service keys can also be changed in the admin portal.</li>
              <li><strong>HTTPS</strong> — point DNS at the VM and run Certbot; <code>PUBLIC_BASE_URL</code> must match the public HTTPS origin so invitation links are correct.</li>
              <li><strong>Backups</strong> — stop the backend and archive <code>backend/data</code>, <code>backend/storage</code> and <code>/etc/samhita</code>; keep them private.</li>
              <li><strong>Health</strong> — <code>GET /api/health</code> on the backend; logs through <code>journalctl -u vaidh-backend</code> and <code>journalctl -u vaidh-frontend</code>.</li>
            </ul>
          </section>

          <section id="demo" className="docpage-section">
            <p className="landing-kicker">14 — Demo, tests &amp; limits</p>
            <h2 className="docpage-h2">How to check it, and what it does not do</h2>
            <ul className="docpage-list">
              <li><strong>In-app walkthrough</strong> — <code>/demo/scenario</code> lists the demo path and shows live backend and engine status.</li>
              <li><strong>Smoke test</strong> — <code>python scripts/demo_smoke.py</code> verifies seeds, admin separation, research sources, user lifecycle, the Assistant planner and the invitation flow without calling external AI or sending email.</li>
              <li><strong>Backend tests</strong> — pytest covers auth, authorization, invitations, editor, merge, AI, admin and security regressions. Frontend type checking runs with <code>npx tsc --noEmit</code>.</li>
              <li><strong>Limits</strong> — CoWork rooms live in process memory under a single Uvicorn worker and reset on restart; SQLite WAL suits a single VM. Without an AI key, responses come from the deterministic demo engine and say so. Without email keys, invitation links are shown in the UI instead of sent. Word fidelity covers content and listed formatting, not fonts or page breaks.</li>
            </ul>
          </section>

          <section id="files" className="docpage-section">
            <p className="landing-kicker">15 — Documentation files</p>
            <h2 className="docpage-h2">In the repository</h2>
            <p>These Markdown files are the source material behind this page and are kept alongside the code.</p>
            <div className="docpage-table-wrap">
              <table className="docpage-table">
                <thead>
                  <tr><th>File</th><th>What it covers</th></tr>
                </thead>
                <tbody>
                  {DOC_FILES.map(([file, desc]) => (
                    <tr key={file}><td><code>{file}</code></td><td>{desc}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="docpage-end-cta">
              <Link href="/login" className="landing-btn landing-btn-solid">
                Open the workspace <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
              <Link href="/" className="landing-btn landing-btn-line">
                Back to home
              </Link>
            </div>
          </section>
        </article>
      </div>

      <footer className="landing-footer">
        <div className="landing-wrap landing-footer-inner">
          <span>Samhita documentation · A fictional legal workspace built for a real assignment.</span>
          <span className="landing-footer-links">
            <Link href="/">Home</Link>
            <Link href="/login">Workspace</Link>
            <Link href="/archive">Archive</Link>
            <Link href="/admin/login">Admin</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
