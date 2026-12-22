'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  FileText,
  GitMerge,
  Layers,
  Lock,
  PenLine,
  Search,
  Server,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { CrowdCanvas } from '@/components/ui/skiper39';

const TITLE_LINES = ['One agreement.', 'Two firms.', 'Every word accounted for.'];

const STEPS = [
  {
    n: '01',
    title: 'Set the room.',
    body: 'Firms, clients and matters live in one place. Partners invite reviewers with single-use, expiring links, and every request checks the member’s role and capability on the server before it reads or writes anything.',
  },
  {
    n: '02',
    title: 'Draft with evidence.',
    body: 'Documents use a stable block model with DOCX import and export, PDF preview, anchored comments and a source panel. Review findings cite the exact source blocks they came from, and lawyer corrections stay clearly labelled as corrections.',
  },
  {
    n: '03',
    title: 'Work live, survive offline.',
    body: 'Presence and save states travel over WebSocket. Saves are concurrency-safe through three-way merge, offline edits queue in an idempotent outbox, and revoking access takes effect on open sockets as well as new requests.',
  },
  {
    n: '04',
    title: 'Branch, review, merge.',
    body: 'Create immutable revisions and branch from any saved version. Merge Studio reconciles three versions clause by clause, records the reason behind every conflict resolution, binds approvals to both branch heads, and commits the merge in one transaction.',
  },
  {
    n: '05',
    title: 'Ask, search, administer.',
    body: 'The Assistant plans workspace actions and drafts inside permission and version checks. Research and Information search open legal libraries. A separate, restricted admin portal controls accounts, features, API services and email delivery.',
  },
];

const FEATURES = [
  {
    icon: PenLine,
    title: 'Evidence-linked editor',
    body: 'Headings, lists, bold, italic and Hindi survive DOCX round-trips. Every paragraph has a block ID, so comments, review findings and changes stay attached to the words they concern.',
  },
  {
    icon: Users,
    title: 'Real-time without silent overwrites',
    body: 'Presence, server-confirmed saves and optimistic concurrency keep two firms in step. When edits collide, a three-way merge and explicit conflict records show what happened instead of overwriting it.',
  },
  {
    icon: GitMerge,
    title: 'Merge with governance',
    body: 'Immutable revisions, branches, stale-approval rejection and single-transaction commits turn “who approved which version” into a fact the system can prove.',
  },
  {
    icon: Layers,
    title: 'One workspace, not ten tabs',
    body: 'Updates, Docs, Merge Studio, CoWork, Atlas, Research, Studio, the Archive and the Assistant share one matter model, one audit trail and one monochrome interface.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by construction',
    body: 'Hashed passwords, short-lived JWT sessions, server-side membership checks, Fernet-encrypted files, SHA-256 manifests, write-only API keys, SSRF guards and rate limiting are part of the product, not add-ons.',
  },
  {
    icon: Server,
    title: 'Built to be run',
    body: 'A FastAPI backend with SQLite WAL, a Next.js front end, a seeded demo dataset, smoke tests and a one-script Oracle Cloud deployment with systemd and nginx.',
  },
];

const USES = [
  {
    title: 'Joint ventures & cross-firm matters',
    body: 'Two firms, one agreement, distinct permissions. Invite outside counsel to a single matter without opening the rest of the workspace.',
  },
  {
    title: 'M&A diligence & contract negotiation',
    body: 'Keep the draft, source documents, clause-level merges and approval history in one room while partners on both sides review in parallel.',
  },
  {
    title: 'Litigation & dispute teams',
    body: 'Anchor review notes to exact paragraphs, branch alternative submissions, and recover cleanly when someone edits offline between hearings.',
  },
  {
    title: 'Law schools & legal aid clinics',
    body: 'Give students role-scoped access to a matter, let supervisors review and approve changes, and teach the audit trail alongside the drafting.',
  },
  {
    title: 'In-house legal teams',
    body: 'Bring outside counsel into a controlled space with guest invitations, a searchable open-law archive and a clear record of every revision.',
  },
  {
    title: 'Public legal research',
    body: 'Research and Information connect to open legal libraries — Indian Kanoon, India Code, eCourts, SCI, Open Library, Internet Archive and others — without shadow libraries.',
  },
];

