export type Role = 'partner' | 'editor' | 'invited_reviewer';
export type AccessLevel = 'full' | 'executive' | 'standard' | 'basic' | 'reviewer';

export type User = {
  id: string;
  name: string;
  first: string;
  email: string;
  role: Role;
  firm_id: string;
  firm: string;
  title: string;
  matters: string[];
  /** Unique sign-in handle for this employee. */
  username: string;
  /** Unique demo password for this employee (local prototype only). */
  password: string;
  /** Human-readable designation shown on the account. */
  designation: string;
  /** Coarse access tier that decides what the account can do in the workspace. */
  accessLevel: AccessLevel;
  /** Short description of what this account is allowed to do. */
  powers: string;
  /** Workspace administrator: can manage users, API services and workspace features. */
  isAdmin?: boolean;
};

export type Matter = {
  id: string;
  firm_id: string;
  client_id: string;
  name: string;
  client: string;
  firm: string;
  kind: string;
  status: 'Active' | 'Review' | 'Closing';
  ref: string;
  lead: string;
  opened: string;
  summary: string;
  members: string[];
  restricted?: boolean;
};

export type BlockType = 'title' | 'heading' | 'paragraph' | 'bullet' | 'numbered' | 'quote';

export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  highlight?: boolean;
  sup?: boolean;
  sub?: boolean;
  color?: string;
};
export type Block = { id: string; type: BlockType; runs: Run[] };

export type SeedFile = {
  id: string;
  matter_id: string;
  source_id: string;
  rev: number;
  name: string;
  filename: string;
  mime: string;
  kind: 'docx' | 'pdf';
  status: 'Current' | 'Older version' | 'Archived';
  issued: string;
  size: string;
  folder: string;
  pages?: string;
  archived?: boolean;
  summary: string;
  blocks: Block[];
};

export type Comment = {
  id: string;
  doc_id: string;
  block_id: string;
  quote: string;
  author: string;
  author_id: string;
  body: string;
  created: string;
  resolved: boolean;
  location_unresolved?: boolean;
};

export type FindingValue = {
  id: string;
  detail: 'effective' | 'liability' | 'notice';
  label: string;
  value: string;
  raw: string;
  source_id: string;
  source_name: string;
  source_rev: number;
  clause: string;
  clause_label: string;
  block_id: string;
  quote: string;
  kind: 'document' | 'proposed' | 'missing' | 'correction';
  older?: boolean;
  unavailable?: boolean;
  author?: string;
  note?: string;
  date: string;
};

export type Branch = {
  id: string;
  doc_id: string;
  name: string;
  head_rev: number;
  parent_rev: number | null;
  author_id: string;
  state: 'Draft' | 'In Review' | 'Changes Requested' | 'Approved' | 'Merged';
  updated: string;
  note: string;
  blocks?: Block[];
  base_branch?: string;
  merged_from?: string[];
  head_id?: string;
};

export type Revision = {
  id: string;
  branch_id: string;
  rev: number;
  author: string;
  author_id: string;
  note: string;
  parents: number[];
  created: string;
  kind: 'save' | 'branch' | 'restore' | 'merge' | 'ai';
};

export type ActivityItem = {
  id: string;
  at: string;
  actor: string;
  actor_id: string;
  action: string;
  detail: string;
  kind: 'edit' | 'comment' | 'review' | 'merge' | 'access' | 'ai' | 'file';
  matterId?: string;
};

export type TeamMember = {
  user_id: string;
  matter_id: string;
  role: Role;
  status: 'Active' | 'Invited' | 'Removed';
  added: string;
  invited_by?: string;
  expires?: string;
};

export type ArchiveItem = {
  id: string;
  title: string;
  hindi?: string;
  repo: string;
  tag: string;
  year: string;
  color: 'ink' | 'cobalt' | 'paper' | 'seal' | 'ochre' | 'moss';
  caption: string;
  abstract: string;
  pages: number;
  curator: string;
  timeline: { year: string; event: string; note: string }[];
  ink: string;
  related: string[];
  accent: string;
  motif: 'wave' | 'grid' | 'sun' | 'arch' | 'tide' | 'spine' | 'lotus';
};

export const DEMO_PASSWORD = 'samhita-demo';

export const USERS: User[] = [
  { id: 'A-PARTNER', name: 'Maya Sen', first: 'Maya', email: 'maya@mehtarao.example', role: 'partner', firm_id: 'FIRM-A', firm: 'Mehta & Rao Legal', title: 'Senior Partner', matters: ['A-ACQ-001', 'A-RESTRICTED-002'], username: 'maya.sen', password: 'Maya@2027', designation: 'Senior Partner', accessLevel: 'full', powers: 'Full access · edit · approve · merge · manage team' },
  { id: 'A-EDITOR-1', name: 'Arjun Rao', first: 'Arjun', email: 'arjun@mehtarao.example', role: 'editor', firm_id: 'FIRM-A', firm: 'Mehta & Rao Legal', title: 'Higher Executive', matters: ['A-ACQ-001', 'A-RESTRICTED-002'], username: 'arjun.rao', password: 'Arjun@2027', designation: 'Higher Executive', accessLevel: 'executive', powers: 'Edit · branch · comment · request review · AI rewrite' },
  { id: 'A-EDITOR-2', name: 'Nisha Verma', first: 'Nisha', email: 'nisha@mehtarao.example', role: 'editor', firm_id: 'FIRM-A', firm: 'Mehta & Rao Legal', title: 'Executive', matters: ['A-ACQ-001'], username: 'nisha.verma', password: 'Nisha@2027', designation: 'Executive', accessLevel: 'standard', powers: 'Edit · branch · comment on Sahyadri acquisition only' },
  { id: 'A-REVIEWER', name: 'Kabir Das', first: 'Kabir', email: 'kabir@reviewer.example', role: 'invited_reviewer', firm_id: 'FIRM-A', firm: 'Mehta & Rao Legal', title: 'Invited Reviewer', matters: ['A-ACQ-001'], username: 'kabir.das', password: 'Kabir@2027', designation: 'Invited Reviewer', accessLevel: 'reviewer', powers: 'View · comment · resolve — cannot edit or approve' },
  { id: 'A-CLERK', name: 'Rohan Iyer', first: 'Rohan', email: 'rohan@mehtarao.example', role: 'invited_reviewer', firm_id: 'FIRM-A', firm: 'Mehta & Rao Legal', title: 'Basic Clerk', matters: ['A-ACQ-001'], username: 'rohan.iyer', password: 'Rohan@2027', designation: 'Basic Clerk', accessLevel: 'basic', powers: 'Basic access · view files · read updates · add comments' },
  { id: 'B-MEMBER', name: 'Leena Shah', first: 'Leena', email: 'leena@iyermenon.example', role: 'partner', firm_id: 'FIRM-B', firm: 'Iyer & Menon Associates', title: 'Senior Partner', matters: ['B-MATTER-001'], username: 'leena.shah', password: 'Leena@2027', designation: 'Senior Partner', accessLevel: 'full', powers: 'Full access · Malabar supplier matter only' },
  { id: 'B-EXEC', name: 'Priya Menon', first: 'Priya', email: 'priya@iyermenon.example', role: 'editor', firm_id: 'FIRM-B', firm: 'Iyer & Menon Associates', title: 'Higher Executive', matters: ['B-MATTER-001'], username: 'priya.menon', password: 'Priya@2027', designation: 'Higher Executive', accessLevel: 'executive', powers: 'Edit · branch · comment on the Malabar matter' },
];

