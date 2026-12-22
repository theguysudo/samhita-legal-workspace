'use client';

import * as React from 'react';

/**
 * A WebGL light sweep for filled controls. Drop <ShineCanvas /> inside a
 * button/link that has `position: relative; overflow: hidden`; the band
 * travels across once per hover or keyboard focus. One shared rAF loop
 * renders every mounted instance and stops when all are idle.
 */

const VERT = `attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uPos;
uniform float uIntensity;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float x = uv.x + uv.y * 0.35;
  float d = x - mix(-0.7, 2.0, uPos);
  float a = exp(-d * d * 26.0) * uIntensity * 0.45;
  gl_FragColor = vec4(vec3(1.0) * a, a);
}
`;

interface Instance {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  uRes: WebGLUniformLocation | null;
  uPos: WebGLUniformLocation | null;
  uIntensity: WebGLUniformLocation | null;
  intensity: number;
  target: number;
  pos: number;
  t: number;
  enterAt: number;
  dirty: boolean;
}

const instances = new Set<Instance>();
let rafId = 0;
let lastMs = 0;

function render(inst: Instance) {
  const { gl } = inst;
  gl.uniform2f(inst.uRes, inst.canvas.width, inst.canvas.height);
  gl.uniform1f(inst.uPos, -0.7 + (2.7) * inst.pos);
  gl.uniform1f(inst.uIntensity, inst.intensity);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  inst.dirty = true;
}

function clearOnce(inst: Instance) {
  inst.gl.clearColor(0, 0, 0, 0);
  inst.gl.clear(inst.gl.COLOR_BUFFER_BIT);
  inst.dirty = false;
}

function tick(now: number) {
  rafId = 0;
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;
  let active = false;
  for (const inst of instances) {
    inst.t += dt;
    inst.intensity += (inst.target - inst.intensity) * (1 - Math.exp(-dt * 12));
    if (inst.target > 0) {
      inst.pos = Math.min(1, (inst.t - inst.enterAt) / 1.15);
      render(inst);
      active = true;
    } else if (inst.intensity > 0.004) {
      render(inst);
      active = true;
    } else if (inst.dirty) {
      clearOnce(inst);
    }
  }
  if (active) rafId = requestAnimationFrame(tick);
}

function wake() {
  if (!rafId) {
    lastMs = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

export function ShineCanvas() {
  const ref = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const host = canvas.parentElement;
    if (!host) return;
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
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

    const inst: Instance = {
      canvas,
      gl,
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uPos: gl.getUniformLocation(prog, 'uPos'),
      uIntensity: gl.getUniformLocation(prog, 'uIntensity'),
      intensity: 0,
      target: 0,
      pos: 0,
      t: 0,
      enterAt: 0,
      dirty: false,
    };

    const size = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    size();

    const onEnter = () => {
      inst.target = 1;
      inst.enterAt = inst.t;
      wake();
    };
    const onLeave = () => {
      inst.target = 0;
      wake();
    };

    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('focusin', onEnter);
    host.addEventListener('focusout', onLeave);
    window.addEventListener('resize', size);
    instances.add(inst);
    wake();

    return () => {
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('focusin', onEnter);
      host.removeEventListener('focusout', onLeave);
      window.removeEventListener('resize', size);
      instances.delete(inst);
    };
  }, []);

  return <canvas ref={ref} className="shine-canvas" aria-hidden="true" />;
}
