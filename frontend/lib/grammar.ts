// Grammarly-style writing analysis for the Samhita Docs editor.
// Pure client-side rule engine: no text ever leaves the browser.

export type IssueCategory = 'Correctness' | 'Clarity' | 'Engagement' | 'Delivery';

export type GrammarIssue = {
  id: string;
  category: IssueCategory;
  rule: string;
  message: string;
  explanation: string;
  offset: number;
  length: number;
  original: string;
  replacement: string;
  severity: 'high' | 'medium' | 'low';
  fixable: boolean;
  /** Where the suggestion came from: deterministic local rules or the AI writing model. */
  source?: 'rules' | 'ai';
};

export type GrammarReport = {
  issues: GrammarIssue[];
  score: number;
  categories: Record<IssueCategory, number>;
  stats: {
    words: number;
    chars: number;
    sentences: number;
    paragraphs: number;
    readingTimeMin: number;
    readability: number;
    avgSentence: number;
    passiveCount: number;
    longSentences: number;
    spellingCount: number;
    clarityCount: number;
  };
};

const MISSING_SPELLINGS = [
  'accomodate',
  'recieve',
  'seperate',
  'occured',
  'definately',
  'arguement',
  'liason',
  'comittee',
  'neccessary',
  'untill',
  'wich',
  'teh',
  'adn',
  'alot',
  'irregardless',
  'goverment',
  'enviroment',
  'maintainance',
  'occurance',
  'priviledge',
  'publically',
  'succesful',
  'tommorow',
  'writting',
  'concensus',
  'independant',
  'existance',
  'persistant',
  'reccommend',
  'refered',
  'transfered',
  'enrolment',
  'judgement',
  'recieved',
  'beleive',
  'calender',
  'commitee',
  'excersize',
  'foriegn',
  'immediatly',
  'occassion',
  'posession',
  'comittment',
  'agreemnt',
  'liabilty',
  'indemnifcation',
  'confidentality',
  'terminaton',
  'jurisdicton',
  'arbitraton',
  'plaintif',
  'defendent',
  'prosecuton',
  'affidavid',
  'guarentee',
  'guaruntee',
  'acknowledgement',
  'reciept',
  'statment',
  'documnet',
  'cluase',
  'obigation',
  'warrnty',
  'brech',
  'remeady',
  'enforcment',
  'compilance',
  'complience',
  'negoitation',
  'settlment',
  'tribnal',
  'appealant',
  'respondant',
  'petioner',
  'evidance',
  'testamony',
];

const SPELLING_FIX: Record<string, string> = {
  accomodate: 'accommodate',
  recieve: 'receive',
  seperate: 'separate',
  occured: 'occurred',
  definately: 'definitely',
  arguement: 'argument',
  liason: 'liaison',
  comittee: 'committee',
  neccessary: 'necessary',
  untill: 'until',
  wich: 'which',
  teh: 'the',
  adn: 'and',
  alot: 'a lot',
  irregardless: 'regardless',
  goverment: 'government',
  enviroment: 'environment',
  maintainance: 'maintenance',
  occurance: 'occurrence',
  priviledge: 'privilege',
  publically: 'publicly',
  succesful: 'successful',
  tommorow: 'tomorrow',
  writting: 'writing',
  concensus: 'consensus',
  independant: 'independent',
  existance: 'existence',
  persistant: 'persistent',
  reccommend: 'recommend',
  refered: 'referred',
  transfered: 'transferred',
  recieved: 'received',
  beleive: 'believe',
  calender: 'calendar',
  commitee: 'committee',
  excersize: 'exercise',
  foriegn: 'foreign',
  immediatly: 'immediately',
  occassion: 'occasion',
  posession: 'possession',
  comittment: 'commitment',
  agreemnt: 'agreement',
  liabilty: 'liability',
  indemnifcation: 'indemnification',
  confidentality: 'confidentiality',
  terminaton: 'termination',
  jurisdicton: 'jurisdiction',
  arbitraton: 'arbitration',
  plaintif: 'plaintiff',
  defendent: 'defendant',
  prosecuton: 'prosecution',
  affidavid: 'affidavit',
  guarentee: 'guarantee',
  guaruntee: 'guarantee',
  acknowledgement: 'acknowledgment',
  reciept: 'receipt',
  statment: 'statement',
  documnet: 'document',
  cluase: 'clause',
  obigation: 'obligation',
  warrnty: 'warranty',
  brech: 'breach',
  remeady: 'remedy',
  enforcment: 'enforcement',
  compilance: 'compliance',
  complience: 'compliance',
  negoitation: 'negotiation',
  settlment: 'settlement',
  tribnal: 'tribunal',
  appealant: 'appellant',
  respondant: 'respondent',
  petioner: 'petitioner',
  evidance: 'evidence',
  testamony: 'testimony',
};

