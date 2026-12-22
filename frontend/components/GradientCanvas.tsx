'use client';

import * as React from 'react';

/**
 * Bloom Field — the 21st.dev "Pipo" mesh gradient, rendered in WebGL.
 * Dark liquid-glass edition: three radial blobs (indigo / violet / teal) over a
 * deep navy backdrop, each anchored at its own point with a STATIC per-blob phase. Centres drift on a
 * shared elapsed-seconds clock (ph = t * 0.86, amt = 0.72) using
 * sin(ph * k + p) - sin(p), so every modulation is exactly 0 at ph = 0 and
 * motion starts without a snap. uReveal (0 → 1) drives the load-in: the blobs
 * bloom in, one soft light sweep travels across the frame.
 */

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uReveal;
uniform float uAspect;
uniform vec3 uP;
uniform vec3 uP2;
uniform float uMono;

float falloff(float d) {
  if (d <= 0.103) return mix(1.0, 0.844, smoothstep(0.0, 0.103, d));
  if (d <= 0.206) return mix(0.844, 0.5, smoothstep(0.103, 0.206, d));
  if (d <= 0.308) return mix(0.5, 0.156, smoothstep(0.206, 0.308, d));
  if (d <= 0.411) return mix(0.156, 0.0, smoothstep(0.308, 0.411, d));
  return 0.0;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float overlay(float b, float s) {
  return b < 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
}

// One blob: centre in % of the frame, tint, static phases, reveal stagger.
// Falloff stops follow the preset: 1 → .844 → .5 → .156 → 0 over ~41% radius.
vec3 applyBlob(vec3 base, vec2 uv, float aspect, vec2 centrePct, vec3 tint,
               float p, float p2, float stagger, float ph, float amt, float reveal) {
  vec2 drift = vec2(
    (sin(ph * 0.55 + p) - sin(p)) * 14.0 * amt,
    (sin(ph * 0.43 + p2) - sin(p2)) * 14.0 * amt
  ) / 100.0;
  vec2 c = vec2(centrePct.x / 100.0 * aspect, centrePct.y / 100.0) + vec2(drift.x * aspect, drift.y);
  float R = max(
    max(length(vec2(0.0, 0.0) - c), length(vec2(aspect, 0.0) - c)),
    max(length(vec2(0.0, 1.0) - c), length(vec2(aspect, 1.0) - c))
  );
  float rev = smoothstep(stagger, stagger + 0.5, reveal);
  float a = falloff(length(uv - c) / R) * rev;
  return mix(base, tint, a);
}

void main() {
  float aspect = uAspect;
  vec2 uv = vec2(gl_FragCoord.x / uRes.x * aspect, gl_FragCoord.y / uRes.y);

  float ph = uTime * 0.86;
  float amt = 0.72;

  vec3 col = vec3(0.024, 0.035, 0.075); // backdrop #060913

  // teal wash #12384a @ (53.11%, 12.71%) — bottom layer
  col = applyBlob(col, uv, aspect, vec2(53.11, 12.71), vec3(0.055, 0.200, 0.290), uP.z, uP2.z, 0.30, ph, amt, uReveal);
  // indigo #1c3273 @ (25.17%, 75.99%)
  col = applyBlob(col, uv, aspect, vec2(25.17, 75.99), vec3(0.110, 0.200, 0.480), uP.y, uP2.y, 0.15, ph, amt, uReveal);
  // violet #4a2a6e @ (68.1%, 46.03%) — top layer
  col = applyBlob(col, uv, aspect, vec2(68.10, 46.03), vec3(0.270, 0.150, 0.420), uP.x, uP2.x, 0.00, ph, amt, uReveal);

  // ground shade so the lower band settles into deep ink
  col *= mix(1.0, 0.72, smoothstep(0.45, 1.0, uv.y));

  // Workspace monochrome mode: turn the dark field into a high-contrast silver light field.
  // Large luminous forms give the frosted panels something to visibly blur and refract.
  if (uMono > 0.5) {
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float glow = smoothstep(0.018, 0.165, lum);
    float pearl = pow(glow, 1.35);
    col = vec3(mix(0.022, 0.44, pearl));
  }

  // static film grain (stand-in for the preset's feTurbulence overlay, ~14%)
  float g = hash(gl_FragCoord.xy);
  col = mix(col, vec3(overlay(col.r, g), overlay(col.g, g), overlay(col.b, g)), 0.14);

  // one soft light sweep across the load-in
  float sweepPos = mix(-0.35, 1.35, uReveal);
  float sd = (uv.x / aspect + uv.y) * 0.5 - sweepPos;
  col += exp(-sd * sd * 60.0) * sin(3.14159 * clamp(uReveal, 0.0, 1.0)) * 0.035;

  gl_FragColor = vec4(col, 1.0);
}
`;

export function GradientCanvas({
  reveal,
  mono = false,
}: {
  reveal?: React.RefObject<{ v: number }>;
  mono?: boolean;
}) {
  const ref = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) throw new Error('shader');
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'uRes');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uReveal = gl.getUniformLocation(prog, 'uReveal');
    const uAspect = gl.getUniformLocation(prog, 'uAspect');
    const uP = gl.getUniformLocation(prog, 'uP');
    const uP2 = gl.getUniformLocation(prog, 'uP2');
    const uMono = gl.getUniformLocation(prog, 'uMono');
    gl.uniform1f(uMono, mono ? 1 : 0);

    // Static per-blob phases, hashed once from the seed — never per frame.
    const phase = (i: number) => {
      const x = Math.sin(12.9898 + i * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    gl.uniform3f(uP, phase(1), phase(2), phase(3));
    gl.uniform3f(uP2, phase(4), phase(5), phase(6));

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = (t: number, v: number) => {
      gl.uniform1f(uTime, t);
      gl.uniform1f(uReveal, v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const resize = () => {
      // The mesh is soft and out-of-focus: render below CSS resolution to cut fragment
      // work by ~3-5x, then let the browser scale it up. Big win on Retina / 4K screens.
      const scale = Math.min(1, window.devicePixelRatio || 1) * 0.7;
      canvas.width = Math.max(1, Math.floor(window.innerWidth * scale));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uAspect, window.innerWidth / Math.max(1, window.innerHeight));
    };
    resize();
    window.addEventListener('resize', resize);

    if (reduce) {
      draw(0, 1);
      return () => window.removeEventListener('resize', resize);
    }

    // Slow drifting gradient: 30fps is visually identical to 60fps and halves GPU wakeups.
    // Stop drawing entirely while the tab is hidden.
    const FRAME_MS = 1000 / 30;
    let elapsed = 0;
    let lastRender = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      if (now - lastRender < FRAME_MS) {
        raf = requestAnimationFrame(loop);
        return;
      }
      elapsed += Math.min(0.1, (now - lastRender) / 1000);
      lastRender = now;
      draw(elapsed, reveal?.current?.v ?? 1);
      raf = requestAnimationFrame(loop);
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        lastRender = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(loop);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [reveal, mono]);

  return <canvas ref={ref} className="gradient-canvas" aria-hidden="true" />;
}
