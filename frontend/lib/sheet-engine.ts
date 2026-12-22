// Formula engine + spreadsheet helpers for the Samhita Sheets clone.
// Pure TypeScript, no dependencies. Evaluates A1-style formulas per sheet.

export type CellValue = string | number | boolean | null;
export type CellAlign = 'left' | 'center' | 'right';
export type NumberFormat = 'general' | 'number' | 'currency' | 'percent' | 'text';

export type CellFormat = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: CellAlign;
  color?: string;
  bg?: string;
  numFmt?: NumberFormat;
  decimals?: number;
};

export type SheetTab = {
  id: string;
  name: string;
  cells: Record<string, string>;
  formats: Record<string, CellFormat>;
  rowCount: number;
  colCount: number;
  colWidths?: number[];
};

export type SheetDoc = {
  sheets: SheetTab[];
  activeId: string;
  updatedAt?: number;
};

export type CellResult = {
  value: CellValue;
  display: string;
  error?: string;
};

export class FormulaError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export type RangeValue = { __range: true; values: CellValue[] };

type FormulaValue = CellValue | RangeValue;

export const MAX_COLS = 26;
export const MAX_ROWS = 200;

export function colToIndex(col: string): number {
  let n = 0;
  const up = col.toUpperCase();
  for (let i = 0; i < up.length; i += 1) n = n * 26 + (up.charCodeAt(i) - 64);
  return n - 1;
}

export function indexToCol(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function cellKey(col: number, row: number): string {
  return `${indexToCol(col)}${row + 1}`;
}

export function parseRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Za-z]{1,3})([1-9][0-9]*)$/.exec(ref.trim());
  if (!m) return null;
  const col = colToIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { col, row };
}

/** Expand `A1:B3` into its ordered list of cell keys (row-major). */
export function expandRange(range: string): string[] {
  const [a, b] = range.split(':');
  const p1 = parseRef(a);
  const p2 = parseRef(b ?? a);
  if (!p1 || !p2) return [];
  const c1 = Math.min(p1.col, p2.col);
  const c2 = Math.max(p1.col, p2.col);
  const r1 = Math.min(p1.row, p2.row);
  const r2 = Math.max(p1.row, p2.row);
  const out: string[] = [];
  for (let r = r1; r <= r2; r += 1) {
    for (let c = c1; c <= c2; c += 1) out.push(cellKey(c, r));
  }
  return out;
}

function isRange(v: FormulaValue | undefined): v is RangeValue {
  return !!v && typeof v === 'object' && (v as RangeValue).__range === true;
}

function flatten(vals: (FormulaValue | FormulaValue[])[]): CellValue[] {
  const out: CellValue[] = [];
  for (const v of vals) {
    if (Array.isArray(v)) out.push(...flatten(v));
    else if (isRange(v)) out.push(...v.values);
    else out.push(v);
  }
  return out;
}

function toNum(v: unknown): number {
  if (Array.isArray(v)) return toNum(v[0]);
  if (v === null || v === undefined) return 0;
  if (isRange(v as FormulaValue)) return toNum((v as RangeValue).values[0] ?? null);
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim();
  if (s === '') return 0;
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    if (!Number.isNaN(n)) return n / 100;
  }
  const n = Number(s.replace(/,/g, ''));
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!');
  return n;
}

function toStr(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => toStr(x)).join('');
  if (v === null || v === undefined) return '';
  if (isRange(v as FormulaValue)) return (v as RangeValue).values.map((x) => toStr(x)).join('');
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function truthy(v: unknown): boolean {
  const unwrapped = Array.isArray(v) ? v[0] : v;
  const x = isRange(unwrapped as FormulaValue) ? ((unwrapped as RangeValue).values[0] ?? null) : (unwrapped as FormulaValue);
  if (x === null || x === undefined) return false;
  if (typeof x === 'boolean') return x;
  if (typeof x === 'number') return x !== 0;
  return String(x).trim() !== '' && String(x).toLowerCase() !== 'false';
}

function nums(vals: (FormulaValue | FormulaValue[])[]): number[] {
  const out: number[] = [];
  for (const v of flatten(vals)) {
    if (typeof v === 'number') out.push(v);
    else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) out.push(Number(v));
    else if (typeof v === 'boolean') out.push(v ? 1 : 0);
  }
  return out;
}

