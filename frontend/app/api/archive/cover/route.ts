import { NextResponse } from 'next/server';

export const revalidate = 0;

const UA = 'SamhitaLegalArchive/1.0';

function placeholder(title: string, author: string) {
  const t = (title || 'Samhita Archive').replace(/[<>&]/g, '').slice(0, 46);
  const a = (author || '').replace(/[<>&]/g, '').slice(0, 34);
  const lines: string[] = [];
  let cur = '';
  for (const w of t.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > 16) { lines.push(cur.trim()); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  const ts = lines.slice(0, 4).map((l, i) => `<text x="280" y="${250 + i * 54}" text-anchor="middle" font-family="Georgia, serif" font-size="42" fill="#d6d6d6">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="824" viewBox="0 0 560 824"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a5a5a"/><stop offset="0.65" stop-color="#2a2a2a"/><stop offset="1" stop-color="#161616"/></linearGradient></defs><rect width="560" height="824" fill="url(#g)"/><rect x="42" y="42" width="476" height="740" fill="none" stroke="#d6d6d6" stroke-width="2"/><text x="280" y="130" text-anchor="middle" font-family="Georgia, serif" font-size="18" letter-spacing="4" fill="#d6d6d6">SAMHITA ARCHIVE</text>${ts}<text x="280" y="720" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#d6d6d6">${a}</text></svg>`;
  return new NextResponse(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawId = searchParams.get('id') ?? '';
  const rawIa = searchParams.get('ia') ?? '';
  // Strict allowlists: only fixed upstream hosts are ever contacted, and only with safe path segments.
  const id = /^\d{1,12}$/.test(rawId) ? rawId : '';
  const ia = /^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/.test(rawIa) ? rawIa : '';
  const title = (searchParams.get('title') ?? '').slice(0, 120);
  const author = (searchParams.get('author') ?? '').slice(0, 80);

  const target = id
    ? `https://covers.openlibrary.org/b/id/${id}-L.jpg?default=false`
    : ia
      ? `https://archive.org/services/img/${ia}`
      : null;

  if (target) {
    try {
      const res = await fetch(target, {
        headers: { 'User-Agent': UA, Accept: 'image/*' },
        signal: AbortSignal.timeout(9000),
        cache: 'no-store',
      });
      const type = res.headers.get('content-type') ?? '';
      if (res.ok && type.startsWith('image/')) {
        const buf = await res.arrayBuffer();
        return new NextResponse(buf, {
          headers: {
            'Content-Type': type,
            'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400',
          },
        });
      }
    } catch {
      /* fall through to generated cover */
    }
  }
  return placeholder(title, author);
}
