import { NextResponse } from 'next/server';
import { classifyGenre, type LiveCatalogResponse, type LiveVolume } from '@/lib/archive-live';
import type { GenreId } from '@/components/archive-shelf-engine';

export const revalidate = 0;

const UA = 'SamhitaLegalArchive/1.0 (demo open-data integration)';

type OlDoc = {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  ia?: string[];
  subject?: string[];
  edition_count?: number;
  public_scan_b?: boolean;
};

type IaDoc = {
  identifier?: string;
  title?: string | string[];
  creator?: string | string[];
  year?: number | string;
  subject?: string | string[];
  description?: string | string[];
  publisher?: string | string[];
  language?: string | string[];
  volume?: string | string[];
};

type OlWork = {
  description?: string | { value?: string };
  subjects?: string[];
};

const TTL = 60 * 60 * 1000;
const cache = new Map<string, { t: number; ttl: number; data: LiveCatalogResponse }>();

const OL_TOPICS: { phrase: string; genre: GenreId; n: number }[] = [
  { phrase: 'law of contracts', genre: 'corporate', n: 2 },
  { phrase: 'law of corporations', genre: 'corporate', n: 1 },
  { phrase: 'company law', genre: 'corporate', n: 1 },
  { phrase: 'law of evidence', genre: 'disputes', n: 2 },
  { phrase: 'law of torts', genre: 'disputes', n: 1 },
  { phrase: 'criminal law', genre: 'disputes', n: 1 },
  { phrase: 'law of patents', genre: 'ip', n: 2 },
  { phrase: 'law of trademarks', genre: 'ip', n: 1 },
  { phrase: 'law of copyright', genre: 'ip', n: 1 },
  { phrase: 'law of taxation', genre: 'finance', n: 2 },
  { phrase: 'law of banking', genre: 'finance', n: 1 },
  { phrase: 'law of insurance', genre: 'finance', n: 1 },
  { phrase: 'master and servant', genre: 'employment', n: 2 },
  { phrase: 'labour legislation', genre: 'employment', n: 1 },
  { phrase: 'law of property', genre: 'property', n: 1 },
  { phrase: 'conveyancing', genre: 'property', n: 1 },
  { phrase: 'domestic relations', genre: 'property', n: 1 },
  { phrase: 'constitutional law', genre: 'public', n: 2 },
  { phrase: 'administrative law', genre: 'public', n: 1 },
  { phrase: 'law of nations', genre: 'trade', n: 2 },
  { phrase: 'international law', genre: 'trade', n: 1 },
  { phrase: 'law of carriers', genre: 'trade', n: 1 },
];

const JUNK_TITLE = /^(laws,? etc|treaties,? etc|cavendish|casenotes?|friedman|bill$|bulletin|circular|tariff|list of|die |der |la |le |el |il )/i;

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return String(v[0] ?? '').trim();
  return String(v ?? '').trim();
}

function cleanTitle(t: string): string {
  return t.replace(/\s+/g, ' ').replace(/\s*[:;,]+\s*$/, '').trim();
}

function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Turn a raw Open Library / Internet Archive description into a short plain-text brief. */
function cleanDescription(raw: unknown, max = 420): string {
  if (raw == null) return '';
  const parts = Array.isArray(raw) ? raw : [raw];
  const text = parts
    .map((p) => {
      if (p && typeof p === 'object' && 'value' in (p as Record<string, unknown>)) {
        return String((p as { value?: unknown }).value ?? '');
      }
      return String(p ?? '');
    })
    .join('\n')
    .split(/\r?\n|\s{2,}/)
    .map((line) => stripHtml(line))
    .filter(
      (line) =>
        line.length >= 24 &&
        !/metadata below describe the original scanning/i.test(line) &&
        !/^digitized by\b/i.test(line) &&
        !/^sponsored by\b/i.test(line) &&
        !/^scanning sponsored/i.test(line) &&
        !/^ocr\b/i.test(line),
    );
  let out = stripHtml(text.join(' '));
  if (!out) return '';
  if (out.length > max) {
    const cut = out.slice(0, max);
    const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '));
    out = `${(lastStop > max * 0.55 ? cut.slice(0, lastStop) : cut).replace(/[\s,;:.-]+$/, '')}…`;
  }
  return out;
}

