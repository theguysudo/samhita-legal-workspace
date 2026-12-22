'use client';

import * as React from 'react';

type RGB = [number, number, number];

// Exact palette from 21st.dev "Pulse bar slitted glass"
const PALETTE: RGB[] = [
  [50, 50, 50],   // #323232 Navy @ 0%
  [140, 140, 140], // #8c8c8c Coral @ 63%
  [195, 195, 195], // #c3c3c3 Ibis pink @ 91%
  [244, 244, 244], // #f4f4f4 Cream @ 100%
];

const BACKDROP: RGB = [50, 50, 50]; // #323232
const COUNT = 6;
const FADE = 0.25;
const SPREAD = -0.22;
const SOFTNESS = 0.29;
const DISTORTION = 0.28;
const SCALE = 0.68;
const VIGNETTE = 0.13;
const SEED = 239191696;
const SPEED = 0.17;
const AMT = 0.35;
const DIR = 1;

function seeded(i: number): number {
  const x = Math.sin(SEED * 0.00001 + i * 12.9898) * 43758.5453;
  return (x - Math.floor(x)) * Math.PI * 2;
}

function rgbStr(c: RGB, a = 1): string {
  if (a >= 1) return `rgb(${c[0].toFixed(2)}, ${c[1].toFixed(2)}, ${c[2].toFixed(2)})`;
  return `rgba(${c[0].toFixed(2)}, ${c[1].toFixed(2)}, ${c[2].toFixed(2)}, ${a.toFixed(4)})`;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function PulseBarCanvas({ className = '' }: { className?: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const phases = Array.from({ length: COUNT }, (_, i) => seeded(i + 1));

    let w = 0;
    let h = 0;
    let rafId = 0;
    const startMs = performance.now();

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = Math.max(1, window.innerWidth);
      h = Math.max(1, window.innerHeight);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      const t = reduce ? 0 : (now - startMs) * 0.001;
      const ph = t * SPEED;
      const spin = ph * DIR;

      // 1. Exact backdrop fill (#323232)
      ctx.fillStyle = '#323232';
      ctx.fillRect(0, 0, w, h);

      // 2. Exact horizontal 6-bar gradient field matching:
      //    #323232 0..14.25% | #8c8c8c 19.08..30.92% | #c3c3c3 35.75..47.58%
      //    #f4f4f4 52.42..64.25% | #323232 69.08..80.92% | #8c8c8c 85.75..100%
      const slot = 1 / COUNT;
      const halfSoft = (SOFTNESS * slot) / 2;
      const fieldGrad = ctx.createLinearGradient(0, 0, w, 0);

      for (let i = 0; i < COUNT; i++) {
        const col = PALETTE[i % PALETTE.length];
        const edgeShift =
          (Math.sin(spin * 2.2 + phases[i]) - Math.sin(phases[i])) * AMT * 0.018 * DISTORTION;
        const start = i === 0 ? 0 : Math.max(0, Math.min(1, i * slot + halfSoft + edgeShift));
        const end =
          i === COUNT - 1 ? 1 : Math.max(0, Math.min(1, (i + 1) * slot - halfSoft + edgeShift));
        fieldGrad.addColorStop(Math.min(start, end), rgbStr(col));
        fieldGrad.addColorStop(Math.max(start, end), rgbStr(col));
      }
      ctx.fillStyle = fieldGrad;
      ctx.fillRect(0, 0, w, h);

      // 3. Animated Pulse Bars (ramp envelope + spread -22 + fade 25 toward #323232)
      const slotW = w / COUNT;
      const barW = slotW * (1 - SPREAD);
      const overlap = (barW - slotW) * 0.5;

      for (let i = 0; i < COUNT; i++) {
        const u = i / (COUNT - 1);
        const col = PALETTE[i % PALETTE.length];
        const p = phases[i];

        // Ramp envelope + zero-at-ph=0 shimmer clock (no Math.round anywhere)
        const ramp = 0.55 + 0.45 * u;
        const envShimmer = (Math.sin(spin * 3.0 + p) - Math.sin(p)) * AMT * 0.55;
        const shiftY = (Math.cos(spin * 1.9 + p) - Math.cos(p)) * AMT * DISTORTION * 0.14;
        const barH = h * Math.max(0.32, Math.min(1.0, ramp * (0.72 + SCALE * 0.38) + envShimmer));

        const bx = i * slotW - overlap;
        const by = (h - barH) * 0.5 + shiftY * h;

        const barTop = lerpRgb(col, BACKDROP, FADE + 0.15);
        const barCore = lerpRgb(col, BACKDROP, FADE * 0.12);
        const barBot = lerpRgb(col, BACKDROP, FADE + 0.2);

        const vGrad = ctx.createLinearGradient(0, by, 0, by + barH);
        vGrad.addColorStop(0, rgbStr(barTop, 0));
        vGrad.addColorStop(0.24, rgbStr(barCore, 0.72));
        vGrad.addColorStop(0.54, rgbStr(barCore, 0.86));
        vGrad.addColorStop(0.8, rgbStr(barBot, 0.62));
        vGrad.addColorStop(1, rgbStr(barBot, 0));

        ctx.fillStyle = vGrad;
        ctx.fillRect(bx, by, barW, barH);
      }

      // 4. Exact top navy wash: linear-gradient(0deg, rgba(50,50,50,0) 0%, rgba(50,50,50,0.25) 100%)
      const wash = ctx.createLinearGradient(0, h, 0, 0);
      wash.addColorStop(0, 'rgba(50, 50, 50, 0)');
      wash.addColorStop(1, 'rgba(50, 50, 50, 0.25)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);

      // 5. Exact radial vignette: circle at 50% 50%, transparent 52%, rgba(0,0,0,0.104) 100%
      const rad = Math.max(w, h) * 0.71;
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, rad * 0.52, w * 0.5, h * 0.5, rad);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, `rgba(0, 0, 0, ${(VIGNETTE * 0.8).toFixed(4)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      if (!reduce) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      style={{ zIndex: 0, backgroundColor: '#323232' }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
