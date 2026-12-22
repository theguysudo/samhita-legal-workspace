import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { gsap } from 'gsap';

/* ==========================================================================
   Samhita Archive — Three.js bookshelf engine

   Renders 25 cloth-bound hardcover volumes as real 3D objects (canvas-painted
   cloth spines, maroon covers with full-colour cover art, gold-foil stamping
   with metalness maps, paper edges) arranged on a sweeping arc like the
   original shelf: the focused volume sits in the middle, the rest curve away
   toward both corners. Drag / wheel / arrows rotate the shelf; hovering lifts
   a book; selecting lifts it off the shelf and turns its cover to the viewer;
   filtering makes unrelated books fall off the shelf while related ones rise
   back into place.
   ========================================================================== */

export type GenreId =
  | 'corporate'
  | 'disputes'
  | 'ip'
  | 'finance'
  | 'employment'
  | 'property'
  | 'public'
  | 'trade';

export interface ArchiveVolume {
  id: string;
  vol: string;
  tone: 'tone-dark' | 'tone-charcoal' | 'tone-ivory' | 'tone-ash';
  t: string;
  au: string;
  y: number;
  g: GenreId;
  cover: string;
}

export interface ShelfOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ShelfCallbacks {
  onActiveChange: (volume: ArchiveVolume) => void;
  onHoverChange: (volume: ArchiveVolume | null) => void;
  onOpenDetail: (volume: ArchiveVolume, origin: ShelfOriginRect | null) => void;
}

export interface ShelfEngine {
  setVisible: (ids: string[]) => void;
  goToVolume: (id: string, open?: boolean) => void;
  step: (delta: number) => void;
  openRandom: () => void;
  select: (id: string) => void;
  closeSelect: (id: string) => void;
  getActiveId: () => string;
  /** Pause rendering while a modal covers the shelf or the tab is hidden. */
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

export interface ShelfEngineOptions {
  container: HTMLElement;
  volumes: ArchiveVolume[];
  initialVisibleIds: string[];
  callbacks: ShelfCallbacks;
}

const BOOK_H = 1.875;
const BOOK_WS = 0.366; // spine width / book thickness
const BOOK_D = 1.275; // cover width
const GAP = 0.034;
const DEG = Math.PI / 180;

/* Hardcover part dimensions */
const BOARD_T = 0.034; // cover board thickness
const PAGE_T = BOOK_WS - BOARD_T * 2 - 0.008; // page block thickness
const PAGE_H = BOOK_H - 0.05; // boards overhang text block
const PAGE_D = BOOK_D - 0.045; // recessed at the fore-edge
const PAGE_Z = -0.012;
const SPINE_R = BOOK_WS / 2;
const SPINE_Z = BOOK_D / 2 - 0.02;
const SPINE_FLATTEN = 0.44;

const COVER_W = 560;
const COVER_H = 824;
const SPINE_W = 128;
const SPINE_H = 656;

const GOLD = '#d5d5d5';

const TONES: Record<ArchiveVolume['tone'], [string, string, string]> = {
  'tone-dark': ['#2e2e2e', '#1e1e1e', '#111111'],
  'tone-charcoal': ['#373737', '#252525', '#161616'],
  'tone-ivory': ['#444444', '#2d2d2d', '#1c1c1c'],
  'tone-ash': ['#353535', '#242424', '#151515'],
};

const ss = (x: number) => x * x * (3 - 2 * x);
const B = (r: number) =>
  Math.abs(r) >= 1 ? Math.sign(r) * 0.5 : (r + Math.sin(Math.PI * r) / Math.PI) / 2;
const F = (r: number) => r * (BOOK_WS + GAP) + (BOOK_D - BOOK_WS + GAP * 14) * B(r);
const ARC_Z = (r: number) => -Math.min(0.975, r * r * 0.01575);
const rel = (idx: number, sv: number, m: number) => {
  let r = ((idx - sv) % m + m) % m;
  if (r >= m / 2) r -= m;
  return r;
};

/* ---- Deterministic randomness for cloth fibres & page edges ---- */

function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/* ---- Canvas painting helpers ---- */

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { canvas, ctx };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function paintCloth(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tone: ArchiveVolume['tone'],
  vertical = false,
  seed = 7,
) {
  const [hi, mid, lo] = TONES[tone] ?? TONES['tone-dark'];
  const g = vertical ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, hi);
  g.addColorStop(0.55, mid);
  g.addColorStop(1, lo);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Woven cloth threads — fine twill weave
  ctx.save();
  ctx.globalAlpha = 0.075;
  const step = Math.max(3, Math.round(w / 160));
  for (let y = 0; y < h; y += step) {
    ctx.fillStyle = y % (step * 2) === 0 ? '#000000' : '#ffffff';
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += step) {
    ctx.fillStyle = x % (step * 2) === 0 ? '#000000' : '#ffffff';
    ctx.fillRect(x, 0, 1, h);
  }
  ctx.restore();

  // Loose fibres and wear — subtle speckle
  const rnd = seeded(seed + w * 13 + h * 7);
  ctx.save();
  for (let i = 0; i < Math.round((w * h) / 380); i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 1 + rnd() * 3;
    const light = rnd() > 0.52;
    ctx.fillStyle = light
      ? `rgba(248, 248, 248, ${0.03 + rnd() * 0.05})`
      : `rgba(0, 0, 0, ${0.04 + rnd() * 0.06})`;
    if (rnd() > 0.4) ctx.fillRect(x, y, len, 1);
    else ctx.fillRect(x, y, 1, len);
  }
  ctx.restore();

  // Gentle key bloom top-left and ground shade
  const rg = ctx.createRadialGradient(w * 0.1, 0, 0, w * 0.1, 0, Math.max(w, h) * 1.15);
  rg.addColorStop(0, 'rgba(236, 236, 236,0.16)');
  rg.addColorStop(0.5, 'rgba(236, 236, 236,0.03)');
  rg.addColorStop(1, 'rgba(0, 0, 0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
  const sg = ctx.createLinearGradient(0, h * 0.58, 0, h);
  sg.addColorStop(0, 'rgba(5, 5, 5,0)');
  sg.addColorStop(1, 'rgba(5, 5, 5,0.24)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h);
}

function wrapTitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  fontAt: (size: number) => string,
) {
  for (let size = 40; size >= 20; size -= 2) {
    ctx.font = fontAt(size);
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (!cur || ctx.measureText(next).width <= maxWidth) cur = next;
      else {
        lines.push(cur);
        cur = word;
      }
    }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) {
      return { size, lines };
    }
  }
  ctx.font = fontAt(20);
  return { size: 20, lines: [text] };
}