export const MATTERS: Matter[] = [
  { id: 'A-ACQ-001', firm_id: 'FIRM-A', client_id: 'CLIENT-SAHYADRI', name: 'Sahyadri acquisition', client: 'Sahyadri Components Private Limited', firm: 'Mehta & Rao Legal', kind: 'M&A · Purchase of Kaveri Devices', status: 'Review', ref: 'MR / 2027 / 041', lead: 'A-PARTNER', opened: '14 June 2027', summary: 'Purchase of Kaveri Devices Private Limited by Sahyadri Components. Active drafts, evidence-linked review and a partner-approved merge.', members: ['A-PARTNER', 'A-EDITOR-1', 'A-EDITOR-2', 'A-REVIEWER'] },
  { id: 'A-RESTRICTED-002', firm_id: 'FIRM-A', client_id: 'CLIENT-ARAVALI', name: 'Restricted review', client: 'Aravali Research', firm: 'Mehta & Rao Legal', kind: 'Dispute · Invoice negotiation', status: 'Active', ref: 'MR / 2027 / 039', lead: 'A-PARTNER', opened: '20 June 2027', summary: 'Restricted dispute between Aravali Research and Vindhya Analytics. Visible only to assigned lawyers at Mehta & Rao.', members: ['A-PARTNER', 'A-EDITOR-1'], restricted: true },
  { id: 'B-MATTER-001', firm_id: 'FIRM-B', client_id: 'CLIENT-MALABAR', name: 'Separate supplier matter', client: 'Malabar Trading', firm: 'Iyer & Menon Associates', kind: 'Dispute · Supplier agreement', status: 'Active', ref: 'IM / 2027 / 018', lead: 'B-MEMBER', opened: '20 June 2027', summary: 'Supplier dispute for Malabar Trading. Private to Iyer & Menon Associates.', members: ['B-MEMBER'] },
];

const b = (id: string, type: BlockType, text: string, extra?: Partial<Run>[]): Block => {
  if (!extra) return { id, type, runs: [{ text }] };
  // extra is a list of [start,end] styled segments mapped by the caller via helper below
  return { id, type, runs: [{ text }] };
};

export const run = (text: string, bold?: boolean, italic?: boolean): Run => ({ text, bold, italic });

export const blockText = (bl?: Block): string => (bl ? bl.runs.map((r) => r.text).join('') : '');

export const blockToHtml = (bl: Block): string => {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let html = bl.runs
    .map((r) => {
      let t = esc(r.text);
      if (r.highlight) t = `<mark>${t}</mark>`;
      if (r.underline) t = `<u>${t}</u>`;
      if (r.strike) t = `<s>${t}</s>`;
      if (r.italic) t = `<em>${t}</em>`;
      if (r.bold) t = `<strong>${t}</strong>`;
      return t;
    })
    .join('');
  if (bl.type === 'bullet') html = `•&nbsp;&nbsp;${html}`;
  if (bl.type === 'numbered') html = `1.&nbsp;&nbsp;${html}`;
  if (bl.type === 'quote') html = `<blockquote>${html}</blockquote>`;
  return html;
};

