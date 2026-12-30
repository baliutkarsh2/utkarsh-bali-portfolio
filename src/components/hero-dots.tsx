"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { onThemeChange, resolvedTheme } from "@/lib/theme";
import { DESK, SM, type Lattice } from "./hero-lattice";

const PHONE = "(width < 48rem)";
const TAU = Math.PI * 2;
const DOT_LOSS = 0.045;

const gridSrc = (phone: boolean, dark: boolean) =>
  `/portrait/hero-grid${phone ? "-sm" : ""}${dark ? "-dark" : ""}.webp`;

/** One grid, read once: every dot placed and sized in design px, by ink. */
export type Grid = {
  designW: number;
  /** In draw order. `dots` is x, y, radius per dot, in design px. */
  inks: { style: string; dots: Float32Array }[];
};

const cache = new Map<string, Promise<Grid>>();

let shown: Grid | null = null;
export function portraitDots(): Grid | null {
  return shown;
}
/** The grids already read, by src: a switch to one of these draws in the
 *  same frame as the ground flips, with no promise tick in between. */
const ready = new Map<string, Grid>();

function readGrid(img: HTMLImageElement, L: Lattice, dark: boolean): Grid {
  const { cols, rows } = L;
  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows * 2;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, cols, rows * 2).data;
  const half = cols * rows * 4;
  const byInk = new Map<number, number[]>();
  // A code of 255 is a diameter of dmax pitches, and the pitch at distance r
  // from the pole is k * sqrt(2) * r: so radius = code / 255 * unit * r.
  const unit = L.k * Math.SQRT2 * L.dmax * 0.5;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const n = (j * cols + i) * 4;
      const code = px[half + n];
      if (code === 0) continue;
      const key = (px[n] << 16) | (px[n + 1] << 8) | px[n + 2];
      const r = Math.exp(L.u0 + L.k * (L.a0 + 2 * i + (j & 1)));
      const th = L.v0 + L.k * (L.b0 + j);
      let list = byInk.get(key);
      if (!list) byInk.set(key, (list = []));
      list.push(L.cx + r * Math.cos(th), L.cy + r * Math.sin(th), (code / 255) * unit * r);
    }
  }
  const lum = (k: number) =>
    0.2126 * (k >> 16) + 0.7152 * ((k >> 8) & 255) + 0.0722 * (k & 255);
  const keys = [...byInk.keys()].sort(
    (a, b) => (dark ? lum(a) - lum(b) : lum(b) - lum(a)) || a - b,
  );
  return {
    designW: L.designW,
    inks: keys.map((k) => ({
      style: `rgb(${k >> 16}, ${(k >> 8) & 255}, ${k & 255})`,
      dots: new Float32Array(byInk.get(k) ?? []),
    })),
  };
}

