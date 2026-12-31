// Keep a user override until a new reduction request, including across Back.
export function motionPreference(report: (reduce: boolean) => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let previous: boolean | undefined;
  function update() {
    if (previous === media.matches) return;
    previous = media.matches;
    report(previous);
  }
  function listen() {
    media.addEventListener("change", update);
    update();
  }
  function detach() {
    media.removeEventListener("change", update);
  }
  window.addEventListener("pagehide", detach);
  window.addEventListener("pageshow", listen);
  listen();
  return () => {
    detach();
    window.removeEventListener("pagehide", detach);
    window.removeEventListener("pageshow", listen);
  };
}
