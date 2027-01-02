// On narrow screens the kitchen is wider than the screen, so it slides sideways:
// swipe an empty part, use the arrows, or drag food to the edge of the screen.
const SCENE_CM = 460;
const HOME = 217; // cm shown in the middle at first: knife, blender and stove
// middle of each station, in cm from the left of the kitchen
const AT = { fridge: 42, freezer: 42, whisk: 140, knife: 164, blender: 199, stovetop: 254, oven: 254, grill: 327, steamer: 372, fryer: 437 };
const STOPS = [42, 160, 217, 327, 410];
let centre = HOME;

const size = () => {
  const w = window.innerWidth;
  const cm = Math.min(window.innerHeight / 290, w / 150);
  return { w, cm, scene: SCENE_CM * cm };
};
export const canPan = () => { const { w, scene } = size(); return scene > w + 1; };

function apply() {
  const style = document.documentElement.style;
  if (!canPan()) { style.removeProperty('--scene-x'); return; } // styles.css centres it
  const { w, cm, scene } = size();
  const half = w / 2 / cm;
  centre = Math.min(SCENE_CM - half, Math.max(half, centre));
  style.setProperty('--scene-x', `${Math.round(Math.min(0, Math.max(w - scene, w / 2 - centre * cm)))}px`);
}
export function panBy(px) { centre -= px / size().cm; apply(); }
/** Bring a station into view, if it isn't already. */
export function showStation(id) {
  if (!canPan() || !(id in AT)) return;
  const { w, cm } = size();
  if (Math.abs(AT[id] - centre) * cm > w / 2 - 45 * cm || id === 'fridge' || id === 'freezer') { centre = AT[id]; apply(); }
}
export function panStep(dir) {
  const next = dir > 0 ? STOPS.find((s) => s > centre + 12) : STOPS.findLast((s) => s < centre - 12);
  if (next !== undefined) { centre = next; apply(); }
}

/** Swipe on anything that isn't a control. */
export function enableSwipe(root) {
  window.addEventListener('resize', apply);
  apply();
  root.addEventListener('pointerdown', (e) => {
    if (!canPan() || e.button !== 0 || e.target.closest('button, input, a, .token-wrap, .menu, .dial, .bake-panel, .win, .goal, dialog')) return;
    let x = e.clientX;
    document.documentElement.classList.add('panning');
    const move = (ev) => { if (ev.pointerId === e.pointerId) { panBy(ev.clientX - x); x = ev.clientX; } };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      document.documentElement.classList.remove('panning');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  root.addEventListener('focusin', (e) => {
    const key = e.target.dataset?.key || '';
    const id = { whisk: 'whisk', knife: 'knife', lid: 'blender', dial: 'oven', minutes: 'oven', bake: 'oven' }[key] || (key.startsWith('tool:') ? key.slice(5) : null);
    if (id && e.target.matches(':focus-visible')) showStation(id);
    root.scrollLeft = 0; // the browser scrolls hidden controls into view by itself
  });
}

/** While food is dragged near the left or right edge, keep sliding. Returns a stop function. */
export function edgePan(getX) {
  const timer = setInterval(() => {
    const x = getX();
    if (x === null || !canPan()) return;
    const dir = x < 34 ? 1 : x > window.innerWidth - 34 ? -1 : 0;
    document.documentElement.classList.toggle('panning', dir !== 0); // follow at once, no gliding
    if (dir) panBy(dir * 7);
  }, 16);
  return () => { clearInterval(timer); document.documentElement.classList.remove('panning'); };
}
