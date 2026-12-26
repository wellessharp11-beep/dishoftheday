// Nothing may be redrawn under the player's finger: a redraw replaces the card
// they are holding, which feels like a freeze. Work that finishes in the
// background waits for pointerFree() before it touches the screen.
const down = new Set();
let waiting = [];
function check() {
  if (down.size) return;
  // a moment later, so the drop and the click of this same tap are handled first
  setTimeout(() => { if (!down.size) { const w = waiting; waiting = []; w.forEach((f) => f()); } }, 40);
}
const gone = (e) => { if (down.delete(e.pointerId)) check(); };
window.addEventListener('pointerdown', (e) => down.add(e.pointerId), true);
window.addEventListener('pointerup', gone, true);
window.addEventListener('pointercancel', gone, true);
window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) gone(e); }, true); // let go outside the window
window.addEventListener('blur', () => { down.clear(); check(); });
export const pointerFree = () => (down.size ? new Promise((r) => waiting.push(r)) : Promise.resolve());

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** "That doesn't work": a quick shake where it was dropped, then back to its place. */
export function shakeAway(el, from) {
  const r = el.getBoundingClientRect();
  const dx = from ? from.x - (r.left + r.width / 2) : 0;
  const dy = from ? from.y - (r.top + r.height / 2) : 0;
  const at = (x, y) => `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  el.classList.add('nope');
  setTimeout(() => el.classList.remove('nope'), 450);
  if (calm()) return;
  el.animate([0, -8, 8, -7, 6, 0].map((s, i) => ({ transform: at(dx + s, dy), offset: i * 0.09 })).concat({ transform: at(0, 0), offset: 1, easing: 'ease-out' }), { duration: from ? 460 : 260, easing: 'ease-out' });
}
export function shakeInPlace(el) {
  if (!calm()) el?.animate([0, -7, 7, -5, 4, 0].map((s) => ({ translate: `${s}px 0` })), { duration: 260 });
}