async function fetchOlWork(workKey: string): Promise<OlWork | null> {
  if (!/^OL\d+W$/i.test(workKey)) return null;
  try {
    return await fetchJson<OlWork>(`https://openlibrary.org/works/${workKey}.json`, 4500);
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string, ms = 9000): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(ms),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return (await res.json()) as T;
}

async function searchOpenLibrary(q: string, limit: number, sort?: string): Promise<OlDoc[]> {
  const fields = 'key,title,author_name,first_publish_year,cover_i,ia,subject,edition_count,public_scan_b';
  const sortParam = sort ? `&sort=${sort}` : '';
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=${fields}&limit=${limit}${sortParam}`;
  const data = await fetchJson<{ docs?: OlDoc[] }>(url);
  return data.docs ?? [];
}

function olToVolume(doc: OlDoc, genre: GenreId, description?: string, work?: OlWork): LiveVolume | null {
  const workKey = doc.key?.replace('/works/', '') ?? '';
  const title = cleanTitle(String(doc.title ?? ''));
  const author = doc.author_name?.[0]?.trim() || 'Unknown author';
  const year = Number(doc.first_publish_year) || 1900;
  if (!workKey || title.length < 4 || JUNK_TITLE.test(title) || /[^\u0000-\u024F]/.test(title)) return null;
  const firstIa = doc.ia?.[0];
  const GENRE_NAMES: Record<GenreId, string> = {
    corporate: 'Corporate & Commercial',
    disputes: 'Litigation & Disputes',
    ip: 'IP & Technology',
    finance: 'Tax & Finance',
    employment: 'Labour & Employment',
    property: 'Property & Family',
    public: 'Public & Regulatory',
    trade: 'Trade, Transport & Media',
  };
  const genreName = GENRE_NAMES[genre] ?? genre;
  const subjects = (work?.subjects ?? doc.subject ?? [])
    .map((x) => String(x).replace(/\s+/g, ' ').trim())
    .filter((x) => x.length > 2 && x.length < 80)
    .slice(0, 6);
  const realDescription = cleanDescription(work?.description);
  const hasScan = doc.public_scan_b === true || Boolean(firstIa);
  const fallbackDescription = `A legal reference on ${genreName} practice: ${title}, by ${author} (${year}).${
    hasScan ? ' A public-domain scan is available through the Internet Archive.' : ' Catalogue record available on Open Library.'
  }`;
  const points: string[] = [];
  if (firstIa) {
    points.push(`Digitised full text available on the Internet Archive (record ${firstIa})`);
  } else if (doc.public_scan_b) {
    points.push('Public-domain full text available through Open Library / the Internet Archive');
  }
  points.push(`Practice area: ${genreName}`);
  if (doc.edition_count && doc.edition_count > 1) {
    points.push(`Catalogue record with ${doc.edition_count} published editions`);
  }
  return {
    id: `ol-${workKey}`,
    title,
    author,
    year,
    genre: genre ?? classifyGenre(`${title} ${(doc.subject ?? []).slice(0, 8).join(' ')}`),
    cover: doc.cover_i ? `/api/archive/cover?id=${doc.cover_i}` : firstIa ? `/api/archive/cover?ia=${encodeURIComponent(firstIa)}` : `/api/archive/cover?title=${encodeURIComponent(title)}`,
    source: 'Open Library',
    kind: 'book',
    href: `https://openlibrary.org/works/${workKey}`,
    identifier: firstIa,
    description: description ?? (realDescription || fallbackDescription),
    points,
    subjects,
  };
}

