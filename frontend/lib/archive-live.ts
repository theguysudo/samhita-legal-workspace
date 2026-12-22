import type { GenreId } from '@/components/archive-shelf-engine';

/** A real volume fetched from an open library source (Open Library / Internet Archive). */
export type LiveVolume = {
  id: string;
  title: string;
  author: string;
  year: number;
  genre: GenreId;
  /** Same-origin cover URL served by /api/archive/cover */
  cover: string;
  source: 'Open Library' | 'Internet Archive';
  kind: 'book' | 'case';
  href: string;
  /** Concise plain-text brief describing what the volume contains */
  description: string;
  identifier?: string;
  /** Structured "what's inside" bullets */
  points?: string[];
  publisher?: string;
  language?: string;
  subjects?: string[];
};

export type LiveCatalogResponse = {
  volumes: LiveVolume[];
  errors?: string[];
  fetchedAt: string;
};

/** Map free-text legal subjects / titles to the archive's practice-area genres. */
export function classifyGenre(text: string): GenreId {
  const t = text.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  if (has(/\b(intellectual property|patents?|copyright|trademarks?|privacy|data protection|technology)\b/)) return 'ip';
  if (has(/\b(tax|taxation|taxes|finance|banking|insurance|securities|revenue)\b/)) return 'finance';
  if (has(/\b(labour|labor|employment|industrial relations|workmen|trade unions?)\b/)) return 'employment';
  if (has(/\b(property|real estate|family|marriage|divorce|domestic relations|inheritance|succession|landlord|tenancy)\b/)) return 'property';
  if (has(/\b(constitutional|administrative|environment|environmental|human rights|public law|municipal|elections?|immigration|health law)\b/)) return 'public';
  if (has(/\b(international|treaty|treaties|maritime|shipping|trade|transport|media|entertainment|international law)\b/)) return 'trade';
  if (has(/\b(criminal|crime|evidence|procedure|arbitration|litigation|disputes?|trial|pleading|law reports?|case law|digest|digests|cases)\b/)) return 'disputes';
  if (has(/\b(contract|contracts|commercial|corporate|company|corporations?|merger|acquisition|business|partnership|bankruptcy|insolvency)\b/)) return 'corporate';
  return 'public';
}

export const LIVE_TONES: Array<'tone-dark' | 'tone-charcoal' | 'tone-ivory' | 'tone-ash'> = [
  'tone-dark',
  'tone-charcoal',
  'tone-ivory',
  'tone-ash',
];

export function roman(n: number): string {
  const map: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let x = Math.max(1, n);
  let out = '';
  for (const [v, s] of map) while (x >= v) { out += s; x -= v; }
  return out;
}
