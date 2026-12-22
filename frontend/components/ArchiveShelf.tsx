'use client';

import * as React from 'react';
import Link from 'next/link';
import { gsap } from 'gsap';
import { ArrowUpRight, BookOpen, ExternalLink, Library, Shuffle, X } from 'lucide-react';

import { BeamSearch } from '@/components/ui/beam-search';
import { ShineCanvas } from '@/components/ui/shine';
import { GradientCanvas } from '@/components/GradientCanvas';
import {
  createShelfEngine,
  type ArchiveVolume,
  type GenreId,
  type ShelfEngine,
  type ShelfOriginRect,
} from '@/components/archive-shelf-engine';
import {
  LIVE_TONES,
  roman,
  type LiveCatalogResponse,
  type LiveVolume,
} from '@/lib/archive-live';
import './archive-shelf.css';

const GENRES: { id: GenreId | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'corporate', label: 'Corporate & Commercial' },
  { id: 'disputes', label: 'Litigation & Disputes' },
  { id: 'ip', label: 'IP & Technology' },
  { id: 'finance', label: 'Tax & Finance' },
  { id: 'employment', label: 'Labour & Employment' },
  { id: 'property', label: 'Property & Family' },
  { id: 'public', label: 'Public & Regulatory' },
  { id: 'trade', label: 'Trade, Transport & Media' },
];

const genreLabel = (g: GenreId) => GENRES.find((x) => x.id === g)?.label ?? g;

/** ArchiveVolume plus real-source metadata for volumes pulled from open libraries. */
type ShelfVolume = ArchiveVolume & {
  source?: 'Open Library' | 'Internet Archive';
  href?: string;
  description?: string;
  kind?: 'book' | 'case';
  /** Structured "what's inside" bullets shown in the detail view */
  points?: string[];
  publisher?: string;
  language?: string;
  subjects?: string[];
  identifier?: string;
};

const VOLUMES: ShelfVolume[] = [
  { id: 'book1', vol: 'I', tone: 'tone-dark', t: 'Contract Law Principles', au: 'J. Smith', y: 2020, g: 'corporate', cover: 'cover1.jpg' },
  { id: 'book2', vol: 'II', tone: 'tone-ivory', t: 'Corporate Governance', au: 'M. Chen', y: 2019, g: 'corporate', cover: 'cover2.jpg' },
  { id: 'book3', vol: 'III', tone: 'tone-charcoal', t: 'Intellectual Property', au: 'R. Patel', y: 2021, g: 'ip', cover: 'cover3.jpg' },
  { id: 'book4', vol: 'IV', tone: 'tone-ash', t: 'International Trade Law', au: 'S. Kumar', y: 2018, g: 'trade', cover: 'cover4.jpg' },
  { id: 'book5', vol: 'V', tone: 'tone-dark', t: 'Taxation Fundamentals', au: 'A. Gupta', y: 2022, g: 'finance', cover: 'cover5.jpg' },
  { id: 'book6', vol: 'VI', tone: 'tone-charcoal', t: 'Environmental Regulations', au: 'L. Brown', y: 2020, g: 'public', cover: 'cover6.jpg' },
  { id: 'book7', vol: 'VII', tone: 'tone-ivory', t: 'Employment Law Guide', au: 'K. Wilson', y: 2019, g: 'employment', cover: 'cover7.jpg' },
  { id: 'book8', vol: 'VIII', tone: 'tone-dark', t: 'Mergers & Acquisitions', au: 'P. Davis', y: 2021, g: 'corporate', cover: 'cover8.jpg' },
  { id: 'book9', vol: 'IX', tone: 'tone-ash', t: 'Arbitration Practice', au: 'T. Lee', y: 2018, g: 'disputes', cover: 'cover9.jpg' },
  { id: 'book10', vol: 'X', tone: 'tone-charcoal', t: 'Constitutional Law', au: 'V. Singh', y: 2022, g: 'public', cover: 'cover10.jpg' },
  { id: 'book11', vol: 'XI', tone: 'tone-ivory', t: 'Banking & Finance Law', au: 'H. Kim', y: 2020, g: 'finance', cover: 'cover1.jpg' },
  { id: 'book12', vol: 'XII', tone: 'tone-dark', t: 'Competition Law', au: 'N. Taylor', y: 2019, g: 'corporate', cover: 'cover2.jpg' },
  { id: 'book13', vol: 'XIII', tone: 'tone-ash', t: 'Data Privacy & GDPR', au: 'E. Müller', y: 2021, g: 'ip', cover: 'cover3.jpg' },
  { id: 'book14', vol: 'XIV', tone: 'tone-charcoal', t: 'Real Estate Law', au: 'G. Rossi', y: 2020, g: 'property', cover: 'cover4.jpg' },
  { id: 'book15', vol: 'XV', tone: 'tone-ivory', t: 'Maritime Law', au: 'D. Andersson', y: 2018, g: 'trade', cover: 'cover5.jpg' },
  { id: 'book16', vol: 'XVI', tone: 'tone-dark', t: 'Insurance Law', au: 'F. Dubois', y: 2019, g: 'finance', cover: 'cover6.jpg' },
  { id: 'book17', vol: 'XVII', tone: 'tone-ash', t: 'Securities Regulation', au: 'Y. Tanaka', y: 2022, g: 'finance', cover: 'cover7.jpg' },
  { id: 'book18', vol: 'XVIII', tone: 'tone-charcoal', t: 'Family Law', au: 'C. OBrien', y: 2021, g: 'property', cover: 'cover8.jpg' },
  { id: 'book19', vol: 'XIX', tone: 'tone-ivory', t: 'Criminal Procedure', au: 'B. Kowalski', y: 2020, g: 'disputes', cover: 'cover9.jpg' },
  { id: 'book20', vol: 'XX', tone: 'tone-dark', t: 'Administrative Law', au: 'I. Santos', y: 2019, g: 'public', cover: 'cover10.jpg' },
  { id: 'book21', vol: 'XXI', tone: 'tone-ash', t: 'Immigration Law', au: 'O. Hassan', y: 2021, g: 'public', cover: 'cover1.jpg' },
  { id: 'book22', vol: 'XXII', tone: 'tone-charcoal', t: 'Energy Law', au: 'Q. Nilsson', y: 2018, g: 'public', cover: 'cover2.jpg' },
  { id: 'book23', vol: 'XXIII', tone: 'tone-ivory', t: 'Health Law', au: 'Z. Petrov', y: 2022, g: 'public', cover: 'cover3.jpg' },
  { id: 'book24', vol: 'XXIV', tone: 'tone-dark', t: 'Sports Law', au: 'W. Bergmann', y: 2020, g: 'trade', cover: 'cover4.jpg' },
  { id: 'book25', vol: 'XXV', tone: 'tone-ash', t: 'Entertainment Law', au: 'X. Zhou', y: 2019, g: 'trade', cover: 'cover5.jpg' },
];