function iaToVolume(doc: IaDoc, kind: 'book' | 'case'): LiveVolume | null {
  const id = first(doc.identifier);
  const rawTitle = first(doc.title);
  const title = cleanTitle(rawTitle);
  const author = first(doc.creator) || (kind === 'case' ? 'Court reporter' : 'Unknown author');
  const year = Number(doc.year) || 1900;
  if (!id || title.length < 4) return null;
  const subjects = (Array.isArray(doc.subject) ? doc.subject : doc.subject ? [doc.subject] : [])
    .map((x) => stripHtml(String(x)))
    .filter((x) => x.length > 2)
    .slice(0, 6);
  const publisher = first(doc.publisher) || undefined;
  const language = first(doc.language) || undefined;
  const subjectText = Array.isArray(doc.subject) ? doc.subject.join(' ') : String(doc.subject ?? '');
  const realDescription = cleanDescription(doc.description);
  const fallbackDescription =
    kind === 'case'
      ? `Digitised case report / court record: ${title}${author ? ` (${author})` : ''}, ${year}. The original scan can be read page by page on the Internet Archive.`
      : `Digitised legal text: ${title}${author ? ` by ${author}` : ''} (${year}). The original scan can be read page by page on the Internet Archive.`;
  const points: string[] = [
    kind === 'case'
      ? 'Reported decisions and court record reproduced in a digitised scan'
      : 'Full digitised text reproduced in a scanned volume',
  ];
  if (subjects.length) points.push(`Subject headings: ${subjects.slice(0, 4).join(' · ')}`);
  if (publisher) points.push(`Published by ${publisher}`);
  return {
    id: `ia-${id}`,
    title,
    author,
    year,
    genre: classifyGenre(`${title} ${subjectText}`),
    cover: `/api/archive/cover?ia=${encodeURIComponent(id)}`,
    source: 'Internet Archive',
    kind,
    href: `https://archive.org/details/${encodeURIComponent(id)}`,
    identifier: id,
    description: realDescription.length >= 80 ? realDescription : fallbackDescription,
    points,
    publisher,
    language,
    subjects,
  };
}

/** Fetch Open Library work records in parallel to add real descriptions and subjects. */
async function enrichOpenLibrary(volumes: LiveVolume[]): Promise<void> {
  const targets = volumes.filter((v) => v.source === 'Open Library').slice(0, 36);
  await Promise.allSettled(
    targets.map(async (v) => {
      const workKey = v.id.replace(/^ol-/, '').split('-')[0];
      const work = await fetchOlWork(workKey);
      if (!work) return;
      const desc = cleanDescription(work.description);
      if (desc.length >= 80) v.description = desc;
      if (work.subjects?.length) {
        const subjects = work.subjects
          .map((x) => String(x).replace(/\s+/g, ' ').trim())
          .filter((x) => x.length > 2 && x.length < 80)
          .slice(0, 6);
        if (subjects.length) {
          v.subjects = subjects;
          if (v.points && !v.points.some((p) => p.startsWith('Subject coverage:'))) {
            v.points.splice(1, 0, `Subject coverage: ${subjects.slice(0, 4).join(', ')}`);
          }
        }
      }
    }),
  );
}

