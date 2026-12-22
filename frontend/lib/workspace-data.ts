// Curated demo intelligence for the Updates home and Matter Information tab.
// All matters, people, news items and public updates here are fictional.

export type Milestone = {
  id: string;
  label: string;
  ownerRole: 'partner' | 'editor' | 'invited_reviewer' | 'clerk';
  /** 0 = not started, 1 = in progress, 2 = done */
  state: 0 | 1 | 2;
  weight?: number;
  note?: string;
};

export type TaskMeta = {
  matterId: string;
  title: string;
  category: string;
  due: string;
  priority: 'High' | 'Medium' | 'Normal';
  focus: string;
  milestones: Milestone[];
  memberFocus: Record<string, string>;
  brief: { heading: string; body: string }[];
  facts: { label: string; value: string; tone?: 'ok' | 'warn' | 'neutral' }[];
  openIssues: string[];
};

export type NewsItem = {
  id: string;
  date: string;
  source: string;
  kind: 'Filing' | 'Regulatory' | 'Court' | 'Market' | 'Press' | 'Client';
  headline: string;
  summary: string;
  why: string;
  url?: string;
};

export const TASK_META: Record<string, TaskMeta> = {
  'A-ACQ-001': {
    matterId: 'A-ACQ-001',
    title: 'Sahyadri acquisition',
    category: 'M&A · Share purchase',
    due: '30 June 2027 · 17:00 IST',
    priority: 'High',
    focus: 'Reconcile liability cap and notice period, then send the reviewed draft to Maya for partner approval before the 30 June deadline.',
    milestones: [
      { id: 'm1', label: 'Conflict check & due diligence', ownerRole: 'editor', state: 2, weight: 1, note: 'Findings logged against source passages' },
      { id: 'm2', label: 'Client instructions captured (English & Hindi)', ownerRole: 'clerk', state: 2, weight: 1, note: '18 June client note imported' },
      { id: 'm3', label: 'First draft of acquisition agreement', ownerRole: 'editor', state: 2, weight: 1, note: 'Source V1 imported as main r1' },
      { id: 'm4', label: 'Commercial terms reconciliation', ownerRole: 'editor', state: 2, weight: 1, note: 'Conflicting date and cap identified' },
      { id: 'm5', label: 'Liability & notice clause drafting', ownerRole: 'editor', state: 1, weight: 1.2, note: 'Cap proposed at INR 4,000,000; notice period still undecided' },
      { id: 'm6', label: 'Reviewer comments resolved', ownerRole: 'invited_reviewer', state: 1, weight: 1, note: '1 open comment on liability clause' },
      { id: 'm7', label: 'Partner approval of combined draft', ownerRole: 'partner', state: 0, weight: 1, note: 'Awaiting reviewed branch from editors' },
      { id: 'm8', label: 'Closing checklist & execution', ownerRole: 'partner', state: 0, weight: 0.8, note: 'Signing scheduled after approval' },
    ],
    memberFocus: {
      'A-PARTNER': 'Approval gate · confidentiality term retained',
      'A-EDITOR-1': 'Drafting liability cap & notice clause',
      'A-EDITOR-2': 'Reviewer comments and effective-date conflict',
      'A-REVIEWER': 'Specialist review of liability clause',
      'A-CLERK': 'File index & hearing-date diary',
    },
    brief: [
      { heading: 'Transaction', body: 'Sahyadri Components Private Limited (Buyer) is acquiring Kaveri Devices Private Limited (Seller). Mehta & Rao Legal acts for Sahyadri. The working document is the acquisition agreement imported as source V1; a replacement source V2 arrived on 21 June and is held aside pending partner approval.' },
      { heading: 'Current posture', body: 'The business team proposed a later effective date (1 July 2027) and a higher liability cap (INR 5,000,000) than the V1 agreement (15 June 2027 / INR 3,000,000). Client amendments ask for a cap of INR 4,000,000, preserve the three-year confidentiality term and leave the notice period undecided.' },
      { heading: 'What needs attention', body: 'The liability figure and notice period remain open. Nothing should be recorded as final until the partner approves the combined draft; the 30 June 17:00 IST review deadline is the controlling date.' },
    ],
    facts: [
      { label: 'Client', value: 'Sahyadri Components Pvt Ltd' },
      { label: 'Counterparty', value: 'Kaveri Devices Pvt Ltd' },
      { label: 'Working source', value: 'SRC-AGREEMENT r1', tone: 'ok' },
      { label: 'Later source', value: 'SRC-AGREEMENT r2 (held aside)', tone: 'warn' },
      { label: 'Effective date', value: 'Conflicting: 15 June vs 1 July' , tone: 'warn' },
      { label: 'Liability cap', value: 'Conflicting: INR 3M / 4M / 5M', tone: 'warn' },
      { label: 'Confidentiality', value: '3 years from effective date', tone: 'ok' },
      { label: 'Notice period', value: 'Not yet agreed', tone: 'warn' },
    ],
    openIssues: [
      'Confirm whether the effective date in source V2 (1 July 2027) supersedes V1.',
      'Fix the liability cap at the client-requested INR 4,000,000 only after partner approval.',
      'Obtain the intended notice period from the client — do not draft a default.',
    ],
  },
  'A-RESTRICTED-002': {
    matterId: 'A-RESTRICTED-002',
    title: 'Restricted review',
    category: 'Dispute · Invoice negotiation',
    due: '28 June 2027',
    priority: 'Medium',
    focus: 'Prepare the invoice position note for Aravali Research and keep the matter limited to the assigned Mehta & Rao lawyers.',
    milestones: [
      { id: 'r1', label: 'Brief intake & conflict check', ownerRole: 'partner', state: 2, weight: 1 },
      { id: 'r2', label: 'Invoice reconciliation', ownerRole: 'editor', state: 1, weight: 1.2, note: 'Outstanding invoices under review' },
      { id: 'r3', label: 'Negotiation note', ownerRole: 'editor', state: 0, weight: 1 },
      { id: 'r4', label: 'Partner sign-off', ownerRole: 'partner', state: 0, weight: 1 },
    ],
    memberFocus: {
      'A-PARTNER': 'Matter supervision · restricted access list',
      'A-EDITOR-1': 'Invoice reconciliation and position note',
    },
    brief: [
      { heading: 'Matter', body: 'Restricted dispute between Aravali Research and Vindhya Analytics over unpaid invoices. The brief is limited to explicitly assigned lawyers at Mehta & Rao Legal.' },
      { heading: 'Current posture', body: 'Invoice schedules have been collated; the negotiation position note is still being drafted. Access should not be widened beyond the two assigned lawyers.' },
    ],
    facts: [
      { label: 'Client', value: 'Aravali Research' },
      { label: 'Counterparty', value: 'Vindhya Analytics' },
      { label: 'Visibility', value: 'Restricted to 2 lawyers', tone: 'warn' },
      { label: 'Brief', value: 'SRC-ARAVALI-BRIEF r1', tone: 'ok' },
    ],
    openIssues: ['Reconcile disputed invoices against the contract.', 'Keep all files inside the restricted matter.'],
  },
  'B-MATTER-001': {
    matterId: 'B-MATTER-001',
    title: 'Separate supplier matter',
    category: 'Dispute · Supplier agreement',
    due: '25 June 2027',
    priority: 'High',
    focus: 'Review the Malabar supplier agreement delivery specification and price-review ceiling before partner approval.',
    milestones: [
      { id: 's1', label: 'Agreement intake', ownerRole: 'partner', state: 2, weight: 1 },
      { id: 's2', label: 'Delivery specification check', ownerRole: 'editor', state: 1, weight: 1.2, note: 'Confirm specification before approval' },
      { id: 's3', label: 'Price-review position', ownerRole: 'editor', state: 1, weight: 1 },
      { id: 's4', label: 'Partner approval', ownerRole: 'partner', state: 0, weight: 1 },
    ],
    memberFocus: {
      'B-MEMBER': 'Partner approval · Malabar client contact',
      'B-EXEC': 'Delivery specification and price-review position',
    },
    brief: [
      { heading: 'Matter', body: 'Private supplier dispute for Malabar Trading at Iyer & Menon Associates. The batch price and delivery specification are the two open commercial points.' },
      { heading: 'Current posture', body: 'Private to Iyer & Menon; Mehta & Rao lawyers have no access. Price-review ceiling and delivery specification still need confirmation before partner approval.' },
    ],
    facts: [
      { label: 'Client', value: 'Malabar Trading' },
      { label: 'Firm', value: 'Iyer & Menon Associates' },
      { label: 'Batch price', value: 'INR 1,80,000 per batch' },
      { label: 'Notice period', value: '15 calendar days', tone: 'ok' },
    ],
    openIssues: ['Confirm delivery specification.', 'Decide final price position within the internal review ceiling.'],
  },
};