/** Concise briefs for the curated Samhita collection (shown in the detail view). */
const CURATED_DETAILS: Record<string, { description: string; points: string[] }> = {
  book1: {
    description: 'A doctrinal survey of contract formation, performance and remedies, written for practitioners who need a quick map of the governing principles before drafting or disputing an agreement.',
    points: ['Offer, acceptance, consideration and intention to create legal relations', 'Terms, conditions, warranties and exclusion clauses', 'Breach, damages, specific performance and injunctive relief'],
  },
  book2: {
    description: 'A board-level guide to corporate governance: directors’ duties, shareholder rights, disclosure obligations and the internal controls that keep a company compliant.',
    points: ['Directors’ fiduciary duties and conflict-of-interest rules', 'Board composition, committees and shareholder engagement', 'Audit, risk disclosure and enforcement trends'],
  },
  book3: {
    description: 'A practical treatment of intellectual property rights — patents, trade marks, copyright and confidential information — covering subsistence, infringement and commercial exploitation.',
    points: ['Patentability, filing strategy and opposition procedures', 'Trade mark registration, passing off and dilution', 'Copyright licensing, fair dealing and digital enforcement'],
  },
  book4: {
    description: 'An introduction to the legal framework for cross-border trade, including trade agreements, customs rules, trade remedies and the settlement of trade disputes.',
    points: ['WTO principles, preferential trade agreements and rules of origin', 'Anti-dumping, countervailing duties and safeguard measures', 'Dispute settlement and enforcement of trade obligations'],
  },
  book5: {
    description: 'A structured overview of direct and indirect taxation: chargeable income, deductions, compliance procedure and the principles behind tax avoidance rules.',
    points: ['Residence, source rules and heads of income', 'Deductions, allowances and capital gains treatment', 'Assessment, appeals, penalties and anti-avoidance provisions'],
  },
  book6: {
    description: 'A concise guide to environmental regulation covering permitting, impact assessment, pollution control, waste and climate-related disclosure duties.',
    points: ['Environmental clearances and impact assessment procedure', 'Air, water and waste compliance obligations', 'Liability, remediation orders, penalties and ESG reporting'],
  },
  book7: {
    description: 'A practitioner’s handbook on employment law: hiring, workplace rights, discrimination, termination and the resolution of industrial disputes.',
    points: ['Contracts of employment, wages, hours and leave entitlements', 'Discrimination, harassment, health and safety duties', 'Disciplinary process, redundancy and unfair-dismissal remedies'],
  },
  book8: {
    description: 'A transaction-focused guide to mergers and acquisitions, from due diligence and deal structure through to closing mechanics and post-merger integration.',
    points: ['Share and asset purchase structures; schemes and mergers', 'Due diligence, representations, warranties and indemnities', 'Competition filings, board approvals and completion mechanics'],
  },
  book9: {
    description: 'A practical manual on domestic and international arbitration, explaining the agreement to arbitrate, tribunal procedure and the recognition of awards.',
    points: ['Arbitration agreements, separability and jurisdiction challenges', 'Appointment of tribunals, interim relief and evidence', 'Award drafting, setting aside and enforcement under the New York Convention'],
  },
  book10: {
    description: 'An exposition of constitutional law covering fundamental rights, separation of powers, federal structure and judicial review of state action.',
    points: ['Fundamental rights and reasonable restrictions', 'Legislative competence, federalism and emergency provisions', 'Writ jurisdiction, judicial review and constitutional remedies'],
  },
  book11: {
    description: 'A survey of banking and finance law: regulation of banks, lending and security, payment systems and the resolution of stressed financial institutions.',
    points: ['Licensing, capital adequacy and prudential supervision', 'Loan documentation, security interests and recovery', 'Payment systems, digital banking and insolvency resolution'],
  },
  book12: {
    description: 'An analytical guide to competition law, covering anti-competitive agreements, abuse of dominance, merger control and enforcement procedure.',
    points: ['Cartels, vertical restraints and leniency programmes', 'Abuse of dominance and market definition', 'Merger notification, review thresholds and remedies'],
  },
  book13: {
    description: 'A compliance-oriented treatment of data protection and privacy law, including lawful processing, consent, cross-border transfers and breach response.',
    points: ['Data-protection principles, lawful bases and consent', 'Data-subject rights, notices and retention', 'Security incidents, breach notification and transfer safeguards'],
  },
  book14: {
    description: 'A guide to real estate transactions and land law covering title, conveyancing, leases, development approvals and dispute resolution.',
    points: ['Title investigation, registration and encumbrances', 'Sale, mortgage and lease documentation', 'Development permissions, zoning and landlord–tenant disputes'],
  },
  book15: {
    description: 'A reference on maritime law, from carriage of goods and charterparties to marine insurance, collisions, salvage and limitation of liability.',
    points: ['Bills of lading, charterparties and carrier obligations', 'Marine casualties, salvage and general average', 'Arrest of ships, liens and limitation of liability'],
  },
  book16: {
    description: 'A practical overview of insurance law: insurable interest, disclosure, policy interpretation, claims handling and subrogation.',
    points: ['Formation of the contract, disclosure and warranties', 'Indemnity, causation and exclusions', 'Claims adjustment, repudiation and subrogation'],
  },
  book17: {
    description: 'A structured account of securities regulation covering public offerings, disclosure, market conduct, intermediaries and enforcement.',
    points: ['Prospectus and continuous-disclosure obligations', 'Insider trading, market manipulation and takeovers', 'Licensing of intermediaries and enforcement powers'],
  },
  book18: {
    description: 'A sensitive, practice-led guide to family law: marriage and divorce, maintenance, custody, adoption and the division of matrimonial property.',
    points: ['Marriage, divorce grounds and judicial separation', 'Maintenance, custody and the welfare of the child', 'Matrimonial property, succession and adoption'],
  },
  book19: {
    description: 'A procedural outline of criminal justice: investigation, arrest, bail, charge, trial and appeal, with attention to fair-trial safeguards.',
    points: ['Investigation, arrest and rights of the accused', 'Bail, remand and charge framing', 'Trial procedure, evidence and appellate remedies'],
  },
  book20: {
    description: 'An overview of administrative law: delegated legislation, natural justice, reasoned decisions and judicial review of administrative action.',
    points: ['Rule-making, statutory powers and delegation', 'Fair hearing, bias and reasoned orders', 'Grounds of judicial review and remedies'],
  },
  book21: {
    description: 'A guide to immigration and nationality law, covering visas, residence, asylum, removal and the review of immigration decisions.',
    points: ['Visa categories, entry conditions and residence status', 'Asylum, refugee protection and non-refoulement', 'Detention, removal and appellate review'],
  },
  book22: {
    description: 'A survey of energy law and regulation across conventional and renewable sources, including licensing, tariffs, access and decarbonisation policy.',
    points: ['Licensing, concessions and project development', 'Tariff regulation, open access and grid connections', 'Renewable energy incentives and climate-transition obligations'],
  },
  book23: {
    description: 'A concise treatment of health law covering patient rights, consent, professional regulation, medical negligence and public-health powers.',
    points: ['Informed consent, capacity and confidentiality', 'Medical negligence and professional discipline', 'Regulation of drugs, devices and health institutions'],
  },
  book24: {
    description: 'A practical guide to sports law: governance, athlete contracts, doping, disciplinary proceedings, media rights and event disputes.',
    points: ['Governing-body rules and dispute-resolution panels', 'Player and coach contracts, transfers and image rights', 'Anti-doping, disciplinary sanctions and broadcasting agreements'],
  },
  book25: {
    description: 'A survey of entertainment law spanning film, music, publishing and digital media: contracts, rights clearance, financing and distribution.',
    points: ['Acquisition, option and production agreements', 'Copyright, music rights and clearance', 'Distribution, licensing and digital-platform terms'],
  },
};