/* ---- Spine artwork (colour pass + foil mask) ---- */

function drawSpine(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  v: ArchiveVolume,
  foil = false,
) {
  if (foil) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  } else {
    paintCloth(ctx, w, h, v.tone, true, 11);
    // Gentle cylindrical shading; real lighting does the rest on the mesh
    const lg = ctx.createLinearGradient(0, 0, w, 0);
    lg.addColorStop(0, 'rgba(0, 0, 0,0.24)');
    lg.addColorStop(0.16, 'rgba(242, 242, 242,0.1)');
    lg.addColorStop(0.5, 'rgba(255, 255, 255,0.02)');
    lg.addColorStop(0.84, 'rgba(0, 0, 0,0.08)');
    lg.addColorStop(1, 'rgba(0, 0, 0,0.28)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, w, h);
  }

  const ink = (color: string) => (foil ? '#ffffff' : color);
  const ruleW = Math.max(2, Math.round(w * 0.028));

  // Gilt rules
  const band = (y: number) => {
    ctx.fillStyle = ink(GOLD);
    ctx.globalAlpha = foil ? 1 : 0.92;
    ctx.fillRect(0, y, w, ruleW);
    ctx.globalAlpha = 1;
    if (!foil) {
      ctx.fillStyle = 'rgba(0, 0, 0,0.34)';
      ctx.fillRect(0, y + ruleW, w, 1.5);
      ctx.fillStyle = 'rgba(238, 238, 238,0.14)';
      ctx.fillRect(0, y - 1, w, 1);
    }
  };
  band(Math.round(h * 0.078));
  band(Math.round(h * 0.108));
  band(Math.round(h * 0.872));
  band(Math.round(h * 0.902));

  // Top dot row
  ctx.fillStyle = ink(GOLD);
  ctx.globalAlpha = foil ? 1 : 0.85;
  for (let x = Math.round(w * 0.075); x < w - w * 0.06; x += Math.max(5, Math.round(w * 0.065))) {
    ctx.fillRect(x, Math.round(h * 0.016), Math.round(w * 0.035), Math.max(2, Math.round(h * 0.005)));
  }
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink(GOLD);
  ctx.font = `600 ${Math.round(w * 0.135)}px ui-monospace, "DM Mono", monospace`;
  ctx.fillText(v.vol, w / 2, h * 0.142);
  ctx.fillText(String(v.y), w / 2, h * 0.852);

  // Vertical title, reading bottom to top
  const fontAt = (s: number) => `500 ${s}px Fraunces, Georgia, "Times New Roman", serif`;
  let fs = 44;
  ctx.font = fontAt(fs);
  const maxLen = h * 0.62;
  while (fs > 14 && ctx.measureText(v.t).width > maxLen) {
    fs -= 1.5;
    ctx.font = fontAt(fs);
  }
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = foil ? '#ffffff' : '#e4e4e4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!foil) {
    ctx.shadowColor = 'rgba(0, 0, 0,0.28)';
    ctx.shadowBlur = 2;
    ctx.shadowOffsetY = 1;
  }
  ctx.fillText(v.t, 0, 0);
  ctx.restore();
}

/* ---- Cover artwork (colour pass + foil mask) ---- */

interface CoverLayout {
  padX: number;
  innerW: number;
  wrap: { size: number; lines: string[] };
  lineH: number;
  titleTop: number;
  plate: { x: number; y: number; w: number; h: number };
  footRuleY: number;
}

