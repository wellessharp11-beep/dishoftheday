// Kitchen equipment: art geometry + the small amount of state the appliances
// have (blender lid/jar, oven dial). Pure: no DOM, so it is unit-tested.
//
// The rules of cooking stay in the engine. Equipment only decides WHEN an
// action may be attempted:
//   - Knife: drop an item on the cutting board, pick the knife up and move it up
//     and down. After CHOPS_NEEDED strokes -> knife action. The item is NOT used
//     up until then, and can be taken back.
//   - Mixing bowl: put items in, then move the whisk from side to side
//     (STIRS_NEEDED strokes) -> whisk action.
//   - Stovetop, grill, steamer, fryer, fridge, freezer: drop -> that action.
//   - Oven: turn the dial to a real temperature first (off -> nothing goes in), put
//     the food in, set the timer, press Bake. The time passes instantly.
//   - Blender: lift the lid, add items to the jar, close the lid -> blender
//     action on everything in the jar. Items in the jar are NOT used up until
//     the blend works; a failed blend puts them back on the board.

import { TOOLS } from './data/tools.js';
import { fmtTemp, TIMED } from './time.js';

// All equipment art is drawn at ONE scale: 20 SVG units per real centimetre.
export const UNITS_PER_CM = 20;
export const ART = {
  'knife': { file: 'assets/equipment/knife.svg', w: 660, h: 92 },
  'cutting-board': { file: 'assets/equipment/cutting-board.svg', w: 800, h: 60 },
  'blender-closed': { file: 'assets/equipment/blender-closed.svg', w: 360, h: 920 },
  'blender-open': { file: 'assets/equipment/blender-open.svg', w: 360, h: 920 },
  'stovetop': { file: 'assets/equipment/stovetop.svg', w: 1520, h: 180 },
  'oven-off': { file: 'assets/equipment/oven-off.svg', w: 1520, h: 1440 },
  'oven-on': { file: 'assets/equipment/oven-on.svg', w: 1520, h: 1440 },
  'fridge-closed': { file: 'assets/equipment/fridge-closed.svg', w: 1520, h: 3560 },
  'bowl-only': { file: 'assets/kitchen/bowl-only.svg', w: 560, h: 292 },
  'whisk-only': { file: 'assets/kitchen/whisk-only.svg', w: 164, h: 600 },
  'oven-dial': { file: 'assets/equipment/oven-dial.svg', w: 128, h: 128 },
};
export const cm = (units) => units / UNITS_PER_CM;

// Where things sit inside the art (SVG units of the frame they belong to).
export const OVEN_DIAL = { cx: 220, cy: 100, r: 64 };             // on oven-off / oven-on
export const BLENDER_JAR = { x: 70, y: 168, w: 220, h: 472 };      // jar body, above the blade
export const BLENDER_LID = { x: 90, y: 120, w: 180, h: 48 };       // lid (closed frame)

// ---------- oven dial ----------
export const DIAL = { min: 0, max: 270, onAbove: 20, step: 15, bigStep: 45 };
export const clampDial = (a) => Math.min(DIAL.max, Math.max(DIAL.min, Math.round(Number(a) || 0)));
export const ovenIsOn = (angle) => angle > DIAL.onAbove;

/** Dial angle from a pointer offset relative to the dial centre (screen coords,
 *  y down). 0° = pointing up, clockwise positive. Like the reference page, the
 *  dead zone between 270° and 315° snaps to the nearer end (left -> 270). */
export function dialAngleFromPointer(dx, dy) {
  let t = (Math.atan2(dx, -dy) * 180) / Math.PI; // -180..180, 0 = up
  if (t < -45) t += 360;                          // -180..-45 -> 180..315
  return clampDial(t);
}

