'use client';

import * as React from 'react';
import {
  JUSTICE_ASCII,
  JUSTICE_ASCII_COLS,
  JUSTICE_ASCII_RGB_B64,
  JUSTICE_ASCII_ROWS,
} from '@/lib/ascii-art';

function decodeRgbBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function ColoredAsciiCanvas({ className = '' }: { className?: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const lines = JUSTICE_ASCII.split('\n');
    const rgb = decodeRgbBase64(JUSTICE_ASCII_RGB_B64);

    // Logical crisp high-res canvas preserving the exact 210x61 ASCII proportions (~1.80:1)
    const render = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.min(1360, Math.max(760, canvas.parentElement?.clientWidth || 1280));
      const cellW = targetW / JUSTICE_ASCII_COLS;
      const cellH = cellW * 1.88; // matches monospace visual aspect ratio
      const targetH = cellH * JUSTICE_ASCII_ROWS;

      canvas.width = Math.round(targetW * dpr);
      canvas.height = Math.round(targetH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep neutral plate ground so monochrome glyphs read on ink
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(0, 0, targetW, targetH);

      const fontSize = cellH * 0.96;
      ctx.font = `600 ${fontSize.toFixed(2)}px "DM Mono", ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';

      let ptr = 0;
      for (let ry = 0; ry < JUSTICE_ASCII_ROWS; ry++) {
        const line = lines[ry] ?? '';
        const cy = (ry + 0.5) * cellH;
        for (let cx = 0; cx < JUSTICE_ASCII_COLS; cx++) {
          const ch = line[cx] ?? ' ';
          const r = rgb[ptr++];
          const g = rgb[ptr++];
          const b = rgb[ptr++];
          if (ch === ' ') continue;
          const v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillText(ch, (cx + 0.5) * cellW, cy);
        }
      }
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(render);
    } else {
      render();
    }
    render();

    window.addEventListener('resize', render);
    return () => window.removeEventListener('resize', render);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`block h-full w-full object-cover object-center ${className}`}
      role="img"
      aria-label="Monochrome detailed ASCII art of scales of justice, gavel, and law volumes"
    />
  );
}
