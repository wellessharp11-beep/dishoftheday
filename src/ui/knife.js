// Tools you hold: the knife (chop up and down) and the whisk (stir from side to
// side), with mouse, pen or touch. src/equipment.js decides what counts.
import { chopStroke, stirStroke } from '../equipment.js';

const LIFT_CM = 4; // how far above the food the blade must rise between chops

/**
 * Listeners sit on window and the knife is looked up on every move, so a
 * re-render in the middle of a hold doesn't make the player drop it.
 * onChop() runs once per stroke; onRelease(chops) when the player lets go.
 */
export function holdKnife(e, root, { onChop, onRelease }) {
  e.preventDefault();
  const find = (sel) => root.querySelector(sel);
  const knife = e.currentTarget;
  knife.focus({ preventScroll: true });
  knife.style.transition = 'none';
  const rest = knife.getBoundingClientRect();
  const start = { x: e.clientX, y: e.clientY };
  const px = rest.width / 33; // pixels per cm (the knife is 33 cm long)
  let raised = true;
  let chops = 0;

  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const el = find('.knife');
    const board = find('.board-hit .art-cutting-board')?.getBoundingClientRect();
    if (!el || !board) return;
    const dx = ev.clientX - start.x;
    let dy = ev.clientY - start.y;
    const blade = { left: rest.left + dx + rest.width * 0.39, right: rest.right + dx };
    // the board stops the blade
    if (blade.right > board.left && blade.left < board.right) dy = Math.min(dy, board.top - rest.bottom);
    el.classList.add('in-hand');
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;

    const food = find('.chop-food')?.getBoundingClientRect();
    if (!food) return;
    const r = chopStroke(raised, {
      edge: rest.bottom + dy, top: food.top, bottom: food.bottom, lift: LIFT_CM * px,
      over: blade.right > food.left && blade.left < food.right,
    });
    raised = r.raised;
    if (r.chopped) { chops += 1; onChop(); }
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const el = find('.knife');
    if (el) { el.classList.remove('in-hand'); el.style.transition = ''; el.style.transform = ''; } // back to the rack
    onRelease(chops);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

const STIR_CM = 6; // how far a sweep must go to count

/** The whisk stays in the bowl and swings with the pointer. */
export function holdWhisk(e, root, { onStir, onRelease }) {
  e.preventDefault();
  const px = e.currentTarget.getBoundingClientRect().width / 8.2; // the whisk is 8.2 cm wide
  e.currentTarget.focus({ preventScroll: true });
  const startX = e.clientX;
  let sweep = { x: startX, dir: 0 };
  let stirs = 0;
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const el = root.querySelector('.whisk');
    if (el) {
      const d = Math.max(-1, Math.min(1, (ev.clientX - startX) / (10 * px)));
      el.classList.add('in-hand');
      el.style.transform = `translateX(${d * 5 * px}px) rotate(${12 + d * 14}deg)`;
    }
    sweep = stirStroke(sweep, ev.clientX, STIR_CM * px);
    if (sweep.stroke) { stirs += 1; onStir(); }
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const el = root.querySelector('.whisk');
    if (el) { el.classList.remove('in-hand'); el.style.transform = ''; }
    onRelease(stirs);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}
