"use client";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Brand gradient field: a slow domain-warped colour field (ember → magenta → violet, with a hint of
 * ice) seen through a fine halftone dot screen plus film grain. Raw WebGL, no 3D library.
 * Follows the site theme, pauses when off-screen / tab hidden, and renders one still frame
 * for reduced-motion users. A CSS gradient sits underneath as the no-WebGL fallback.
 */
const FRAG = `
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_light;
uniform float u_scroll;
uniform float u_dot;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float a = hash(i), b = hash(i+vec2(1.,0.)), c = hash(i+vec2(0.,1.)), d = hash(i+vec2(1.,1.));
  vec2 u = f*f*(3.-2.*f);
  return mix(a,b,u.x) + (c-a)*u.y*(1.-u.x) + (d-b)*u.x*u.y;
}
float fbm(vec2 p){
  float v = 0., a = .5;
  mat2 r = mat2(.8,-.6,.6,.8);
  for(int i=0;i<4;i++){ v += a*noise(p); p = r*p*2.02; a *= .5; }
  return v;
}
vec3 field(vec2 uv){
  float t = u_time*.035;
  vec2 p = uv*vec2(1.6,1.25) + vec2(0., u_scroll*.35);
  vec2 q = vec2(fbm(p + vec2(0., t)), fbm(p + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p + 3.5*q + vec2(1.7, 9.2) + t*1.4), fbm(p + 3.5*q + vec2(8.3, 2.8) - t));
  float f = fbm(p + 3.*r);

  // dark palette
  vec3 base   = vec3(.027,.024,.043);
  vec3 violet = vec3(.24,.10,.46);
  vec3 ember  = vec3(1.,.42,.10);
  vec3 magenta= vec3(1.,.18,.53);
  vec3 gold   = vec3(1.,.77,.24);
  vec3 ice    = vec3(.38,.90,1.);
  // light palette (pastel)
  vec3 lbase   = vec3(.969,.961,.949);
  vec3 lviolet = vec3(.80,.74,.98);
  vec3 lember  = vec3(1.,.71,.52);
  vec3 lmag    = vec3(1.,.62,.80);
  vec3 lgold   = vec3(1.,.88,.62);
  vec3 lice    = vec3(.62,.90,1.);

  base = mix(base, lbase, u_light); violet = mix(violet, lviolet, u_light);
  ember = mix(ember, lember, u_light); magenta = mix(magenta, lmag, u_light);
  gold = mix(gold, lgold, u_light); ice = mix(ice, lice, u_light);

  vec3 col = mix(base, violet, smoothstep(.2,.75,f));
  col = mix(col, magenta, smoothstep(.45,.95, q.x*f*1.9) * .6);
  col = mix(col, ember, smoothstep(.42,.95, r.y*1.25) * .95);
  col = mix(col, gold, smoothstep(.72,1., f*r.x*1.9) * .55);
  col = mix(col, ice, smoothstep(.78,1., q.y*1.15) * .35);

  // luminous prismatic ribbon sweeping across the top, fading to the page colour at the bottom
  float by = (uv.y - .80 + .22*uv.x/ max(1., u_res.x/u_res.y) - .07*sin(uv.x*1.8 + t*5.)) * 4.2;
  float band = exp(-by*by);
  float hueT = fract(uv.x*.45 + f*.25 + t*.4);
  vec3 ribbon = mix(ember, magenta, smoothstep(.0,.45,hueT));
  ribbon = mix(ribbon, ice, smoothstep(.55,.85,hueT)*.8);
  ribbon = mix(ribbon, gold, smoothstep(.85,1.,hueT));
  float energy = mix(.26, .6, u_light) + band*mix(.75,.45,u_light);
  col = mix(base, col, clamp(energy, 0., 1.));
  col = mix(col, ribbon, band * mix(.72, .5, u_light) * (.5 + .5*f));
  float fade = smoothstep(-.05, .55, uv.y);
  col = mix(base, col, fade);
  return col;
}
void main(){
  vec2 frag = gl_FragCoord.xy;
  float cell = u_dot;
  vec2 cellId = floor(frag / cell);
  vec2 center = (cellId + .5) * cell;
  vec2 uv = center / u_res;
  uv.x *= u_res.x / u_res.y;
  vec3 col = field(uv);
  vec3 base = mix(vec3(.027,.024,.043), vec3(.969,.961,.949), u_light);

  // halftone: dot size follows how far the colour is from the page colour
  float lum = clamp(length(col - base) * 1.25, 0., 1.);
  float d = length(frag - center) / (cell*.5);
  float radius = sqrt(lum) * 1.05;
  float dotMask = 1. - smoothstep(radius - .22, radius + .05, d);
  vec3 dotted = mix(base, col, dotMask);
  vec3 smooth_ = col;
  vec3 outc = mix(smooth_, dotted, .42);

  float g = hash(frag + fract(u_time)*100.) - .5;
  outc += g * mix(.045, .03, u_light);
  gl_FragColor = vec4(outc, 1.);
}`;

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a,0.,1.); }`;

export function GradientField({ className }: { className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    if (!el || !box) return;
    const gl = el.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: "low-power" });
    if (!gl) return;

    type U = WebGLUniformLocation | null;
    let ok = false;
    let uRes: U = null, uTime: U = null, uLight: U = null, uScroll: U = null, uDot: U = null;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    // (re)build GPU state — on mount and after a lost context is restored
    const build = () => {
      ok = false;
      if (gl.isContextLost()) return;
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) return;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "a");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const u = (n: string) => gl.getUniformLocation(prog, n);
      [uRes, uTime, uLight, uScroll, uDot] = [u("u_res"), u("u_time"), u("u_light"), u("u_scroll"), u("u_dot")];
      gl.viewport(0, 0, el.width, el.height);
      ok = true;
    };
    build();
    if (!ok) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isLight = () => document.documentElement.getAttribute("data-theme") === "light";
    let light = isLight() ? 1 : 0;
    let lightTarget = light;
    let visible = true;
    let raf = 0;
    const start = performance.now() - Math.random() * 20000;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(box.clientWidth * dpr));
      const h = Math.max(1, Math.floor(box.clientHeight * dpr));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
        gl.viewport(0, 0, w, h);
      }
    };

    const draw = (now: number) => {
      if (!ok || gl.isContextLost()) return;
      light += (lightTarget - light) * 0.08;
      gl.uniform2f(uRes, el.width, el.height);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform1f(uLight, light);
      gl.uniform1f(uScroll, Math.min(1.5, window.scrollY / Math.max(1, box.clientHeight)));
      gl.uniform1f(uDot, 4.5 * dpr);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!el.dataset.ready) el.dataset.ready = "1";
    };
    const loop = (now: number) => {
      draw(now);
      if (visible && !reduce) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    };

    resize();
    draw(performance.now()); // first frame immediately (also covers background tabs / reduced motion)
    kick();
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(box);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && !document.hidden;
      if (visible) kick();
    });
    io.observe(box);
    const onVis = () => {
      visible = !document.hidden;
      if (visible) kick();
    };
    document.addEventListener("visibilitychange", onVis);
    const onTheme = () => {
      lightTarget = isLight() ? 1 : 0;
      if (reduce || document.hidden) light = lightTarget;
      draw(performance.now());
      kick();
    };
    window.addEventListener("pg-theme", onTheme);
    // GPU resets / memory pressure: fall back to the CSS gradient, rebuild when the context returns
    const onLost = (e: Event) => {
      e.preventDefault();
      ok = false;
      cancelAnimationFrame(raf);
      delete el.dataset.ready;
    };
    const onRestored = () => {
      build();
      resize();
      gl.viewport(0, 0, el.width, el.height);
      draw(performance.now());
      kick();
    };
    el.addEventListener("webglcontextlost", onLost);
    el.addEventListener("webglcontextrestored", onRestored);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pg-theme", onTheme);
      el.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("webglcontextrestored", onRestored);
    };
  }, []);

  return (
    <div ref={wrap} className={cn("absolute inset-0 overflow-hidden", className)} aria-hidden>
      {/* fallback (and first paint) */}
      <div className="absolute inset-0 bg-[radial-gradient(70%_55%_at_30%_30%,color-mix(in_oklab,var(--color-ember)_35%,transparent),transparent_70%),radial-gradient(60%_50%_at_75%_25%,color-mix(in_oklab,var(--color-magenta)_30%,transparent),transparent_70%),radial-gradient(50%_40%_at_55%_45%,color-mix(in_oklab,#7c5cff_30%,transparent),transparent_70%)]" />
      <canvas ref={canvas} className="absolute inset-0 size-full opacity-0 transition-opacity duration-1000 data-[ready]:opacity-100" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-b from-transparent to-void" />
    </div>
  );
}
