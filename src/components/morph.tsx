"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { motionAllowed } from "@/lib/motion";
import { onThemeChange, resolvedTheme } from "@/lib/theme";
import { portraitDots, type Grid } from "./hero-dots";

export type ThingName = "recurly" | "qualgent" | "quadcopter" | "helmet" | "jetcar";

const THINGS: ThingName[] = ["recurly", "qualgent", "quadcopter", "helmet", "jetcar"];

const file = (name: ThingName, dark: boolean) =>
  name === "recurly"
    ? "recurly.svg"
    : name === "qualgent"
      ? dark
        ? "qualgent-dark.svg"
        : "qualgent.svg"
      : `${name}.webp`;

/* ── the words ── */

let turnInto: (name: ThingName | null) => void = () => {};
let leaving = 0;

function enter(name: ThingName) {
  window.clearTimeout(leaving);
  turnInto(name);
}

function leave(after: number) {
  window.clearTimeout(leaving);
  leaving = window.setTimeout(() => turnInto(null), after);
}

/** A word the portrait turns into while it is pointed at, focused or tapped. */
export function Thing({ is, children }: { is: ThingName; children: ReactNode }) {
  const on = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && enter(is),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && leave(140),
    onFocus: (e: React.FocusEvent) => e.target.matches(":focus-visible") && enter(is),
    onBlur: () => leave(0),
  };
  const press = () => {
    enter(is);
    if (!window.matchMedia("(hover: hover)").matches) leave(2600);
  };
  // A span, because a button cannot break across lines like the word it is.
  return (
    <span
      role="button"
      tabIndex={0}
      className="thing"
      {...on}
      onClick={press}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), press())}
    >
      {children}
    </span>
  );
}

/* ── the dots ── */

const W = 620; // the portrait's own units, 4:5
const H = 775;
/** How far the canvas reaches past the portrait, as a share of it. */
const OUT = { x: 0.3, y: 0.12 };
const STRIDE = 6; // x, y, radius, r, g, b
/** A thing takes finer dots than the face, so spares wait unseen in it. */
const DOTS = { desk: 27000, phone: 15000 };

const VERTEX = `
attribute vec3 dot_;
attribute vec3 ink;
uniform vec4 view;
uniform float scale;
varying vec3 vInk;
varying float vSize;
void main() {
  gl_Position = vec4((dot_.xy - view.xy) / view.zw * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  vSize = dot_.z * 2.0 * scale;
  gl_PointSize = vSize + 1.5;
  vInk = ink;
}`;

const FRAGMENT = `
precision mediump float;
varying vec3 vInk;
varying float vSize;
void main() {
  float d = length(gl_PointCoord - 0.5) * (vSize + 1.5);
  float a = clamp(vSize * 0.5 + 0.5 - d, 0.0, 1.0) * min(1.0, vSize);
  gl_FragColor = vec4(vInk * a, a);
}`;

/** Order that walks the picture in strips, so near dots stay near. */
function walk(points: Float32Array): Uint32Array {
  const n = points.length / STRIDE;
  const strips = Math.max(1, Math.round(Math.sqrt(n * 0.8)));
  const byX = Uint32Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => points[a * STRIDE] - points[b * STRIDE],
  );
  const per = Math.ceil(n / strips);
  for (let s = 0; s < strips; s++) {
    byX
      .subarray(s * per, (s + 1) * per)
      .sort((a, b) => points[a * STRIDE + 1] - points[b * STRIDE + 1]);
  }
  return byX;
}

function facePoints(grid: Grid): Float32Array {
  const out: number[] = [];
  for (const { style, dots } of grid.inks) {
    const [r, g, b] = (style.match(/\d+/g) ?? ["0", "0", "0"]).map((c) => Number(c) / 255);
    for (let i = 0; i < dots.length; i += 3) out.push(dots[i], dots[i + 1], dots[i + 2], r, g, b);
  }
  return new Float32Array(out);
}

/** Tops the face up with dots of no size, spread evenly over it. */
function withSpares(face: Float32Array, total: number): Float32Array {
  const n = face.length / STRIDE;
  if (n >= total) return face;
  const out = new Float32Array(total * STRIDE);
  out.set(face);
  for (let i = n; i < total; i++) {
    const at = Math.floor(((i - n) * n) / (total - n)) * STRIDE;
    out.set(face.subarray(at, at + STRIDE), i * STRIDE);
    out[i * STRIDE + 2] = 0;
  }
  return out;
}

const pictures = new Map<string, Promise<ImageData>>();

