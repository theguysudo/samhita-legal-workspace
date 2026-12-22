// Minimal in-browser DOCX import/export. No dependencies: a DOCX is a ZIP of XML.
// Covers what the assignment checks: headings, bullets, numbering, bold, italic and Hindi.
// ponytail: stored (uncompressed) ZIP entries on export; Word accepts them.
// Import uses DecompressionStream('deflate-raw') for standard deflated DOCX parts.

import { Block, BlockType, Run, htmlToRuns, blockText } from './demo';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

// ---------- CRC32 ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const escXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// ---------- Export ----------
function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() / 2) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    chunks.push(local, f.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length + f.data.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  for (const c of central) { out.set(c, p); p += c.length; }
  out.set(eocd, p);
  return out;
}

function runXml(r: Run): string {
  const props = `${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}${r.underline ? '<w:u w:val="single"/>' : ''}${r.strike ? '<w:strike/>' : ''}${r.highlight ? '<w:highlight w:val="yellow"/>' : ''}`;
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : '';
  // split on newlines inside a run
  const parts = r.text.split('\n');
  return parts
    .map((part, i) => `${i > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr}<w:t xml:space="preserve">${escXml(part)}</w:t></w:r>`)
    .join('');
}

function blockXml(bl: Block, numberedIndex: number): string {
  const style =
    bl.type === 'title' ? '<w:pStyle w:val="Title"/>' : bl.type === 'heading' ? '<w:pStyle w:val="Heading2"/>' : bl.type === 'quote' ? '<w:pStyle w:val="Quote"/><w:ind w:left="460"/>' : '';
  const numPr =
    bl.type === 'bullet'
      ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
      : bl.type === 'numbered'
        ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>`
        : '';
  const pPr = style || numPr ? `<w:pPr>${style}${numPr}</w:pPr>` : '';
  const runs = bl.runs.length ? bl.runs.map(runXml).join('') : '';
  return `<w:p>${pPr}${runs}</w:p>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Nirmala UI" w:eastAsia="Nirmala UI"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:rPr><w:i/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="420" w:hanging="300"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="420" w:hanging="300"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

export function buildDocx(blocks: Block[], title = 'Samhita export'): Blob {
  let n = 0;
  const body = blocks
    .map((bl) => {
      if (bl.type === 'numbered') n += 1;
      return blockXml(bl, n);
    })
    .join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const zip = zipStore([
    { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
    { name: '_rels/.rels', data: enc.encode(RELS) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
    { name: 'word/styles.xml', data: enc.encode(STYLES) },
    { name: 'word/numbering.xml', data: enc.encode(NUMBERING) },
    { name: 'docProps/core.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escXml(title)}</dc:title><dc:creator>Samhita</dc:creator></cp:coreProperties>`) },
  ]);
  return new Blob([zip as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportBlocksAsDocx(blocks: Block[], filename: string, title?: string) {
  downloadBlob(buildDocx(blocks, title), filename.endsWith('.docx') ? filename : `${filename}.docx`);
}

// ---------- Import ----------
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unzip DOCX files. Use a recent Chrome, Edge, Safari or Firefox.');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function unzip(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // find EOCD
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid DOCX/ZIP file.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const rawData = bytes.subarray(start, start + compSize);
    if (name === 'word/document.xml') {
      out[name] = method === 0 ? rawData : await inflateRaw(rawData);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export async function importDocxFile(file: File): Promise<{ blocks: Block[]; notes: string[] }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const parts = await unzip(buf);
  const xmlBytes = parts['word/document.xml'];
  if (!xmlBytes) throw new Error('This DOCX has no word/document.xml part.');
  const xml = dec.decode(xmlBytes);
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const paragraphs = Array.from(dom.getElementsByTagNameNS(W, 'p'));
  const blocks: Block[] = [];
  const notes: string[] = ['Imported text, headings, lists, bold, italic and Hindi. Fonts, margins and page breaks may differ.'];
  let tableHint = false;
  paragraphs.forEach((p, idx) => {
    // skip paragraphs inside tables? include them as paragraphs
    if (p.getElementsByTagNameNS(W, 'tbl').length) tableHint = true;
    const texts: string[] = [];
    const runs: Run[] = [];
    const rNodes = Array.from(p.getElementsByTagNameNS(W, 'r'));
    for (const r of rNodes) {
      const rPr = r.getElementsByTagNameNS(W, 'rPr')[0];
      const bold = !!(rPr && rPr.getElementsByTagNameNS(W, 'b').length);
      const italic = !!(rPr && rPr.getElementsByTagNameNS(W, 'i').length);
      const underline = !!(rPr && rPr.getElementsByTagNameNS(W, 'u').length);
      const strike = !!(rPr && rPr.getElementsByTagNameNS(W, 'strike').length);
      const highlight = !!(rPr && rPr.getElementsByTagNameNS(W, 'highlight').length);
      let t = '';
      const kids = Array.from(r.childNodes);
      for (const k of kids) {
        if (k.nodeType !== 1) continue;
        const el = k as Element;
        if (el.namespaceURI === W && el.localName === 't') t += el.textContent || '';
        else if (el.namespaceURI === W && el.localName === 'tab') t += ' ';
        else if (el.namespaceURI === W && el.localName === 'br') t += '\n';
      }
      if (t) runs.push({ text: t, bold: bold || undefined, italic: italic || undefined, underline: underline || undefined, strike: strike || undefined, highlight: highlight || undefined });
    }
    const full = runs.map((r) => r.text).join('');
    if (full.trim() === '' && !runs.length) return;
    texts.push(full);
    const pPr = p.getElementsByTagNameNS(W, 'pPr')[0];
    const style = pPr?.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || '';
    let numId = '';
    if (pPr) {
      const numPr = pPr.getElementsByTagNameNS(W, 'numPr')[0];
      if (numPr) numId = numPr.getElementsByTagNameNS(W, 'numId')[0]?.getAttributeNS(W, 'val') || '';
    }
    let type: BlockType = 'paragraph';
    if (/title/i.test(style)) type = 'title';
    else if (/heading/i.test(style)) type = 'heading';
    else if (/quote/i.test(style)) type = 'quote';
    else if (numId) type = numId === '1' || /bullet/i.test(style) ? 'bullet' : 'numbered';
    // merge adjacent runs with the same style
    const merged: Run[] = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic) last.text += r.text;
      else merged.push({ ...r });
    }
    blocks.push({ id: `imp-${Date.now().toString(36)}-${idx}`, type, runs: merged.length ? merged : [{ text: full }] });
  });
  if (tableHint) notes.push('Tables are imported as plain paragraphs; table borders are not preserved.');
  if (!blocks.length) throw new Error('No readable paragraphs were found in this DOCX.');
  return { blocks, notes };
}

// Plain text export for the copy button
export const blocksToPlainText = (blocks: Block[]): string =>
  blocks
    .map((b) => (b.type === 'bullet' ? `• ${blockText(b)}` : b.type === 'numbered' ? `1. ${blockText(b)}` : blockText(b)))
    .join('\n');

// unused helper kept for paste handling
export function htmlToBlockRuns(html: string): Run[] {
  return htmlToRuns(html);
}
