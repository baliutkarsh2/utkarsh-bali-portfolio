
export type Theme = "light" | "dark" | "system";

/** localStorage key. Shared with the boot script below; change both or neither. */
export const THEME_STORAGE_KEY = "theme";

/** Fired on <html> when the choice changes, so the board can re-read its ink. */
export const THEME_EVENT = "themechange";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export const GROUND = { light: "#faf8f4", dark: "#16140f" } as const;

const PIN_ID = "theme-color-pin";

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
}

const PIN_COLOR = { light: rgb(GROUND.light), dark: rgb(GROUND.dark) } as const;

export const THEME_BOOT_SCRIPT =
  `try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');` +
  `if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;` +
  `var m=document.createElement('meta');m.name='theme-color';m.id='${PIN_ID}';` +
  `m.content=t==='dark'?'${PIN_COLOR.dark}':'${PIN_COLOR.light}';` +
  `document.head.prepend(m)}}catch(e){}`;

/** Pins the toolbar colour to a chosen theme, or unpins it for `system`. */
function pinThemeColor(next: Theme): void {
  let pin = document.getElementById(PIN_ID) as HTMLMetaElement | null;
  if (next === "system") {
    pin?.remove();
    return;
  }
  if (!pin) {
    pin = document.createElement("meta");
    pin.name = "theme-color";
    pin.id = PIN_ID;
  }
  pin.content = PIN_COLOR[next];
  document.head.prepend(pin);
}

function root(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

/** The visitor's own choice. `system` when they have not made one. */
export function getTheme(): Theme {
  const t = root()?.dataset.theme;
  return t === "dark" || t === "light" ? t : "system";
}

export function resolvedTheme(): "light" | "dark" {
  const choice = getTheme();
  if (choice !== "system") return choice;
  if (typeof window === "undefined") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/** Applies a choice immediately, persists it, and tells the page. */
export function setTheme(next: Theme): void {
  const html = root();
  if (!html) return;
  if (next === "system") delete html.dataset.theme;
  else html.dataset.theme = next;
  pinThemeColor(next);
  try {
    if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* private mode: the choice holds for this page, just not the next one */
  }
  html.dispatchEvent(new CustomEvent(THEME_EVENT));
}

export function onThemeChange(fn: () => void): () => void {
  const html = root();
  if (!html || typeof window === "undefined") return () => {};
  const media = window.matchMedia(DARK_QUERY);
  const onMedia = () => {
    if (getTheme() === "system") fn();
  };
  html.addEventListener(THEME_EVENT, fn);
  media.addEventListener("change", onMedia);
  return () => {
    html.removeEventListener(THEME_EVENT, fn);
    media.removeEventListener("change", onMedia);
  };
}