function picture(name: string): Promise<ImageData> {
  let hit = pictures.get(name);
  if (!hit) {
    hit = (async () => {
      const img = new Image();
      img.src = `/things/${name}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return ctx.getImageData(0, 0, c.width, c.height);
    })();
    hit.catch(() => pictures.delete(name));
    pictures.set(name, hit);
  }
  return hit;
}

const TAPS = [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]] as const;
const LIGHT = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const GROUNDS = {
  light: [250, 248, 244].map((c) => LIGHT[c]),
  dark: [22, 20, 15].map((c) => LIGHT[c]),
};

/**
 * The picture as a halftone on a 45 degree screen. Each dot is the size and the
 * ink that, averaged with the ground showing round it, give the picture's own
 * colour back.
 */
function thingPoints(img: ImageData, dark: boolean, budget: number): Float32Array {
  let filled = 0;
  for (let i = 3; i < img.data.length; i += 4) filled += img.data[i] > 100 ? 1 : 0;
  const unit = W / img.width;
  const pitch = Math.max(3.7, Math.sqrt((filled * unit * unit) / (budget * 0.96)));
  const step = pitch / Math.SQRT2;
  const ground = dark ? GROUNDS.dark : GROUNDS.light;
  const out: number[] = [];
  const c = [0, 0, 0];
  for (let j = 0; j * step < H; j++) {
    for (let i = j & 1; i * step < W; i += 2) {
      const x = i * step;
      const y = j * step;
      // Five taps across the dot, so it thins out along an edge.
      c[0] = c[1] = c[2] = 0;
      let a = 0;
      for (const [u, v] of TAPS) {
        const px = Math.floor((x + u * pitch) / unit);
        const py = Math.floor((y + v * pitch) / unit);
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
        const k = (py * img.width + px) * 4;
        const w = img.data[k + 3];
        for (let n = 0; n < 3; n++) c[n] += LIGHT[img.data[k + n]] * w;
        a += w;
      }
      if (a < 255 * 1.2) continue;
      // The least cover that some ink could make this colour with.
      let cover = 0;
      for (let n = 0; n < 3; n++) {
        c[n] /= a;
        const need = dark ? (c[n] - ground[n]) / (1 - ground[n]) : 1 - c[n] / ground[n];
        cover = Math.max(cover, need);
      }
      cover = Math.min(1, Math.max(0.34, cover * 1.04 + 0.05));
      const [r, g, b] = c.map((v, n) =>
        Math.min(1, Math.max(0, (v - ground[n] * (1 - cover)) / cover) ** (1 / 2.2)),
      );
      // Past a cover of pi / 4 the dots touch and grow into the gaps.
      const size =
        cover < 0.785 ? Math.sqrt(cover / Math.PI) : 0.5 + 0.21 * ((cover - 0.785) / 0.215) ** 1.2;
      out.push(x, y, pitch * size * Math.sqrt(a / (255 * TAPS.length)), r, g, b);
    }
  }
  return new Float32Array(out);
}

export function Morph() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    if (!canvas || !box) return;
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) return;

    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const bytes = STRIDE * 4;
    for (const [name, offset] of [["dot_", 0], ["ink", 12]] as const) {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 3, gl.FLOAT, false, bytes, offset);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    const view = gl.getUniformLocation(program, "view");
    const scale = gl.getUniformLocation(program, "scale");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const phone = window.matchMedia("(width < 48rem)");
    let from: Grid | null = null; // the grid `home` was read from
    let home: Float32Array = new Float32Array(0);
    let order: Uint32Array = new Uint32Array(0);
    let now: Float32Array<ArrayBuffer> = new Float32Array(0);
    let speed = new Float32Array(0);
    let goal = home;
    let stiff = new Float32Array(0);
    let want: ThingName | null = null;
    let raf = 0;
    let last = 0;

    const show = (on: boolean) => {
      if (on) box.dataset.morph = "";
      else delete box.dataset.morph;
    };

    /** Where dots overlap, the ink furthest from the ground goes on last. */
    const stack = (points: Float32Array | null, dark: boolean) => {
      const ids = Uint16Array.from({ length: home.length / STRIDE }, (_, i) => i);
      if (points) {
        const lum = Float32Array.from(ids, (i) => {
          const at = i * STRIDE;
          return 0.2126 * points[at + 3] + 0.7152 * points[at + 4] + 0.0722 * points[at + 5];
        });
        ids.sort(dark ? (a, b) => lum[a] - lum[b] : (a, b) => lum[b] - lum[a]);
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ids, gl.DYNAMIC_DRAW);
    };

    /** Reads the face, unless it is already the one in hand. */
    const read = (): boolean => {
      const grid = portraitDots();
      if (!grid) return false;
      if (grid === from) return true;
      from = grid;
      home = withSpares(facePoints(grid), phone.matches ? DOTS.phone : DOTS.desk);
      order = walk(home);
      now = new Float32Array(home);
      speed = new Float32Array(home.length);
      goal = home;
      stiff = Float32Array.from({ length: home.length / STRIDE }, () => 42 + 88 * Math.random());
      return true;
    };

    const draw = () => {
      // The same pixels the still portrait is drawn on, so nothing shifts when
      // one takes over from the other.
      const rect = box.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      const ox = Math.round(pw * OUT.x);
      const oy = Math.round(ph * OUT.y);
      const w = pw + 2 * ox;
      const h = ph + 2 * oy;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        const css = rect.width / pw;
        canvas.style.width = `${w * css}px`;
        canvas.style.height = `${h * css}px`;
        canvas.style.left = `${-ox * css}px`;
        canvas.style.top = `${-oy * css}px`;
      }
      const s = pw / W;
      gl.viewport(0, 0, w, h);
      gl.uniform4f(view, -ox / s, -oy / s, w / s, h / s);
      gl.uniform1f(scale, s);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferData(gl.ARRAY_BUFFER, now, gl.DYNAMIC_DRAW);
      gl.drawElements(gl.POINTS, now.length / STRIDE, gl.UNSIGNED_SHORT, 0);
    };

    const tick = (time: number) => {
      raf = 0;
      const dt = Math.min(0.032, last ? (time - last) / 1000 : 0.016);
      last = time;
      let busiest = 0;
      const steps = 2;
      const h = dt / steps;
      for (let s = 0; s < steps; s++) {
        for (let d = 0, i = 0; i < now.length; d++, i += STRIDE) {
          const k = stiff[d];
          const drag = 1.62 * Math.sqrt(k);
          for (let c = 0; c < STRIDE; c++) {
            const at = i + c;
            const v = speed[at] + ((goal[at] - now[at]) * k - speed[at] * drag) * h;
            speed[at] = v;
            now[at] += v * h;
          }
          if (now[i + 2] < 0) now[i + 2] = 0;
          const left = Math.abs(goal[i] - now[i]) + Math.abs(goal[i + 1] - now[i + 1]) + Math.abs(speed[i]) * 0.05;
          if (left > busiest) busiest = left;
        }
      }
      if (busiest > 0.25) {
        draw();
        raf = requestAnimationFrame(tick);
        return;
      }
      now.set(goal);
      speed.fill(0);
      last = 0;
      draw();
      if (goal === home) show(false);
    };

    const go = () => {
      show(true);
      if (!motionAllowed()) {
        now.set(goal);
        speed.fill(0);
        draw();
        if (goal === home) show(false);
        return;
      }
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(tick);
      }
    };

    /** Gives every dot of the face a place in the picture. */
    const assign = (points: Float32Array) => {
      const n = home.length / STRIDE;
      const m = points.length / STRIDE;
      if (!m) return;
      const to = walk(points);
      const next = new Float32Array(home.length);
      const taken = new Uint8Array(m);
      for (let i = 0; i < n; i++) {
        const j = to[Math.min(m - 1, Math.floor((i * m) / n))];
        const a = order[i] * STRIDE;
        next.set(points.subarray(j * STRIDE, (j + 1) * STRIDE), a);
        if (taken[j]) next[a + 2] = 0; // one dot per place, the rest wait unseen
        taken[j] = 1;
      }
      goal = next;
    };

    turnInto = (name) => {
      if (name === want) return;
      want = name;
      if (!name) {
        if (!from || goal === home) return;
        goal = home;
        stack(null, false);
        go();
        return;
      }
      const dark = resolvedTheme() === "dark";
      picture(file(name, dark)).then(
        (img) => {
          if (want !== name || !read()) return;
          assign(thingPoints(img, dark, home.length / STRIDE));
          stack(goal, dark);
          go();
        },
        () => {},
      );
    };

    // A new ground means new inks: drop everything and let the face redraw.
    const reset = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      want = null;
      from = null;
      show(false);
    };
    const offTheme = onThemeChange(reset);
    phone.addEventListener("change", reset);
    canvas.addEventListener("webglcontextlost", reset);

    // Fetch the pictures once the page is quiet (about 90 KB in all).
    const fetchAll = () => {
      const dark = resolvedTheme() === "dark";
      THINGS.forEach((name) => picture(file(name, dark)).catch(() => {}));
    };
    const idle = window.setTimeout(fetchAll, 1200);

    return () => {
      turnInto = () => {};
      window.clearTimeout(idle);
      cancelAnimationFrame(raf);
      offTheme();
      phone.removeEventListener("change", reset);
      canvas.removeEventListener("webglcontextlost", reset);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="portrait-morph" />;
}
