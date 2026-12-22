'use client';

/**
 * Skiper 39 — Canvas_Landing_004 (adapted for Samhita)
 * Inspired by the pen-drawn crowd canvas by zadvorsky (CodePen) and the
 * open-source illustration set "Open Peeps" by Pablo Stanley.
 * Original component and artwork: free to use with attribution to Skiper UI.
 *
 * Samhita changes:
 *  - sprite is served locally from /crowd-sheet.png (no external requests)
 *  - `density` / `densityRef` thins the crowd smoothly from 1 → 0, used by the
 *    landing page's GSAP ScrollTrigger so people fade as the page scrolls
 *  - respects prefers-reduced-motion, DPR-aware, cleans up all GSAP timelines
 */

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';

type Peep = {
  img: HTMLImageElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  x: number;
  y: number;
  dw: number;
  dh: number;
  dir: 1 | -1;
  rank: number;
  alpha: number;
  bob: number;
  bobPhase: number;
  tilt: number;
};

type CrowdCanvasProps = {
  src: string;
  /** Number of sprite columns in the sheet (kept from the original API). */
  rows?: number;
  /** Number of sprite rows in the sheet (kept from the original API). */
  cols?: number;
  /** 0 → empty page, 1 → full crowd. */
  density?: number;
  /** Mutable ref for scroll-driven updates without React re-renders. */
  densityRef?: React.RefObject<number>;
  className?: string;
  ariaLabel?: string;
};

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function createPeeps(
  img: HTMLImageElement,
  rows: number,
  cols: number,
  w: number,
  h: number,
): Peep[] {
  const rectWidth = img.width / rows;
  const rectHeight = img.height / cols;
  const total = rows * cols;
  const peeps: Peep[] = [];

  const unit = clamp(h * 0.225, 50, 148);
  const count = w < 640 ? 84 : 138;

  // Shuffle ranks 0..1 so every density step removes an even, varied slice.
  const ranks = Array.from({ length: count }, (_, i) => (i + rand(0, 0.85)) / count);
  for (let i = ranks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
  }

  for (let i = 0; i < count; i++) {
    const cell = Math.floor(Math.random() * total);
    const col = cell % rows;
    const row = Math.floor(cell / rows);
    const depth = Math.random();
    // Foreground figures are larger and lower; background figures smaller and higher.
    const dh = unit * (0.74 + depth * 0.76) * rand(0.92, 1.1);
    const dw = dh * (rectWidth / rectHeight);
    const bandTop = h * (0.64 - depth * 0.08);
    const bandBottom = h * 0.995;
    const y = bandTop + Math.random() * (bandBottom - bandTop);
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;

    peeps.push({
      img,
      sx: col * rectWidth,
      sy: row * rectHeight,
      sw: rectWidth,
      sh: rectHeight,
      x: rand(-dw * 0.5, w - dw * 0.5),
      y,
      dw,
      dh,
      dir,
      rank: ranks[i % ranks.length],
      alpha: 0,
      bob: 0,
      bobPhase: rand(0, Math.PI * 2),
      tilt: rand(-1.4, 1.4),
    });
  }

  // Draw small/background figures first, foreground figures in front.
  return peeps.sort((a, b) => a.dh - b.dh);
}