function roundTo(n: number, digits: number, mode: 'round' | 'up' | 'down' = 'round'): number {
  const f = 10 ** digits;
  if (mode === 'up') return Math.ceil(n * f - 1e-12) / f;
  if (mode === 'down') return Math.floor(n * f + 1e-12) / f;
  return Math.round((n + Number.EPSILON) * f) / f;
}

const FUNCTIONS: Record<string, (args: (FormulaValue | FormulaValue[])[]) => FormulaValue> = {
  SUM: (a) => nums(a).reduce((x, y) => x + y, 0),
  AVERAGE: (a) => {
    const n = nums(a);
    if (!n.length) throw new FormulaError('#DIV/0!');
    return n.reduce((x, y) => x + y, 0) / n.length;
  },
  AVG: (a) => FUNCTIONS.AVERAGE(a),
  MIN: (a) => {
    const n = nums(a);
    return n.length ? Math.min(...n) : 0;
  },
  MAX: (a) => {
    const n = nums(a);
    return n.length ? Math.max(...n) : 0;
  },
  COUNT: (a) => nums(a).length,
  COUNTA: (a) => flatten(a).filter((v) => v !== null && v !== '').length,
  COUNTBLANK: (a) => flatten(a).filter((v) => v === null || v === '').length,
  PRODUCT: (a) => {
    const n = nums(a);
    return n.length ? n.reduce((x, y) => x * y, 1) : 1;
  },
  MEDIAN: (a) => {
    const n = nums(a).sort((x, y) => x - y);
    if (!n.length) throw new FormulaError('#NUM!');
    const mid = Math.floor(n.length / 2);
    return n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2;
  },
  STDEV: (a) => {
    const n = nums(a);
    if (n.length < 2) throw new FormulaError('#DIV/0!');
    const mean = n.reduce((x, y) => x + y, 0) / n.length;
    return Math.sqrt(n.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n.length - 1));
  },
  VAR: (a) => {
    const n = nums(a);
    if (n.length < 2) throw new FormulaError('#DIV/0!');
    const mean = n.reduce((x, y) => x + y, 0) / n.length;
    return n.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n.length - 1);
  },
  IF: (a) => (truthy(a[0]) ? ((a[1] ?? true) as FormulaValue) : ((a[2] ?? false) as FormulaValue)),
  IFERROR: (a) => {
    try {
      const v = a[0];
      if (isRange(v as FormulaValue)) return (v as RangeValue).values[0] ?? '';
      return (v ?? '') as FormulaValue;
    } catch {
      return (a[1] ?? '') as FormulaValue;
    }
  },
  AND: (a) => flatten(a).every((v) => truthy(v)),
  OR: (a) => flatten(a).some((v) => truthy(v)),
  NOT: (a) => !truthy(a[0]),
  ROUND: (a) => roundTo(toNum(a[0]), Math.trunc(toNum(a[1] ?? 0)), 'round'),
  ROUNDUP: (a) => roundTo(toNum(a[0]), Math.trunc(toNum(a[1] ?? 0)), 'up'),
  ROUNDDOWN: (a) => roundTo(toNum(a[0]), Math.trunc(toNum(a[1] ?? 0)), 'down'),
  ABS: (a) => Math.abs(toNum(a[0])),
  INT: (a) => Math.floor(toNum(a[0])),
  SQRT: (a) => {
    const n = toNum(a[0]);
    if (n < 0) throw new FormulaError('#NUM!');
    return Math.sqrt(n);
  },
  POWER: (a) => toNum(a[0]) ** toNum(a[1]),
  MOD: (a) => {
    const d = toNum(a[1]);
    if (d === 0) throw new FormulaError('#DIV/0!');
    return toNum(a[0]) % d;
  },
  SIGN: (a) => Math.sign(toNum(a[0])),
  CEILING: (a) => Math.ceil(toNum(a[0]) / Math.max(1e-9, toNum(a[1] ?? 1))) * Math.max(1e-9, toNum(a[1] ?? 1)),
  FLOOR: (a) => Math.floor(toNum(a[0]) / Math.max(1e-9, toNum(a[1] ?? 1))) * Math.max(1e-9, toNum(a[1] ?? 1)),
  EXP: (a) => Math.exp(toNum(a[0])),
  LN: (a) => Math.log(toNum(a[0])),
  LOG10: (a) => Math.log10(toNum(a[0])),
  LEN: (a) => toStr(a[0]).length,
  UPPER: (a) => toStr(a[0]).toUpperCase(),
  LOWER: (a) => toStr(a[0]).toLowerCase(),
  PROPER: (a) => toStr(a[0]).replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()),
  TRIM: (a) => toStr(a[0]).trim().replace(/\s+/g, ' '),
  LEFT: (a) => toStr(a[0]).slice(0, Math.max(0, Math.trunc(toNum(a[1] ?? 1)))),
  RIGHT: (a) => {
    const n = Math.max(0, Math.trunc(toNum(a[1] ?? 1)));
    return n === 0 ? '' : toStr(a[0]).slice(-n);
  },
  MID: (a) => toStr(a[0]).slice(Math.max(0, Math.trunc(toNum(a[1])) - 1), Math.max(0, Math.trunc(toNum(a[1])) - 1) + Math.max(0, Math.trunc(toNum(a[2])))),
  CONCAT: (a) => flatten(a).map((v) => toStr(v)).join(''),
  CONCATENATE: (a) => flatten(a).map((v) => toStr(v)).join(''),
  TEXTJOIN: (a) => {
    const sep = toStr(a[0]);
    const skip = truthy(a[1]);
    return flatten(a.slice(2)).filter((v) => !skip || (v !== null && v !== '')).map((v) => toStr(v)).join(sep);
  },
  FIND: (a) => {
    const idx = toStr(a[1]).indexOf(toStr(a[0]));
    if (idx < 0) throw new FormulaError('#VALUE!');
    return idx + 1;
  },
  SEARCH: (a) => {
    const idx = toStr(a[1]).toLowerCase().indexOf(toStr(a[0]).toLowerCase());
    if (idx < 0) throw new FormulaError('#VALUE!');
    return idx + 1;
  },
  SUBSTITUTE: (a) => toStr(a[0]).split(toStr(a[1])).join(toStr(a[2])),
  VALUE: (a) => toNum(a[0]),
  TEXT: (a) => {
    const n = toNum(a[0]);
    const fmt = toStr(a[1]);
    const decMatch = /0\.(0+)/.exec(fmt);
    const decimals = decMatch ? decMatch[1].length : 0;
    if (fmt.includes('%')) return `${(n * 100).toFixed(decimals)}%`;
    if (fmt.includes('$') || fmt.includes('₹')) return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
    return n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  },
  TODAY: () => new Date().toLocaleDateString('en-CA'),
  NOW: () => new Date().toLocaleString('en-IN'),
  YEAR: (a) => new Date(toStr(a[0])).getFullYear(),
  MONTH: (a) => new Date(toStr(a[0])).getMonth() + 1,
  DAY: (a) => new Date(toStr(a[0])).getDate(),
  ISBLANK: (a) => {
    const v = a[0];
    return v === null || v === '' || (isRange(v as FormulaValue) && ((v as RangeValue).values[0] ?? null) === null);
  },
  ISNUMBER: (a) => {
    const v = isRange(a[0] as FormulaValue) ? (a[0] as RangeValue).values[0] : a[0];
    return typeof v === 'number';
  },
  ISTEXT: (a) => {
    const v = isRange(a[0] as FormulaValue) ? (a[0] as RangeValue).values[0] : a[0];
    return typeof v === 'string';
  },
};

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'lparen' }
  | { t: 'rparen' }
  | { t: 'comma' }
  | { t: 'colon' };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let s = '';
      while (j < src.length) {
        if (src[j] === quote) {
          if (src[j + 1] === quote) {
            s += quote;
            j += 2;
            continue;
          }
          break;
        }
        s += src[j];
        j += 1;
      }
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j += 1;
      if (src[j] === 'e' || src[j] === 'E') {
        let k = j + 1;
        if (src[k] === '+' || src[k] === '-') k += 1;
        if (/[0-9]/.test(src[k] || '')) {
          k += 1;
          while (k < src.length && /[0-9]/.test(src[k])) k += 1;
          j = k;
        }
      }
      out.push({ t: 'num', v: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$.]/.test(src[j])) j += 1;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '<>'].includes(two)) {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      out.push({ t: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      out.push({ t: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      out.push({ t: 'comma' });
      i += 1;
      continue;
    }
    if (ch === ':') {
      out.push({ t: 'colon' });
      i += 1;
      continue;
    }
    throw new FormulaError('#VALUE!');
  }
  return out;
}

class Parser {
  toks: Tok[];
  pos = 0;
  getRef: (key: string) => CellValue;

  constructor(toks: Tok[], getRef: (key: string) => CellValue) {
    this.toks = toks;
    this.getRef = getRef;
  }

  peek(): Tok | undefined {
    return this.toks[this.pos];
  }

  next(): Tok | undefined {
    return this.toks[this.pos++];
  }

  parse(): FormulaValue {
    const v = this.expr();
    if (this.pos < this.toks.length) throw new FormulaError('#VALUE!');
    return v;
  }

  expr(): FormulaValue {
    return this.compare();
  }

  compare(): FormulaValue {
    let left = this.concat();
    for (;;) {
      const t = this.peek();
      if (t && t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
        this.next();
        const right = this.concat();
        const l = isRange(left) ? left.values[0] ?? null : left;
        const r = isRange(right) ? right.values[0] ?? null : right;
        let res: boolean;
        if (typeof l === 'number' && typeof r === 'number') {
          res = t.v === '=' ? l === r : t.v === '<>' ? l !== r : t.v === '<' ? l < r : t.v === '>' ? l > r : t.v === '<=' ? l <= r : l >= r;
        } else {
          const ls = toStr(l).toLowerCase();
          const rs = toStr(r).toLowerCase();
          res = t.v === '=' ? ls === rs : t.v === '<>' ? ls !== rs : t.v === '<' ? ls < rs : t.v === '>' ? ls > rs : t.v === '<=' ? ls <= rs : ls >= rs;
        }
        left = res;
      } else break;
    }
    return left;
  }

  concat(): FormulaValue {
    let left = this.additive();
    while (this.peek()?.t === 'op' && (this.peek() as { t: 'op'; v: string }).v === '&') {
      this.next();
      const right = this.additive();
      left = toStr(left) + toStr(right);
    }
    return left;
  }

  additive(): FormulaValue {
    let left = this.multiplicative();
    for (;;) {
      const t = this.peek();
      if (t && t.t === 'op' && (t.v === '+' || t.v === '-')) {
        this.next();
        const right = this.multiplicative();
        const a = toNum(left);
        const b = toNum(right);
        left = t.v === '+' ? a + b : a - b;
      } else break;
    }
    return left;
  }

  multiplicative(): FormulaValue {
    let left = this.power();
    for (;;) {
      const t = this.peek();
      if (t && t.t === 'op' && (t.v === '*' || t.v === '/')) {
        this.next();
        const right = this.power();
        const a = toNum(left);
        const b = toNum(right);
        if (t.v === '/' && b === 0) throw new FormulaError('#DIV/0!');
        left = t.v === '*' ? a * b : a / b;
      } else break;
    }
    return left;
  }

  power(): FormulaValue {
    const base = this.unary();
    if (this.peek()?.t === 'op' && (this.peek() as { t: 'op'; v: string }).v === '^') {
      this.next();
      const exp = this.power();
      return toNum(base) ** toNum(exp);
    }
    return base;
  }

  unary(): FormulaValue {
    const t = this.peek();
    if (t && t.t === 'op' && (t.v === '-' || t.v === '+')) {
      this.next();
      const v = this.unary();
      return t.v === '-' ? -toNum(v) : toNum(v);
    }
    return this.primary();
  }

  primary(): FormulaValue {
    const t = this.next();
    if (!t) throw new FormulaError('#VALUE!');
    if (t.t === 'num') return t.v;
    if (t.t === 'str') return t.v;
    if (t.t === 'lparen') {
      const v = this.expr();
      if (this.next()?.t !== 'rparen') throw new FormulaError('#VALUE!');
      return v;
    }
    if (t.t === 'id') {
      const name = t.v.toUpperCase();
      if (this.peek()?.t === 'lparen') {
        this.next();
        const args: (FormulaValue | FormulaValue[])[] = [];
        if (this.peek()?.t !== 'rparen') {
          for (;;) {
            // Handle ranges and whole-column-ish lists as one arg
            const v = this.expr();
            args.push(v);
            const nxt = this.peek();
            if (nxt?.t === 'comma') {
              this.next();
              continue;
            }
            break;
          }
        }
        if (this.next()?.t !== 'rparen') throw new FormulaError('#VALUE!');
        const fn = FUNCTIONS[name];
        if (!fn) throw new FormulaError('#NAME?');
        if (name === 'IFERROR') {
          // Evaluate lazily: arguments were already evaluated above, so a thrown error
          // would have propagated before reaching here. Handled in evalFormula instead.
        }
        return fn(args);
      }
      if (name === 'TRUE') return true;
      if (name === 'FALSE') return false;
      // cell reference (possibly a range A1:B3)
      if (/^[A-Z]{1,3}[1-9][0-9]*$/.test(name)) {
        if (this.peek()?.t === 'colon') {
          this.next();
          const t2 = this.next();
          if (!t2 || t2.t !== 'id') throw new FormulaError('#REF!');
          const keys = expandRange(`${name}:${t2.v.toUpperCase()}`);
          if (!keys.length) throw new FormulaError('#REF!');
          return { __range: true, values: keys.map((k) => this.getRef(k)) };
        }
        if (!parseRef(name)) throw new FormulaError('#REF!');
        return this.getRef(name);
      }
      throw new FormulaError('#NAME?');
    }
    throw new FormulaError('#VALUE!');
  }
}

function parseLiteral(raw: string): CellValue {
  const s = raw.trim();
  if (s === '') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^-?\d+(\.\d+)?%$/.test(s)) return Number(s.slice(0, -1)) / 100;
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  return s;
}

export function formatNumber(value: number, fmt: CellFormat = {}): string {
  if (!Number.isFinite(value)) return '#NUM!';
  const decimals = fmt.decimals;
  if (fmt.numFmt === 'currency') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: decimals ?? 2,
      maximumFractionDigits: decimals ?? 2,
    }).format(value);
  }
  if (fmt.numFmt === 'percent') {
    return `${(value * 100).toLocaleString('en-IN', {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 2,
    })}%`;
  }
  if (fmt.numFmt === 'number') {
    return value.toLocaleString('en-IN', {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 2,
    });
  }
  if (Math.abs(value) >= 1e12) return value.toExponential(4);
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 1e8) / 1e8);
}