type DdgHit = { title: string; url: string; snippet: string; kind: string; source: string };

type SourceMode = 'curated' | 'open';

/** Convert a real volume from the open-library API into a shelf volume. */
function liveToShelf(v: LiveVolume, index: number): ShelfVolume {
  return {
    id: v.id,
    vol: roman(index + 1),
    tone: LIVE_TONES[index % LIVE_TONES.length],
    t: v.title,
    au: v.author,
    y: v.year,
    g: v.genre,
    cover: v.cover,
    source: v.source,
    href: v.href,
    description: v.description,
    kind: v.kind,
    points: v.points,
    publisher: v.publisher,
    language: v.language,
    subjects: v.subjects,
    identifier: v.identifier,
  };
}

const coverSrc = (v: ShelfVolume) =>
  v.cover.startsWith('/') || v.cover.startsWith('http') ? v.cover : `/book-images/${v.cover}`;

const LANGUAGE_LABELS: Record<string, string> = {
  eng: 'English', en: 'English', fre: 'French', fra: 'French', ger: 'German', deu: 'German',
  spa: 'Spanish', lat: 'Latin', ita: 'Italian', san: 'Sanskrit', hin: 'Hindi', rus: 'Russian',
};
const languageLabel = (code?: string) => {
  if (!code) return '';
  const key = code.trim().toLowerCase().slice(0, 3);
  return LANGUAGE_LABELS[key] ?? code;
};