/** New angle after a key press, or null if the key does nothing. */
export function dialAfterKey(angle, key) {
  const d = { ArrowRight: DIAL.step, ArrowUp: DIAL.step, ArrowLeft: -DIAL.step, ArrowDown: -DIAL.step, PageUp: DIAL.bigStep, PageDown: -DIAL.bigStep }[key];
  if (d) {
    const next = clampDial(angle + d);
    return ovenIsOn(next) || next === 0 ? next : d > 0 ? 30 : 0; // straight from off to the first temperature
  }
  if (key === 'Home') return DIAL.min;
  if (key === 'End') return DIAL.max;
  return null;
}

/** The dial has 25°F stops, one per 15° of turn: 150°F at 30° up to 550°F at 270°. */
export const OVEN_F = { min: 150, max: 550, step: 25 };
export const ovenTemp = (angle) => (ovenIsOn(angle) ? Math.min(OVEN_F.max, Math.max(OVEN_F.min, OVEN_F.min + Math.round((angle - 30) / DIAL.step) * OVEN_F.step)) : null);
export const snapDial = (angle) => (ovenIsOn(angle) ? Math.max(30, clampDial(Math.round(angle / DIAL.step) * DIAL.step)) : 0);
export const dialText = (angle) => (ovenIsOn(angle) ? fmtTemp(ovenTemp(angle)) : 'Off');

export const MAX_MINUTES = 2880; // two days, for long chills
export const clampMinutes = (m) => Math.min(MAX_MINUTES, Math.max(0, Math.round(Number(m) || 0)));
/** The timer's +/- buttons: by 1 up to 10 minutes, by 5 up to an hour, then by 30. */
export function stepMinutes(m, dir) {
  const by = dir > 0 ? (m < 10 ? 1 : m < 60 ? 5 : 30) : (m <= 10 ? 1 : m <= 60 ? 5 : 30);
  return clampMinutes(dir > 0 ? m - (m % by) + by : m % by ? m - (m % by) : m - by);
}
/** Appliances with a timer: food waits in them until the player starts the time. */
export const createTimed = () => Object.fromEntries(TIMED.map((t) => [t, { items: [], minutes: 0 }]));
export const pruneTimed = (timed, inventory) => Object.fromEntries(Object.entries(timed).map(([t, o]) => [t, { ...o, items: o.items.filter((i) => inventory.includes(i)) }]));

/** Remove the dial that is drawn into an oven frame, so the separate rotatable
 *  dial is the only one on screen (never drawn twice). Throws if the frame does
 *  not contain exactly the expected dial (art changed -> update OVEN_DIAL). */
export function stripOvenDial(svgText) {
  const { cx, cy } = OVEN_DIAL;
  const circles = new RegExp(`<circle cx="${cx}(?:\\.0)?" cy="${cy}(?:\\.0)?"[^>]*/>`, 'g');
  const pointer = new RegExp(`<g transform="rotate\\([\\d.]+ ${cx}(?:\\.0)? ${cy}(?:\\.0)?\\)">.*?</g>`, 's');
  const nCircles = (svgText.match(circles) || []).length;
  if (nCircles !== 2 || !pointer.test(svgText)) throw new Error('Oven art: built-in dial not found where expected.');
  return svgText.replace(circles, '').replace(pointer, '');
}

/** Make a standalone SVG decorative (the surrounding control carries the label). */
export const decorative = (svgText) => svgText.replace(/\srole="img"/, ' aria-hidden="true" focusable="false"').replace(/\saria-label="[^"]*"/, '');

// ---------- blender ----------
export const createBlender = () => ({ open: false, jar: [] });


/** Add items to the jar. Returns { ok, blender, message }. */
export function addToJar(b, items) {
  const jar = [...b.jar, ...items.filter((i) => !b.jar.includes(i))];
  if (jar.length > TOOLS.blender.maxInputs) return { ok: false, blender: b, message: `The blender holds up to ${TOOLS.blender.maxInputs} things.` };
  return { ok: true, blender: { open: true, jar }, message: '' };
}

export function removeFromJar(b, item) { return { ...b, jar: b.jar.filter((i) => i !== item) }; }

/** Close the lid. If there is something in the jar it gets blended: returns the
 *  items to send to the blender action (the caller runs the engine). */