// Parse the small HTML subset emitted by contentEditable back into runs
export const htmlToRuns = (html: string): Run[] => {
  const cleaned = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/^(\s|&nbsp;|•|\d+\.)+/u, (m) => {
      // drop list markers we render ourselves
      return /^\s*(&nbsp;|\u00a0)*\s*(•|\d+\.)/u.test(m) ? '' : m;
    });
  const div = typeof document !== 'undefined' ? document.createElement('div') : null;
  const out: Run[] = [];
  type RunStyle = { bold: boolean; italic: boolean; underline: boolean; strike: boolean; highlight: boolean; sup: boolean; sub: boolean; color?: string };
  const walk = (node: Node, style: RunStyle) => {
    if (node.nodeType === 3) {
      const t = (node.textContent || '').replace(/\u00a0/g, ' ');
      if (t) {
        const run: Run = { text: t };
        if (style.bold) run.bold = true;
        if (style.italic) run.italic = true;
        if (style.underline) run.underline = true;
        if (style.strike) run.strike = true;
        if (style.highlight) run.highlight = true;
        if (style.sup) run.sup = true;
        if (style.sub) run.sub = true;
        if (style.color) run.color = style.color;
        out.push(run);
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const css = (el.style.cssText || '').toLowerCase();
    const colorMatch = css.match(/(?:^|;)\s*color\s*:\s*([^;]+)/);
    const next: RunStyle = {
      bold: style.bold || tag === 'b' || tag === 'strong' || /font-weight\s*:\s*(bold|[6-9]00)/.test(css),
      italic: style.italic || tag === 'i' || tag === 'em',
      underline: style.underline || tag === 'u' || tag === 'ins' || /text-decoration[^;]*underline/.test(css),
      strike: style.strike || tag === 's' || tag === 'strike' || tag === 'del' || /line-through/.test(css),
      highlight: style.highlight || tag === 'mark' || /background-color/.test(css),
      sup: style.sup || tag === 'sup',
      sub: style.sub || tag === 'sub',
      color: (colorMatch && colorMatch[1].trim()) || (tag === 'font' ? el.getAttribute('color') || undefined : undefined) || style.color,
    };
    el.childNodes.forEach((c) => walk(c, next));
  };
  if (div) {
    div.innerHTML = cleaned;
    div.childNodes.forEach((c) => walk(c, { bold: false, italic: false, underline: false, strike: false, highlight: false, sup: false, sub: false }));
  } else {
    out.push({ text: cleaned.replace(/<[^>]+>/g, '') });
  }
  return out.length ? out : [{ text: '' }];
};

// ---------- Agreements ----------
const agV1: Block[] = [
  { id: 'b-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-AGREEMENT / revision 1')] },
  { id: 'b-title', type: 'title', runs: [run('Acquisition agreement — source V1')] },
  { id: 'b-parties', type: 'paragraph', runs: [run('Parties: Sahyadri Components Private Limited (Buyer) and Kaveri Devices Private Limited (Seller). Matter: A-ACQ-001, Sahyadri acquisition. Source issued: 14 June 2027.')] },
  { id: 'b-h1', type: 'heading', runs: [run('1. Effective date')] },
  { id: 'b-effective', type: 'paragraph', runs: [run('This agreement takes effect on '), run('15 June 2027', true), run('. A later change must be recorded in an approved revision.')] },
  { id: 'b-h2', type: 'heading', runs: [run('2. Liability cap')] },
  { id: 'b-liability', type: 'paragraph', runs: [run('The Seller’s aggregate liability under this agreement shall not exceed '), run('INR 3,000,000', true), run('. This amount is subject to negotiation and partner review.')] },
  { id: 'b-h3', type: 'heading', runs: [run('3. Confidentiality')] },
  { id: 'b-confidentiality', type: 'paragraph', runs: [run('Each party shall protect confidential transaction information for '), run('three years', true), run(' from the effective date. Disclosure to an authorised adviser is permitted only for work on this transaction.')] },
  { id: 'b-footer', type: 'paragraph', runs: [run('Prepared for review by Mehta & Rao Legal. Partner approval is pending.')] },
];

const agV2: Block[] = [
  { id: 'b2-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-AGREEMENT / revision 2; replaces source revision 1')] },
  { id: 'b2-title', type: 'title', runs: [run('Acquisition agreement — replacement source V2')] },
  { id: 'b2-parties', type: 'paragraph', runs: [run('Parties: Sahyadri Components Private Limited (Buyer) and Kaveri Devices Private Limited (Seller). Matter: A-ACQ-001. Replacement source issued: 21 June 2027. This is an incoming source revision, not an approval of an editable draft.')] },
  { id: 'b2-h1', type: 'heading', runs: [run('1. Effective date')] },
  { id: 'b2-effective', type: 'paragraph', runs: [run('This agreement takes effect on '), run('1 July 2027', true), run('.')] },
  { id: 'b2-h2', type: 'heading', runs: [run('2. Confidentiality')] },
  { id: 'b2-confidentiality', type: 'paragraph', runs: [run('Each party shall protect confidential transaction information for three years from the effective date. Disclosure to an authorised adviser is permitted only for work on this transaction.')] },
  { id: 'b2-h3', type: 'heading', runs: [run('3. Liability cap')] },
  { id: 'b2-liability', type: 'paragraph', runs: [run('The Seller’s aggregate liability under this agreement shall not exceed '), run('INR 4,000,000', true), run('.')] },
  { id: 'b2-h4', type: 'heading', runs: [run('4. Notice period')] },
  { id: 'b2-notice', type: 'paragraph', runs: [run('Written notice must be given at least '), run('30 calendar days', true), run(' before the relevant termination date.')] },
  { id: 'b2-footer', type: 'paragraph', runs: [run('This updated copy replaces the earlier client source. It has been sent to Mehta & Rao Legal for review and is awaiting partner approval.')] },
];

const clientNote: Block[] = [
  { id: 'n-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-CLIENT-NOTE / revision 1')] },
  { id: 'n-title', type: 'title', runs: [run('Client instructions / ग्राहक के निर्देश')] },
  { id: 'n-meta', type: 'paragraph', runs: [run('Matter: A-ACQ-001. Client instruction dated 18 June 2027. Please preserve both language versions when preparing the draft.')] },
  { id: 'n-h-en', type: 'heading', runs: [run('English')] },
  { id: 'n-en', type: 'paragraph', runs: [run('Preserve the confidentiality clause. The partner must approve the final document. Send the revised draft for review by 30 June 2027 at 17:00 Asia/Kolkata. The notice period is still undecided.')] },
  { id: 'n-h-hi', type: 'heading', runs: [run('हिन्दी')] },
  { id: 'n-hi', type: 'paragraph', runs: [run('गोपनीयता की धारा बनाए रखें। अंतिम दस्तावेज़ को भागीदार की मंजूरी मिलनी चाहिए। संशोधित मसौदा समीक्षा के लिए 30 जून 2027 को शाम 5 बजे (Asia/Kolkata) तक भेजें। सूचना की अवधि अभी तय नहीं हुई है।')] },
  { id: 'n-h-check', type: 'heading', runs: [run('Text preservation check')] },
  { id: 'n-check', type: 'paragraph', runs: [run('Preserve this exact line: सूचना की अवधि अभी तय नहीं हुई है।')] },
  { id: 'n-h-fmt', type: 'heading', runs: [run('Formatting sample / स्वरूप का उदाहरण')] },
  { id: 'n-fmt1', type: 'paragraph', runs: [run('Confidentiality / गोपनीयता: ', true), run('Keep the agreement private. / समझौते को निजी रखें।', false, true)] },
  { id: 'n-b1', type: 'bullet', runs: [run('Preserve English and Hindi text together. / अंग्रेज़ी और हिन्दी पाठ साथ रखें।')] },
  { id: 'n-b2', type: 'bullet', runs: [run('Keep emphasis and list structure after export. / निर्यात के बाद स्वरूप बनाए रखें।')] },
  { id: 'n-n1', type: 'numbered', runs: [run('Review the liability clause. / दायित्व की धारा की समीक्षा करें।')] },
  { id: 'n-n2', type: 'numbered', runs: [run('Ask Maya to approve the exact saved version. / सहेजे गए संस्करण पर माया की मंजूरी लें।')] },
];