export const NEWS: Record<string, NewsItem[]> = {
  'A-ACQ-001': [
    {
      id: 'n1', date: '21 June 2027', source: 'Business Wire India', kind: 'Market',
      headline: 'Sahyadri Components moves closer to acquiring Kaveri Devices',
      summary: 'Sahyadri Components has filed a revised transaction note for its proposed acquisition of Kaveri Devices, people familiar with the process said. The companies have been in exclusive negotiations since early June.',
      why: 'Confirms the counterparties and deal structure used in the working draft.',
    },
    {
      id: 'n2', date: '20 June 2027', source: 'The Financial Ledger', kind: 'Press',
      headline: 'Liability cap emerges as key sticking point in Kaveri deal',
      summary: 'Negotiators are weighing a seller liability cap between INR 3 million and INR 5 million, three people briefed on the talks said. The buyer’s business team is pushing for a later effective date of 1 July.',
      why: 'Matches the conflicting figures in the commercial terms and amendment note.',
    },
    {
      id: 'n3', date: '19 June 2027', source: 'Regulatory Bulletin', kind: 'Regulatory',
      headline: 'Competition authority lists Sahyadri–Kaveri combination for fast-track review',
      summary: 'The proposed combination has been placed on the ordinary review list with no prima facie concerns raised at the first stage.',
      why: 'No condition precedent in the draft appears to require a longer regulatory outside date.',
    },
    {
      id: 'n4', date: '18 June 2027', source: 'Client communication', kind: 'Client',
      headline: 'Sahyadri sends bilingual instructions and revised amendment request',
      summary: 'The client asked the firm to preserve the confidentiality clause and obtain partner approval of the exact document version before any change is merged. The notice period remains undecided.',
      why: 'Directly frames the drafting constraints recorded in the client note and amendments.',
    },
    {
      id: 'n5', date: '16 June 2027', source: 'Deal wire', kind: 'Filing',
      headline: 'Commercial terms circulated with proposed effective date and liability cap',
      summary: 'The Sahyadri business team circulated proposed commercial terms suggesting 1 July 2027 as the effective date and INR 5,000,000 as the aggregate liability cap.',
      why: 'This is the source of the conflict flagged in the review table.',
    },
  ],
  'A-RESTRICTED-002': [
    {
      id: 'r1', date: '20 June 2027', source: 'Court diary', kind: 'Court',
      headline: 'Aravali Research and Vindhya Analytics agree to continue settlement talks',
      summary: 'The parties agreed to a further round of invoice reconciliation talks before the next listing date. No order was passed on the interim application.',
      why: 'Supports keeping the negotiation position note ready before the next date.',
    },
    {
      id: 'r2', date: '18 June 2027', source: 'Client wire', kind: 'Client',
      headline: 'Aravali flags disputed invoices in the analytics engagement',
      summary: 'Aravali Research identified a set of invoices disputed by Vindhya Analytics and asked counsel to review the payment schedule.',
      why: 'Matches the restricted brief; visible only to assigned lawyers.',
    },
  ],
  'B-MATTER-001': [
    {
      id: 's1', date: '20 June 2027', source: 'Trade press', kind: 'Press',
      headline: 'Malabar Trading reviews monthly component supply arrangement',
      summary: 'Malabar Trading is reviewing delivery specifications under its monthly component supply arrangement after a pricing disagreement.',
      why: 'Background to the batch price and delivery specification points.',
    },
    {
      id: 's2', date: '19 June 2027', source: 'Client communication', kind: 'Client',
      headline: 'Malabar seeks quicker resolution on batch pricing',
      summary: 'The client asked Iyer & Menon to confirm the delivery specification and prepare a partner-ready position within the review ceiling.',
      why: 'Explains the task focus and approval gate.',
    },
  ],
};

export const DEFAULT_NEWS = (matterName: string, client: string): NewsItem[] => [
  {
    id: 'g1', date: '20 June 2027', source: 'Samhita monitor', kind: 'Market',
    headline: `${client} matter: background search completed`,
    summary: `The AI monitor searched public filings and press coverage for ${matterName} and found no additional material developments beyond the case documents.`,
    why: 'No external disclosure changes the current case position.',
  },
];

/** Milestone progress is weighted: done = 1, in progress = 0.5, not started = 0. */
export function taskProgress(meta: TaskMeta | undefined): number {
  if (!meta || !meta.milestones.length) return 0;
  const total = meta.milestones.reduce((a, m) => a + (m.weight ?? 1), 0);
  const done = meta.milestones.reduce((a, m) => a + (m.weight ?? 1) * (m.state === 2 ? 1 : m.state === 1 ? 0.5 : 0), 0);
  return Math.round((done / total) * 100);
}
