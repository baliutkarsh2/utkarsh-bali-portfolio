
/** localStorage key. Shared with the boot script below; change both or neither. */
export const MOTION_STORAGE_KEY = "motion";

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

export const MOTION_BOOT_SCRIPT =
  "document.documentElement.classList.add('js');" +
  `try{if(localStorage.getItem('${MOTION_STORAGE_KEY}')==='reduce')document.documentElement.dataset.motion='reduce'}catch(e){}`;

function root(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

export function motionAllowed(): boolean {
  const html = root();
  if (!html) return false;
  if (html.dataset.motion === "reduce") return false;
  return !window.matchMedia(REDUCE_QUERY).matches;
}

export function onMotionChange(
  listener: (allowed: boolean) => void,
): () => void {
  const html = root();
  if (!html) return () => {};

  const notify = () => listener(motionAllowed());
  const media = window.matchMedia(REDUCE_QUERY);
  media.addEventListener("change", notify);

  const observer = new MutationObserver(notify);
  observer.observe(html, {
    attributes: true,
    attributeFilter: ["data-motion"],
  });

  return () => {
    media.removeEventListener("change", notify);
    observer.disconnect();
  };
}