// Wordy phrase → tighter alternative. Legal drafting benefits most from this list.
const WORDY: [string, string][] = [
  ['due to the fact that', 'because'],
  ['in spite of the fact that', 'although'],
  ['notwithstanding the fact that', 'although'],
  ['for the reason that', 'because'],
  ['in the event that', 'if'],
  ['in the event of', 'if'],
  ['at this point in time', 'now'],
  ['at the present time', 'now'],
  ['in the near future', 'soon'],
  ['in order to', 'to'],
  ['for the purpose of', 'to'],
  ['with regard to', 'about'],
  ['with respect to', 'about'],
  ['in relation to', 'about'],
  ['a large number of', 'many'],
  ['on a daily basis', 'daily'],
  ['on a regular basis', 'regularly'],
  ['has the ability to', 'can'],
  ['have the ability to', 'can'],
  ['is able to', 'can'],
  ['are able to', 'can'],
  ['make a decision', 'decide'],
  ['take into consideration', 'consider'],
  ['prior to the', 'before the'],
  ['subsequent to', 'after'],
  ['in accordance with', 'under'],
  ['at such time as', 'when'],
  ['shall be entitled to', 'may'],
  ['each and every', 'every'],
  ['whether or not', 'whether'],
  ['the reason why', 'why'],
  ['first and foremost', 'first'],
  ['in the process of', 'currently'],
  ['in my personal opinion', 'I think'],
  ['there is a need for', 'we need'],
  ['a number of', 'several'],
  ['in the absence of', 'without'],
  ['in the course of', 'during'],
  ['with the exception of', 'except'],
  ['utilize', 'use'],
  ['utilizes', 'uses'],
  ['utilized', 'used'],
  ['utilizing', 'using'],
  ['shall be required to', 'must'],
  ['is required to', 'must'],
  ['are required to', 'must'],
  ['has the obligation to', 'must'],
  ['have the obligation to', 'must'],
  ['in the amount of', 'for'],
  ['by reason of', 'because of'],
  ['in the case of', 'for'],
  ['provided, however, that', 'provided that'],
  ['including but not limited to', 'including'],
  ['at any time during the period of', 'during'],
  ['during the term of this agreement', 'under this agreement'],
  ['in the territory of', 'in'],
  ['not later than', 'by'],
  ['null and void', 'void'],
  ['in witness whereof', 'signed by'],
  ['in today\'s fast-paced world', 'today'],
  ['needless to say', ''],
  ['it goes without saying that', ''],
  ['at the end of the day', 'ultimately'],
  ['the fact that', 'that'],
];

const WEASEL_WORDS = ['very', 'really', 'quite', 'actually', 'basically', 'literally', 'extremely', 'totally', 'somewhat', 'simply'];

const PASSIVE_AUX = ['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being'];
const IRREGULAR_PARTICIPLES = [
  'written', 'made', 'given', 'taken', 'seen', 'held', 'known', 'shown', 'done', 'found', 'sent', 'kept',
  'brought', 'chosen', 'drawn', 'paid', 'said', 'told', 'built', 'read', 'set', 'put', 'lost', 'sold',
];

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordsOf(text: string): string[] {
  return text.trim() ? text.trim().split(/\s+/).filter(Boolean) : [];
}

function syllableCount(word: string) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const cleaned = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = cleaned.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function sentenceSpans(text: string): { start: number; end: number; text: string }[] {
  const spans: { start: number; end: number; text: string }[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    if (raw.trim().length === 0) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    spans.push({ start: m.index, end: m.index + raw.length, text: trimmed });
  }
  return spans;
}