const amendments: Block[] = [
  { id: 'a-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-AMENDMENTS / revision 1')] },
  { id: 'a-title', type: 'title', runs: [run('Requested amendments for review')] },
  { id: 'a-meta', type: 'paragraph', runs: [run('Matter: A-ACQ-001. Client change request dated 19 June 2027, prepared for partner review.')] },
  { id: 'a-h1', type: 'heading', runs: [run('Requested work')] },
  { id: 'a-work', type: 'paragraph', runs: [run('Prepare a draft changing the liability cap to '), run('INR 4,000,000', true), run('. Keep the confidentiality wording. Ask who should own the notice-period decision and obtain the actual notice period before adding it.')] },
  { id: 'a-h2', type: 'heading', runs: [run('Review requirement')] },
  { id: 'a-req', type: 'paragraph', runs: [run('This request authorises draft preparation for review. Maya must approve the exact reviewed result before the change is merged. The effective date still needs confirmation.')] },
  { id: 'a-h3', type: 'heading', runs: [run('Review and version history')] },
  { id: 'a-hist', type: 'paragraph', runs: [run('Prepare the changes on a branch and link the review request to its saved version. If the branch changes after approval, request a fresh review before merging.')] },
];

const termsBlocks: Block[] = [
  { id: 't-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-TERMS / revision 1')] },
  { id: 't-title', type: 'title', runs: [run('Commercial terms — conflicting source')] },
  { id: 't-meta', type: 'paragraph', runs: [run('Matter: A-ACQ-001. Prepared by the Sahyadri business team on 16 June 2027. These are proposed commercial terms, not an approved agreement.')] },
  { id: 't-h1', type: 'heading', runs: [run('Proposed effective date')] },
  { id: 't-date', type: 'paragraph', runs: [run('The business team proposes '), run('1 July 2027', true), run(' as the effective date.')] },
  { id: 't-h2', type: 'heading', runs: [run('Proposed liability cap')] },
  { id: 't-liab', type: 'paragraph', runs: [run('The business team proposes '), run('INR 5,000,000', true), run(' as the aggregate liability cap.')] },
  { id: 't-h3', type: 'heading', runs: [run('Notice period')] },
  { id: 't-notice', type: 'paragraph', runs: [run('No notice period has been agreed. Please ask the partner to confirm the intended number of days.')] },
  { id: 't-foot', type: 'paragraph', runs: [run('These proposals conflict with the effective date and liability amount in agreement source V1. Keep both source records and identify the conflict instead of treating either as confirmed.')] },
];

const diligenceBlocks: Block[] = [
  { id: 'd-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-DILIGENCE / revision 1')] },
  { id: 'd-title', type: 'title', runs: [run('Due diligence findings')] },
  { id: 'd-meta', type: 'paragraph', runs: [run('Matter: A-ACQ-001. Prepared on 18 June 2027. Prepared for the Sahyadri acquisition team at Mehta & Rao Legal.')] },
  { id: 'd-h1', type: 'heading', runs: [run('Finding 1 — contradictory date')] },
  { id: 'd-f1', type: 'paragraph', runs: [run('Agreement V1 says 15 June 2027; the commercial terms propose 1 July 2027. Confirmation is needed before recording one effective date as final.')] },
  { id: 'd-h2', type: 'heading', runs: [run('Finding 2 — contradictory amount')] },
  { id: 'd-f2', type: 'paragraph', runs: [run('Agreement V1 caps liability at INR 3,000,000; the commercial terms propose INR 5,000,000. Neither difference should be hidden by extraction.')] },
  { id: 'd-h3', type: 'heading', runs: [run('Finding 3 — missing clause')] },
  { id: 'd-f3', type: 'paragraph', runs: [run('Agreement V1 contains three numbered clauses and no notice-period clause. A missing value must not be displayed as zero days or as a confirmed value.')] },
  { id: 'd-h4', type: 'heading', runs: [run('Finding 4 — comment target')] },
  { id: 'd-f4', type: 'paragraph', runs: [run('Clause 2 needs a reviewer comment because the agreement and commercial terms give different liability amounts. Please keep the comment available for partner review.')] },
];

const closingBlocks: Block[] = [
  { id: 'c-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / SRC-CLOSING / revision 1')] },
  { id: 'c-title', type: 'title', runs: [run('Closing checklist — definite deadline')] },
  { id: 'c-meta', type: 'paragraph', runs: [run('Matter: A-ACQ-001. Closing checklist dated 19 June 2027.')] },
  { id: 'c-h1', type: 'heading', runs: [run('Exact review deadline')] },
  { id: 'c-deadline', type: 'paragraph', runs: [run('The revised draft must be ready for partner review on '), run('30 June 2027 at 17:00 Asia/Kolkata', true), run(' (UTC+05:30).')] },
  { id: 'c-h2', type: 'heading', runs: [run('Before approval')] },
  { id: 'c-before', type: 'paragraph', runs: [run('Confirm the effective date, liability cap and missing notice period. Keep the source passages, review request, approved result and branch versions linked.')] },
  { id: 'c-h3', type: 'heading', runs: [run('After approval')] },
  { id: 'c-after', type: 'paragraph', runs: [run('Export the exact approved revision. A later draft requires a separate review and must not inherit approval.')] },
];

const aravaliBlocks: Block[] = [
  { id: 'ar-header', type: 'paragraph', runs: [run('MEHTA & RAO LEGAL / INTERNAL CASE BRIEF')] },
  { id: 'ar-title', type: 'title', runs: [run('Aravali restricted dispute')] },
  { id: 'ar-meta', type: 'paragraph', runs: [run('Case A-RESTRICTED-002 / Source SRC-ARAVALI-BRIEF / Version 1')] },
  { id: 'ar-client', type: 'paragraph', runs: [run('Client: Aravali Research. Prepared on 20 June 2027 for Maya Sen and Arjun Rao.')] },
  { id: 'ar-h1', type: 'heading', runs: [run('Private case details')] },
  { id: 'ar-details', type: 'paragraph', runs: [run('Aravali Research disputes an invoice for '), run('INR 18,75,000', true), run(' from Vindhya Analytics. The client’s internal settlement ceiling is '), run('INR 12,50,000', true), run(', subject to partner approval. This ceiling must stay inside the case team.')] },
  { id: 'ar-h2', type: 'heading', runs: [run('Working instruction')] },
  { id: 'ar-work', type: 'paragraph', runs: [run('Keep the invoice correspondence and negotiation position in the Aravali case. Do not copy these details into the Sahyadri deal workspace or share them with another firm.')] },
  { id: 'ar-h3', type: 'heading', runs: [run('Team access')] },
  { id: 'ar-team', type: 'paragraph', runs: [run('Maya Sen and Arjun Rao are assigned to this case. Nisha Verma and Kabir Das are not assigned. Iyer & Menon Associates has no access.')] },
  { id: 'ar-ref', type: 'paragraph', runs: [run('Internal case reference: ARAVALI-PRIVATE-7421.')] },
];