export function closeLid(b) {
  return { blender: { open: false, jar: [] }, blend: b.jar.length ? [...b.jar] : null };
}

/** Drop any jar items that are no longer on the counter (after undo/reset). */
export const pruneJar = (b, inventory) => ({ ...b, jar: b.jar.filter((i) => inventory.includes(i)) });

// ---------- cutting board + knife ----------
export const CHOPS_NEEDED = 5;
export const createCuttingBoard = () => ({ item: null, chops: 0 });

/** Put one item on the board. Returns { ok, board, message }. */
export function placeOnBoard(board, item) {
  if (board.item) return { ok: false, board, message: 'Something is already on the cutting board. Finish chopping it or take it back first.' };
  return { ok: true, board: { item, chops: 0 }, message: '' };
}

/** One finished stroke. `cut` is the item once it is fully chopped (board is then empty). */
export function chop(board) {
  if (!board.item) return { board, cut: null };
  const chops = board.chops + 1;
  return chops >= CHOPS_NEEDED ? { board: createCuttingBoard(), cut: board.item } : { board: { ...board, chops }, cut: null };
}

/** Clear the board if its item is no longer on the counter (after undo/reset). */
export const pruneBoard = (board, inventory) => (board.item && !inventory.includes(board.item) ? createCuttingBoard() : board);

/** Turns knife positions into strokes (y grows downward). The blade has to be
 *  lifted `lift` above the food, then come down through it, for each chop; so
 *  holding it down, wiggling it or moving it sideways does nothing.
 *  `over` = the blade is above/in the food horizontally. */
export function chopStroke(raised, { edge, top, bottom, lift, over }) {
  if (edge <= top - lift) return { raised: true, chopped: false };
  if (edge < (top + bottom) / 2) return { raised, chopped: false };
  return { raised: false, chopped: raised && over };
}

// ---------- mixing bowl + whisk ----------
export const STIRS_NEEDED = 6;
export const createBowl = () => ({ items: [], stirs: 0 });
export function addToBowl(b, items) {
  const all = [...b.items, ...items.filter((i) => !b.items.includes(i))];
  if (all.length > BOWL_MAX) return { ok: false, bowl: b, message: `The bowl holds up to ${BOWL_MAX} things.` };
  return { ok: true, bowl: { items: all, stirs: 0 }, message: '' };
}
export const BOWL_MAX = 14;
export function stir(b) {
  if (!b.items.length) return { bowl: b, mixed: null };
  const stirs = b.stirs + 1;
  return stirs >= STIRS_NEEDED ? { bowl: createBowl(), mixed: b.items } : { bowl: { ...b, stirs }, mixed: null };
}
export const pruneBowl = (b, inventory) => ({ ...b, items: b.items.filter((i) => inventory.includes(i)) });

/** Turns whisk positions into strokes: each sweep of at least `reach` sideways,
 *  in the opposite direction to the last one. Start with { x, dir: 0 }. */
export function stirStroke({ x: from, dir }, x, reach) {
  const d = x - from;
  if (dir && Math.sign(d) === dir) return { x, dir, stroke: false }; // still going the same way
  if (Math.abs(d) < reach) return { x: from, dir, stroke: false };
  return { x, dir: Math.sign(d), stroke: true };
}

// ---------- which action a drop/activation means ----------
/** What happens when items are dropped on an appliance: they go on the board, in the
 *  bowl, in the blender's jar, or in/on an appliance with a timer. */
export function dropIntent(applianceId) {
  if (applianceId === 'knife') return { kind: 'board' };
  if (applianceId === 'whisk') return { kind: 'bowl' };
  if (applianceId === 'blender') return { kind: 'jar' };
  if (TIMED.includes(applianceId)) return { kind: 'timer', tool: applianceId };
  return { kind: 'blocked', message: 'That isn\'t an appliance.' };
}

export const createEquipment = () => ({ dial: 0, blender: createBlender(), board: createCuttingBoard(), timed: createTimed(), bowl: createBowl() });