const prefersReduced = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ArchiveShelf() {
  const pageRef = React.useRef<HTMLDivElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const searchWrapRef = React.useRef<HTMLDivElement>(null);
  const posterRef = React.useRef<HTMLDivElement>(null);
  const engineRef = React.useRef<ShelfEngine | null>(null);
  const originRef = React.useRef<ShelfOriginRect | null>(null);
  // Shared with the WebGL background: 0 → 1 drives the load-in reveal
  const revealRef = React.useRef({ v: 0 });

  const [source, setSource] = React.useState<SourceMode>('curated');
  const [genre, setGenre] = React.useState<GenreId | 'all'>('all');
  const [activeVolume, setActiveVolume] = React.useState<ShelfVolume>(
    VOLUMES[5] ?? VOLUMES[0],
  );
  const [hoverVolume, setHoverVolume] = React.useState<ShelfVolume | null>(null);
  const [detailVolume, setDetailVolume] = React.useState<ShelfVolume | null>(null);
  const detailOpenRef = React.useRef(false);
  detailOpenRef.current = Boolean(detailVolume);
  const [query, setQuery] = React.useState('');
  const [searchFocused, setSearchFocused] = React.useState(false);

  // Live open-library catalog (Open Library + Internet Archive)
  const [liveVolumes, setLiveVolumes] = React.useState<ShelfVolume[]>([]);
  const [liveState, setLiveState] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [liveError, setLiveError] = React.useState<string | null>(null);
  const liveVolumesRef = React.useRef<ShelfVolume[]>([]);
  const [remote, setRemote] = React.useState<{
    q: string;
    loading: boolean;
    results: ShelfVolume[];
  }>({ q: '', loading: false, results: [] });
  const [ddg, setDdg] = React.useState<{ q: string; loading: boolean; results: DdgHit[]; collections: { name: string; region: string; url: string; website?: string; note?: string }[]; notice?: string | null }>({
    q: '',
    loading: false,
    results: [],
    collections: [],
    notice: null,
  });
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const [sources, setSources] = React.useState<{ name: string; region: string; url: string; search: string; note: string }[]>([]);
  const [sourceCounts, setSourceCounts] = React.useState<{ indian: number; international: number }>({ indian: 0, international: 0 });

  const catalog = source === 'curated' ? VOLUMES : liveVolumes;
  const catalogRef = React.useRef<ShelfVolume[]>(catalog);
  catalogRef.current = catalog;
  const catalogKey =
    source === 'curated' ? 'curated' : liveVolumes.length ? `open:${liveVolumes.length}` : 'open:empty';

  const genreRef = React.useRef(genre);
  genreRef.current = genre;
  const sourceRef = React.useRef(source);
  sourceRef.current = source;
  const detailRef = React.useRef(detailVolume);
  detailRef.current = detailVolume;

  const visibleVolumes = React.useMemo(
    () => catalog.filter((v) => genre === 'all' || v.g === genre),
    [catalog, genre],
  );
  const capVolume =
    hoverVolume && (genre === 'all' || hoverVolume.g === genre) && catalog.some((v) => v.id === hoverVolume.id)
      ? hoverVolume
      : activeVolume;

  const openDetail = React.useCallback(
    (v: ArchiveVolume, origin: ShelfOriginRect | null) => {
      originRef.current = origin;
      setDetailVolume(v as ShelfVolume);
    },
    [],
  );

  const closeDetail = React.useCallback(() => {
    const cur = detailRef.current;
    if (cur) engineRef.current?.closeSelect(cur.id);
    setDetailVolume(null);
  }, []);

  const loadLiveCatalog = React.useCallback(async () => {
    setLiveState('loading');
    setLiveError(null);
    try {
      const res = await fetch('/api/archive/catalog', { cache: 'no-store' });
      const data = (await res.json()) as LiveCatalogResponse;
      const mapped = (data.volumes ?? []).map(liveToShelf);
      if (!mapped.length) {
        setLiveState('error');
        setLiveError(
          (data.errors && data.errors[0]) ||
            'The open library sources returned no volumes. Try again in a moment.',
        );
        return;
      }
      liveVolumesRef.current = mapped;
      setLiveVolumes(mapped);
      setActiveVolume(mapped[Math.min(5, mapped.length - 1)] ?? mapped[0]);
      setLiveState('ready');
    } catch {
      setLiveState('error');
      setLiveError('Could not reach Open Library / Internet Archive. Check your connection and retry.');
    }
  }, []);

  // Legal library directory (70% Indian / 30% international) from the backend catalogue.
  React.useEffect(() => {
    let alive = true;
    fetch('/api/research/sources', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sources?: { name: string; region: string; url: string; search: string; note: string }[]; indian_count?: number; international_count?: number } | null) => {
        if (!alive || !data?.sources) return;
        setSources(data.sources);
        setSourceCounts({ indian: data.indian_count ?? data.sources.filter((x) => x.region === 'India').length, international: data.international_count ?? data.sources.filter((x) => x.region !== 'India').length });
      })
      .catch(() => { /* links remain available through search results */ });
    return () => { alive = false; };
  }, []);

  // Deep links from the Assistant: /archive?source=open&q=...&open=1
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    if (q) setQuery(q);
    if (params.get('source') === 'open') {
      setSource('open');
      void (async () => {
        await loadLiveCatalog();
        if (params.get('open') === '1' && q.trim().length >= 2) {
          try {
            const res = await fetch(`/api/archive/catalog?q=${encodeURIComponent(q.trim())}`, { cache: 'no-store' });
            const data = (await res.json()) as LiveCatalogResponse;
            const mapped = (data.volumes ?? []).map((v, i) => liveToShelf(v, 40 + i));
            if (mapped.length) {
              const next = [...liveVolumesRef.current, ...mapped.filter((v) => !liveVolumesRef.current.some((x) => x.id === v.id))];
              liveVolumesRef.current = next;
              setLiveVolumes(next);
              setGenre('all');
              setActiveVolume(mapped[0]);
              setDetailVolume(mapped[0]);
            }
          } catch {
            /* keep shelf open; user can retry */
          }
        }
      })();
    }
    if (params.get('libraries') === '1') setLibraryOpen(true);
  }, [loadLiveCatalog]);

  // Keep the page backdrop in sync with the liquid-glass sky
  React.useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    const prevBodyH = document.body.style.height;
    const prevHtmlH = document.documentElement.style.height;
    document.documentElement.style.background = '#0b0b0b';
    document.body.style.background = '#0b0b0b';
    document.documentElement.style.height = 'auto';
    document.body.style.height = 'auto';
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
      document.documentElement.style.height = prevHtmlH;
      document.body.style.height = prevBodyH;
    };
  }, []);

  // WebGL shelf engine — rebuilt when the catalog changes (curated ↔ live)
  React.useEffect(() => {
    const container = stageRef.current;
    if (!container) return;
    const vols = catalogRef.current;
    if (!vols.length) return;
    let cancelled = false;
    let engine: ShelfEngine | null = null;
    const initialGenre = genreRef.current;
    const initialIds = vols
      .filter((v) => initialGenre === 'all' || v.g === initialGenre)
      .map((v) => v.id);

    createShelfEngine({
      container,
      volumes: vols,
      initialVisibleIds: initialIds,
      callbacks: {
        onActiveChange: (v) => {
          if (!cancelled) setActiveVolume(v as ShelfVolume);
        },
        onHoverChange: (v) => {
          if (!cancelled) setHoverVolume(v as ShelfVolume | null);
        },
        onOpenDetail: openDetail,
      },
    })
      .then((e) => {
        if (cancelled) {
          e?.dispose();
          return;
        }
        engine = e;
        engineRef.current = e;
        e?.setPaused(detailOpenRef.current);
        const curGenre = genreRef.current;
        if (curGenre !== initialGenre && e) {
          e.setVisible(
            vols.filter((v) => curGenre === 'all' || v.g === curGenre).map((v) => v.id),
          );
        }
      })
      .catch(() => {
        /* WebGL unavailable — controls still work over the gradient */
      });

    return () => {
      cancelled = true;
      if (engineRef.current === engine) engineRef.current = null;
      engine?.dispose();
    };
  }, [openDetail, catalogKey]);

  // Genre filter — books unrelated to the chosen practice area fall off
  React.useEffect(() => {
    const ids = catalogRef.current
      .filter((v) => genre === 'all' || v.g === genre)
      .map((v) => v.id);
    engineRef.current?.setVisible(ids);
  }, [genre, catalogKey]);

  // Pause the 3D shelf render loop while the detail modal covers it.
  React.useEffect(() => {
    engineRef.current?.setPaused(Boolean(detailVolume));
  }, [detailVolume]);

  // Remote search in the real legal library mode (debounced):
  // Open Library + Internet Archive catalog, plus live DuckDuckGo library/web results.
  React.useEffect(() => {
    if (source !== 'open') {
      setRemote({ q: '', loading: false, results: [] });
      setDdg({ q: '', loading: false, results: [], collections: [], notice: null });
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setRemote({ q: '', loading: false, results: [] });
      setDdg({ q: '', loading: false, results: [], collections: [], notice: null });
      return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setRemote((r) => ({ ...r, loading: true }));
      setDdg((d) => ({ ...d, loading: true, notice: null }));
      const catalogPromise = fetch(`/api/archive/catalog?q=${encodeURIComponent(q)}`, { cache: 'no-store' })
        .then(async (res) => {
          const data = (await res.json()) as LiveCatalogResponse;
          if (!alive) return;
          setRemote({
            q,
            loading: false,
            results: (data.volumes ?? []).map((v, i) => liveToShelf(v, 40 + i)),
          });
        })
        .catch(() => {
          if (alive) setRemote({ q, loading: false, results: [] });
        });
      const ddgPromise = fetch(`/api/research/search?q=${encodeURIComponent(q)}&scope=library&limit=6`, {
        cache: 'no-store',
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('ddg');
          const data = (await res.json()) as { results?: DdgHit[]; notice?: string | null; library_collections?: { name: string; region: string; url: string; website?: string; note?: string }[] };
          if (!alive) return;
          setDdg({ q, loading: false, results: data.results ?? [], collections: data.library_collections ?? [], notice: data.notice ?? null });
        })
        .catch(() => {
          if (alive) setDdg({ q, loading: false, results: [], collections: [], notice: null });
        });
      await Promise.all([catalogPromise, ddgPromise]);
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, source]);

  // Load-in (WebGL reveal + hero rise)
  React.useEffect(() => {
    const reduce = prefersReduced();
    if (reduce) {
      revealRef.current.v = 1;
      gsap.set('.doodle-stroke path', { strokeDashoffset: 0 });
      return;
    }
    const ctx = gsap.context(() => {
      gsap
        .timeline({ defaults: { ease: 'power3.out' } })
        .to(revealRef.current, { v: 1, duration: 1.7, ease: 'power2.inOut' }, 0)
        .from('.archive-head > *', { y: 12, opacity: 0, duration: 0.55, stagger: 0.06, delay: 0.05 })
        .fromTo(
          '.doodle-stroke path',
          { strokeDashoffset: 240 },
          { strokeDashoffset: 0, duration: 0.7, ease: 'power2.out' },
          0.5,
        );
    }, pageRef);
    return () => ctx.revert();
  }, []);

  // Detail modal: poster card flies out of the selected book, text staggers in
  React.useEffect(() => {
    if (!detailVolume) return;
    const reduce = prefersReduced();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    if (reduce) return () => window.removeEventListener('keydown', onKey);

    const ctx = gsap.context(() => {
      const poster = posterRef.current;
      const origin = originRef.current;
      if (poster && origin) {
        const r = poster.getBoundingClientRect();
        const dx = origin.left + origin.width / 2 - (r.left + r.width / 2);
        const dy = origin.top + origin.height / 2 - (r.top + r.height / 2);
        const sc = Math.max(0.12, Math.min(0.85, (origin.height / r.height) * 1.1));
        gsap.fromTo(
          poster,
          { x: dx, y: dy, scale: sc, rotateY: -46, opacity: 0.3, transformPerspective: 1100 },
          { x: 0, y: 0, scale: 1, rotateY: 0, opacity: 1, duration: 0.78, ease: 'expo.out' },
        );
      }
      gsap.from('.archive-detail .txtcol > *', {
        y: 14,
        opacity: 0,
        duration: 0.45,
        stagger: 0.05,
        delay: 0.14,
        ease: 'power3.out',
      });
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      ctx.revert();
    };
  }, [detailVolume, closeDetail]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return catalog.filter(
      (v) =>
        v.t.toLowerCase().includes(q) ||
        v.au.toLowerCase().includes(q) ||
        String(v.y).includes(q) ||
        v.vol.toLowerCase() === q ||
        genreLabel(v.g).toLowerCase().includes(q),
    );
  }, [catalog, query]);

  const dropdownItems = React.useMemo(() => {
    const q = query.trim();
    if (source === 'open' && q.length >= 2) {
      const seen = new Set<string>();
      const merged: ShelfVolume[] = [];
      for (const v of [...matches, ...remote.results]) {
        if (seen.has(v.id)) continue;
        seen.add(v.id);
        merged.push(v);
      }
      return merged;
    }
    return matches;
  }, [source, query, matches, remote.results]);

  const remoteLoading = source === 'open' && query.trim().length >= 2 && (remote.loading || ddg.loading);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchWrapRef.current?.querySelector('input')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openRemoteVolume = (v: ShelfVolume) => {
    setQuery('');
    setSearchFocused(false);
    if (!liveVolumesRef.current.some((x) => x.id === v.id)) {
      const next = [...liveVolumesRef.current, v];
      liveVolumesRef.current = next;
      setLiveVolumes(next);
    }
    setActiveVolume(v);
    openDetail(v, null);
  };

  // Open a volume from search — switch back to All if it was filtered out
  const openVolume = (v: ShelfVolume) => {
    if (!catalog.some((x) => x.id === v.id)) {
      openRemoteVolume(v);
      return;
    }
    setQuery('');
    setSearchFocused(false);
    if (genre !== 'all' && v.g !== genre) {
      setGenre('all');
      window.setTimeout(() => engineRef.current?.goToVolume(v.id, true), 460);
    } else {
      engineRef.current?.goToVolume(v.id, true);
    }
  };

  const openRandom = () => {
    engineRef.current?.openRandom();
  };

  const selectCurrent = () => {
    if (!capVolume) return;
    if (!catalog.some((x) => x.id === capVolume.id)) openDetail(capVolume, null);
    else engineRef.current?.select(capVolume.id);
  };

  const chooseGenre = (g: GenreId | 'all') => {
    setHoverVolume(null);
    setGenre(g);
  };

  const chooseSource = (s: SourceMode) => {
    if (s === source) return;
    setHoverVolume(null);
    setDetailVolume(null);
    setQuery('');
    setSearchFocused(false);
    setGenre('all');
    setSource(s);
    if (s === 'curated') {
      setActiveVolume(VOLUMES[5] ?? VOLUMES[0]);
    } else {
      if (liveState === 'idle' || liveState === 'error') void loadLiveCatalog();
      if (liveVolumesRef.current.length) {
        setActiveVolume(liveVolumesRef.current[Math.min(5, liveVolumesRef.current.length - 1)]);
      }
    }
  };

  const yearRange = React.useMemo(() => {
    if (!catalog.length) return '';
    const ys = catalog.map((v) => v.y);
    return `${Math.min(...ys)}–${Math.max(...ys)}`;
  }, [catalog]);

  const liveReady = source !== 'open' || liveState === 'ready';

  const detail = detailVolume
    ? { ...detailVolume, ...(CURATED_DETAILS[detailVolume.id] ?? {}) }
    : null;
  const detailHref = detail
    ? detail.href ??
      `https://openlibrary.org/search?q=${encodeURIComponent(`${detail.t} ${detail.au}`)}`
    : '';
  const detailIsCase = detail?.kind === 'case';
  const detailSourceLabel = detail
    ? detail.source === 'Internet Archive'
      ? detailIsCase
        ? 'Original case file on the Internet Archive'
        : 'Original record on the Internet Archive'
      : detail.source === 'Open Library'
        ? 'Original record on Open Library'
        : 'Find the original work on Open Library'
    : '';

  return (
    <div className="archive-page" ref={pageRef}>
      {/* Bloom Field gradient — animated WebGL mesh background */}
      <GradientCanvas reveal={revealRef} mono />
      <div className="archive-glass-tint" aria-hidden="true" />

      {/* Fixed glass header */}
      <header className="archive-top">
        <Link href="/" className="archive-mark archive-mark--emblem" aria-label="Samhita — home">
          <img src="/samhita-emblem.png" alt="" className="am-emblem" />
          <span className="am-text">
            <b>Samhita</b>
            <span>Legal archive</span>
          </span>
        </Link>
        <Link href="/login" className="bw-pill bw-line archive-top-cta">
          <span>Sign in to workspace</span>
          <ArrowUpRight className="size-4" strokeWidth={1.5} aria-hidden />
        </Link>
      </header>

      {/* ARCHIVE HERO — WebGL 3D shelf + liquid glass controls */}
      <section className="archive-hero" aria-label="Samhita legal archive shelf">
        <div ref={stageRef} className="shelf-stage" />

        <div className="archive-head">
          <h1 className="archive-title">
            The{' '}
            <span className="archive-doodle">
              books
              <svg
                className="doodle-stroke"
                viewBox="0 0 220 14"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M3 10.5C40 4 78 12.5 118 7C150 2.8 186 5 217 9"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            </span>{' '}
            behind the brief
          </h1>
          <div className="archive-meta">
            <span className="archive-by">by Mehta &amp; Rao · Iyer &amp; Menon</span>
            <div className="archive-meta-side">
              <span className="archive-count">
                {catalog.length} volumes{yearRange ? ` · ${yearRange}` : ''}
                {source === 'open' ? ' · Open Library + Internet Archive' : ''}
              </span>
              <button type="button" className="uv-gold-btn" onClick={openRandom}>
                <Shuffle className="size-4" strokeWidth={1.5} aria-hidden />
                <span>Open at random</span>
                <ShineCanvas />
              </button>
            </div>
          </div>

          <div className="archive-controls">
            <div className="archive-source" role="group" aria-label="Archive source">
              <button
                type="button"
                className={`source-pill${source === 'curated' ? ' is-active' : ''}`}
                aria-pressed={source === 'curated'}
                onClick={() => chooseSource('curated')}
              >
                Samhita collection
              </button>
              <button
                type="button"
                className={`source-pill${source === 'open' ? ' is-active' : ''}`}
                aria-pressed={source === 'open'}
                onClick={() => chooseSource('open')}
              >
                Real legal library
              </button>
            </div>

            <button
              type="button"
              className={`source-pill archive-library-trigger${libraryOpen ? ' is-active' : ''}`}
              onClick={() => setLibraryOpen(true)}
              title="Browse the Indian and international legal databases connected to the archive"
            >
              <Library className="size-3.5" strokeWidth={1.6} aria-hidden />
              Legal libraries
              <span className="library-trigger-count">{sourceCounts.indian} IN · {sourceCounts.international} INTL</span>
            </button>

            <div
              ref={searchWrapRef}
              className="archive-search-wrap"
              onFocus={() => setSearchFocused(true)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setSearchFocused(false);
                }
              }}
            >
              <BeamSearch
                value={query}
                onChange={setQuery}
                onSubmit={() => {
                  if (dropdownItems.length > 0) openVolume(dropdownItems[0]);
                }}
                placeholder={
                  source === 'open'
                    ? 'Search real books & cases (Open Library · Internet Archive · DuckDuckGo)'
                    : 'Search volumes, authors, years, genres'
                }
                colorVariant="mono"
                theme="dark"
                trailing={<kbd className="archive-kbd">⌘K</kbd>}
              />
              {searchFocused && query.trim().length > 0 && (
                <div className="archive-results">
                  {dropdownItems.length > 0 ? (
                    <>
                      {dropdownItems.slice(0, 7).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          className="archive-result-btn"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            openVolume(v);
                          }}
                        >
                          <span className="archive-result-title">
                            <span className="archive-result-vol">{v.vol}.</span>
                            {v.t}
                          </span>
                          <span className="archive-result-meta">
                            {v.au} · {v.y}
                            {v.source ? ` · ${v.source}` : ''}
                          </span>
                        </button>
                      ))}
                      {remoteLoading && (
                        <div className="archive-results-empty">Searching open libraries…</div>
                      )}
                    </>
                  ) : (
                    <div className="archive-results-empty">
                      {remoteLoading ? 'Searching Open Library & Internet Archive…' : 'No matching shelf volumes'}
                    </div>
                  )}
                  {source === 'open' && query.trim().length >= 2 && ddg.collections.length > 0 && (
                    <div className="archive-ddg-block archive-collections-block">
                      <div className="archive-ddg-head">
                        <span>Legal databases · {ddg.collections.filter((c) => c.region === 'India').length} Indian / {ddg.collections.filter((c) => c.region !== 'India').length} international</span>
                        {ddg.loading && <span className="live-spinner" aria-hidden="true" />}
                      </div>
                      {ddg.collections.map((c, i) => (
                        <a
                          key={`${c.url}-${i}`}
                          className="archive-result-btn archive-ddg-item"
                          href={c.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <span className="archive-result-title">
                            <span className="archive-result-vol">{c.region === 'India' ? 'IN' : 'INT'}</span>
                            {c.name}
                          </span>
                          <span className="archive-result-meta">{c.note || `Search “${query.trim()}” on ${c.name}`}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {source === 'open' && query.trim().length >= 2 && (ddg.loading || ddg.results.length > 0 || ddg.notice) && (
                    <div className="archive-ddg-block">
                      <div className="archive-ddg-head">
                        <span>Live web · DuckDuckGo</span>
                        {ddg.loading && <span className="live-spinner" aria-hidden="true" />}
                      </div>
                      {ddg.notice && !ddg.loading && (
                        <div className="archive-results-empty">{ddg.notice}</div>
                      )}
                      {ddg.results.slice(0, 5).map((r, i) => (
                        <a
                          key={`${r.url}-${i}`}
                          className="archive-result-btn archive-ddg-item"
                          href={r.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <span className="archive-result-title">
                            <span className="archive-result-vol">↗</span>
                            {r.title}
                          </span>
                          <span className="archive-result-meta">
                            {r.snippet ? `${r.snippet.slice(0, 110)}${r.snippet.length > 110 ? '…' : ''}` : r.url}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {source === 'open' && liveState === 'loading' && (
            <p className="archive-live-note" role="status">
              <span className="live-spinner" aria-hidden="true" />
              Fetching real public-domain legal books and case reports from Open Library and the Internet Archive…
            </p>
          )}
          {source === 'open' && liveState === 'error' && (
            <p className="archive-live-note is-error" role="alert">
              {liveError || 'Could not load the open legal library.'}{' '}
              <button type="button" className="archive-retry" onClick={() => void loadLiveCatalog()}>
                Retry
              </button>
            </p>
          )}

          <div
            className="archive-genres"
            role="group"
            aria-label="Filter volumes by practice area"
          >
            {GENRES.map((g) => {
              const count = g.id === 'all' ? catalog.length : catalog.filter((v) => v.g === g.id).length;
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`genre-chip${genre === g.id ? ' is-active' : ''}`}
                  aria-pressed={genre === g.id}
                  onClick={() => chooseGenre(g.id)}
                >
                  <span>{g.label}</span>
                  <span className="genre-count">{count}</span>
                </button>
              );
            })}
          </div>

          <p className="archive-hint">
            {!liveReady
              ? source === 'open' && liveState === 'loading'
                ? 'Loading real legal books & case reporters from Open Library and the Internet Archive…'
                : 'Open library sources unavailable — retry or switch back to the Samhita collection.'
              : genre === 'all'
                ? source === 'open'
                  ? 'Real volumes from Open Library & the Internet Archive · Drag to browse · Click a cover to open · Click Read full text to open the original scan'
                  : 'Drag to browse · Hover a book to lift it · Click the front cover to open it'
                : `Showing ${visibleVolumes.length} of ${catalog.length} volumes · ${genreLabel(genre)}`}
          </p>
        </div>

        {liveReady && capVolume && (
          <div className="archive-cap" aria-live="polite">
            <div className="archive-cap-txt">
              <span className="t" key={`t-${capVolume.id}`}>
                {capVolume.t}
              </span>
              <span className="meta" key={`m-${capVolume.id}`}>
                Vol. {capVolume.vol} · {capVolume.au} · {capVolume.y} · {genreLabel(capVolume.g)}
                {capVolume.source ? ` · ${capVolume.source}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="bw-pill bw-solid archive-cap-cta"
              onClick={selectCurrent}
            >
              <BookOpen className="size-4" strokeWidth={1.5} aria-hidden />
              <span>Open volume</span>
              <ShineCanvas />
            </button>
          </div>
        )}
      </section>

      {/* Legal libraries drawer — public legal databases, 70% Indian / 30% international */}
      {libraryOpen && (
        <div className="archive-library-overlay" role="dialog" aria-modal="true" aria-label="Legal libraries" onClick={() => setLibraryOpen(false)}>
          <aside className="archive-library-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="archive-library-head">
              <div>
                <div className="eyebrow">Connected public databases</div>
                <h2 className="display text-[24px] leading-tight">Real legal libraries</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
                  {sourceCounts.indian} Indian and {sourceCounts.international} international sources — weighted {Math.round((sourceCounts.indian / Math.max(1, sourceCounts.indian + sourceCounts.international)) * 100)}% Indian / {Math.round((sourceCounts.international / Math.max(1, sourceCounts.indian + sourceCounts.international)) * 100)}% international. Each link runs your current archive query on that database.
                </p>
              </div>
              <button type="button" className="bw-pill bw-line" onClick={() => setLibraryOpen(false)}>
                <X className="size-4" strokeWidth={1.5} aria-hidden /> Close
              </button>
            </div>
            <div className="archive-library-body">
              {(['India', 'International'] as const).map((region) => {
                const list = sources.filter((s) => (region === 'India' ? s.region === 'India' : s.region !== 'India'));
                if (!list.length) return null;
                const q = query.trim() || 'contract law';
                return (
                  <div key={region} className="archive-library-group">
                    <div className="archive-library-group-head">
                      <span>{region === 'India' ? 'Indian databases' : 'International databases'}</span>
                      <span className="library-trigger-count">{list.length} sources</span>
                    </div>
                    <div className="archive-library-grid">
                      {list.map((src) => {
                        const searchHref = src.search.includes('{q}')
                          ? src.search.replace('{q}', encodeURIComponent(q))
                          : src.url;
                        return (
                          <div key={src.name} className="archive-library-card">
                            <div className="min-w-0 flex-1">
                              <div className="text-[12.5px] font-semibold leading-tight">{src.name}</div>
                              <div className="mt-0.5 text-[11px] leading-snug text-ink-soft">{src.note}</div>
                              <div className="mono mt-1 truncate text-[10px] text-ink-faint">{src.url.replace(/^https?:\/\//, '')}</div>
                            </div>
                            <div className="flex shrink-0 flex-col gap-1.5">
                              <a className="bw-pill bw-line !h-7 !px-2.5 !text-[11px]" href={searchHref} target="_blank" rel="noreferrer noopener">
                                Search <ArrowUpRight className="size-3" aria-hidden />
                              </a>
                              <a className="archive-library-site" href={src.url} target="_blank" rel="noreferrer noopener">Visit site</a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {sources.length === 0 && (
                <div className="archive-results-empty">Loading the legal database directory…</div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Detail modal — liquid glass overlay */}
      {detail && (
        <div className="archive-detail" role="dialog" aria-modal="true" aria-label="Volume detail">
          <button
            type="button"
            className="close-btn bw-pill bw-line"
            onClick={closeDetail}
          >
            <X className="size-4" strokeWidth={1.5} aria-hidden />
            <span>Close</span>
          </button>

          <div className="dlogo archive-mark">
            <b>Samhita</b>
            <span>Legal archive</span>
          </div>

          <div className="archive-detail-scroll">
          <div className="txtcol">
            <div className="detail-head">
              <div className="detail-tags">
                <span className="detail-meta">Vol. {detail.vol} · {detail.y}</span>
                <span className="detail-genre">
                  {detail.source ? (detailIsCase ? 'Case report / court record' : 'Legal book') : 'Curated reference'}
                </span>
                {detail.source && <span className="detail-source-chip">{detail.source}</span>}
              </div>
              <h2>{detail.t}</h2>
              <p className="detail-byline">
                {detail.au} · {genreLabel(detail.g)}
              </p>
            </div>

            <section className="detail-block">
              <h3>Brief summary</h3>
              <p className="syn">
                {detail.description ??
                  `A curated Samhita legal reference on ${genreLabel(detail.g).toLowerCase()}: ${detail.t} by ${detail.au} (${detail.y}).`}
              </p>
            </section>

            {detail.points && detail.points.length > 0 && (
              <section className="detail-block">
                <h3>What&rsquo;s inside</h3>
                <ul className="detail-points">
                  {detail.points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="detail-block">
              <h3>Key details</h3>
              <dl className="detail-facts">
                <div>
                  <dt>{detailIsCase ? 'Court / reporter' : 'Author / creator'}</dt>
                  <dd>{detail.au}</dd>
                </div>
                <div>
                  <dt>Published</dt>
                  <dd>{detail.y}</dd>
                </div>
                <div>
                  <dt>Practice area</dt>
                  <dd>{genreLabel(detail.g)}</dd>
                </div>
                <div>
                  <dt>Format</dt>
                  <dd>
                    {detail.source
                      ? detailIsCase
                        ? 'Digitised case report / court record'
                        : 'Digitised legal book'
                      : 'Curated legal reference'}
                  </dd>
                </div>
                {detail.publisher && (
                  <div>
                    <dt>Publisher</dt>
                    <dd>{detail.publisher}</dd>
                  </div>
                )}
                {detail.language && (
                  <div>
                    <dt>Language</dt>
                    <dd>{languageLabel(detail.language)}</dd>
                  </div>
                )}
                {detail.subjects && detail.subjects.length > 0 && (
                  <div>
                    <dt>Subjects</dt>
                    <dd>{detail.subjects.slice(0, 5).join(' · ')}</dd>
                  </div>
                )}
                <div>
                  <dt>Source</dt>
                  <dd>{detail.source ?? 'Samhita curated collection'}</dd>
                </div>
                {detail.identifier && (
                  <div>
                    <dt>Record ID</dt>
                    <dd className="mono">{detail.identifier}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="detail-block detail-source">
              <h3>{detailSourceLabel}</h3>
              <p className="detail-source-note">
                {detail.source === 'Internet Archive'
                  ? detailIsCase
                    ? 'Open the original digitised case file on archive.org — full scanned pages and text.'
                    : 'Open the original digitised volume on archive.org — full scanned pages and text.'
                  : detail.source === 'Open Library'
                    ? 'Open the original catalogue record on Open Library for editions, availability and full-text links.'
                    : 'This is a curated Samhita reference title. Search Open Library for the original work and its editions.'}
              </p>
              <a className="detail-url" href={detailHref} target="_blank" rel="noreferrer">
                {detailHref}
              </a>
              <div className="detail-actions">
                <a href={detailHref} target="_blank" rel="noreferrer" className="uv-gold-btn">
                  <span>
                    {detail.source === 'Open Library'
                      ? 'Open original record'
                      : detail.source === 'Internet Archive'
                        ? detailIsCase
                          ? 'Open original case file'
                          : 'Open original scan'
                        : 'Search on Open Library'}
                  </span>
                  <ExternalLink className="size-4" strokeWidth={1.5} aria-hidden />
                  <ShineCanvas />
                </a>
                <Link href="/login" className="detail-ws-link">
                  Sign in to workspace
                  <ArrowUpRight className="size-3.5" strokeWidth={1.5} aria-hidden />
                </Link>
              </div>
            </section>
          </div>

          <div ref={posterRef} className={`poster-card ${detail.tone}`}>
            <div className="cv-head">
              <span>Samhita Archive</span>
              <span>Vol. {detail.vol}</span>
            </div>
            <div className="cv-title" style={{ fontSize: 'clamp(20px, 1.8vw, 28px)' }}>
              {detail.t}
            </div>
            <div className="cv-plate">
              <img src={coverSrc(detail)} alt={detail.t} />
            </div>
            <div className="cv-foot">
              <span>{detail.au}</span>
              <span>{detail.y}</span>
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