function coverLayout(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  v: ArchiveVolume,
): CoverLayout {
  const padX = Math.round(w * 0.085);
  const innerW = w - padX * 2;
  const wrap = wrapTitle(
    ctx,
    v.t,
    innerW,
    2,
    (s) => `500 ${s}px Fraunces, Georgia, "Times New Roman", serif`,
  );
  const lineH = wrap.size * 1.12;
  const titleTop = h * 0.165;
  const ty = titleTop + wrap.lines.length * lineH;
  const footRuleY = Math.round(h * 0.918);
  const plateTop = Math.round(ty + h * 0.032);
  const plateBottom = footRuleY - Math.round(h * 0.035);
  return {
    padX,
    innerW,
    wrap,
    lineH,
    titleTop,
    plate: { x: padX, y: plateTop, w: innerW, h: plateBottom - plateTop },
    footRuleY,
  };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  v: ArchiveVolume,
  img: HTMLImageElement | null,
  foil = false,
): CoverLayout {
  const layout = coverLayout(ctx, w, h, v);
  const { padX, innerW, wrap, lineH, titleTop, plate, footRuleY } = layout;

  if (foil) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  } else {
    paintCloth(ctx, w, h, v.tone, false, 23);
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, 'rgba(239, 239, 239,0.12)');
    sheen.addColorStop(0.35, 'rgba(239, 239, 239,0.02)');
    sheen.addColorStop(0.7, 'rgba(0, 0, 0,0.05)');
    sheen.addColorStop(1, 'rgba(0, 0, 0,0.2)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
  }

  const ink = (color: string) => (foil ? '#ffffff' : color);

  // Gilt embossed frame around the board
  const inset = Math.round(w * 0.028);
  roundRect(ctx, inset, inset, w - inset * 2, h - inset * 2, 10);
  ctx.strokeStyle = ink(GOLD);
  ctx.globalAlpha = foil ? 1 : 0.72;
  ctx.lineWidth = Math.max(2, w * 0.004);
  ctx.stroke();
  roundRect(ctx, inset + Math.round(w * 0.011), inset + Math.round(w * 0.011), w - (inset + Math.round(w * 0.011)) * 2, h - (inset + Math.round(w * 0.011)) * 2, 7);
  ctx.globalAlpha = foil ? 1 : 0.42;
  ctx.lineWidth = Math.max(1, w * 0.002);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Header
  ctx.fillStyle = ink(GOLD);
  ctx.globalAlpha = foil ? 1 : 0.86;
  ctx.font = `600 ${Math.round(w * 0.031)}px ui-monospace, "DM Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SAMHITA ARCHIVE', padX, h * 0.07);
  ctx.textAlign = 'right';
  ctx.fillText(`VOL. ${v.vol}`, w - padX, h * 0.07);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink(GOLD);
  ctx.globalAlpha = foil ? 1 : 0.5;
  ctx.fillRect(padX, h * 0.098, innerW, Math.max(1.5, w * 0.003));
  ctx.globalAlpha = 1;

  // Title
  let ty = titleTop;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = foil ? '#ffffff' : '#e5e5e5';
  ctx.font = `500 ${wrap.size}px Fraunces, Georgia, "Times New Roman", serif`;
  if (!foil) {
    ctx.shadowColor = 'rgba(0, 0, 0,0.34)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
  }
  for (const line of wrap.lines) {
    ctx.fillText(line, padX, ty);
    ty += lineH;
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  if (foil) {
    // Gilt border around the cover plate only; the plate itself is print, not foil
    roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 8);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.stroke();
  } else {
    // Cover plate — full-colour cover art on a maroon ground
    roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 8);
    ctx.save();
    ctx.clip();
    const pg = ctx.createLinearGradient(plate.x, plate.y, plate.x + plate.w, plate.y + plate.h);
    pg.addColorStop(0, '#373737');
    pg.addColorStop(0.65, '#171717');
    pg.addColorStop(1, '#0d0d0d');
    ctx.fillStyle = pg;
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h);

    if (img && img.naturalWidth > 0) {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const scale = Math.max(plate.w / iw, plate.h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = plate.x + (plate.w - dw) / 2;
      const dy = plate.y + (plate.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      // A whisper of maroon so the coloured art sits in the cloth palette
      ctx.fillStyle = 'rgba(34, 34, 34, 0.07)';
      ctx.fillRect(plate.x, plate.y, plate.w, plate.h);
    }

    // Soft inner shadow around the plate (debossed print)
    const insetShade = ctx.createLinearGradient(0, plate.y, 0, plate.y + plate.h * 0.06);
    insetShade.addColorStop(0, 'rgba(3, 3, 3,0.5)');
    insetShade.addColorStop(1, 'rgba(3, 3, 3,0)');
    ctx.fillStyle = insetShade;
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h * 0.06);
    const insetShadeL = ctx.createLinearGradient(plate.x, 0, plate.x + plate.w * 0.04, 0);
    insetShadeL.addColorStop(0, 'rgba(3, 3, 3,0.42)');
    insetShadeL.addColorStop(1, 'rgba(3, 3, 3,0)');
    ctx.fillStyle = insetShadeL;
    ctx.fillRect(plate.x, plate.y, plate.w * 0.04, plate.h);
    const bottomShade = ctx.createLinearGradient(0, plate.y + plate.h * 0.7, 0, plate.y + plate.h);
    bottomShade.addColorStop(0, 'rgba(4, 4, 4,0)');
    bottomShade.addColorStop(1, 'rgba(4, 4, 4,0.3)');
    ctx.fillStyle = bottomShade;
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h);

    // Subtle highlight sweep across the plate
    const gl = ctx.createLinearGradient(plate.x, plate.y, plate.x + plate.w * 0.7, plate.y + plate.h);
    gl.addColorStop(0, 'rgba(247, 247, 247,0.15)');
    gl.addColorStop(0.35, 'rgba(247, 247, 247,0.02)');
    gl.addColorStop(1, 'rgba(4, 4, 4,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h);
    ctx.restore();

    roundRect(ctx, plate.x, plate.y, plate.w, plate.h, 8);
    ctx.strokeStyle = 'rgba(213, 213, 213,0.7)';
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.stroke();
    roundRect(ctx, plate.x + Math.max(2, w * 0.005), plate.y + Math.max(2, w * 0.005), plate.w - Math.max(2, w * 0.005) * 2, plate.h - Math.max(2, w * 0.005) * 2, 6);
    ctx.strokeStyle = 'rgba(0, 0, 0,0.38)';
    ctx.lineWidth = Math.max(1, w * 0.002);
    ctx.stroke();
  }

  // Footer
  ctx.fillStyle = ink(GOLD);
  ctx.globalAlpha = foil ? 1 : 0.5;
  ctx.fillRect(padX, footRuleY, innerW, Math.max(1.5, w * 0.003));
  ctx.globalAlpha = foil ? 1 : 0.9;
  ctx.font = `600 ${Math.round(w * 0.029)}px ui-monospace, "DM Mono", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(v.au.toUpperCase(), padX, h * 0.948);
  ctx.textAlign = 'right';
  ctx.fillText(String(v.y), w - padX, h * 0.948);
  ctx.globalAlpha = 1;

  return layout;
}

/* ---- Paper edges ---- */