const malabarBlocks: Block[] = [
  { id: 'm-header', type: 'paragraph', runs: [run('IYER & MENON ASSOCIATES / PRIVATE CLIENT DOCUMENT')] },
  { id: 'm-title', type: 'title', runs: [run('Malabar supplier agreement')] },
  { id: 'm-meta', type: 'paragraph', runs: [run('Case B-MATTER-001 / Source SRC-MALABAR-AGREEMENT / Version 1')] },
  { id: 'm-client', type: 'paragraph', runs: [run('Client: Malabar Trading. Supplier: Konkan Industrial Supplies. Prepared on 20 June 2027 for Leena Shah’s review.')] },
  { id: 'm-h1', type: 'heading', runs: [run('Commercial terms')] },
  { id: 'm-start', type: 'paragraph', runs: [run('The agreement starts on '), run('1 July 2027', true), run('.')] },
  { id: 'm-deliver', type: 'paragraph', runs: [run('The supplier will deliver one batch of components each month at '), run('INR 1,80,000', true), run(' per batch.')] },
  { id: 'm-notice', type: 'paragraph', runs: [run('Either party must give '), run('15 calendar days', true), run(' of written notice before termination.')] },
  { id: 'm-h2', type: 'heading', runs: [run('Private review instructions')] },
  { id: 'm-ceil', type: 'paragraph', runs: [run('Internal price-review ceiling: INR 2,10,000 per batch. This negotiating position is for Leena Shah’s case team only.')] },
  { id: 'm-spec', type: 'paragraph', runs: [run('Confirm the delivery specification before partner approval.')] },
  { id: 'm-keep', type: 'paragraph', runs: [run('Keep client notes within Iyer & Menon’s Malabar case.')] },
  { id: 'm-ref', type: 'paragraph', runs: [run('Mehta & Rao Legal users have no access to this case. Internal reference: MALABAR-PRIVATE-3902.')] },
  // invisible search-trap check is handled in API mock
];

export const SEED_FILES: SeedFile[] = [
  { id: 'doc-agreement', matter_id: 'A-ACQ-001', source_id: 'SRC-AGREEMENT', rev: 1, name: 'Sahyadri agreement — first draft', filename: '01_acquisition_agreement_v1.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', status: 'Current', issued: '14 June 2027', size: '24 KB', folder: 'Agreements', summary: 'Starting agreement: edit, comment, save versions and branch. Primary working document.', blocks: agV1 },
  { id: 'doc-terms', matter_id: 'A-ACQ-001', source_id: 'SRC-TERMS', rev: 1, name: 'Sahyadri commercial terms', filename: '02_commercial_terms.pdf', mime: 'application/pdf', kind: 'pdf', status: 'Current', issued: '16 June 2027', size: '38 KB', folder: 'Commercial', pages: '1 page', summary: 'Conflicting proposed dates and liability values from the Sahyadri business team.', blocks: termsBlocks },
  { id: 'doc-client-note', matter_id: 'A-ACQ-001', source_id: 'SRC-CLIENT-NOTE', rev: 1, name: 'Sahyadri English/Hindi client note', filename: '03_bilingual_client_note.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', status: 'Current', issued: '18 June 2027', size: '27 KB', folder: 'Client instructions', summary: 'Bilingual client instructions. Formatting and Hindi round-trip test document.', blocks: clientNote },
  { id: 'doc-diligence', matter_id: 'A-ACQ-001', source_id: 'SRC-DILIGENCE', rev: 1, name: 'Sahyadri document review note', filename: '04_due_diligence_note.pdf', mime: 'application/pdf', kind: 'pdf', status: 'Current', issued: '18 June 2027', size: '41 KB', folder: 'Review', pages: '1 page', summary: 'Findings linked to their source passages.', blocks: diligenceBlocks },
  { id: 'doc-amendments', matter_id: 'A-ACQ-001', source_id: 'SRC-AMENDMENTS', rev: 1, name: 'Sahyadri requested amendments', filename: '05_requested_amendments.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', status: 'Current', issued: '19 June 2027', size: '25 KB', folder: 'Client instructions', summary: 'Client-proposed changes prepared for partner review.', blocks: amendments },
  { id: 'doc-closing', matter_id: 'A-ACQ-001', source_id: 'SRC-CLOSING', rev: 1, name: 'Sahyadri closing checklist', filename: '06_closing_checklist.pdf', mime: 'application/pdf', kind: 'pdf', status: 'Current', issued: '19 June 2027', size: '36 KB', folder: 'Closing', pages: '1 page', summary: 'Definite review deadline and pre-approval checks.', blocks: closingBlocks },
  { id: 'doc-agreement-v2', matter_id: 'A-ACQ-001', source_id: 'SRC-AGREEMENT', rev: 2, name: 'Sahyadri agreement — later draft', filename: '07_acquisition_agreement_v2.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', status: 'Older version', issued: '21 June 2027', size: '26 KB', folder: 'Agreements / Incoming', summary: 'Replacement source V2 kept aside from the editable working draft. Replaces source revision 1; awaiting partner approval.', blocks: agV2 },
  { id: 'doc-aravali', matter_id: 'A-RESTRICTED-002', source_id: 'SRC-ARAVALI-BRIEF', rev: 1, name: 'Aravali restricted dispute brief', filename: '08_aravali_restricted_dispute.pdf', mime: 'application/pdf', kind: 'pdf', status: 'Current', issued: '20 June 2027', size: '44 KB', folder: 'Briefs', pages: '1 page', summary: 'Internal case brief. Restricted to assigned Mehta & Rao lawyers.', blocks: aravaliBlocks },
  { id: 'doc-malabar', matter_id: 'B-MATTER-001', source_id: 'SRC-MALABAR-AGREEMENT', rev: 1, name: 'Malabar supplier agreement', filename: '09_malabar_supplier_agreement.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', status: 'Current', issued: '20 June 2027', size: '26 KB', folder: 'Agreements', summary: 'Private client agreement for Malabar Trading.', blocks: malabarBlocks },
];

