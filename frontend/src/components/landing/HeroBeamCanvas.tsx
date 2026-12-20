import { useEffect, useRef, useState, type RefObject } from "react";

const VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBeamX;
uniform float uIntensity;
uniform vec4 uSurface;
uniform vec3 uTint;

float gauss(float x) { return exp(-x * x); }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  float bx = uBeamX;
  float dx = p.x - bx;
  float sy = uSurface.y;
  float t = clamp(p.y / max(sy, 1.0), 0.0, 1.0);

  // Gentle animated streaks travelling down the beam (kept subtle so the
  // column reads as smooth volumetric light, not a distorted ribbon).
  float streak = 0.9 + 0.14 * sin(p.y * 0.06 - uTime * 1.8 + 0.6 * sin(dx * 0.03 + uTime * 0.15));
  // Parabolic flare: the column widens smoothly as it nears the surface,
  // like liquid light pouring onto a glass tabletop (not a rigid triangle).
  float widen = 26000.0 / pow(abs(p.y - sy) + 40.0, 1.35);
  float coreW = min(mix(20.0, 110.0, pow(t, 1.5)) + widen, 300.0);
  float haloW = mix(220.0, 640.0, pow(t, 1.25));
  float core = gauss(dx / coreW);
  float halo = gauss(dx / haloW) * 0.42;
  float fadeBelow = 1.0 - smoothstep(sy - 30.0, sy + 46.0, p.y);
  float beam = (core * 1.05 + halo) * streak * fadeBelow;
  // Billowing mist plumes around the shaft, stronger toward the lower hero.
  float mist = fbm(vec2(p.x * 0.0035 - uTime * 0.045, p.y * 0.0035 - uTime * 0.03))
             * gauss(dx / 420.0)
             * (0.3 + 0.7 * t)
             * (1.0 - smoothstep(sy - 60.0, sy + 140.0, p.y));
  // Top nozzle bloom: light originates from a soft corona at the top chrome.
  vec2 nozzleC = vec2(bx, uResolution.y * 0.03);
  vec2 nd = p - nozzleC;
  float nozzleSigma = uResolution.y * 0.09;
  float nozzle = exp(-dot(nd, nd) / (2.0 * nozzleSigma * nozzleSigma));
  float corner = exp(-length(p - vec2(uSurface.z, sy)) / 190.0) * step(sy - 4.0, p.y) * step(p.y, sy + 90.0);

  // Horizontal splash / rim flare where the beam lands on the frame top edge.
  float dy = p.y - sy;
  float pool = gauss(dy / 30.0);
  float hx = smoothstep(uSurface.x - 260.0, uSurface.x + 120.0, p.x)
           * (1.0 - smoothstep(uSurface.z - 120.0, uSurface.z + 260.0, p.x));
  float prox = gauss(dx / 360.0);
  float splash = pool * hx * (0.3 + 0.95 * prox);
  float wrap = gauss((p.y - (sy + 12.0)) / 30.0) * hx * prox * step(uSurface.x, p.x) * step(p.x, uSurface.z);
  float spill = exp(-max(p.y - sy, 0.0) / 52.0) * gauss(dx / 95.0)
              * step(uSurface.x - 20.0, p.x) * step(p.x, uSurface.z + 20.0);

  vec3 white = vec3(1.0, 0.945, 0.957);
  vec3 bodyTint = mix(uTint, vec3(0.42, 0.043, 0.133), t * 0.55);
  vec3 col = bodyTint * (halo * 0.55 + splash * 0.85 + wrap * 0.55 + spill * 0.4 + mist * 0.6)
           + mix(uTint, white, 0.72) * core * 1.15
           + white * splash * prox * 0.55
           + white * nozzle * 1.1
           + uTint * corner * 0.55;
  float alpha = clamp(beam + splash * 0.9 + wrap * 0.5 + mist * 0.32 + nozzle * 0.8 + corner * 0.45, 0.0, 1.0) * uIntensity;
  outColor = vec4(col * alpha * uIntensity, alpha);
}
`;

interface BeamUniforms {
  time: WebGLUniformLocation | null;
  beamX: WebGLUniformLocation | null;
  intensity: WebGLUniformLocation | null;
  surface: WebGLUniformLocation | null;
  tint: WebGLUniformLocation | null;
  resolution: WebGLUniformLocation | null;
}

interface FallbackGeom {
  readonly beamX: number;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export default function HeroBeamCanvas({
  surfaceRef,
}: {
  readonly surfaceRef: RefObject<HTMLElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState<boolean>(false);
  const [fbGeom, setFbGeom] = useState<FallbackGeom>({ beamX: 0, top: 0, left: 0, width: 0, height: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let raf = 0;
    let visible = true;
    let useFallback = false;
    let gl: WebGL2RenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let uniforms: BeamUniforms | null = null;
    let start = performance.now();

    const measure = () => {
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const rect = container.getBoundingClientRect();
      const s = surfaceRef.current?.getBoundingClientRect();
      const width = Math.max(1, cw);
      const beamFrac = width < 640 ? 0.62 : 0.8;
      return {
        cw,
        ch,
        beamX: width * beamFrac,
        intensity: width < 640 ? 0.55 : 1,
        surface: [
          s ? s.left - rect.left : width * 0.12,
          s ? s.top - rect.top : ch * 0.78,
          s ? s.right - rect.left : width * 0.88,
          s ? s.bottom - rect.top : ch * 0.82,
        ] as const,
      };
    };

    const compile = (type: number, src: string): WebGLShader | null => {
      if (!gl) return null;
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    try {
      gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    } catch {
      gl = null;
    }
    if (gl) {
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      if (vs && fs) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            program = null;
          }
        }
      }
      if (program) {
        gl.useProgram(program);
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.clearColor(0, 0, 0, 0);
        uniforms = {
          time: gl.getUniformLocation(program, "uTime"),
          beamX: gl.getUniformLocation(program, "uBeamX"),
          intensity: gl.getUniformLocation(program, "uIntensity"),
          surface: gl.getUniformLocation(program, "uSurface"),
          tint: gl.getUniformLocation(program, "uTint"),
          resolution: gl.getUniformLocation(program, "uResolution"),
        };
        gl.uniform3f(uniforms.tint, 1.0, 0.165, 0.329);
      }
    }

    if (!gl || !program || !uniforms) {
      // WebGL2 unavailable/failed: hide the canvas (display:none via state, so
      // its buffer can never present) and use CSS gradient layers instead.
      // Deliberately do not loseContext(): StrictMode remounts reuse the same
      // canvas element, and a lost context could never compile again.
      useFallback = true;
      setFallback(true);
      gl = null;
      program = null;
      uniforms = null;
    }

    function drawFrame(timeMs: number) {
      if (!gl || !program || !uniforms) return;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uniforms.time, timeMs / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const resize = () => {
      const m = measure();
      if (useFallback) {
        setFbGeom({
          beamX: m.beamX,
          top: m.surface[1],
          left: m.surface[0],
          width: Math.max(0, m.surface[2] - m.surface[0]),
          height: m.ch,
        });
        return;
      }
      if (!gl || !program || !uniforms) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const w = Math.max(1, Math.round(container.clientWidth * dpr));
      const h = Math.max(1, Math.round(container.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
      const scale = canvas.width / Math.max(1, container.clientWidth);
      gl.uniform1f(uniforms.beamX, m.beamX * scale);
      gl.uniform1f(uniforms.intensity, m.intensity);
      gl.uniform4f(
        uniforms.surface,
        m.surface[0] * scale,
        m.surface[1] * scale,
        m.surface[2] * scale,
        m.surface[3] * scale,
      );
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (reducedMotion) drawFrame(0);
    };

    const loop = (now: number) => {
      if (!reducedMotion && !useFallback) drawFrame(now - start);
      if (visible && !reducedMotion && !useFallback) raf = window.requestAnimationFrame(loop);
    };

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              visible = entries[0]?.isIntersecting ?? true;
              if (visible && !reducedMotion && !useFallback) {
                cancelAnimationFrame(raf);
                raf = window.requestAnimationFrame(loop);
              }
            },
            { threshold: 0.02 },
          )
        : null;
    io?.observe(container);

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    if (surfaceRef.current) ro?.observe(surfaceRef.current);
    window.addEventListener("resize", resize);
    resize();
    start = performance.now();
    if (!reducedMotion && visible && !useFallback) raf = window.requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      // No loseContext here: React StrictMode remounts reuse this canvas, and
      // the browser reclaims the context when the element is truly removed.
    };
  }, [surfaceRef]);

  return (
    <div ref={containerRef} className="absolute inset-0" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="bl-beam-canvas"
        style={fallback ? { display: "none" } : undefined}
      />
      {fallback && (
        <>
          <div
            className="absolute top-0"
            style={{
              left: fbGeom.beamX - 220,
              width: 440,
              height: Math.max(fbGeom.top, 1),
              background:
                "linear-gradient(90deg, transparent 0%, rgba(255,42,84,0.35) 42%, rgba(255,255,255,0.92) 50%, rgba(255,42,84,0.35) 58%, transparent 100%)",
              filter: "blur(10px)",
            }}
          />
          <div
            className="absolute rounded-[100%]"
            style={{
              left: fbGeom.beamX - 170,
              top: Math.max(0, fbGeom.height * 0.03 - 70),
              width: 340,
              height: 140,
              background:
                "radial-gradient(ellipse at center, rgba(255,244,246,0.9) 0%, rgba(255,42,84,0.45) 45%, transparent 72%)",
              filter: "blur(12px)",
            }}
          />
          <div
            className="absolute rounded-[100%]"
            style={{
              left: fbGeom.left - 160,
              top: fbGeom.top - 45,
              width: fbGeom.width + 320,
              height: 90,
              background:
                "radial-gradient(ellipse at center, rgba(255,255,255,0.85) 0%, rgba(255,42,84,0.4) 42%, transparent 72%)",
              filter: "blur(12px)",
            }}
          />
        </>
      )}
    </div>
  );
}