function loadGrid(phone: boolean, dark: boolean): Promise<Grid> {
  const src = gridSrc(phone, dark);
  const hit = cache.get(src);
  if (hit) return hit;
  const L = phone ? SM : DESK;
  const p = new Promise<Grid>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      // A grid baked for other lattice numbers would draw a scrambled face.
      // Refuse it, and the still -- baked with the grid -- takes over.
      if (img.naturalWidth !== L.cols || img.naturalHeight !== L.rows * 2) {
        reject(new Error(`${src} is not a ${L.cols}x${L.rows * 2} grid`));
        return;
      }
      try {
        const g = readGrid(img, L, dark);
        ready.set(src, g);
        resolve(g);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
  p.catch(() => cache.delete(src));
  cache.set(src, p);
  return p;
}

export function HeroDots({
  alt,
  className,
  children,
}: {
  alt: string;
  className?: string;
  children?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || !canvasRef.current) return;

    let disposed = false;
    let grid: Grid | null = null;
    let wanted = "";
    let wantPhone = false;
    let wantDark = false;
    let raf = 0;
    let idle: { src: string; cancel: () => void } | null = null;

    const prefetch = () => {
      const phoneBand = wantPhone;
      const otherDark = !wantDark;
      const src = gridSrc(phoneBand, otherDark);
      if (idle?.src === src || cache.has(src)) return;
      idle?.cancel();
      const go = () => {
        idle = null;
        if (!disposed) loadGrid(phoneBand, otherDark).catch(() => {});
      };
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(go, { timeout: 5000 });
        idle = { src, cancel: () => window.cancelIdleCallback(id) };
      } else {
        const id = window.setTimeout(go, 1200);
        idle = { src, cancel: () => window.clearTimeout(id) };
      }
    };

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas || !grid) return;
      const rect = box.getBoundingClientRect();
      if (rect.width < 1) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      // Setting the size clears the bitmap, which is the only clear needed.
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const c = canvas.getContext("2d");
      if (!c) {
        box.dataset.state = "fallback";
        return;
      }
      // Design px straight onto device px: the lattice is 620 units wide in
      // every band, and the bitmap is the box at the device's resolution.
      const s = canvas.width / grid.designW;
      c.setTransform(s, 0, 0, s, 0, 0);
      const grow = DOT_LOSS / (s * dpr);
      for (const { style, dots } of grid.inks) {
        c.fillStyle = style;
        c.beginPath();
        for (let n = 0; n < dots.length; n += 3) {
          const x = dots[n];
          const y = dots[n + 1];
          const r = dots[n + 2] + grow;
          c.moveTo(x + r, y);
          c.arc(x, y, r, 0, TAU);
        }
        c.fill();
      }
      shown = grid;
      box.dataset.state = "static";
      prefetch();
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };

    const phone = window.matchMedia(PHONE);
    const boot = () => {
      const isPhone = phone.matches;
      const dark = resolvedTheme() === "dark";
      const src = gridSrc(isPhone, dark);
      if (src === wanted) return schedule();
      wanted = src;
      wantPhone = isPhone;
      wantDark = dark;
      const hit = ready.get(src);
      if (hit) {
        grid = hit;
        return schedule();
      }
      grid = null;
      cancelAnimationFrame(raf);
      const canvas = canvasRef.current;
      const c = canvas?.getContext("2d");
      if (canvas && c) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, canvas.width, canvas.height);
      }
      loadGrid(isPhone, dark).then(
        (g) => {
          if (disposed || src !== wanted) return;
          grid = g;
          schedule();
        },
        () => {
          if (!disposed && src === wanted) box.dataset.state = "fallback";
        },
      );
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(box);
    window.addEventListener("resize", schedule);
    phone.addEventListener("change", boot);
    const offTheme = onThemeChange(boot);

    const onBeforePrint = () => {
      for (const img of box.querySelectorAll<HTMLImageElement>("img.portrait-still")) {
        img.loading = "eager";
      }
    };
    window.addEventListener("beforeprint", onBeforePrint);

    boot();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      idle?.cancel();
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("beforeprint", onBeforePrint);
      phone.removeEventListener("change", boot);
      offTheme();
    };
  }, []);

  const image = (
    <picture>
      <source
        media={`${PHONE} and (prefers-color-scheme: dark)`}
        type="image/avif"
        srcSet="/portrait/hero-dots-sm-dark@2x.avif"
      />
      <source
        media={`${PHONE} and (prefers-color-scheme: dark)`}
        srcSet="/portrait/hero-dots-sm-dark@2x.webp"
      />
      <source media={PHONE} type="image/avif" srcSet="/portrait/hero-dots-sm@2x.avif" />
      <source media={PHONE} srcSet="/portrait/hero-dots-sm@2x.webp" />
      <source
        media="(prefers-color-scheme: dark)"
        type="image/avif"
        srcSet="/portrait/hero-dots-dark@2x.avif"
      />
      <source media="(prefers-color-scheme: dark)" srcSet="/portrait/hero-dots-dark@2x.webp" />
      <source type="image/avif" srcSet="/portrait/hero-dots@2x.avif" />
      <img
        src="/portrait/hero-dots@2x.webp"
        alt=""
        className="portrait-still"
        width={620}
        height={775}
        loading="lazy"
        decoding="async"
      />
    </picture>
  );

  return (
    <div
      ref={boxRef}
      className={className ? `portrait ${className}` : "portrait"}
      data-state="pending"
      role="img"
      aria-label={alt}
    >
      <canvas ref={canvasRef} aria-hidden className="portrait-canvas" />
      {children}
      {image}
      <noscript>{image}</noscript>
    </div>
  );
}