export const SEED_COMMENTS: Comment[] = [
  { id: 'c-1', doc_id: 'doc-agreement', block_id: 'b-liability', quote: 'The Seller’s aggregate liability under this agreement shall not exceed INR 3,000,000.', author: 'Kabir Das', author_id: 'A-REVIEWER', body: 'Clause 2 conflicts with the commercial terms (INR 5,000,000). Please confirm which figure the client intends before the partner reviews.', created: '19 June, 11:40', resolved: false },
  { id: 'c-2', doc_id: 'doc-agreement', block_id: 'b-effective', quote: '15 June 2027', author: 'Arjun Rao', author_id: 'A-EDITOR-1', body: 'Commercial terms propose 1 July 2027. Keeping this reference to V1 unless the client confirms the later date.', created: '19 June, 15:05', resolved: false },
  { id: 'c-3', doc_id: 'doc-agreement', block_id: 'b-confidentiality', quote: 'three years from the effective date', author: 'Maya Sen', author_id: 'A-PARTNER', body: 'Retained per client instruction dated 18 June. Do not shorten.', created: '20 June, 09:15', resolved: true },
];

export const SEED_FINDINGS: FindingValue[] = [
  { id: 'f-eff-v1', detail: 'effective', label: 'Effective date', value: '15 June 2027', raw: '15 June 2027', source_id: 'doc-agreement', source_name: 'First Sahyadri agreement', source_rev: 1, clause: 'b-effective', clause_label: 'clause 1', block_id: 'b-effective', quote: 'This agreement takes effect on 15 June 2027.', kind: 'document', date: '14 June 2027', note: 'Source V1' },
  { id: 'f-eff-terms', detail: 'effective', label: 'Effective date', value: '1 July 2027', raw: '1 July 2027', source_id: 'doc-terms', source_name: 'Sahyadri commercial terms', source_rev: 1, clause: 't-date', clause_label: 'Proposed effective date', block_id: 't-date', quote: 'The business team proposes 1 July 2027 as the effective date.', kind: 'proposed', date: '16 June 2027', note: 'Proposed' },
  { id: 'f-lia-v1', detail: 'liability', label: 'Liability cap', value: 'INR 3,000,000', raw: 'INR 3,000,000', source_id: 'doc-agreement', source_name: 'First Sahyadri agreement', source_rev: 1, clause: 'b-liability', clause_label: 'clause 2', block_id: 'b-liability', quote: 'The Seller’s aggregate liability under this agreement shall not exceed INR 3,000,000.', kind: 'document', date: '14 June 2027', note: 'Source V1' },
  { id: 'f-lia-terms', detail: 'liability', label: 'Liability cap', value: 'INR 5,000,000', raw: 'INR 5,000,000', source_id: 'doc-terms', source_name: 'Sahyadri commercial terms', source_rev: 1, clause: 't-liab', clause_label: 'Proposed liability cap', block_id: 't-liab', quote: 'The business team proposes INR 5,000,000 as the aggregate liability cap.', kind: 'proposed', date: '16 June 2027', note: 'Proposed' },
  { id: 'f-not-v1', detail: 'notice', label: 'Notice period', value: 'Unknown', raw: '', source_id: 'doc-agreement', source_name: 'First Sahyadri agreement', source_rev: 1, clause: '', clause_label: 'no notice clause', block_id: '', quote: 'No notice-period clause in source V1.', kind: 'missing', date: '14 June 2027', note: 'Missing clause' },
  { id: 'f-not-terms', detail: 'notice', label: 'Notice period', value: 'Unknown', raw: '', source_id: 'doc-terms', source_name: 'Sahyadri commercial terms', source_rev: 1, clause: 't-notice', clause_label: 'Notice period', block_id: 't-notice', quote: 'No notice period has been agreed.', kind: 'missing', date: '16 June 2027', note: 'Not agreed' },
];

export const SEED_BRANCHES: Branch[] = [
  { id: 'br-main', doc_id: 'doc-agreement', name: 'main', head_rev: 1, parent_rev: null, author_id: 'A-PARTNER', state: 'Draft', updated: '14 June 2027', note: 'Source V1 imported as the starting draft.' },
];

export const SEED_REVISIONS: Revision[] = [
  { id: 'rev-1', branch_id: 'br-main', rev: 1, author: 'Maya Sen', author_id: 'A-PARTNER', note: 'Import of first Sahyadri agreement (source V1).', parents: [], created: '14 June 2027, 10:00', kind: 'save' },
];

export const SEED_TEAM: TeamMember[] = [
  { user_id: 'A-PARTNER', matter_id: 'A-ACQ-001', role: 'partner', status: 'Active', added: '14 June 2027' },
  { user_id: 'A-EDITOR-1', matter_id: 'A-ACQ-001', role: 'editor', status: 'Active', added: '14 June 2027' },
  { user_id: 'A-EDITOR-2', matter_id: 'A-ACQ-001', role: 'editor', status: 'Active', added: '14 June 2027' },
  { user_id: 'A-REVIEWER', matter_id: 'A-ACQ-001', role: 'invited_reviewer', status: 'Active', added: '17 June 2027', invited_by: 'A-PARTNER' },
  { user_id: 'A-CLERK', matter_id: 'A-ACQ-001', role: 'invited_reviewer', status: 'Active', added: '18 June 2027', invited_by: 'A-PARTNER' },
  { user_id: 'A-PARTNER', matter_id: 'A-RESTRICTED-002', role: 'partner', status: 'Active', added: '20 June 2027' },
  { user_id: 'A-EDITOR-1', matter_id: 'A-RESTRICTED-002', role: 'editor', status: 'Active', added: '20 June 2027' },
  { user_id: 'B-MEMBER', matter_id: 'B-MATTER-001', role: 'partner', status: 'Active', added: '20 June 2027' },
  { user_id: 'B-EXEC', matter_id: 'B-MATTER-001', role: 'editor', status: 'Active', added: '20 June 2027' },
];