function drawPages(ctx: CanvasRenderingContext2D, w: number, h: number, vertical = false) {
  ctx.fillStyle = '#e7e7e7';
  ctx.fillRect(0, 0, w, h);
  const rnd = seeded(vertical ? 91 : 53);
  const count = Math.round((vertical ? w : h) / 2.4);
  for (let i = 0; i < count; i++) {
    const p = i * 2.4;
    const shade = rnd();
    ctx.fillStyle =
      shade > 0.82
        ? 'rgba(115, 115, 115,0.34)'
        : shade > 0.5
          ? 'rgba(99, 99, 99,0.16)'
          : 'rgba(250, 250, 250,0.4)';
    const width = 1 + Math.floor(rnd() * 1.4);
    if (vertical) ctx.fillRect(p, 0, width, h);
    else ctx.fillRect(0, p, w, width);
  }
  // Slight foxing / tone variation
  for (let i = 0; i < 40; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 2 + rnd() * 10;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(92, 92, 92,0.08)');
    rg.addColorStop(1, 'rgba(92, 92, 92,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Darkening at the head / tail and near the boards
  const g = vertical
    ? ctx.createLinearGradient(0, 0, 0, h)
    : ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(51, 51, 51,0.3)');
  g.addColorStop(0.1, 'rgba(0, 0, 0,0)');
  g.addColorStop(0.9, 'rgba(0, 0, 0,0)');
  g.addColorStop(1, 'rgba(51, 51, 51,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/* ---- Cloth weave bump map (tiling) ---- */

function makeWeaveBump(): HTMLCanvasElement {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cellX = Math.floor(x / 4);
      const cellY = Math.floor(y / 4);
      const over = ((cellX + cellY) & 1) === 0;
      const fx = (x % 4) / 3;
      const fy = (y % 4) / 3;
      const thread = over ? Math.sin(Math.PI * fy) : Math.sin(Math.PI * fx);
      const v = 128 + (thread - 0.5) * 120 + (over ? 14 : -14);
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, Math.round(v)));
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/* ---- ORM pack: R = AO, G = roughness, B = metalness ---- */

function buildORM(
  w: number,
  h: number,
  opts: {
    clothRough: number;
    foilCanvas: HTMLCanvasElement;
    plate?: { x: number; y: number; w: number; h: number };
    plateRough?: number;
  },
): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const clothG = Math.round(opts.clothRough * 255);
  for (let i = 0; i < w * h; i++) {
    d[i * 4] = 255;
    d[i * 4 + 1] = clothG;
    d[i * 4 + 2] = 0;
    d[i * 4 + 3] = 255;
  }

  if (opts.plate) {
    const p = opts.plate;
    const x0 = Math.max(0, Math.floor(p.x));
    const y0 = Math.max(0, Math.floor(p.y));
    const x1 = Math.min(w, Math.ceil(p.x + p.w));
    const y1 = Math.min(h, Math.ceil(p.y + p.h));
    const pr = Math.round((opts.plateRough ?? 0.46) * 255);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        d[i + 1] = pr;
        d[i + 2] = 0;
      }
    }
  }

  const fctx = opts.foilCanvas.getContext('2d');
  if (fctx) {
    const fd = fctx.getImageData(0, 0, w, h).data;
    const FOIL_ROUGH = 52;
    for (let i = 0; i < w * h; i++) {
      const f = fd[i * 4] / 255;
      if (f > 0.02) {
        const i4 = i * 4;
        d[i4 + 1] = Math.round(d[i4 + 1] * (1 - f) + FOIL_ROUGH * f);
        d[i4 + 2] = Math.round(205 * f);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/* ---- Studio environment for realistic cloth / foil / glass reflections ---- */

function buildStudioEnvironment(pmrem: THREE.PMREMGenerator): {
  texture: THREE.Texture;
  dispose: () => void;
} {
  const envScene = new THREE.Scene();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const box = new THREE.BoxGeometry(1, 1, 1);
  geos.push(box);
  const addPanel = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string,
    intensity: number,
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(box, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    envScene.add(mesh);
  };

  // Warm dark library shell
  const shellGeo = new THREE.BoxGeometry(36, 24, 36);
  geos.push(shellGeo);
  const shellMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#212121'),
    side: THREE.BackSide,
  });
  mats.push(shellMat);
  envScene.add(new THREE.Mesh(shellGeo, shellMat));

  // Large warm key softbox, upper-left front
  addPanel(12, 9, 0.2, -9, 8, 8.5, '#f3f3f3', 4.2);
  // Overhead soft ceiling panel
  addPanel(7, 0.2, 7, 0, 11, 1, '#f8f8f8', 2.8);
  // Cool window fill from the right
  addPanel(10, 8, 0.2, 11, 3.5, 6, '#dadada', 1.5);
  // Warm rim strip behind the shelf
  addPanel(15, 2.6, 0.2, 0, 6.5, -12, '#dedede', 3.0);
  // Low warm bounce from the table
  addPanel(15, 5, 0.2, 0, -3, 11, '#d5d5d5', 1.5);
  // Dim left wall bounce
  addPanel(6, 6, 0.2, -12, 1.5, 2, '#7f7f7f', 0.4);

  const rt = pmrem.fromScene(envScene, 0.045);

  return {
    texture: rt.texture,
    dispose: () => {
      rt.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/* ---- Custom blurred, alpha-faded floor reflection shader ---- */

const ShelfMirrorShader = {
  name: 'ShelfMirrorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;

    void main() {
      vec2 uv = vUv.xy / vUv.w;
      vec3 acc = vec3(0.0);
      float aSum = 0.0;
      for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
          vec4 s = texture2D(tDiffuse, uv + vec2(float(i), float(j)) * 0.0022);
          float w = 1.0 - float(abs(i) + abs(j)) * 0.16;
          acc += s.rgb * s.a * w;
          aSum += s.a * w;
        }
      }
      float alpha = aSum / 25.0;
      vec3 col = aSum > 0.0001 ? acc / aSum : vec3(0.0);
      // Fade the reflection softly into the table
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0) * 0.58);
      #include <colorspace_fragment>
    }
  `,
};

/* ---- Engine ---- */

interface Entry {
  volume: ArchiveVolume;
  group: THREE.Group;
  parts: THREE.Mesh[];
  anim: { fall: number; lift: number; pop: number };
  base: { x: number; z: number; rotY: number; r: number; o: number };
  dir: number;
  phase: number;
}

export async function createShelfEngine(
  opts: ShelfEngineOptions,
): Promise<ShelfEngine | null> {
  const { container, volumes, initialVisibleIds, callbacks } = opts;
  if (typeof window === 'undefined' || !container) return null;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const canvas = renderer.domElement;
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;touch-action:none;';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);

  // Studio HDR environment for PBR cloth sheen, gold foil glints + glass reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnv = buildStudioEnvironment(pmrem);
  scene.environment = studioEnv.texture;

  // Lighting — key (shadows), cool fill, warm rim, gentle hemisphere
  const hemi = new THREE.HemisphereLight(0xcdd8ff, 0x1c2238, 0.42);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe8e2, 2.2);
  key.position.set(-4.4, 7.4, -4.8);
  key.target.position.set(0, 0.4, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.camera.left = -7;
  key.shadow.camera.right = 7;
  key.shadow.camera.top = 5.5;
  key.shadow.camera.bottom = -4.5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  scene.add(key.target);

  const frontKey = new THREE.DirectionalLight(0xe9eeff, 1.1);
  frontKey.position.set(-2.8, 4.2, 7.8);
  scene.add(frontKey);

  const fill = new THREE.DirectionalLight(0x9db8ff, 0.72);
  fill.position.set(6.5, 3.5, 5.5);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffc6ce, 0.85);
  rim.position.set(4.5, 5.2, -6.5);
  scene.add(rim);

  const rimCool = new THREE.DirectionalLight(0xb7a8ff, 0.55);
  rimCool.position.set(-6.5, 4.5, 5.5);
  scene.add(rimCool);

  const root = new THREE.Group();
  scene.add(root);

  // Wait for cover art + display font once, so painted textures are crisp
  const coverKeys = Array.from(new Set(volumes.map((v) => v.cover)));
  const coverImages = new Map<string, HTMLImageElement>();
  await Promise.all(
    coverKeys.map(async (c) => {
      const img = await loadImage(c.startsWith('/') || c.startsWith('http') ? c : `/book-images/${c}`);
      if (img) coverImages.set(c, img);
    }),
  );
  try {
    await Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 500)),
    ]);
  } catch {
    /* fonts unavailable — fall back to serif stack */
  }

  // Shared resources (disposed together on teardown)
  const allTextures: THREE.Texture[] = [];
  const allMaterials: THREE.Material[] = [];
  const allGeometries: THREE.BufferGeometry[] = [];

  const makeTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    allTextures.push(t);
    return t;
  };
  const makeDataTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = maxAniso;
    allTextures.push(t);
    return t;
  };

  // Tiling cloth weave bump map
  const bumpTex = makeDataTex(makeWeaveBump());
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(3, 4);

  // Shared paper-edge materials (ruled across thickness on top/bottom, across height on fore-edge)
  const pagesH = makeCanvas(256, 256);
  drawPages(pagesH.ctx, 256, 256, false);
  const pagesV = makeCanvas(256, 256);
  drawPages(pagesV.ctx, 256, 256, true);
  const pageEdgeMat = new THREE.MeshStandardMaterial({
    map: makeTex(pagesH.canvas),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.25,
    bumpMap: makeTex(pagesH.canvas),
    bumpScale: 0.01,
  });
  const pageTopMat = new THREE.MeshStandardMaterial({
    map: makeTex(pagesV.canvas),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.25,
    bumpMap: makeTex(pagesV.canvas),
    bumpScale: 0.01,
  });
  allMaterials.push(pageEdgeMat, pageTopMat);

  // Shared cloth material per tone (back board, board edges, inner faces)
  const clothMats = new Map<ArchiveVolume['tone'], THREE.MeshPhysicalMaterial>();
  for (const tone of Object.keys(TONES) as ArchiveVolume['tone'][]) {
    const c = makeCanvas(192, 192);
    paintCloth(c.ctx, 192, 192, tone, false, 31);
    const m = new THREE.MeshPhysicalMaterial({
      map: makeTex(c.canvas),
      roughness: 0.72,
      metalness: 0,
      sheen: 0.45,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#cdcdcd'),
      envMapIntensity: 0.8,
      clearcoat: 0.06,
      clearcoatRoughness: 0.5,
      bumpMap: bumpTex,
      bumpScale: 0.018,
    });
    allMaterials.push(m);
    clothMats.set(tone, m);
  }

  // Printed cloth + gold foil material driven by a packed ORM map
  const makeFoilClothMat = (map: THREE.Texture, orm: THREE.Texture) => {
    const m = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap: orm,
      metalnessMap: orm,
      roughness: 1,
      metalness: 1,
      sheen: 0.38,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#cdcdcd'),
      envMapIntensity: 0.85,
      clearcoat: 0.06,
      clearcoatRoughness: 0.5,
      bumpMap: bumpTex,
      bumpScale: 0.016,
    });
    allMaterials.push(m);
    return m;
  };

  // Hardcover geometry — origin at bottom centre; spine on +Z, cover on +X
  const boardGeo = new THREE.BoxGeometry(BOARD_T, BOOK_H, BOOK_D);
  boardGeo.translate(0, BOOK_H / 2, 0);
  const pageGeo = new THREE.BoxGeometry(PAGE_T, PAGE_H, PAGE_D);
  pageGeo.translate(0, BOOK_H / 2, PAGE_Z);
  const spineGeo = new THREE.CylinderGeometry(
    SPINE_R,
    SPINE_R,
    BOOK_H,
    40,
    1,
    false,
    -Math.PI / 2,
    Math.PI,
  );
  spineGeo.translate(0, BOOK_H / 2, 0);
  allGeometries.push(boardGeo, pageGeo, spineGeo);

  const entries: Entry[] = [];
  const byId = new Map<string, Entry>();
  const pickMap = new Map<THREE.Object3D, Entry>();

  volumes.forEach((v, vi) => {
    const clothToneMat = clothMats.get(v.tone) ?? pageEdgeMat;

    // Spine: colour pass, foil mask, ORM pack
    const spineColor = makeCanvas(SPINE_W, SPINE_H);
    drawSpine(spineColor.ctx, SPINE_W, SPINE_H, v, false);
    const spineFoil = makeCanvas(SPINE_W, SPINE_H);
    drawSpine(spineFoil.ctx, SPINE_W, SPINE_H, v, true);
    const spineOrm = buildORM(SPINE_W, SPINE_H, {
      clothRough: 0.72,
      foilCanvas: spineFoil.canvas,
    });
    const spineMat = makeFoilClothMat(makeTex(spineColor.canvas), makeDataTex(spineOrm));

    // Cover: colour pass (full-colour art), foil mask, ORM pack with print plate
    const coverColor = makeCanvas(COVER_W, COVER_H);
    const layout = drawCover(
      coverColor.ctx,
      COVER_W,
      COVER_H,
      v,
      coverImages.get(v.cover) ?? null,
      false,
    );
    const coverFoil = makeCanvas(COVER_W, COVER_H);
    drawCover(coverFoil.ctx, COVER_W, COVER_H, v, null, true);
    const coverOrm = buildORM(COVER_W, COVER_H, {
      clothRough: 0.7,
      plateRough: 0.58,
      plate: layout.plate,
      foilCanvas: coverFoil.canvas,
    });
    const coverMat = makeFoilClothMat(makeTex(coverColor.canvas), makeDataTex(coverOrm));

    // Front board — cover on the +X face, cloth elsewhere
    const frontBoard = new THREE.Mesh(boardGeo, [
      coverMat,
      clothToneMat,
      clothToneMat,
      clothToneMat,
      clothToneMat,
      clothToneMat,
    ]);
    frontBoard.position.x = BOOK_WS / 2 - BOARD_T / 2;

    // Back board — plain cloth
    const backBoard = new THREE.Mesh(boardGeo, clothToneMat);
    backBoard.position.x = -(BOOK_WS / 2 - BOARD_T / 2);

    // Inset page block
    const pageBlock = new THREE.Mesh(pageGeo, [
      pageEdgeMat,
      pageEdgeMat,
      pageTopMat,
      pageTopMat,
      pageEdgeMat,
      pageEdgeMat,
    ]);

    // Rounded spine wrapping the thickness
    const spine = new THREE.Mesh(spineGeo, spineMat);
    spine.position.set(0, 0, SPINE_Z);
    spine.scale.z = SPINE_FLATTEN;

    const parts = [frontBoard, backBoard, pageBlock, spine];
    for (const part of parts) {
      part.castShadow = true;
      part.receiveShadow = false;
    }

    const group = new THREE.Group();
    for (const part of parts) group.add(part);
    group.visible = false;
    root.add(group);

    const entry: Entry = {
      volume: v,
      group,
      parts,
      anim: { fall: 1, lift: 0, pop: 0 },
      base: { x: 0, z: 0, rotY: 0, r: 99, o: 0 },
      dir: vi % 2 === 0 ? -1 : 1,
      phase: vi * 0.73,
    };
    entries.push(entry);
    byId.set(v.id, entry);
    for (const part of parts) pickMap.set(part, entry);
  });

  // Liquid-glass table under the shelf
  const FLOOR_W = 30;
  const FLOOR_D = 10.4;
  const FLOOR_Z = -0.6;

  const slabGeo = new RoundedBoxGeometry(FLOOR_W, 0.26, FLOOR_D, 4, 0.13);
  allGeometries.push(slabGeo);
  const slabMat = new THREE.MeshPhysicalMaterial({
    color: 0x2a3558,
    roughness: 0.16,
    metalness: 0,
    transparent: true,
    opacity: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.6,
    ior: 1.45,
    specularIntensity: 1,
  });
  allMaterials.push(slabMat);
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.set(0, -0.14, FLOOR_Z);
  slab.renderOrder = 0;
  root.add(slab);

  // Books mirrored in the polished glass table
  const mirrorGeo = new THREE.PlaneGeometry(FLOOR_W, FLOOR_D);
  allGeometries.push(mirrorGeo);
  const USE_REFLECTOR = true;
  let mirror: { dispose: () => void } | null = null;
  if (USE_REFLECTOR) {
    const reflector = new Reflector(mirrorGeo, {
      clipBias: 0.003,
      textureWidth: 720,
      textureHeight: 450,
      color: 0x8f9ab8,
      multisample: 2,
      shader: ShelfMirrorShader,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, -0.002, FLOOR_Z);
    reflector.renderOrder = 1;
    const mirrorMat = reflector.material as THREE.ShaderMaterial;
    mirrorMat.transparent = true;
    mirrorMat.depthWrite = false;
    mirrorMat.uniforms.color.value = new THREE.Color(0x8f9ab8);
    root.add(reflector);
    mirror = reflector;
  }

  // Soft baked ambient-occlusion pool under the shelf
  const ao = makeCanvas(512, 256);
  {
    const g = ao.ctx.createRadialGradient(256, 128, 8, 256, 128, 250);
    g.addColorStop(0, 'rgba(17, 17, 17, 0.5)');
    g.addColorStop(0.45, 'rgba(23, 23, 23, 0.26)');
    g.addColorStop(1, 'rgba(23, 23, 23, 0)');
    ao.ctx.save();
    ao.ctx.translate(256, 128);
    ao.ctx.scale(1, 0.5);
    ao.ctx.translate(-256, -128);
    ao.ctx.fillStyle = g;
    ao.ctx.fillRect(0, 0, 512, 256);
    ao.ctx.restore();
  }
  const aoGeo = new THREE.PlaneGeometry(24, 9.4);
  allGeometries.push(aoGeo);
  const aoMat = new THREE.MeshBasicMaterial({
    map: makeTex(ao.canvas),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  allMaterials.push(aoMat);
  const aoPlane = new THREE.Mesh(aoGeo, aoMat);
  aoPlane.rotation.x = -Math.PI / 2;
  aoPlane.position.set(0, 0.001, FLOOR_Z);
  aoPlane.renderOrder = 2;
  root.add(aoPlane);

  // Crisp key-light contact shadows on the table
  const shadowGeo = new THREE.PlaneGeometry(FLOOR_W, FLOOR_D);
  allGeometries.push(shadowGeo);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.34, transparent: true, depthWrite: false });
  allMaterials.push(shadowMat);
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.003, FLOOR_Z);
  shadowPlane.receiveShadow = true;
  shadowPlane.renderOrder = 3;
  root.add(shadowPlane);

  /* ---- Shelf state ---- */

  let visibleSet = new Set<string>(initialVisibleIds);
  let visibleOrder = volumes.filter((v) => visibleSet.has(v.id)).map((v) => v.id);
  let slotOf = new Map<string, number>();
  let M = 0;
  let s = 0;
  let T = 0;

  const rebuildSlots = () => {
    visibleOrder = volumes.filter((v) => visibleSet.has(v.id)).map((v) => v.id);
    slotOf = new Map(visibleOrder.map((id, i) => [id, i]));
    M = visibleOrder.length;
  };
  rebuildSlots();
  s = T = Math.min(5, Math.max(0, M - 1));

  let hoverId: string | null = null;
  let selectedId: string | null = null;
  let selectTimer: number | null = null;
  let lastActiveIdx = -1;
  let disposed = false;
  let viewH = 5.04;
  let pxPerIndex = 50;
  let mouseNX = 0;
  let mouseNY = 0;
  const smoothMouse = { x: 0, y: 0 };

  const activeIdxAt = () => {
    if (M <= 0) return -1;
    return ((Math.round(s) % M) + M) % M;
  };
  const notifyActive = (force = false) => {
    const ai = activeIdxAt();
    if (ai < 0) return;
    if (ai !== lastActiveIdx || force) {
      lastActiveIdx = ai;
      const entry = byId.get(visibleOrder[ai]);
      if (entry) callbacks.onActiveChange(entry.volume);
    }
  };

  // Initial entrance — every book rises onto the shelf
  entries.forEach((entry, i) => {
    entry.anim.fall = 1;
    if (reduce) {
      entry.anim.fall = 0;
    } else {
      gsap.to(entry.anim, {
        fall: 0,
        duration: 0.85,
        delay: 0.035 * i,
        ease: 'back.out(1.25)',
      });
    }
  });
  notifyActive(true);

  /* ---- Camera / viewport ---- */

  const applyViewport = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    const narrow = w < 768;
    const aspect = w / h;
    const fov = narrow ? 38 : 34;
    const camY = narrow ? 1.75 : 2.02;
    const camZ = narrow ? 12.6 : 9.3;
    camera.fov = fov;
    camera.aspect = aspect;
    camera.position.set(0, camY, camZ);
    camera.lookAt(0, camY, 0);
    camera.updateProjectionMatrix();
    viewH = 2 * camZ * Math.tan((fov * DEG) / 2);
    const centerFrac = narrow ? 0.64 : 0.67;
    const desiredCenterY = camY - (centerFrac - 0.5) * viewH;
    root.position.y = desiredCenterY - BOOK_H / 2;
    pxPerIndex = (BOOK_WS + GAP) / (viewH / h);
  };
  applyViewport();
  const ro = new ResizeObserver(() => applyViewport());
  ro.observe(container);

  /* ---- Picking ---- */

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const pick = (clientX: number, clientY: number): Entry | null => {
    if (M <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const targets: THREE.Object3D[] = [];
    for (const e of entries) {
      if (visibleSet.has(e.volume.id) && e.anim.fall < 0.35) targets.push(...e.parts);
    }
    if (!targets.length) return null;
    const hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return null;
    return pickMap.get(hits[0].object) ?? null;
  };

  const projectBookRect = (entry: Entry): ShelfOriginRect => {
    const rect = canvas.getBoundingClientRect();
    entry.group.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const xs = [BOOK_WS / 2, BOOK_WS / 2, BOOK_WS / 2, BOOK_WS / 2, -BOOK_WS / 2, -BOOK_WS / 2, -BOOK_WS / 2, -BOOK_WS / 2];
    const ys = [0, 0, BOOK_H, BOOK_H, 0, 0, BOOK_H, BOOK_H];
    const zs = [-BOOK_D / 2, BOOK_D / 2, -BOOK_D / 2, BOOK_D / 2, -BOOK_D / 2, BOOK_D / 2, -BOOK_D / 2, BOOK_D / 2];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const p = new THREE.Vector3();
    for (let i = 0; i < xs.length; i++) {
      p.set(xs[i], ys[i], zs[i]).applyMatrix4(entry.group.matrixWorld).project(camera);
      const sx = rect.left + (p.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-p.y * 0.5 + 0.5) * rect.height;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
  };

  /* ---- Selection / filtering API ---- */

  const goToIdx = (idx: number) => {
    if (M <= 0) return;
    const base = Math.round(T);
    let r = ((idx - base) % M + M) % M;
    if (r > M / 2) r -= M;
    T = base + r;
  };

  const beginPop = (id: string) => {
    const entry = byId.get(id);
    if (!entry) return;
    selectedId = id;
    hoverId = null;
    callbacks.onHoverChange(null);
    const origin = projectBookRect(entry);
    gsap.killTweensOf(entry.anim);
    gsap.to(entry.anim, {
      pop: 1,
      duration: reduce ? 0 : 0.5,
      ease: 'power3.out',
      overwrite: 'auto',
    });
    selectTimer = window.setTimeout(
      () => {
        selectTimer = null;
        callbacks.onOpenDetail(entry.volume, origin);
      },
      reduce ? 0 : 280,
    );
  };

  const select = (id: string) => {
    if (!visibleSet.has(id) || selectedId) return;
    const entry = byId.get(id);
    if (!entry) return;
    if (selectTimer) {
      clearTimeout(selectTimer);
      selectTimer = null;
    }
    const idx = slotOf.get(id);
    if (idx === undefined) return;
    const r = rel(idx, s, M);
    if (Math.abs(r) > 0.5) {
      T = s + r;
      selectTimer = window.setTimeout(
        () => {
          selectTimer = null;
          beginPop(id);
        },
        reduce ? 0 : 380,
      );
    } else {
      beginPop(id);
    }
  };

  const closeSelect = (id: string) => {
    if (selectTimer) {
      clearTimeout(selectTimer);
      selectTimer = null;
    }
    const entry = byId.get(id);
    if (!entry) return;
    selectedId = null;
    gsap.killTweensOf(entry.anim);
    gsap.to(entry.anim, {
      pop: 0,
      duration: reduce ? 0 : 0.55,
      ease: 'power3.out',
      overwrite: 'auto',
    });
  };

  const setVisible = (ids: string[]) => {
    const nextSet = new Set(ids);
    const nextOrder = volumes.filter((v) => nextSet.has(v.id)).map((v) => v.id);
    if (nextOrder.join('|') === visibleOrder.join('|')) return;
    const prevSet = visibleSet;
    if (selectTimer) {
      clearTimeout(selectTimer);
      selectTimer = null;
    }
    selectedId = null;
    hoverId = null;
    callbacks.onHoverChange(null);

    visibleSet = nextSet;
    rebuildSlots();
    s = T = 0;
    lastActiveIdx = -1;

    volumes.forEach((v, vi) => {
      const entry = byId.get(v.id);
      if (!entry) return;
      const was = prevSet.has(v.id);
      const is = nextSet.has(v.id);
      if (was && !is) {
        // Fall off the shelf
        gsap.killTweensOf(entry.anim);
        gsap.to(entry.anim, {
          fall: 1,
          pop: 0,
          duration: reduce ? 0 : 0.72,
          delay: reduce ? 0 : 0.02 * (vi % 10),
          ease: 'power2.in',
          overwrite: 'auto',
        });
      } else if (!was && is) {
        // Rise back onto the shelf
        gsap.killTweensOf(entry.anim);
        entry.anim.fall = 1;
        entry.anim.pop = 0;
        entry.anim.lift = 0;
        entry.group.visible = true;
        const slot = slotOf.get(v.id) ?? 0;
        gsap.to(entry.anim, {
          fall: 0,
          duration: reduce ? 0 : 0.72,
          delay: reduce ? 0 : 0.05 + 0.025 * (slot % 10),
          ease: 'back.out(1.2)',
          overwrite: 'auto',
        });
      }
    });
    notifyActive(true);
  };

  const step = (delta: number) => {
    if (selectedId) return;
    T = Math.round(T) + delta;
  };

  const goToVolume = (id: string, open = false) => {
    if (!visibleSet.has(id)) return;
    const idx = slotOf.get(id);
    if (idx === undefined) return;
    if (open) select(id);
    else if (!selectedId) goToIdx(idx);
  };

  const openRandom = () => {
    if (M <= 0 || selectedId) return;
    const ai = activeIdxAt();
    const pool = visibleOrder.filter((_, i) => i !== ai);
    const list = pool.length ? pool : visibleOrder;
    const id = list[Math.floor(Math.random() * list.length)];
    if (id) select(id);
  };

  const getActiveId = () => {
    const ai = activeIdxAt();
    return ai >= 0 ? visibleOrder[ai] ?? '' : '';
  };

  /* ---- Pointer / wheel / keyboard ---- */

  let dragging = false;
  let dragMoved = false;
  let dx0 = 0;
  let T0 = 0;
  let pointerIdNow = -1;

  const setCursor = () => {
    canvas.style.cursor = dragging ? (dragMoved ? 'grabbing' : 'default') : hoverId ? 'pointer' : 'grab';
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0 || selectedId) return;
    dragging = true;
    dragMoved = false;
    dx0 = ev.clientX;
    T0 = T;
    pointerIdNow = ev.pointerId;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    hoverId = null;
    callbacks.onHoverChange(null);
    setCursor();
  };

  const onPointerMove = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    mouseNX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    mouseNY = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
    if (dragging) {
      if (!dragMoved && Math.abs(ev.clientX - dx0) > 5) dragMoved = true;
      if (dragMoved) T = T0 - (ev.clientX - dx0) / pxPerIndex;
      setCursor();
      return;
    }
    if (selectedId) {
      if (canvas.style.cursor !== 'default') canvas.style.cursor = 'default';
      return;
    }
    const hit = pick(ev.clientX, ev.clientY);
    const nextHover = hit ? hit.volume.id : null;
    if (nextHover !== hoverId) {
      hoverId = nextHover;
      callbacks.onHoverChange(hit ? hit.volume : null);
      setCursor();
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (pointerIdNow !== -1) {
      try {
        canvas.releasePointerCapture(pointerIdNow);
      } catch {
        /* ignore */
      }
      pointerIdNow = -1;
    }
    if (dragMoved) {
      T = Math.round(T);
    } else if (!selectedId) {
      const hit = pick(ev.clientX, ev.clientY);
      if (hit) {
        const idx = slotOf.get(hit.volume.id);
        if (idx !== undefined) {
          const r = rel(idx, s, M);
          if (Math.abs(r) < 0.5) beginPop(hit.volume.id);
          else goToIdx(idx);
        }
      }
    }
    dragMoved = false;
    setCursor();
  };

  const onPointerLeave = () => {
    mouseNX = 0;
    mouseNY = 0;
    if (!dragging && hoverId) {
      hoverId = null;
      callbacks.onHoverChange(null);
      setCursor();
    }
  };

  let wheelTimer: number | undefined;
  const onWheel = (ev: WheelEvent) => {
    if (selectedId) return;
    if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) || ev.shiftKey) {
      ev.preventDefault();
      const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      T += (delta / pxPerIndex) * 0.55;
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        T = Math.round(T);
      }, 160);
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (selectedId) return;
    if (ev.key === 'ArrowRight') step(1);
    else if (ev.key === 'ArrowLeft') step(-1);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  canvas.style.cursor = 'grab';

  /* ---- Render loop ---- */

  let raf = 0;
  let last = performance.now();
  let paused = false;
  let hidden = typeof document !== 'undefined' && document.hidden;

  const canRun = () => !disposed && !paused && !hidden;
  const stopLoop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const startLoop = () => {
    if (raf || !canRun()) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const onVisibility = () => {
    hidden = document.hidden;
    if (hidden) stopLoop();
    else startLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const setPaused = (next: boolean) => {
    if (paused === next) return;
    paused = next;
    if (paused) stopLoop();
    else startLoop();
  };

  const frame = (now: number) => {
    raf = 0;
    if (!canRun()) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 6.2);

    s += (T - s) * k;
    if (Math.abs(T - s) < 1e-4) s = T;
    if (M > 0 && (s > M * 4 || s < -M * 4)) {
      const sh = Math.round(s / M) * M;
      s -= sh;
      T -= sh;
    }

    const mk = 1 - Math.exp(-dt * 6);
    smoothMouse.x += (mouseNX - smoothMouse.x) * mk;
    smoothMouse.y += (mouseNY - smoothMouse.y) * mk;

    notifyActive();

    const time = now / 1000;
    for (const e of entries) {
      const isVis = visibleSet.has(e.volume.id);
      const anim = e.anim;

      if (isVis) {
        const idx = slotOf.get(e.volume.id) ?? 0;
        const r = M > 0 ? rel(idx, s, M) : 0;
        const o = ss(Math.max(0, 1 - Math.abs(r)));
        const arcRotY = THREE.MathUtils.clamp(-r * 1.15, -12, 12) * DEG;
        e.base.x = F(r);
        e.base.z = ARC_Z(r);
        e.base.rotY = (-64 * o + arcRotY * (1 - o)) * DEG;
        e.base.r = r;
        e.base.o = o;
      }

      const { x: bx, z: bz, rotY: br, o } = e.base;
      const fall = anim.fall;
      const pop = anim.pop;

      const liftTarget = hoverId === e.volume.id && !selectedId ? 1 : 0;
      anim.lift += (liftTarget - anim.lift) * (reduce ? 1 : 1 - Math.exp(-dt * 14));
      const lift = anim.lift;

      const tiltY = smoothMouse.x * 5 * DEG * o;
      const tiltX = -smoothMouse.y * 3.5 * DEG * o;
      const breathe = reduce ? 0 : Math.sin(time * 0.9 + e.phase) * 0.006 * o;

      e.group.position.set(
        bx + e.dir * fall * 0.55,
        -fall * 3.1 + pop * 0.55 + lift * 0.16 + breathe,
        bz + pop * 1.9 + lift * 0.32,
      );
      e.group.rotation.set(
        tiltX + fall * 0.85,
        br - pop * 26 * DEG - lift * 9 * DEG + tiltY,
        fall * e.dir * 0.45,
      );
      e.group.scale.setScalar(Math.max(0.001, 1 + pop * 0.5 - fall * 0.12));

      if (isVis) {
        e.group.visible = true;
      } else {
        e.group.visible = fall < 0.995;
      }
    }

    renderer.render(scene, camera);
  };
  startLoop();

  /* ---- Teardown ---- */

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    raf = 0;
    document.removeEventListener('visibilitychange', onVisibility);
    if (selectTimer) clearTimeout(selectTimer);
    if (wheelTimer) clearTimeout(wheelTimer);
    ro.disconnect();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    for (const e of entries) gsap.killTweensOf(e.anim);
    mirror?.dispose();
    allTextures.forEach((t) => t.dispose());
    allMaterials.forEach((m) => m.dispose());
    allGeometries.forEach((g) => g.dispose());
    studioEnv.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    if (canvas.parentElement === container) container.removeChild(canvas);
  };

  return {
    setVisible,
    goToVolume,
    step,
    openRandom,
    select,
    closeSelect,
    getActiveId,
    setPaused,
    dispose,
  };
}