/** Analyse text and return issues sorted by position plus writing stats. */
export function analyzeText(input: string): GrammarReport {
  const text = input || '';
  const issues: GrammarIssue[] = [];
  let seq = 0;
  const push = (i: Omit<GrammarIssue, 'id'>) => {
    issues.push({ ...i, id: `g${seq++}-${i.offset}-${i.rule.replace(/\s+/g, '-')}` });
  };

  // 1. Spelling
  for (const wrong of MISSING_SPELLINGS) {
    const re = new RegExp(`\\b${escapeRe(wrong)}\\b`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const original = m[0];
      const isCapital = /^[A-Z]/.test(original);
      const fix = SPELLING_FIX[wrong] || wrong;
      push({
        category: 'Correctness',
        rule: 'spelling',
        message: `“${original}” may be misspelled`,
        explanation: `Did you mean “${isCapital ? fix[0].toUpperCase() + fix.slice(1) : fix}”?`,
        offset: m.index,
        length: original.length,
        original,
        replacement: isCapital ? fix[0].toUpperCase() + fix.slice(1) : fix,
        severity: 'high',
        fixable: true,
      });
    }
  }

  // 2. Confused verb phrases: could of → could have
  for (const [bad, good] of [
    ['could of', 'could have'],
    ['would of', 'would have'],
    ['should of', 'should have'],
    ['must of', 'must have'],
  ]) {
    const re = new RegExp(`\\b${bad}\\b`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const original = m[0];
      push({
        category: 'Correctness',
        rule: 'confused-phrase',
        message: `Use “${good}” instead of “${original}”`,
        explanation: '“Of” is not a verb. The auxiliary needs “have”.',
        offset: m.index,
        length: original.length,
        original,
        replacement: good,
        severity: 'high',
        fixable: true,
      });
    }
  }

  // 3. Repeated words
  {
    const re = /\b([A-Za-z]{2,})\s+\1\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const original = m[0];
      const word = m[1];
      push({
        category: 'Correctness',
        rule: 'repeated-word',
        message: `Repeated word “${word}”`,
        explanation: 'The same word appears twice in a row. Keep a single instance unless this is intentional.',
        offset: m.index,
        length: original.length,
        original,
        replacement: word,
        severity: 'medium',
        fixable: true,
      });
    }
  }

  // 4. Lowercase standalone "i"
  {
    const re = /(?<![A-Za-z'])i(?![A-Za-z'])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      push({
        category: 'Correctness',
        rule: 'capitalize-i',
        message: 'Capitalize the pronoun “I”',
        explanation: 'The first-person pronoun is always written uppercase.',
        offset: m.index,
        length: 1,
        original: 'i',
        replacement: 'I',
        severity: 'medium',
        fixable: true,
      });
    }
  }

  // 5. Double spaces
  {
    const re = / {2,}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      push({
        category: 'Delivery',
        rule: 'double-space',
        message: 'Extra spacing between words',
        explanation: 'Use a single space between words.',
        offset: m.index,
        length: m[0].length,
        original: m[0],
        replacement: ' ',
        severity: 'low',
        fixable: true,
      });
    }
  }

  // 6. Space before punctuation
  {
    const re = /[ \t]+([,.;:!?])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // Ignore if the punctuation is part of an ellipsis or abbreviation like "e.g ."
      if (m.index > 0 && /[0-9]/.test(text[m.index - 1])) continue;
      push({
        category: 'Delivery',
        rule: 'space-before-punctuation',
        message: `Remove the space before “${m[1]}”`,
        explanation: 'Punctuation attaches directly to the preceding word.',
        offset: m.index,
        length: m[0].length,
        original: m[0],
        replacement: m[1],
        severity: 'low',
        fixable: true,
      });
    }
  }

  // 7. Missing space after punctuation
  {
    const re = /([.,;:!?])([A-Za-z])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // Skip decimals, URLs, file names and dotted abbreviations
      const prev = m.index > 0 ? text[m.index - 1] : '';
      if (/[0-9]/.test(prev) && m[1] === '.') continue;
      if (/[A-Za-z0-9]/.test(prev) && m[1] === '.') continue;
      if (/^[a-z]{1,2}$/.test(m[2]) && m[1] === '.') continue;
      push({
        category: 'Delivery',
        rule: 'missing-space',
        message: `Add a space after “${m[1]}”`,
        explanation: 'Sentences and clauses need a space after punctuation.',
        offset: m.index,
        length: 2,
        original: m[0],
        replacement: `${m[1]} ${m[2]}`,
        severity: 'low',
        fixable: true,
      });
    }
  }

  // 8. Wordy phrases
  for (const [phrase, tighter] of WORDY) {
    const re = new RegExp(`\\b${escapeRe(phrase).replace(/\s+/g, '\\s+')}\\b`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const original = m[0];
      const isCapital = /^[A-Z]/.test(original);
      const replacement = isCapital ? tighter[0].toUpperCase() + tighter.slice(1) : tighter;
      push({
        category: 'Clarity',
        rule: 'wordiness',
        message: `“${original}” is wordy`,
        explanation: `Consider the tighter phrasing “${replacement}”.`,
        offset: m.index,
        length: original.length,
        original,
        replacement,
        severity: 'medium',
        fixable: true,
      });
    }
  }

  // 9. Filler / weasel words
  for (const w of WEASEL_WORDS) {
    const re = new RegExp(`\\b${w}\\b`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      push({
        category: 'Clarity',
        rule: 'filler',
        message: `“${m[0]}” is a filler word`,
        explanation: 'Filler weakens legal and professional writing. Remove it if the sentence still reads clearly.',
        offset: m.index,
        length: m[0].length,
        original: m[0],
        replacement: '',
        severity: 'low',
        fixable: true,
      });
    }
  }

  // 10. Passive voice
  {
    const re = new RegExp(
      `\\b(${PASSIVE_AUX.join('|')})\\s+(?:\\w+ly\\s+)?(\\w+ed|${IRREGULAR_PARTICIPLES.join('|')})\\b`,
      'gi',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const original = m[0];
      push({
        category: 'Clarity',
        rule: 'passive-voice',
        message: `Passive voice: “${original}”`,
        explanation: 'Name the actor and use an active verb. Example: “The board approved the policy” instead of “The policy was approved by the board”.',
        offset: m.index,
        length: original.length,
        original,
        replacement: original,
        severity: 'medium',
        fixable: false,
      });
    }
  }

  // 11. Long sentences
  const spans = sentenceSpans(text);
  for (const sp of spans) {
    const n = wordsOf(sp.text).length;
    if (n > 28) {
      push({
        category: 'Clarity',
        rule: 'long-sentence',
        message: `Long sentence (${n} words)`,
        explanation: 'Split this sentence into two so the reader can follow the obligation or argument more easily.',
        offset: sp.start + (sp.text.length - sp.text.trimStart().length),
        length: sp.text.trim().length,
        original: sp.text.trim(),
        replacement: sp.text.trim(),
        severity: 'low',
        fixable: false,
      });
    }
  }

  // 12. Sentence starting lowercase
  for (const sp of spans) {
    const lead = sp.text.trimStart();
    const off = sp.start + (sp.text.length - lead.length);
    const ch = lead[0];
    if (ch && /[a-z]/.test(ch)) {
      // Skip list fragments and code-ish content
      if (/^([a-z]{1,2}\.|https?:|\/)/.test(lead)) continue;
      push({
        category: 'Correctness',
        rule: 'sentence-capital',
        message: 'Start the sentence with a capital letter',
        explanation: `Capitalize “${ch}” at the beginning of this sentence.`,
        offset: off,
        length: 1,
        original: ch,
        replacement: ch.toUpperCase(),
        severity: 'medium',
        fixable: true,
      });
    }
  }

  // 13. Double punctuation
  {
    const re = /([!?])\1+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      push({
        category: 'Delivery',
        rule: 'double-punctuation',
        message: 'Multiple punctuation marks',
        explanation: 'One exclamation or question mark is enough in professional writing.',
        offset: m.index,
        length: m[0].length,
        original: m[0],
        replacement: m[1],
        severity: 'low',
        fixable: true,
      });
    }
  }

  // 14. Article agreement: a/an (with common exceptions)
  {
    const re = /\b(a)\s+([aeiou][a-z]+)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const word = m[2];
      if (/^(uni|use|user|usual|utili|euro|one|once|ubiqu|uk|urinal|useful|useless)/i.test(word)) continue;
      const repl = `${/^[A-Z]/.test(m[1]) ? 'An' : 'an'} ${word}`;
      push({
        category: 'Correctness', rule: 'article-an',
        message: `Use “an” before “${word}”`,
        explanation: 'Choose “an” before a vowel sound.',
        offset: m.index, length: m[0].length, original: m[0], replacement: repl,
        severity: 'medium', fixable: true,
      });
    }
    const re2 = /\b(an)\s+([bcdfghjklmnpqrstvwxyz][a-z]+)\b/gi;
    while ((m = re2.exec(text))) {
      const word = m[2];
      if (/^(hour|honest|honou?r|heir|herb)/i.test(word)) continue;
      const repl = `${/^[A-Z]/.test(m[1]) ? 'A' : 'a'} ${word}`;
      push({
        category: 'Correctness', rule: 'article-a',
        message: `Use “a” before “${word}”`,
        explanation: 'Choose “a” before a consonant sound.',
        offset: m.index, length: m[0].length, original: m[0], replacement: repl,
        severity: 'medium', fixable: true,
      });
    }
  }

  // 15. Subject–verb agreement (targeted, high-confidence patterns)
  {
    const pairs: [RegExp, (m: RegExpExecArray) => string, string][] = [
      [/\b(parties|they|we|you|these|those)\s+is\b/gi, (m) => `${m[1]} are`, 'Plural subjects take “are”, not “is”.'],
      [/\b(he|she|it|this|that|the company|the client|the buyer|the seller|the agreement|the contract|the court|the tribunal|the board)\s+have\b/gi, (m) => `${m[1]} has`, 'Singular subjects take “has”, not “have”.'],
      [/\b(he|she|it|the company|the client|the agreement|the contract)\s+don't\b/gi, (m) => `${m[1]} doesn't`, 'Singular subjects take “doesn’t”.'],
      [/\b(they|we|you|the parties)\s+has\b/gi, (m) => `${m[1]} have`, 'Plural subjects take “have”, not “has”.'],
      [/\b(they|we|you|the parties)\s+was\b/gi, (m) => `${m[1]} were`, 'Plural subjects take “were”, not “was”.'],
      [/\b(he|she|it|the company|the client|the agreement|the contract|the court|the board)\s+were\b/gi, (m) => `${m[1]} was`, 'Singular subjects take “was”, not “were”.'],
      [/\b(he|she|it|the company|the client)\s+are\b/gi, (m) => `${m[1]} is`, 'Singular subjects take “is”, not “are”.'],
      [/\b(doesn't|don't)\s+([a-z]+)\s+(?:have)\b/gi, (m) => `${m[1].toLowerCase() === "don't" ? (m[2].endsWith('s') ? "doesn't" : "don't") : "doesn't"} have`, 'Check the auxiliary verb for this subject.'],
    ];
    for (const [re, replacer, explanation] of pairs) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const replacement = replacer(m);
        if (replacement === m[0]) continue;
        push({
          category: 'Correctness', rule: 'subject-verb',
          message: `Agreement: “${m[0]}” → “${replacement}”`,
          explanation,
          offset: m.index, length: m[0].length, original: m[0], replacement,
          severity: 'high', fixable: true,
        });
      }
    }
  }

  // 16. Days, months and countries should be capitalised
  {
    const proper = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|india|indian|delhi|mumbai|bengaluru|kolkata|chennai)\b/g;
    let m: RegExpExecArray | null;
    while ((m = proper.exec(text))) {
      const original = m[0];
      if (/^[A-Z]/.test(original)) continue;
      const replacement = original[0].toUpperCase() + original.slice(1);
      push({
        category: 'Correctness', rule: 'capitalize-proper-noun',
        message: `Capitalize “${replacement}”`,
        explanation: 'Days, months and proper place names are capitalised in formal drafting.',
        offset: m.index, length: original.length, original, replacement,
        severity: 'medium', fixable: true,
      });
    }
  }

  // 17. Engagement: long paragraphs and monotonous sentence openers
  {
    const paras = text.split(/\n{2,}/);
    let cursor = 0;
    for (const para of paras) {
      const lead = para.length - para.trimStart().length;
      const pStart = cursor + lead;
      const pWords = wordsOf(para).length;
      if (pWords > 120) {
        push({
          category: 'Engagement', rule: 'long-paragraph',
          message: `Long paragraph (${pWords} words)`,
          explanation: 'Break this paragraph into smaller units so each obligation or point stands out on the page.',
          offset: pStart, length: para.trim().length, original: para.trim().slice(0, 120), replacement: para.trim().slice(0, 120),
          severity: 'low', fixable: false,
        });
      }
      const pSpans = sentenceSpans(para);
      if (pSpans.length >= 3) {
        const openers = pSpans.map((sp) => (sp.text.trim().split(/\s+/)[0] || '').replace(/[^A-Za-z]/g, '').toLowerCase());
        const counts: Record<string, { count: number; first: number }> = {};
        for (const w of openers) {
          if (!w) continue;
          counts[w] = counts[w] || { count: 0, first: pStart };
          counts[w].count += 1;
        }
        const repeated = Object.entries(counts).find(([, v]) => v.count >= 3);
        if (repeated) {
          const sp = pSpans[0];
          push({
            category: 'Engagement', rule: 'repeated-opener',
            message: `Several sentences start with “${repeated[0]}”`,
            explanation: 'Varying sentence openings makes a brief easier to read and keeps the argument from sounding mechanical.',
            offset: pStart + (sp.text.length - sp.text.trimStart().length), length: sp.text.trim().length,
            original: sp.text.trim(), replacement: sp.text.trim(),
            severity: 'low', fixable: false,
          });
        }
      }
      cursor += para.length + 2;
    }
  }

  // 18. Hedging / weak drafting language
  {
    const hedges: [RegExp, string, string][] = [
      [/\b(?:it\s+should\s+be\s+noted\s+that|it\s+is\s+important\s+to\s+note\s+that|please\s+note\s+that)\s*/gi, 'State the point directly', 'Lead with the substance; the reader already knows to take note.'],
      [/\b(?:and\/or)\b/gi, 'Use “and” or “or” deliberately', '“and/or” creates ambiguity about whether both or either applies. Choose one or define both.'],
      [/\b(?:shall|will)\s+endeavou?r\s+to\b/gi, 'Use a definite obligation', 'If the obligation is real, say “must” or “shall”; if it is only aspirational, say so explicitly.'],
      [/\bfrom\s+time\s+to\s+time\b/gi, 'Consider “periodically” or a defined trigger', 'Vague timing clauses are hard to enforce.'],
      [/\b(?:as\s+soon\s+as\s+practicable|as\s+soon\s+as\s+possible)\b/gi, 'Set a clear deadline', 'Replace open-ended timing with a specific period or trigger.'],
      [/\breasonable\s+efforts\b/gi, 'Define the standard of effort', 'State what is required (e.g. “commercially reasonable efforts”) or set concrete steps.'],
    ];
    for (const [re, suggestion, explanation] of hedges) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        push({
          category: 'Engagement', rule: 'vague-drafting',
          message: suggestion,
          explanation,
          offset: m.index, length: m[0].length, original: m[0], replacement: m[0],
          severity: 'medium', fixable: false,
        });
      }
    }
  }

  // Deduplicate overlaps (keep the earliest, highest severity)
  issues.sort((a, b) => a.offset - b.offset || b.length - a.length);
  const clean: GrammarIssue[] = [];
  for (const it of issues) {
    const prev = clean[clean.length - 1];
    if (prev && it.offset < prev.offset + prev.length) {
      if (it.category === 'Correctness' && prev.category !== 'Correctness') clean[clean.length - 1] = it;
      continue;
    }
    clean.push(it);
  }

  const words = wordsOf(text);
  const sentences = spans.length;
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim()).length;
  const syllables = words.reduce((a, w) => a + syllableCount(w), 0);
  const readability = words.length && sentences
    ? Math.round(206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / words.length))
    : 100;
  const categories: Record<IssueCategory, number> = { Correctness: 0, Clarity: 0, Engagement: 0, Delivery: 0 };
  let score = 100;
  for (const it of clean) {
    categories[it.category] += 1;
    score -= it.severity === 'high' ? 9 : it.severity === 'medium' ? 5 : 2;
  }
  if (words.length === 0) score = 100;

  return {
    issues: clean,
    score: Math.max(0, Math.min(100, Math.round(score))),
    categories,
    stats: {
      words: words.length,
      chars: text.length,
      sentences,
      paragraphs,
      readingTimeMin: Math.max(1, Math.ceil(words.length / 200)),
      readability: Math.max(0, Math.min(100, readability)),
      avgSentence: sentences ? Math.round((words.length / sentences) * 10) / 10 : 0,
      passiveCount: clean.filter((i) => i.rule === 'passive-voice').length,
      longSentences: clean.filter((i) => i.rule === 'long-sentence').length,
      spellingCount: clean.filter((i) => i.rule === 'spelling').length,
      clarityCount: categories.Clarity,
    },
  };
}

const SEVERITY_WEIGHT: Record<GrammarIssue['severity'], number> = { high: 0, medium: 1, low: 2 };

/** Merge AI suggestions into the deterministic local report, anchoring each to the current text. */
export function mergeReports(local: GrammarReport, aiIssues: GrammarIssue[], text: string): GrammarReport {
  const withSource = (i: GrammarIssue, source: 'rules' | 'ai'): GrammarIssue => ({ ...i, source: i.source || source });
  const validAi = aiIssues
    .filter((i) => {
      if (!Number.isFinite(i.offset) || !Number.isFinite(i.length)) return false;
      if (i.offset < 0 || i.length <= 0 || i.offset + i.length > text.length) return false;
      return text.slice(i.offset, i.offset + i.length) === i.original;
    })
    .map((i) => withSource(i, 'ai'));
  if (validAi.length === 0) {
    return { ...local, issues: local.issues.map((i) => withSource(i, 'rules')) };
  }
  const combined = [...local.issues.map((i) => withSource(i, 'rules')), ...validAi];
  combined.sort((a, b) => {
    if (a.offset !== b.offset) return a.offset - b.offset;
    const rank = (i: GrammarIssue) => SEVERITY_WEIGHT[i.severity] * 2 + (i.source === 'ai' ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return b.length - a.length;
  });
  const clean: GrammarIssue[] = [];
  for (const it of combined) {
    const prev = clean[clean.length - 1];
    if (prev && it.offset < prev.offset + prev.length) {
      const rank = (i: GrammarIssue) => SEVERITY_WEIGHT[i.severity] * 2 + (i.source === 'ai' ? 0 : 1);
      if (rank(it) < rank(prev)) clean[clean.length - 1] = it;
      continue;
    }
    clean.push(it);
  }
  const categories: Record<IssueCategory, number> = { Correctness: 0, Clarity: 0, Engagement: 0, Delivery: 0 };
  let score = 100;
  for (const it of clean) {
    categories[it.category] += 1;
    score -= it.severity === 'high' ? 9 : it.severity === 'medium' ? 5 : 2;
  }
  if (local.stats.words === 0) score = 100;
  return {
    ...local,
    issues: clean,
    score: Math.max(0, Math.min(100, Math.round(score))),
    categories,
    stats: {
      ...local.stats,
      passiveCount: clean.filter((i) => i.rule === 'passive-voice').length,
      longSentences: clean.filter((i) => i.rule === 'long-sentence').length,
      spellingCount: clean.filter((i) => i.rule === 'spelling' || (i.source === 'ai' && /spell|typo/i.test(i.rule))).length,
      clarityCount: categories.Clarity,
    },
  };
}

/** Apply a single fix to text, returning the new string. */
export function applyIssue(text: string, issue: GrammarIssue): string {
  if (!issue.fixable) return text;
  if (issue.offset < 0 || issue.offset + issue.length > text.length) return text;
  let next = text.slice(0, issue.offset) + issue.replacement + text.slice(issue.offset + issue.length);
  // When a filler word is deleted, tidy the resulting double space or leading space.
  if (issue.replacement === '') {
    next = next.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1');
  }
  return next;
}

/** Apply every auto-fixable issue in one pass (back-to-front so offsets remain valid). */
export function applyAllIssues(text: string, issues: GrammarIssue[]): string {
  let next = text;
  const fixable = issues.filter((i) => i.fixable).sort((a, b) => b.offset - a.offset);
  for (const it of fixable) {
    if (it.offset < 0 || it.offset + it.length > next.length) continue;
    if (next.slice(it.offset, it.offset + it.length) !== it.original) continue;
    next = next.slice(0, it.offset) + it.replacement + next.slice(it.offset + it.length);
  }
  return next.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/\b([A-Za-z]{2,}) \1\b/g, '$1');
}

export function scoreTone(score: number): { label: string; color: string; bg: string } {
  if (score >= 85) return { label: 'Strong', color: '#d0d0d0', bg: 'rgba(186, 186, 186, 0.14)' };
  if (score >= 65) return { label: 'Good', color: '#d7d7d7', bg: 'rgba(201, 201, 201, 0.16)' };
  return { label: 'Needs polish', color: '#c2c2c2', bg: 'rgba(161, 161, 161, 0.14)' };
}