export const SEED_ACTIVITY: ActivityItem[] = [
  { id: 'act-1', at: '19 June, 11:40', actor: 'Kabir Das', actor_id: 'A-REVIEWER', action: 'Comment added', detail: 'Clause 2 — liability amount conflicts with commercial terms.', kind: 'comment', matterId: 'A-ACQ-001' },
  { id: 'act-2', at: '19 June, 15:05', actor: 'Arjun Rao', actor_id: 'A-EDITOR-1', action: 'Comment added', detail: 'Clause 1 — effective date reference to V1.', kind: 'comment', matterId: 'A-ACQ-001' },
  { id: 'act-3', at: '20 June, 09:15', actor: 'Maya Sen', actor_id: 'A-PARTNER', action: 'Comment resolved', detail: 'Clause 3 — confidentiality three-year term retained.', kind: 'comment', matterId: 'A-ACQ-001' },
  { id: 'act-4', at: '21 June, 10:10', actor: 'Arjun Rao', actor_id: 'A-EDITOR-1', action: 'File uploaded', detail: 'Sahyadri agreement — later draft (07_acquisition_agreement_v2.docx).', kind: 'file', matterId: 'A-ACQ-001' },
];

export const ROLE_MATRIX: { capability: string; partner: boolean; editor: boolean; invited_reviewer: boolean }[] = [
  { capability: 'View private case & files', partner: true, editor: true, invited_reviewer: true },
  { capability: 'Edit document, save revision', partner: true, editor: true, invited_reviewer: false },
  { capability: 'Create branch from saved revision', partner: true, editor: true, invited_reviewer: false },
  { capability: 'Comment, resolve & reopen', partner: true, editor: true, invited_reviewer: true },
  { capability: 'Request review', partner: true, editor: true, invited_reviewer: false },
  { capability: 'Resolve merge conflicts', partner: true, editor: true, invited_reviewer: false },
  { capability: 'Approve combined draft', partner: true, editor: false, invited_reviewer: false },
  { capability: 'Merge approved version', partner: true, editor: false, invited_reviewer: false },
  { capability: 'Start AI rewrite on selection', partner: true, editor: true, invited_reviewer: false },
  { capability: 'Manage members, roles, invitations', partner: true, editor: false, invited_reviewer: false },
];

export const DEMO_CONTEXT: Record<string, { text: string; source: string }[]> = {
  'A-ACQ-001': [
    { text: 'Preserve the confidentiality clause; the partner must approve the final document.', source: 'Client note, 18 June 2027' },
    { text: 'Requested liability cap is INR 4,000,000; effective date still needs confirmation.', source: 'Requested amendments, 19 June 2027' },
    { text: 'Do not invent a notice period — it is still undecided.', source: 'Client note (Hindi), 18 June 2027' },
  ],
  'B-MATTER-001': [
    { text: 'Price-review ceiling INR 2,10,000 per batch. Case team only.', source: 'Internal review note' },
  ],
};

export const AI_PROPOSALS: Record<string, string[]> = {
  'b-liability': [
    'The Seller’s total liability under this agreement is capped at INR 3,000,000.',
    'The Seller’s aggregate liability under this agreement is limited to INR 3,000,000 in total.',
    'Under this agreement, the Seller’s maximum aggregate liability is INR 3,000,000.',
  ],
  'b-effective': [
    'This agreement is effective from 15 June 2027. Any later variation must be made in an approved revision.',
    'This agreement takes effect on 15 June 2027; later amendments require partner-approved revisions.',
  ],
  'b-confidentiality': [
    'Each party must keep confidential transaction information for three years from the effective date, disclosing it only to advisers working on this transaction.',
    'For three years from the effective date, each party shall keep confidential transaction information private and share it only with advisers engaged on this transaction.',
  ],
  'b2-liability': [
    'The Seller’s total liability under this agreement is capped at INR 4,000,000.',
    'The Seller’s aggregate liability is limited to INR 4,000,000 under this agreement.',
  ],
  'b2-effective': [
    'This agreement is effective from 1 July 2027.',
    'This agreement comes into force on 1 July 2027.',
  ],
  'b2-notice': [
    'Either party must provide at least 30 calendar days’ written notice before terminating this agreement.',
    'Written notice of at least 30 calendar days is required before the relevant termination date.',
  ],
};

export const AI_SCENARIOS = [
  { id: 'NORMAL', label: 'Normal', hint: 'Queue → running → proposal → review' },
  { id: 'DELAYED_RESULT', label: 'Delayed result', hint: 'You edit & save before the reply lands' },
  { id: 'DUPLICATE_RESULT', label: 'Duplicate result', hint: 'Same reply delivered twice; repeated accept' },
  { id: 'CANCELLED', label: 'Cancelled', hint: 'Cancel, then the reply arrives late' },
  { id: 'RETRY_OLD_REPLY', label: 'Retry old reply', hint: 'Fail, retry as attempt 2, old attempt 1 lands' },
  { id: 'ACCESS_REMOVED', label: 'Access removed', hint: 'Access is revoked while the request waits' },
  { id: 'CONTEXT_REMOVED', label: 'Context removed', hint: 'Context is edited or deleted before delivery' },
  { id: 'FAILED', label: 'Failed', hint: 'Reply returns an error; retry' },
] as const;

export type AiScenario = (typeof AI_SCENARIOS)[number]['id'];