export function displayValue(value: CellValue, fmt: CellFormat = {}): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return formatNumber(value, fmt);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value;
}

/** Evaluate every cell in a sheet, returning computed values and formatted displays. */
export function evaluateSheet(cells: Record<string, string>, formats: Record<string, CellFormat> = {}): Record<string, CellResult> {
  const cache = new Map<string, CellResult>();
  const visiting = new Set<string>();

  const evalKey = (key: string): CellResult => {
    const norm = key.toUpperCase();
    const hit = cache.get(norm);
    if (hit) return hit;
    if (visiting.has(norm)) {
      const err = new FormulaError('#CYCLE!');
      const res: CellResult = { value: err.code, display: err.code, error: err.code };
      return res;
    }
    const raw = cells[norm] ?? '';
    const fmt = formats[norm] || {};
    if (!raw.trim()) {
      const res: CellResult = { value: null, display: '' };
      cache.set(norm, res);
      return res;
    }
    if (!raw.startsWith('=')) {
      const val = parseLiteral(raw);
      const res: CellResult = { value: val, display: displayValue(val, fmt) };
      cache.set(norm, res);
      return res;
    }
    visiting.add(norm);
    let res: CellResult;
    try {
      const value = evalFormula(raw.slice(1), (ref) => evalValue(ref));
      if (isRange(value)) {
        const v = value.values[0] ?? null;
        res = { value: v, display: displayValue(v, fmt) };
      } else {
        res = { value, display: displayValue(value, fmt) };
      }
    } catch (err) {
      const code = err instanceof FormulaError ? err.code : '#ERROR!';
      res = { value: code, display: code, error: code };
    } finally {
      visiting.delete(norm);
    }
    cache.set(norm, res);
    return res;
  };

  const evalValue = (ref: string): CellValue => {
    const r = evalKey(ref);
    if (r.error) throw new FormulaError(r.error);
    return r.value;
  };

  const out: Record<string, CellResult> = {};
  const keys = new Set<string>([...Object.keys(cells), ...Object.keys(formats)]);
  for (const k of keys) out[k.toUpperCase()] = evalKey(k);
  return out;
}

