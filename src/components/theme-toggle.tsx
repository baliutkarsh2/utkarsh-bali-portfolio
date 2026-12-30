"use client";

import { useEffect, useState } from "react";
import { onThemeChange, resolvedTheme, setTheme } from "@/lib/theme";

type Scheme = "light" | "dark";

const OS_DARK = "(prefers-color-scheme: dark)";

function flip(): void {
  const next: Scheme = resolvedTheme() === "dark" ? "light" : "dark";
  const os: Scheme = window.matchMedia(OS_DARK).matches ? "dark" : "light";
  setTheme(next === os ? "system" : next);
}

/** The label is the action, which is what a button's name should say. */
function actionFor(shown: Scheme | null): string {
  if (shown === null) return "Switch theme";
  return shown === "dark" ? "Switch to light theme" : "Switch to dark theme";
}

/** The sun's eight rays, as dots: the site's own material, not clip art. */
const RAYS = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return {
    cx: (10 + 7 * Math.cos(a)).toFixed(3),
    cy: (10 + 7 * Math.sin(a)).toFixed(3),
  };
});

export function ThemeToggle() {
  const [shown, setShown] = useState<Scheme | null>(null);

  useEffect(() => {
    const read = () => setShown(resolvedTheme());
    read();
    return onThemeChange(read);
  }, []);

  const action = actionFor(shown);

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={flip}
      aria-label={action}
      title={action}
    >
      <svg
        className="theme-glyphs"
        viewBox="0 0 20 20"
        aria-hidden="true"
        focusable="false"
      >
        <g className="theme-glyph" data-glyph="light">
          <circle className="tg-line" cx="10" cy="10" r="3.6" />
          {RAYS.map((ray) => (
            <circle
              key={`${ray.cx},${ray.cy}`}
              className="tg-ink"
              cx={ray.cx}
              cy={ray.cy}
              r="1.05"
            />
          ))}
        </g>

        <g className="theme-glyph" data-glyph="dark">
          <path
            className="tg-ink"
            d="M8.822 3.608A6.5 6.5 0 1 0 16.392 11.178A5.5 5.5 0 0 1 8.822 3.608Z"
          />
        </g>
      </svg>
    </button>
  );
}