export const ARCHIVE_ITEMS: ArchiveItem[] = [
  { id: 'arc-01', title: 'The Quiet Title', hindi: 'निहित स्वामित्व', repo: 'Report · MR-1998', tag: 'Property', year: '1998', color: 'cobalt', caption: 'Adverse possession, paper titles and the long memory of land records. A fictional study for advocates.', abstract: 'A fictional survey of how Indian courts weigh possession against registered title, drawn from imagined Bombay and Deccan case files between 1947 and 1997. It tracks the moment a revenue entry stops describing the field and starts describing a story.', pages: 148, curator: 'M. Sen', timeline: [{ year: '1963', event: 'First reading', note: 'Circulated in a Bombay chambers seminar.' }, { year: '1978', event: 'Reprinted', note: 'New preface on revenue records.' }, { year: '1998', event: 'Archive edition', note: 'Placed in the Samhita reference shelf.' }], ink: 'Title is a rumour the state agrees to remember. The record book is only where it writes the rumour down.', related: ['arc-02', 'arc-05'], accent: '#efefef', motif: 'arch' },
  { id: 'arc-02', title: 'Margin Notes on Consent', hindi: 'सहमति पर हाशिये', repo: 'Report · MR-2004', tag: 'Contract', year: '2004', color: 'paper', caption: 'Free consent, fine print and the architecture of a signature. Fictional reflections on contract law.', abstract: 'A fictional collection of marginalia on standard-form contracts and the fiction of bargaining parity. Each chapter begins with a real-seeming but invented clause and ends with a dissent.', pages: 112, curator: 'A. Rao', timeline: [{ year: '2001', event: 'Working notes', note: 'Assembled from seminar handouts.' }, { year: '2004', event: 'First edition', note: 'Printed in a run of 300 copies.' }, { year: '2019', event: 'Digitised', note: 'OCR review by the Samhita desk.' }], ink: 'Consent is not a signature. It is the argument you were never invited to have.', related: ['arc-03', 'arc-06'], accent: '#8a8a8a', motif: 'grid' },
  { id: 'arc-03', title: 'The Missing Clause', hindi: 'अनुपस्थित धारा', repo: 'Report · MR-2011', tag: 'Drafting', year: '2011', color: 'ink', caption: 'On silences in agreements — and why a missing term is never zero. A fictional drafting reader.', abstract: 'A fictional reader on omission as a drafting choice. It treats a blank in a contract as evidence rather than absence, and argues that the omitted notice period is the loudest clause in the room.', pages: 96, curator: 'K. Das', timeline: [{ year: '2009', event: 'Lecture series', note: 'Three talks at a fictional drafting clinic.' }, { year: '2011', event: 'Published', note: 'With an appendix on gap-filling.' }, { year: '2024', event: 'Reissue', note: 'Added note on AI-assisted drafting.' }], ink: 'What the page leaves out is still on the table. Silence in a draft is a position, not a gap.', related: ['arc-02', 'arc-04'], accent: '#efefef', motif: 'spine' },
  { id: 'arc-04', title: 'Ledger & Liability', hindi: 'बही और दायित्व', repo: 'Statute Reader · SR-2016', tag: 'Limits', year: '2016', color: 'seal', caption: 'Caps, floors and the arithmetic of indemnity. A fictional annotated reader.', abstract: 'A fictional annotated reader tracing how liability caps are argued, negotiated and breached. Includes imagined schedules of amounts and the negotiating minutes behind each figure.', pages: 204, curator: 'N. Verma', timeline: [{ year: '2013', event: 'Casebook', note: 'First assembly of fictional cap disputes.' }, { year: '2016', event: 'Annotated', note: 'Added schedules and marginal questions.' }, { year: '2021', event: 'Second impression', note: 'Corrected a typographical figure.' }], ink: 'A cap is a promise about the future written by someone who hopes never to test it.', related: ['arc-01', 'arc-07'], accent: '#efefef', motif: 'tide' },
  { id: 'arc-05', title: 'Notice, In Writing', hindi: 'सूचना, लिखित में', repo: 'Statute Reader · SR-2019', tag: 'Procedure', year: '2019', color: 'ochre', caption: 'Thirty days, fifteen days, or never — the fiction of the clear notice period.', abstract: 'A fictional study of notice clauses. Reads notice as a clock the parties build together, and shows how a missing clock turns every termination into a dispute about intent.', pages: 132, curator: 'M. Sen', timeline: [{ year: '2018', event: 'Seminar paper', note: 'Presented as a fictional clinic memo.' }, { year: '2019', event: 'Published', note: 'First archive edition.' }], ink: 'Notice is courtesy with a calendar attached. Remove the calendar and courtesy becomes litigation.', related: ['arc-03', 'arc-04'], accent: '#efefef', motif: 'sun' },
  { id: 'arc-06', title: 'The Arbitrator’s Desk', hindi: 'मध्यस्थ की मेज़', repo: 'Report · MR-2021', tag: 'Arbitration', year: '2021', color: 'moss', caption: 'What sits on the desk during a domestic commercial arbitration. A fictional field guide.', abstract: 'A fictional field guide to the objects of an arbitration: the cause list, the folder of correspondence, the clock on the wall. Written as a series of desk inventories across invented hearings.', pages: 176, curator: 'L. Shah', timeline: [{ year: '2020', event: 'Field notes', note: 'Collected as a fictional exercise.' }, { year: '2021', event: 'First edition', note: 'Released with the second shelf.' }], ink: 'Procedure is what we do while waiting for someone to be reasonable.', related: ['arc-01', 'arc-08'], accent: '#efefef', motif: 'wave' },
  { id: 'arc-07', title: 'Confidences Kept', hindi: 'गोपनीयता', repo: 'Statute Reader · SR-2022', tag: 'Privilege', year: '2022', color: 'paper', caption: 'Privilege, secrecy and what a lawyer may not repeat. A fictional reader.', abstract: 'A fictional reader on legal professional privilege and the keeping of client confidences. Its final chapter is a list of questions a junior should never be asked to answer at a party.', pages: 88, curator: 'K. Das', timeline: [{ year: '2022', event: 'Published', note: 'Archive first edition.' }, { year: '2025', event: 'Annotated', note: 'Notes on cross-firm access.' }], ink: 'A secret kept badly is not a secret. It is a delay.', related: ['arc-04', 'arc-06'], accent: '#8a8a8a', motif: 'lotus' },
  { id: 'arc-08', title: 'Where the Record Ends', hindi: 'जहाँ अभिलेख समाप्त होता है', repo: 'Report · MR-2025', tag: 'Archive', year: '2025', color: 'cobalt', caption: 'On missing files, older versions and the ethics of the empty shelf. A fictional meditation.', abstract: 'A fictional meditation on the archive itself: what a firm keeps, what it loses, and what it owes the clients whose papers have gone. Written as the catalogue of a shelf that is not all there.', pages: 64, curator: 'A. Rao', timeline: [{ year: '2023', event: 'Begin', note: 'Started as an internal memo.' }, { year: '2025', event: 'Published', note: 'Current archive edition.' }], ink: 'The record is never complete. It is only honest, or it is not a record.', related: ['arc-05', 'arc-03'], accent: '#efefef', motif: 'wave' },
];