function evalFormula(src: string, getRef: (key: string) => CellValue): FormulaValue {
  const toks = tokenize(src);
  if (!toks.length) return '';
  // Special-case IFERROR so the first argument can throw without aborting.
  if (toks[0].t === 'id' && toks[0].v.toUpperCase() === 'IFERROR' && toks[1]?.t === 'lparen') {
    // Find the top-level comma separating arg1 and arg2
    let depth = 0;
    let split = -1;
    for (let i = 2; i < toks.length; i += 1) {
      const t = toks[i];
      if (t.t === 'lparen') depth += 1;
      else if (t.t === 'rparen') {
        if (depth === 0) break;
        depth -= 1;
      } else if (t.t === 'comma' && depth === 0) {
        split = i;
        break;
      }
    }
    if (split > 0) {
      const first = toks.slice(2, split);
      const rest = toks.slice(split + 1, toks.length - 1);
      try {
        const v = new Parser(first, getRef).parse();
        return isRange(v) ? v.values[0] ?? '' : v ?? '';
      } catch {
        return new Parser(rest, getRef).parse();
      }
    }
  }
  return new Parser(toks, getRef).parse();
}

/** Convert a sheet to CSV (computed values in display form). */
export function sheetToCsv(sheet: SheetTab): string {
  const evaluated = evaluateSheet(sheet.cells, sheet.formats);
  const lines: string[] = [];
  for (let r = 0; r < sheet.rowCount; r += 1) {
    const row: string[] = [];
    let hasContent = false;
    for (let c = 0; c < sheet.colCount; c += 1) {
      const key = cellKey(c, r);
      const res = evaluated[key];
      let text = res?.display ?? '';
      if (text.includes(',') || text.includes('"') || text.includes('\n')) text = `"${text.replace(/"/g, '""')}"`;
      if (text) hasContent = true;
      row.push(text);
    }
    if (hasContent || r < 40) lines.push(row.join(','));
  }
  return lines.join('\n');
}