async function buildCatalog(q: string): Promise<LiveCatalogResponse> {
  const errors: string[] = [];
  const volumes: LiveVolume[] = [];
  const seenTitles = new Set<string>();
  const add = (v: LiveVolume | null) => {
    if (!v) return;
    const key = v.title.toLowerCase().slice(0, 48);
    if (seenTitles.has(key)) return;
    seenTitles.add(key);
    volumes.push(v);
  };

  if (q) {
    // Live search across Open Library (books) and Internet Archive (case files / texts)
    const safe = q.replace(/["\\]/g, ' ').trim().slice(0, 80);
    const olTask = searchOpenLibrary(`title:(${safe}) AND subject:law AND has_fulltext:true`, 14)
      .then((docs) => {
        for (const d of docs) {
          if (!d.cover_i || !d.title || String(d.title).length < 4) continue;
          const year = Number(d.first_publish_year) || 0;
          if (year && year < 1700) continue;
          const g = classifyGenre(`${d.title ?? ''} ${(d.subject ?? []).slice(0, 6).join(' ')}`);
          add(olToVolume(d, g));
        }
      })
      .catch((e) => errors.push(`Open Library: ${String(e?.message ?? e)}`));

    const iaQ = `(${safe}) AND mediatype:texts AND (subject:"law" OR subject:"legal" OR title:"law" OR title:"reports" OR title:"cases" OR collection:americana)`;
    const iaTask = fetchIa(iaQ, 24)
      .then((docs) => {
        for (const d of docs) add(iaToVolume(d, /report|case|digest|court/i.test(first(d.title)) ? 'case' : 'book'));
      })
      .catch((e) => errors.push(`Internet Archive: ${String(e?.message ?? e)}`));

    await Promise.all([olTask, iaTask]);
    const result = volumes.slice(0, 18);
    await enrichOpenLibrary(result);
    return { volumes: result, errors: errors.length ? errors : undefined, fetchedAt: new Date().toISOString() };
  }

  // Default shelf: curated set of real public-domain legal books + case reporters.
  const bookTasks = OL_TOPICS.map(async ({ phrase, genre, n }) => {
    try {
      const query = `subject:law AND title:"${phrase}" AND has_fulltext:true`;
      const docs = await searchOpenLibrary(query, 14, 'editions');
      const usable = docs
        .filter((d) => d.public_scan_b === true && !!d.cover_i)
        .map((d) => olToVolume(d, genre))
        .filter(
          (v): v is LiveVolume =>
            v !== null &&
            v.year >= 1700 &&
            v.year <= 1935 &&
            v.author !== 'Unknown author' &&
            !v.cover.includes('title=') &&
            !/^OL\d+W$/i.test(v.title),
        );
      usable.slice(0, n).forEach((v) => add({ ...v, id: `${v.id}-${genre}` }));
    } catch (e) {
      errors.push(`Open Library (${phrase}): ${String((e as Error)?.message ?? e)}`);
    }
  });

  const caseTask = fetchIa(
    'mediatype:texts AND (title:"reports of cases" OR title:"law reports" OR title:"case reports" OR title:"supreme court reports" OR subject:"law reports") AND (collection:americana OR collection:public_library OR collection:lincolncollection OR collection:university_of_alberta_libraries OR collection:toronto OR collection:state_library_of_pennsylvania OR collection:newyorkstatelibrary)',
    40,
  )
    .then((docs) => {
      let taken = 0;
      for (const d of docs) {
        const title = first(d.title);
        if (/unpublished opinions/i.test(title)) continue;
        const v = iaToVolume(d, 'case');
        if (!v) continue;
        add(v);
        taken += 1;
        if (taken >= 9) break;
      }
    })
    .catch((e) => errors.push(`Internet Archive: ${String((e as Error)?.message ?? e)}`));

  await Promise.all([...bookTasks, caseTask]);
  await enrichOpenLibrary(volumes);

  // Guarantee the shelf stays interesting even if an upstream topic returns nothing
  return { volumes, errors: errors.length ? errors : undefined, fetchedAt: new Date().toISOString() };
}

async function fetchIa(q: string, rows: number): Promise<IaDoc[]> {
  const params = new URLSearchParams({
    q,
    fl: 'identifier,title,creator,year,collection,subject,description,publisher,language,volume',
    sort: 'downloads desc',
    rows: String(rows),
    output: 'json',
  });
  const data = await fetchJson<{ response?: { docs?: IaDoc[] } }>(
    `https://archive.org/advancedsearch.php?${params.toString()}`,
    10000,
  );
  return data.response?.docs ?? [];
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
  const key = q ? `q:${q.toLowerCase()}` : 'default';
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < hit.ttl) {
    return NextResponse.json(hit.data, { headers: { 'X-Archive-Cache': 'hit' } });
  }
  try {
    const data = await buildCatalog(q);
    if (cache.size > 60) cache.clear();
    // If an upstream source failed, retry sooner than a full cache window.
    const ttl = data.errors?.length ? 5 * 60 * 1000 : TTL;
    cache.set(key, { t: Date.now(), ttl, data });
    return NextResponse.json(data, { headers: { 'X-Archive-Cache': 'miss' } });
  } catch (e) {
    return NextResponse.json(
      { volumes: [], errors: [String((e as Error)?.message ?? e)], fetchedAt: new Date().toISOString() } satisfies LiveCatalogResponse,
      { status: 200 },
    );
  }
}