const STACK = [
  { label: 'Front end', value: 'Next.js 15 · React 19 · TypeScript · Tailwind · GSAP' },
  { label: 'Back end', value: 'Python 3.12 · FastAPI · SQLAlchemy 2.0 · SQLite WAL · WebSockets' },
  { label: 'Documents', value: 'python-docx block model · pypdf extraction · Fernet + SHA-256' },
  { label: 'Operations', value: 'nginx · systemd · Oracle Cloud setup · smoke & pytest suites' },
];

const PHOTOS = {
  readingRoom: {
    src: '/landing/peabody-library.jpg',
    alt: 'Black-and-white photograph of the multi-tiered George Peabody Library reading room, its balconies lined with books.',
    width: 1400,
    height: 934,
  },
  oldLibrary: {
    src: '/landing/old-library.jpg',
    alt: 'Black-and-white photograph of a tall historic library alcove, shelves of old volumes rising into shadow.',
    width: 1000,
    height: 1498,
  },
  mafra: {
    src: '/landing/mafra-library.jpg',
    alt: 'Black-and-white photograph of gilded historic volumes along the wall of the Palácio Nacional de Mafra library.',
    width: 1400,
    height: 960,
  },
};

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

export default function LandingPage() {
  const stageRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tipRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const densityRef = useRef(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    gsap.registerPlugin(ScrollTrigger);

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lines = lineRefs.current.filter(Boolean) as HTMLSpanElement[];
    const tips = tipRefs.current.filter(Boolean) as HTMLSpanElement[];

    let writeTl: gsap.core.Timeline | null = null;

    if (reduce) {
      lines.forEach((line) => gsap.set(line, { clipPath: 'inset(-25% -6% -25% -2%)' }));
      tips.forEach((tip) => gsap.set(tip, { autoAlpha: 0 }));
    } else {
      // First thing on load: the idea is written by a pencil, line by line.
      writeTl = gsap.timeline({ delay: 0.16, defaults: { ease: 'none' } });
      lines.forEach((line, i) => {
        const tip = tips[i];
        gsap.set(line, { clipPath: 'inset(-25% 100% -25% -2%)' });
        gsap.set(tip, { left: '2%', autoAlpha: 0 });
        const start = i === 0 ? 0 : '+=0.06';
        writeTl!.to(tip, { autoAlpha: 1, duration: 0.05 }, start);
        writeTl!.fromTo(
          line,
          { clipPath: 'inset(-25% 100% -25% -2%)' },
          { clipPath: 'inset(-25% -6% -25% -2%)', duration: 0.78, ease: 'power1.inOut' },
          '<',
        );
        writeTl!.to(tip, { left: '99%', duration: 0.78, ease: 'power1.inOut' }, '<');
        writeTl!.to(tip, { autoAlpha: 0, duration: 0.06 }, '>');
      });
      // A small graphite underline appears once the last word has landed.
      writeTl.fromTo(
        '.lw-underline',
        { clipPath: 'inset(0 100% 0 0)' },
        { clipPath: 'inset(0 -2% 0 0)', duration: 0.42, ease: 'power1.out' },
        '+=0.02',
      );
    }

    const trigger = ScrollTrigger.create({
      trigger: stageRef.current,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        const p = self.progress;
        // Crowd thins from the very start of scrolling and reaches zero at ~0.8,
        // before the description section begins.
        const density = 1 - clamp01((p - 0.03) / 0.75);
        densityRef.current = density;

        if (titleRef.current) {
          const fade = reduce ? 1 : 1 - clamp01((p - 0.64) / 0.17);
          gsap.set(titleRef.current, {
            autoAlpha: fade,
            yPercent: reduce ? 0 : -10 * clamp01((p - 0.64) / 0.25),
          });
        }
        if (hintRef.current) {
          gsap.set(hintRef.current, { autoAlpha: 1 - clamp01((p - 0.04) / 0.12) });
        }
      },
    });

    // Fonts can change title metrics; recompute trigger boundaries once ready.
    const refresh = () => ScrollTrigger.refresh();
    if (document.fonts?.ready) void document.fonts.ready.then(refresh);
    window.addEventListener('resize', refresh);

    return () => {
      window.removeEventListener('resize', refresh);
      trigger.kill();
      writeTl?.kill();
    };
  }, []);

  return (
    <div className="landing-root">
      {/* Top bar */}
      <header className="landing-nav">
        <Link href="/" className="landing-brand" aria-label="Samhita home">
          <span className="landing-mark" aria-hidden="true">
            <img
              src="/samhita-emblem.png"
              alt=""
              width={30}
              height={30}
              className="landing-mark-img"
            />
          </span>
          <span className="landing-brand-name">Samhita</span>
        </Link>
        <nav className="landing-nav-links" aria-label="Primary">
          <Link href="/documentation" className="landing-nav-link">Docs</Link>
          <Link href="/archive" className="landing-nav-link landing-nav-hide-sm">Archive</Link>
          <Link href="/login" className="landing-nav-cta">
            Sign in <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </nav>
      </header>

      {/* Pencil-written title + scroll-thinned crowd */}
      <section ref={stageRef} className="landing-stage" aria-label="Samhita — one agreement, two firms, every word accounted for">
        <div className="landing-sticky">
          <div className="landing-stage-tag" aria-hidden="true">
            <span>Samhita</span>
            <span className="landing-stage-tag-rule" />
            <span>Legal workspace · 2027</span>
          </div>

          <div ref={titleRef} className="landing-title">
            <h1 className="landing-hand" aria-label="One agreement. Two firms. Every word accounted for.">
              {TITLE_LINES.map((line, i) => (
                <span className="lw-line-wrap" key={line}>
                  <span
                    className="lw-line"
                    ref={(el) => { lineRefs.current[i] = el; }}
                  >
                    {line}
                  </span>
                  <span
                    className="lw-pencil"
                    ref={(el) => { tipRefs.current[i] = el; }}
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 26 26" width="24" height="24" fill="none">
                      <path d="M3.2 22.8l1.1-4.6L18.7 3.8a1.7 1.7 0 0 1 2.4 0l1.1 1.1a1.7 1.7 0 0 1 0 2.4L7.8 21.7l-4.6 1.1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      <path d="M16.6 5.9l3.5 3.5M4.3 18.2l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      <path d="M3.2 22.8l1.5-1.5 1.5 1.5-3 .0z" fill="currentColor" />
                    </svg>
                  </span>
                </span>
              ))}
            </h1>
            <svg className="lw-underline" viewBox="0 0 620 18" preserveAspectRatio="none" aria-hidden="true">
              <path d="M4 10.5C92 4.5 182 12.5 278 8.2c88-4 168 5 220 2.4 44-2.2 82-4.6 118-5.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
            <p className="landing-title-caption">A shared legal workspace by Aditya Dubey</p>
          </div>

          <div className="landing-crowd" aria-hidden="true">
            <CrowdCanvas
              src="/crowd-sheet.png"
              rows={15}
              cols={7}
              densityRef={densityRef}
              ariaLabel=""
            />
          </div>

          <div ref={hintRef} className="landing-scroll-hint">
            <span>Scroll — the room slowly empties</span>
            <ArrowDown size={14} aria-hidden="true" />
          </div>
        </div>
      </section>

      {/* Product story */}
      <main className="landing-content">
        <section className="landing-section landing-intro">
          <div className="landing-wrap">
            <p className="landing-kicker">01 — The idea</p>
            <h2 className="landing-h2 landing-h2-xl">
              Legal work does not happen in a single document. It happens in the space between the people who have to agree on one.
            </h2>
            <div className="landing-intro-grid">
              <p className="landing-lead">
                Samhita is that space. It brings the matter, the draft, the evidence, the revisions and the conversation into one monochrome
                workspace — built for two firms working on the same agreement without losing track of who changed what, why, and which source
                backs it.
              </p>
              <div className="landing-intro-side">
                <p>
                  The name means “a collected whole.” The product is organised around that idea: one matter is the room, every paragraph has a
                  stable identity, and every action leaves a record.
                </p>
                <div className="landing-cta-row">
                  <Link href="/login" className="landing-btn landing-btn-solid">
                    Enter the workspace <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <Link href="/documentation" className="landing-btn landing-btn-line">
                    Read the docs
                  </Link>
                </div>
              </div>
            </div>

            <figure className="landing-context-figure landing-intro-figure">
              <div className="landing-context-frame">
                <img
                  src={PHOTOS.readingRoom.src}
                  alt={PHOTOS.readingRoom.alt}
                  width={PHOTOS.readingRoom.width}
                  height={PHOTOS.readingRoom.height}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <figcaption className="landing-context-caption">
                <span>One matter is the room — every source, draft and person in one place.</span>
                <span className="landing-context-credit">George Peabody Library · Falkenpost / Pixabay</span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* How it works */}
        <section className="landing-section landing-band">
          <div className="landing-wrap">
            <p className="landing-kicker">02 — How it works</p>
            <div className="landing-section-head">
              <h2 className="landing-h2">One shared source of truth, from first draft to final merge.</h2>
              <p className="landing-section-note">
                Five moves make up the working day inside Samhita. Each one is implemented in the application, not illustrated as a mock-up.
              </p>
            </div>
            <ol className="landing-steps">
              {STEPS.map((step) => (
                <li className="landing-step" key={step.n}>
                  <span className="landing-step-num">{step.n}</span>
                  <div className={step.n === '02' ? 'landing-step-split' : undefined}>
                    <div>
                      <h3 className="landing-h3">{step.title}</h3>
                      <p>{step.body}</p>
                    </div>
                    {step.n === '02' ? (
                      <figure className="landing-step-figure">
                        <div className="landing-context-frame">
                          <img
                            src={PHOTOS.oldLibrary.src}
                            alt={PHOTOS.oldLibrary.alt}
                            width={PHOTOS.oldLibrary.width}
                            height={PHOTOS.oldLibrary.height}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <figcaption>
                          A source is a fixed point. The draft changes around it.
                          <span className="landing-context-credit">Old library · ahmetyuksek / Pixabay</span>
                        </figcaption>
                      </figure>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Distinct features */}
        <section className="landing-section">
          <div className="landing-wrap">
            <p className="landing-kicker">03 — What makes it different</p>
            <div className="landing-section-head">
              <h2 className="landing-h2">A serious document system, wearing a deliberately quiet interface.</h2>
              <p className="landing-section-note">
                The hard parts of collaborative legal work are correctness, provenance and recovery. Those are the parts Samhita refuses to fake.
              </p>
            </div>
            <div className="landing-features">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <article className="landing-feature" key={title}>
                  <div className="landing-feature-icon" aria-hidden="true">
                    <Icon size={19} strokeWidth={1.5} />
                  </div>
                  <h3 className="landing-h3">{title}</h3>
                  <p>{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* How it is implemented */}
        <section className="landing-section landing-band">
          <div className="landing-wrap">
            <p className="landing-kicker">04 — How it is built</p>
            <div className="landing-section-head">
              <h2 className="landing-h2">Small, legible pieces that hold together.</h2>
              <p className="landing-section-note">
                A single repository: Next.js on the front, FastAPI and SQLite behind it, shared types and a seeded dataset that makes every flow
                reproducible.
              </p>
            </div>
            <div className="landing-stack">
              {STACK.map((row) => (
                <div className="landing-stack-row" key={row.label}>
                  <span className="landing-stack-label">{row.label}</span>
                  <span className="landing-stack-value">{row.value}</span>
                </div>
              ))}
            </div>
            <div className="landing-architecture" aria-label="Request flow">
              <div className="landing-arch-node">
                <span className="landing-arch-k">Browser</span>
                <span>Next.js 15 · React 19</span>
              </div>
              <span className="landing-arch-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
              <div className="landing-arch-node">
                <span className="landing-arch-k">Proxy</span>
                <span>/api · /ws · nginx</span>
              </div>
              <span className="landing-arch-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
              <div className="landing-arch-node">
                <span className="landing-arch-k">Service</span>
                <span>FastAPI · role checks · AI planner</span>
              </div>
              <span className="landing-arch-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
              <div className="landing-arch-node">
                <span className="landing-arch-k">Storage</span>
                <span>SQLite WAL · Fernet files · audit log</span>
              </div>
            </div>
            <div className="landing-capabilities">
              <div className="landing-cap">
                <Search size={17} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <h3 className="landing-h3">Research &amp; open law</h3>
                  <p>
                    Search the web and a directory of open legal libraries. Every source is public and attributed; there are no shadow-library
                    integrations.
                  </p>
                </div>
              </div>
              <div className="landing-cap landing-cap-archive">
                <figure className="landing-cap-figure">
                  <div className="landing-context-frame">
                    <img
                      src={PHOTOS.mafra.src}
                      alt={PHOTOS.mafra.alt}
                      width={PHOTOS.mafra.width}
                      height={PHOTOS.mafra.height}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <figcaption className="landing-context-credit">Palácio Nacional de Mafra · ofuss / Pixabay</figcaption>
                </figure>
                <div>
                  <div className="landing-cap-head">
                    <BookOpen size={17} strokeWidth={1.5} aria-hidden="true" />
                    <h3 className="landing-h3">The Archive</h3>
                  </div>
                  <p>
                    A separate monochrome shelf of public legal volumes from Open Library, Internet Archive, Project Gutenberg and Wikisource,
                    with covers and direct source links.
                  </p>
                </div>
              </div>
              <div className="landing-cap">
                <Lock size={17} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <h3 className="landing-h3">Restricted administration</h3>
                  <p>
                    Administrators enter through their own portico. Employee sign-in refuses admin accounts, admin APIs demand an admin token,
                    and stored service keys are write-only from the browser’s point of view.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Where it can be used */}
        <section className="landing-section">
          <div className="landing-wrap">
            <p className="landing-kicker">05 — Where it can be used</p>
            <div className="landing-section-head">
              <h2 className="landing-h2">Anywhere two teams have to agree on the same words.</h2>
              <p className="landing-section-note">
                Samhita is a working prototype for the Vaidh assignment, and the patterns it exercises apply wherever legal drafting is shared.
              </p>
            </div>
            <div className="landing-uses">
              {USES.map((use, i) => (
                <article className="landing-use" key={use.title}>
                  <span className="landing-use-num">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3 className="landing-h3">{use.title}</h3>
                    <p>{use.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Docs callout */}
        <section className="landing-docs-band">
          <div className="landing-wrap landing-docs-band-inner">
            <div>
              <p className="landing-kicker">Documentation</p>
              <h2 className="landing-h2">Everything the workspace does, written down.</h2>
            </div>
            <Link href="/documentation" className="landing-btn landing-btn-solid">
              Open Docs <FileText size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* About */}
        <section className="landing-section landing-about" id="about">
          <div className="landing-wrap landing-about-grid">
            <div>
              <p className="landing-kicker">06 — About</p>
              <h2 className="landing-h2">Aditya Dubey</h2>
              <p className="landing-hand landing-signature" aria-label="Aditya Dubey">
                Aditya Dubey
              </p>
            </div>
            <div className="landing-about-copy">
              <p className="landing-lead">
                Aditya Dubey is the developer behind Samhita. He built the workspace as his response to the Vaidh Workspace Developer Assignment
                from IIT Kanpur Exploration Lab, starting from the supplied Sahyadri, Aravali and Malabar matters and carrying it through to a
                working, deployable product.
              </p>
              <p>
                The work spans the whole stack: a block-based document editor with evidence links, real-time collaboration and offline recovery,
                immutable revisions and a three-way Merge Studio, a legal archive and research desk, an assistant that can act inside the
                workspace, and a separate admin portal for accounts and services.
              </p>
              <p>
                Samhita is also a statement about interface: legal software can be calm, monochrome and legible, with the complexity placed in
                the system where it belongs rather than in the reader’s way.
              </p>
              <dl className="landing-about-facts">
                <div>
                  <dt>Builder</dt>
                  <dd>Aditya Dubey</dd>
                </div>
                <div>
                  <dt>Context</dt>
                  <dd>Vaidh Workspace Developer Assignment · IIT Kanpur Exploration Lab</dd>
                </div>
                <div>
                  <dt>Project</dt>
                  <dd>Samhita — a legal workspace for two firms</dd>
                </div>
                <div>
                  <dt>Handle</dt>
                  <dd>@adityadubey2023</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        <footer className="landing-footer">
          <div className="landing-wrap landing-footer-inner">
            <span>Samhita · A fictional legal workspace built for a real assignment.</span>
            <span className="landing-footer-links">
              <Link href="/documentation">Docs</Link>
              <Link href="/login">Workspace</Link>
              <Link href="/archive">Archive</Link>
              <Link href="/admin/login">Admin</Link>
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
}