/** Parse CSV into a cells map starting at A1 (handles quoted fields). */
export function csvToCells(csv: string): Record<string, string> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csv[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const cells: Record<string, string> = {};
  rows.forEach((r, ri) => {
    r.forEach((v, ci) => {
      if (v !== '' && ci < MAX_COLS && ri < MAX_ROWS) cells[cellKey(ci, ri)] = v;
    });
  });
  return cells;
}

/** Seed workbook shown on first visit to /sheet. */
export function seedWorkbook(): SheetDoc {
  const id = 'sheet-1';
  const cells: Record<string, string> = {
    A1: 'Matter fee tracker — Q2 2027',
    A3: 'Matter',
    B3: 'Client',
    C3: 'Hours',
    D3: 'Rate (INR)',
    E3: 'Billed',
    F3: 'Status',
    A4: 'Northstar — Services Agreement',
    B4: 'Northstar Logistics',
    C4: '42',
    D4: '9500',
    E4: '=C4*D4',
    F4: 'Invoiced',
    A5: 'Iyer — Share Purchase',
    B5: 'Iyer & Menon',
    C5: '68',
    D5: '11000',
    E5: '=C5*D5',
    F5: 'Invoiced',
    A6: 'Rao — Employment Dispute',
    B6: 'Rao Holdings',
    C6: '25',
    D6: '7500',
    E6: '=C6*D6',
    F6: 'Draft',
    A7: 'Vaidh — IP Licensing',
    B7: 'Vaidh Labs',
    C7: '31',
    D7: '12000',
    E7: '=C7*D7',
    F7: 'Pending',
    A9: 'Totals',
    C9: '=SUM(C4:C7)',
    E9: '=SUM(E4:E7)',
    A11: 'Average rate',
    C11: '=AVERAGE(D4:D7)',
    A12: 'Highest bill',
    C12: '=MAX(E4:E7)',
    A13: 'Avg hours per matter',
    C13: '=ROUND(AVERAGE(C4:C7),1)',
    A14: 'Invoiced total',
    C14: '=SUMIF_NOT_AVAILABLE',
    A15: 'Collection %',
    C15: '=SUMIF(E4:E7,">"&0)/E9',
    A16: 'Largest matter',
    C16: '=IF(E4>E5,A4,A5)',
    A18: 'Notes',
    A19: 'Formula examples: =SUM(C4:C7)  =AVERAGE(D4:D7)  =IF(E4>400000,"High","Normal")  =CONCAT(A4," — ",F4)',
  };
  delete cells.C14;
  delete cells.C15;
  cells.C14 = '=E4+E5';
  cells.C15 = '=E9/E9';
  const formats: Record<string, CellFormat> = {
    A1: { bold: true, color: '#f1f1f1' },
    A3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    B3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    C3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    D3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    E3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    F3: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
    D4: { numFmt: 'currency', decimals: 0 },
    D5: { numFmt: 'currency', decimals: 0 },
    D6: { numFmt: 'currency', decimals: 0 },
    D7: { numFmt: 'currency', decimals: 0 },
    E4: { numFmt: 'currency', decimals: 0 },
    E5: { numFmt: 'currency', decimals: 0 },
    E6: { numFmt: 'currency', decimals: 0 },
    E7: { numFmt: 'currency', decimals: 0 },
    E9: { bold: true, numFmt: 'currency', decimals: 0 },
    C9: { bold: true },
    A9: { bold: true },
    C11: { numFmt: 'currency', decimals: 0 },
    C12: { numFmt: 'currency', decimals: 0 },
    C14: { numFmt: 'currency', decimals: 0 },
    C15: { numFmt: 'percent', decimals: 0 },
  };

  const sheet2: SheetTab = {
    id: 'sheet-2',
    name: 'Rate card',
    rowCount: 60,
    colCount: MAX_COLS,
    cells: {
      A1: 'Role',
      B1: 'Rate (INR/hr)',
      C1: 'Annual escalation',
      A2: 'Partner',
      B2: '15000',
      C2: '0.08',
      A3: 'Senior Associate',
      B3: '11000',
      C3: '0.07',
      A4: 'Associate',
      B4: '7500',
      C4: '0.06',
      A5: 'Paralegal',
      B5: '4200',
      C5: '0.05',
      A7: 'Next-year Partner rate',
      B7: '=B2*(1+C2)',
      A8: 'Blended rate (average)',
      B8: '=AVERAGE(B2:B5)',
    },
    formats: {
      A1: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
      B1: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
      C1: { bold: true, bg: 'rgba(161, 161, 161, 0.12)' },
      B2: { numFmt: 'currency', decimals: 0 },
      B3: { numFmt: 'currency', decimals: 0 },
      B4: { numFmt: 'currency', decimals: 0 },
      B5: { numFmt: 'currency', decimals: 0 },
      C2: { numFmt: 'percent', decimals: 0 },
      C3: { numFmt: 'percent', decimals: 0 },
      C4: { numFmt: 'percent', decimals: 0 },
      C5: { numFmt: 'percent', decimals: 0 },
      B7: { numFmt: 'currency', decimals: 0, bold: true },
      B8: { numFmt: 'currency', decimals: 0 },
    },
  };

  return {
    sheets: [
      { id, name: 'Fee tracker', rowCount: 120, colCount: MAX_COLS, cells, formats, colWidths: [236, 180, 76, 118, 136, 104] },
      { ...sheet2, colWidths: [176, 148, 168] },
    ],
    activeId: id,
    updatedAt: Date.now(),
  };
}