export function CrowdCanvas({
  src,
  rows = 15,
  cols = 7,
  density = 1,
  densityRef,
  className = '',
  ariaLabel = 'Pen-drawn people walking across the page',
}: CrowdCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const densityFallback = useRef(density);
  densityFallback.current = density;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;
    let peeps: Peep[] = [];
    let timelines: gsap.core.Timeline[] = [];
    let tickerFn: ((time: number, deltaTime: number) => void) | null = null;
    let resizeTimer: number | null = null;
    let width = 0;
    let height = 0;

    const readDensity = () => {
      const raw = densityRef ? densityRef.current : densityFallback.current;
      return Number.isFinite(raw) ? clamp(raw, 0, 1) : 1;
    };

    const sizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const render = (time: number, deltaTime: number) => {
      if (disposed) return;
      ctx.clearRect(0, 0, width, height);
      const targetDensity = readDensity();
      // Time-based smoothing, frame-rate independent.
      const lerp = 1 - Math.exp(-Math.max(1, deltaTime || 16) * 0.0085);

      for (const p of peeps) {
        const active = p.rank < targetDensity - 0.0001;
        const target = active ? 1 : 0;
        const diff = target - p.alpha;
        if (Math.abs(diff) < 0.002) p.alpha = target;
        else p.alpha += diff * lerp;
        if (p.alpha < 0.012) continue;

        const tSec = time || 0;
        const bobY = reduceMotion ? 0 : Math.sin(tSec * 2.1 + p.bobPhase) * p.bob;
        const tilt = reduceMotion ? 0 : Math.sin(tSec * 1.3 + p.bobPhase) * p.tilt;
        const drawW = p.dw;
        const drawH = p.dh;

        ctx.save();
        ctx.globalAlpha = p.alpha * 0.94;
        ctx.translate(p.x + drawW / 2, p.y - drawH / 2 + bobY);
        ctx.rotate((tilt * Math.PI) / 180);
        if (p.dir === -1) ctx.scale(-1, 1);
        ctx.drawImage(p.img, p.sx, p.sy, p.sw, p.sh, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    };

    const image = new Image();
    image.decoding = 'async';
    image.src = src;

    const buildCrowd = () => {
      if (disposed) return;
      timelines.forEach((t) => t.kill());
      timelines = [];
      sizeCanvas();
      peeps = createPeeps(image, rows, cols, width, height);

      if (!reduceMotion) {
        for (const p of peeps) {
          const margin = p.dw * 0.2 + 24;
          const span = width + p.dw + margin * 2;
          const speed = (18 + (p.dh / 160) * 26) * rand(0.82, 1.18);
          const duration = span / speed;

          if (p.dir === 1) {
            const tl = gsap.timeline({ repeat: -1, defaults: { ease: 'none' } });
            tl.fromTo(p, { x: -p.dw - margin }, { x: width + margin, duration });
            tl.progress(Math.random());
            timelines.push(tl);
          } else {
            const tl = gsap.timeline({ repeat: -1, defaults: { ease: 'none' } });
            tl.fromTo(p, { x: width + margin }, { x: -p.dw - margin, duration });
            tl.progress(Math.random());
            timelines.push(tl);
          }
          // Tiny GSAP bob layer adds a hand-drawn step rhythm.
          const bobTl = gsap.timeline({ repeat: -1, yoyo: true, defaults: { ease: 'sine.inOut' } });
          bobTl.fromTo(p, { bob: 0 }, { bob: rand(0.6, 1.8), duration: rand(0.35, 0.62), delay: Math.random() * 0.6 });
          timelines.push(bobTl);
        }
      } else {
        // Static arrangement: spread across the frame, no motion.
        peeps.forEach((p) => {
          p.x = rand(-p.dw * 0.2, width - p.dw * 0.8);
          p.alpha = p.rank < readDensity() - 0.0001 ? 1 : 0;
        });
      }

      // Paint one frame immediately so the crowd never pops in late.
      render(performance.now(), 16);
    };

    const start = () => {
      if (disposed) return;
      buildCrowd();
      tickerFn = (time: number, deltaTime: number) => render(time, deltaTime);
      gsap.ticker.add(tickerFn);
    };

    image.onload = start;
    if (image.complete && image.naturalWidth > 0) start();
    image.onerror = () => start();

    const onResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!disposed && image.naturalWidth > 0) buildCrowd();
      }, 180);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      timelines.forEach((t) => t.kill());
      timelines = [];
      if (tickerFn) gsap.ticker.remove(tickerFn);
      image.onload = null;
      image.onerror = null;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [src, rows, cols, densityRef]);

  // Changing density/densityRef isn't needed for continuation; the ticker reads
  // both live. Keep density prop fresh for the non-ref path.
  useEffect(() => {
    densityFallback.current = density;
  }, [density]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      role="img"
      aria-label={ariaLabel}
      style={{ display: 'block', width: '100%', height: '100%' }}
    />
  );
}

type Skiper39Props = {
  src?: string;
  rows?: number;
  cols?: number;
  density?: number;
  densityRef?: React.RefObject<number>;
  label?: string;
  className?: string;
};

/** Original Skiper 39 demo wrapper, kept for drop-in use in other pages. */
export default function Skiper39({
  src = '/crowd-sheet.png',
  rows = 15,
  cols = 7,
  density = 1,
  densityRef,
  label,
  className = '',
}: Skiper39Props) {
  return (
    <section className={`relative min-h-[90vh] w-full overflow-hidden bg-white ${className}`}>
      <div className="relative z-10 flex min-h-[90vh] items-end justify-center pb-[34vh]">
        {label ? <p className="max-w-3xl px-6 text-center font-sans text-3xl font-medium tracking-tight text-black">{label}</p> : null}
      </div>
      <CrowdCanvas
        src={src}
        rows={rows}
        cols={cols}
        density={density}
        densityRef={densityRef}
        className="absolute inset-x-0 bottom-0 h-[60vh] !w-full"
      />
    </section>
  );
}
