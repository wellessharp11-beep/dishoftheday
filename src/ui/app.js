// UI: one kitchen. Ingredients are scattered over the wall; the equipment stands
// on the counter below (src/ui/counter.js); everything else lives in the corner menu.
//
// Equipment (src/equipment.js): the stovetop, grill, steamer, fryer, fridge and
// freezer work on drop. Things in the mixing bowl are stirred with the whisk. Food dropped on the
// cutting board has to be chopped by moving the knife up and down (src/ui/knife.js). The oven works only while its dial is on (past 20°). The blender is
// filled with its lid open; closing the lid blends what is in the jar.
//
// Interactions (all call the pure engine in src/engine.js):
//   drag item onto an appliance      -> applyTool(appliance, item's contents)
//   drag item onto another item      -> if they exactly make an Assemble step: combine
//                                       else if they share a step: form a STACK
//                                       else: the AI names what it makes; if it can't be done,
//                                       the food shakes and moves back (nothing used up)
//   drag a stack onto an appliance   -> applyTool(appliance, every item in the stack)
//   drag onto empty board            -> just moves it
//   drag the finished dish to Serve  -> done; the review follows
//   click an item                    -> what it is made of
//   Enter on an item                 -> "hold" it; then choose another item or an appliance
//                                       (the keyboard and no-drag equivalent)
// Stacks and positions are display-only; the engine's state is the source of truth.

import { PUBLISHED_PUZZLES } from '../data/published-puzzles.js';
import { TOOLS, TOOL_ORDER, STATE_WORDS } from '../data/tools.js';
import { applyTool, createGame, undo, reset, hint, itemInfo, optimalMoves, canStack, effective, hasTransition, learn, rejectCombination, serve, composition } from '../engine.js';
import { toolRuleProblem } from '../data/tools.js';
import { describe } from '../combine/identity.js';
import { createKnownCache, createResolver } from '../combine/client.js';
import { visualFor, renderSVG, CATEGORY_COLORS } from '../visuals.js';
import { localDateKey, pickDaily, hashString, mulberry32 } from '../daily.js';
import { makeStore, saveProgress, loadProgress, clearProgress, prefKey, progressKey } from '../storage.js';
import { renderLab } from './lab.js';
import { counterView, loadEquipmentArt, updateDialDom, showChops, showStirs, updateGo } from './counter.js';
import { gameFetch, IS_STATIC, HAS_HELPER } from './game-fetch.js';
import { pointerFree, shakeAway, shakeInPlace } from './gestures.js';
import { processOf, ruleReview, MAX_FLAMES } from '../review.js';
import { holdKnife, holdWhisk } from './knife.js';
import { canPan, panStep, enableSwipe, edgePan, showStation } from './pan.js';
import { fmtMinutes, fmtRange, fmtTemp, minutesOf, TIMED } from '../time.js';
import { nextUsefulStep } from '../engine.js';
import { validatePuzzle } from '../pipeline/validate.js';
import { LEVEL_LIMITS } from '../pipeline/recipe-level.js';
import { COOKBOOK_FILE, readCookbook, searchCookbook, indexForSearch, cuisineCounts } from '../pipeline/forkue-cookbook.js';
import { createEquipment, dropIntent, addToJar, removeFromJar, closeLid, pruneJar, createBlender, ovenIsOn, clampDial, placeOnBoard, chop, pruneBoard, createCuttingBoard, CHOPS_NEEDED, createTimed, pruneTimed, clampMinutes, stepMinutes, snapDial, ovenTemp, addToBowl, stir, pruneBowl, createBowl, STIRS_NEEDED, BOWL_MAX } from '../equipment.js';

const store = makeStore();
const knownCache = createKnownCache(store.persistent ? globalThis.localStorage : null);
const resolver = createResolver({ cache: knownCache, fetchImpl: gameFetch });
const server = { status: 'checking', model: null }; // from /api/status
const root = document.getElementById('app');
const TUTORIAL = PUBLISHED_PUZZLES.find((p) => p.kind === 'tutorial');
const DAILY_POOL = PUBLISHED_PUZZLES.filter((p) => p.kind === 'daily');
const APPLIANCES = TOOL_ORDER.filter((t) => t !== 'assemble'); // assemble = drag onto each other

// ---------- tiny DOM helper ----------
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only our own generated SVG
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v)) if (p.startsWith('--')) el.style.setProperty(p, String(val)); else el.style[p] = val;
    }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const svgOf = (puzzle, id, unit) => h('span', { class: 'svg', html: renderSVG(visualFor(puzzle, id), { unit }) });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const eff = () => effective(session.puzzle, session.state);
const label = (id) => itemInfo(eff(), id).label;
const listNames = (ids) => ids.map(label).join(' + ');
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ---------- session ----------
let session = null;
const ui = { menuOpen: false, crowded: false, packed: false, top: 132, info: null };
const ANSWER_MS = 4000; // a new combination that takes longer than this doesn't work (yet)
let dropAt = null; // where food was just let go, in px
const isRecipe = () => session.puzzle.kind === 'recipe';
const recipeId = () => session.puzzle.source.recipeId;

/** The free spot nearest to `at` (fractions of the ingredient area), so food
 *  doesn't land on other food. On a screen too small for that: the least crowded spot. */
function freeSpot(at, tokens) {
  const W = window.innerWidth;
  const H = window.innerHeight - 157 * Math.min(window.innerHeight / 290, W / 150); // .board in styles.css
  const cardW = (W < 560 ? 104 : 128) - (ui.crowded ? 14 : 0);
  const cardH = ui.packed ? 43 : ui.crowded ? 68 : 78;
  const inX = (x) => clamp(x, (cardW / 2 + 4) / W, 1 - (cardW / 2 + 4) / W);
  const inY = (y) => clamp(y, Math.min(0.5, (ui.top - 39 + cardH / 2) / H), 1 - (cardH / 2) / H); // below the goal card
  const cm = Math.min(window.innerHeight / 290, W / 150);
  const inFrontOfFridge = (p) => !canPan() && p.x * W - cardW / 2 < (W - 460 * cm) / 2 + 85 * cm && p.y * H + cardH / 2 > window.innerHeight - 203 * cm;
  // 1 or more = clear of every other card (and of the fridge)
  const room = (p) => Math.min(inFrontOfFridge(p) ? 0.9 : 9, ...tokens.map((t) => Math.max((Math.abs(t.x - p.x) * W) / (cardW * Math.max(1, t.items.length * 0.8)), (Math.abs(t.y - p.y) * H) / cardH)));
  let best = null;
  for (let r = 0; r <= Math.max(W, H); r += 20) {
    for (let k = 0; k < (r ? 16 : 1); k++) {
      const a = (k / 16) * Math.PI * 2;
      const p = { x: inX(at.x + (Math.cos(a) * r) / W), y: inY(at.y + (Math.sin(a) * r) / H) };
      const score = room(p);
      if (score >= 1) return p;
      if (!best || score > best.score) best = { p, score };
    }
  }
  return best.p;
}

/** Deterministic scatter (seeded by puzzle + items) so a refresh looks the same:
 *  items take random cells of a 4x3 grid (6x2 on wide screens), with a little jitter inside each cell. */
function scatter(puzzle, ids) {
  const rand = mulberry32(hashString(`${puzzle.id}|${ids.join(',')}`));
  const wide = window.innerWidth >= 900;
  const cols = wide ? 6 : 4;
  const rows = Math.max(wide ? 2 : 3, Math.ceil(ids.length / cols));
  const cells = [...Array(cols * rows).keys()];
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const placed = [];
  ids.forEach((id, i) => {
    const c = cells[i];
    const cx = (c % cols + 0.5) / cols;
    const cy = (Math.floor(c / cols) + 0.5) / rows;
    const at = { x: 0.1 + 0.8 * cx + (rand() - 0.5) * 0.08, y: 0.2 + 0.78 * cy + (rand() - 0.5) * 0.06 };
    placed.push({ key: `i:${id}`, items: [id], ...freeSpot(at, placed) });
  });
  return placed;
}

function startSession(puzzle, dateKey, daily = null) {
  ui.info = null;
  const phone = window.innerWidth < 560;
  ui.crowded = puzzle.start.length > (phone ? 8 : 12);
  ui.packed = phone && puzzle.start.length > 11; // smallest cards: name and amount only
  const loaded = loadProgress(store, puzzle, dateKey);
  const state = loaded.status === 'restored' ? loaded.state : createGame(puzzle);
  session = {
    puzzle, dateKey, daily, state, actions: loaded.actions, review: null,
    tokens: scatter(puzzle, state.inventory),
    held: null, fresh: new Set(), bounce: null, shakeStation: null, pileSeq: 1, pending: [],
    equip: createEquipment(), anim: null, skip: 0,
    message: loaded.status === 'discarded'
      ? { kind: 'bad', text: `Saved progress couldn't be used (${loaded.reason}), so the puzzle starts fresh.` }
      : loaded.status === 'restored' && loaded.actions.length
        ? { kind: 'info', text: 'Welcome back. Your progress was restored.' }
        : puzzle.kind === 'recipe' ? { kind: 'info', text: 'Cook it the way you would for real. Not sure what comes next? Press H, or Menu → Hint.' }
        : { kind: 'info', text: 'Drag an ingredient onto the equipment below, or onto another ingredient to put them together.' },
  };
}

// Recipe levels: finishing without a hint or a look at the recipe = from memory.
const peekKey = (id) => prefKey(`recipe-peek/${id}`);
const badgeKey = (id) => prefKey(`recipe-badge/${id}`);
const BADGES = { learned: 'Cooked', memory: 'Cooked from memory ★' };
const fromMemory = () => !session.state.stats.hints && !store.get(peekKey(recipeId()));

function record(action, result) {
  session.actions.push({ ...action, ok: result.ok });
  session.state = result.state;
  saveProgress(store, session.puzzle, session.dateKey, session.actions);
}

/** Bring display tokens in line with the engine's inventory. New items appear near `at`. */
function reconcile(at = { x: 0.5, y: 0.5 }) {
  const inv = session.state.inventory;
  const tokens = session.tokens
    .map((t) => ({ ...t, items: t.items.filter((i) => inv.includes(i)) }))
    .filter((t) => t.items.length)
    .map((t) => (t.items.length === 1 ? { ...t, key: `i:${t.items[0]}` } : t));
  const placed = new Set([...tokens.flatMap((t) => t.items), ...session.equip.blender.jar, session.equip.board.item, ...Object.values(session.equip.timed).flatMap((o) => o.items), ...session.equip.bowl.items, ...session.pending.filter((j) => j.toolId !== 'assemble').flatMap((j) => j.ids)]);
  const missing = inv.filter((i) => !placed.has(i));
  missing.forEach((id) => tokens.push({ key: `i:${id}`, items: [id], ...freeSpot(at, tokens) }));
  session.fresh = new Set(missing.map((id) => `i:${id}`));
  session.tokens = tokens;
}

const tokenByKey = (key) => session.tokens.find((t) => t.key === key);
/** Can't be done: a quick shake where the food was dropped, and it moves away. */
function bounceOff(keys, from = dropAt) {
  session.bounce = { keys: [keys].flat().filter(Boolean), from };
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(40); // phones that can
}
/** Undo / start over while a combination is being worked out: forget about it. */
function dropPending() { session.pending.splice(0).forEach((j) => j.restore()); }
function say(kind, text, { undo = false } = {}) {
  if (kind === 'ok' && session.state.won && !session.state.served) text += ' Now drag it to the Serve box at the top.';
  session.message = { kind, text, undo }; }
function markTutorialDone() {
  if (session.state.served && session.puzzle.kind === 'tutorial') store.set(prefKey('tutorial-done'), '1');
  if (session.state.served && isRecipe()) {
    const memory = fromMemory();
    if (memory || !store.get(badgeKey(recipeId()))) store.set(badgeKey(recipeId()), memory ? 'memory' : 'learned');
  }
}

// ---------- actions ----------
/** The spot on the wall just above a station: food coming off it appears there. */
function above(selector) {
  const s = root.querySelector(selector)?.getBoundingClientRect();
  return { x: s ? clamp((s.left + s.width / 2) / window.innerWidth, 0.12, 0.88) : 0.5, y: 0.72, px: s ? { x: s.left + s.width / 2, y: s.top + s.height / 2 } : null };
}

/** Items dropped on (or used with) a piece of equipment. */
function useAppliance(applianceId, key) {
  const tok = tokenByKey(key);
  if (!tok) return;
  session.held = null;
  if (session.state.won) { bounceOff(key); say('info', readyText()); render({ focus: `tok:${key}` }); return; }
  const intent = dropIntent(applianceId);
  if (intent.kind === 'jar') {
    const r = addToJar(session.equip.blender, tok.items);
    if (!r.ok) { bounceOff(key); say('bad', r.message); render({ focus: `tok:${key}` }); return; }
    session.equip.blender = r.blender;
    session.tokens = session.tokens.filter((t) => t.key !== key);
    const { jar } = r.blender;
    if (hasTransition(session.puzzle, session.state, 'blender', jar) || !partOfStep('blender', jar)) { blend(); return; }
    say('info', `In the blender: ${listNames(jar)}. Something else belongs in there too.`);
    render({ focus: 'tool:blender' });
  } else if (intent.kind === 'bowl') {
    const r = addToBowl(session.equip.bowl, tok.items);
    if (!r.ok) { bounceOff(key); say('bad', r.message); render({ focus: `tok:${key}` }); return; }
    session.equip.bowl = r.bowl;
    session.tokens = session.tokens.filter((t) => t.key !== key);
    say('info', `In the bowl: ${listNames(r.bowl.items)}. Add more, or grab the whisk and move it from side to side.`);
    render({ focus: 'whisk' });
  } else if (intent.kind === 'board') {
    if (cantWork('knife', tok.items)) { applyItems('knife', tok.items, { at: tok, bounceKey: key }); return; } // fails with the reason
    const r = placeOnBoard(session.equip.board, tok.items[0]);
    if (!r.ok) { bounceOff(key); say('bad', r.message); render({ focus: `tok:${key}` }); return; }
    session.equip.board = r.board;
    askAhead('knife', [tok.items[0]]);
    session.tokens = session.tokens.filter((t) => t.key !== key);
    say('info', `${label(tok.items[0])} is on the cutting board. Grab the knife and move it up and down to chop.`);
    render({ focus: 'knife' });
  } else {
    const { tool } = intent;
    const items = [...session.equip.timed[tool].items, ...tok.items];
    if (cantWork(tool, items)) { applyItems(tool, items, { at: tok, bounceKey: key }); return; }
    session.equip.timed[tool] = { ...session.equip.timed[tool], items };
    askAhead(tool, items);
    session.tokens = session.tokens.filter((t) => t.key !== key);
    showStation(tool);
    say('info', `${listNames(tok.items)}: how long in real life? ${tool === 'oven' ? 'Turn the dial to the temperature and set' : 'Set'} the minutes, then start. The time passes at once.`);
    render({ focus: `minutes:${tool}` });
  }
}

/** Are these (part of) one of the puzzle's own steps with this tool? */
const partOfStep = (toolId, ids) => session.puzzle.transitions.some((t) => (t.tool === toolId || (toolId === 'whisk' && t.tool === 'assemble')) && ids.every((id) => t.inputs.includes(id)));

/** Would this only bounce back? (So it isn't worth chopping or baking first.) */
function cantWork(toolId, ids) {
  if (hasTransition(session.puzzle, session.state, toolId, ids) || partOfStep(toolId, ids)) return false;
  return Boolean(toolRuleProblem(TOOLS[toolId], ids.map((id) => itemInfo(eff(), id))));
}

/** Ask about a new combination before the player has finished the move, so the
 *  answer is (nearly) there when they do. Known ones are never asked again. */
function askAhead(toolId, ids) {
  if (server.status !== 'on' || session.state.won) return;
  if (hasTransition(session.puzzle, session.state, toolId, ids) || partOfStep(toolId, ids)) return;
  if (toolId === 'assemble' && canStack(session.puzzle, ids)) return;
  const infos = ids.map((id) => itemInfo(eff(), id));
  if (!toolRuleProblem(TOOLS[toolId], infos)) resolver.resolve(toolId, infos.map(describe));
}

/** Start the timer on an appliance: the time passes at once. */
function startTimer(tool) {
  if (session.state.won) return;
  const { items, minutes } = session.equip.timed[tool];
  if (!items.length) return;
  const tempF = tool === 'oven' ? ovenTemp(session.equip.dial) : null;
  if (tool === 'oven' && !tempF) { say('bad', 'The oven is off. Turn its dial to a temperature first.'); render({ focus: 'dial' }); return; }
  if (!minutes) { say('bad', 'Set the time first: how many minutes does this take?'); render({ focus: `minutes:${tool}` }); return; }
  session.equip.timed[tool] = { ...session.equip.timed[tool], items: [] };
  const at = above(`[data-key="tool:${tool}"]`);
  applyItems(tool, items, { at, returnTo: at, settings: tempF ? { tempF, minutes } : { minutes } });
}

function takeOutOfTimed(tool, id) {
  session.equip.timed[tool] = { ...session.equip.timed[tool], items: session.equip.timed[tool].items.filter((i) => i !== id) };
  reconcile(above(`[data-key="tool:${tool}"]`));
  say('info', `Took ${label(id)} back.`);
  render({ focus: `tok:i:${id}` });
}

function setMinutes(tool, minutes) {
  session.equip.timed[tool] = { ...session.equip.timed[tool], minutes };
  updateGo(root, session.equip);
}
function changeMinutes(tool, dir) {
  setMinutes(tool, stepMinutes(session.equip.timed[tool].minutes, dir));
  const box = root.querySelector(`[data-key="minutes:${tool}"]`);
  if (box) box.value = String(session.equip.timed[tool].minutes);
}

/** Change the message without re-rendering (something is being held). */
function sayNow(kind, text) {
  say(kind, text);
  const toast = root.querySelector('.toast');
  if (toast) { toast.className = `toast ${kind}`; toast.textContent = text; }
}

/** One stroke of the knife landed. The last one does the actual cutting. */
function chopOnce() {
  if (session.state.won || !session.equip.board.item) return;
  const id = session.equip.board.item;
  const { board, cut } = chop(session.equip.board);
  session.equip.board = board;
  if (cut) {
    const at = above('.st-knife');
    applyItems('knife', [cut], { at, bounceKey: `i:${cut}`, returnTo: at });
    return;
  }
  showChops(root, board.chops);
  root.querySelector('.knife')?.classList.remove('ready');
  sayNow('info', `Chopping ${label(id)}: ${board.chops} of ${CHOPS_NEEDED}.`);
}

function grabKnife(e) {
  if (e.button !== 0 || session.state.won) return;
  if (session.held) { e.preventDefault(); activateAppliance('knife'); return; }
  holdKnife(e, root, {
    onChop: chopOnce,
    onRelease: (chops) => {
      if (chops) return;
      sayNow('info', session.equip.board.item
        ? `Hold the knife and move it up and down over ${label(session.equip.board.item)}.`
        : 'Put an ingredient on the cutting board first, then chop it with the knife.');
    },
  });
}

/** Keyboard: every press is one stroke. */
function pressKnife() {
  if (session.state.won) return;
  if (session.held || !session.equip.board.item) { activateAppliance('knife'); return; }
  chopOnce();
  root.querySelector('.knife .art')?.animate?.(
    matchMedia('(prefers-reduced-motion: reduce)').matches ? [] : [{ transform: 'none' }, { transform: 'translateY(calc(20 * var(--cm)))' }, { transform: 'none' }], 180);
}

/** One sweep of the whisk. The last one does the mixing. */
function stirOnce() {
  if (session.state.won || !session.equip.bowl.items.length) return;
  const { items } = session.equip.bowl;
  if (!session.equip.bowl.stirs) askAhead('whisk', items);
  const { bowl, mixed } = stir(session.equip.bowl);
  session.equip.bowl = bowl;
  if (mixed) {
    const at = above('.st-whisk');
    applyItems('whisk', mixed, { at, returnTo: at });
    return;
  }
  showStirs(root, bowl.stirs);
  root.querySelector('.whisk')?.classList.remove('ready');
  sayNow('info', `Mixing: ${bowl.stirs} of ${STIRS_NEEDED}.`);
}

function grabWhisk(e) {
  if (e.button !== 0 || session.state.won) return;
  if (session.held) { e.preventDefault(); activateAppliance('whisk'); return; }
  holdWhisk(e, root, {
    onStir: stirOnce,
    onRelease: (stirs) => {
      if (stirs) return;
      sayNow('info', session.equip.bowl.items.length ? 'Hold the whisk and move it from side to side.' : 'Put something in the bowl first, then mix it with the whisk.');
    },
  });
}

/** Keyboard: every press is one stroke. */
function pressWhisk() {
  if (session.state.won) return;
  if (session.held || !session.equip.bowl.items.length) { activateAppliance('whisk'); return; }
  stirOnce();
}

function takeOutOfBowl(id) {
  session.equip.bowl = { items: session.equip.bowl.items.filter((i) => i !== id), stirs: 0 };
  reconcile(above('.st-whisk'));
  say('info', `Took ${label(id)} out of the bowl.`);
  render({ focus: `tok:i:${id}` });
}

function takeOffBoard() {
  const id = session.equip.board.item;
  session.equip.board = createCuttingBoard();
  reconcile(above('.st-knife'));
  say('info', `Took ${label(id)} off the cutting board.`);
  render({ focus: `tok:i:${id}` });
}

/** Run a tool on items: a puzzle step or learned combination works at once;
 *  anything new goes to discover(). `returnTo` = put failed items back there. */
function applyItems(toolId, items, { at, bounceKey = null, returnTo = null, settings = null }) {
  // Stirring things in the bowl is also a way of putting them together.
  if (toolId === 'whisk' && !hasTransition(session.puzzle, session.state, 'whisk', items) && hasTransition(session.puzzle, session.state, 'assemble', items)) toolId = 'assemble';
  const known = hasTransition(session.puzzle, session.state, toolId, items);
  const ruleProblem = toolRuleProblem(TOOLS[toolId], items.map((id) => itemInfo(eff(), id)));
  // Part of a real step: say something is missing. Anything else: the AI comes up with a result.
  if (!known && !ruleProblem && !session.state.won && !partOfStep(toolId, items)) { discover(toolId, items, { at, bounceKey, returnTo, settings }); return; }
  const r = applyTool(session.puzzle, session.state, toolId, items, settings);
  record({ type: 'tool', tool: toolId, inputs: items, ...(settings ? { settings } : {}) }, r);
  if (r.ok) {
    reconcile({ x: at.x, y: at.y });
    session.anim = toolId;
    session.skip = settings?.minutes || minutesOf(r.transition);
    say('ok', r.message);
    markTutorialDone();
    render({ focus: `tok:i:${r.transition.output}` });
  } else if (settings) { // on a timed appliance: it stays there to adjust and try again
    session.equip.timed[toolId] = { items, minutes: settings.minutes };
    session.skip = r.badBake ? settings.minutes : 0;
    session.shakeStation = toolId;
    say('bad', r.message);
    render({ focus: `minutes:${toolId}` });
  } else if (toolId === 'whisk' && items.length <= BOWL_MAX) {
    session.equip.bowl = { items, stirs: 0 }; // still in the bowl: add what's missing
    session.shakeStation = 'whisk';
    say('bad', `${r.message} Everything is still in the bowl.`);
    render({ focus: 'whisk' });
  } else {
    if (returnTo) reconcile(returnTo);
    bounceOff(returnTo ? items.map((i) => `i:${i}`) : bounceKey, returnTo ? returnTo.px : dropAt);
    say('bad', returnTo ? `${r.message} Everything is back with the other ingredients.` : r.message);
    render({ focus: bounceKey ? `tok:${bounceKey}` : 'tool:blender' });
  }
}

/** Run the blender on whatever is in the jar. */
function blend() {
  const { blender, blend: items } = closeLid(session.equip.blender);
  session.equip.blender = blender;
  if (!items) return;
  const at = above('.st-blender');
  applyItems('blender', items, { at, returnTo: at });
}

function takeOutOfJar(id) {
  session.equip.blender = removeFromJar(session.equip.blender, id);
  reconcile(above('.st-blender'));
  say('info', `Took ${label(id)} out of the blender.`);
  render({ focus: session.equip.blender.jar.length ? `jar:${session.equip.blender.jar[0]}` : `tok:i:${id}` });
}

/** Dial moved. While dragging only the dial/oven DOM updates (keeps pointer capture). */
function setDial(angle, { commit }) {
  const before = session.equip.dial;
  if (commit) angle = snapDial(angle);
  const wasOn = ovenIsOn(before);
  session.equip.dial = clampDial(angle);
  const flipped = updateDialDom(root, h, session.equip.dial, wasOn);
  updateGo(root, session.equip);
  if (flipped) {
    say('info', ovenIsOn(session.equip.dial) ? 'The oven is heating. Turn the dial to the temperature you want.' : 'The oven is off.');
    const toast = root.querySelector('.toast');
    if (toast) { toast.className = 'toast info'; toast.textContent = session.message.text; }
  }
  if (commit) {
    if (ovenIsOn(session.equip.dial)) say('info', `Oven at ${fmtTemp(ovenTemp(session.equip.dial))}, already hot.`);
    render({ focus: 'dial' });
  }
}

function dropOnto(srcKey, dstKey) {
  const src = tokenByKey(srcKey);
  const dst = tokenByKey(dstKey);
  if (!src || !dst || srcKey === dstKey) { render(); return; }
  if (session.state.won || dst.busy) { bounceOff(srcKey); say('info', dst.busy ? 'That one isn\'t finished yet.' : readyText()); render({ focus: `tok:${srcKey}` }); return; }
  const combined = [...dst.items, ...src.items];
  const { puzzle } = session;
  session.held = null;
  const makesSomething = hasTransition(puzzle, session.state, 'assemble', combined);
  if (makesSomething) {
    const r = applyTool(puzzle, session.state, 'assemble', combined);
    record({ type: 'tool', tool: 'assemble', inputs: combined }, r);
    reconcile({ x: dst.x, y: dst.y });
    session.skip = minutesOf(r.transition);
    say('ok', r.message);
    markTutorialDone();
    render({ focus: `tok:i:${r.transition.output}` });
  } else if (canStack(puzzle, combined)) {
    session.tokens = session.tokens.filter((t) => t.key !== srcKey && t.key !== dstKey);
    const key = `p:${session.pileSeq++}`;
    session.tokens.push({ key, items: combined, x: dst.x, y: dst.y });
    session.fresh = new Set([key]);
    say('info', `Stacked ${listNames(combined)}. Add anything else that belongs, or drop the stack on an appliance. Nothing is used up yet.`);
    render({ focus: `tok:${key}` });
  } else if (!toolRuleProblem(TOOLS.assemble, combined.map((id) => itemInfo(eff(), id)))) {
    discover('assemble', combined, { at: dst, bounceKey: srcKey });
  } else {
    const r = applyTool(puzzle, session.state, 'assemble', combined); // fails: counts the try, gives the reason
    record({ type: 'tool', tool: 'assemble', inputs: combined }, r);
    bounceOff(srcKey);
    say('bad', r.message);
    render({ focus: `tok:${srcKey}` });
  }
}

/** A combination that is neither a puzzle step nor already learned in this game:
 *  known somewhere (browser cache / server) -> replayed mechanically;
 *  brand new -> the server asks the model once and remembers the answer. */
async function discover(toolId, ids, { at, bounceKey, returnTo = null, settings = null }) {
  const s0 = session;
  const inputs = ids.map((id) => describe(itemInfo(eff(), id)));
  const tool = toolId === 'assemble' ? '' : ` with the ${TOOLS[toolId].label.toLowerCase()}`;
  // Only this food waits for the answer; the rest of the kitchen keeps working.
  const job = { toolId, ids, restore: () => reconcile(returnTo || at) };
  if (toolId === 'assemble') {
    const parts = session.tokens.filter((t) => t.items.some((i) => ids.includes(i)));
    const key = `p:${session.pileSeq++}`;
    session.tokens = [...session.tokens.filter((t) => !parts.includes(t)), { key, items: ids, x: at.x, y: at.y, busy: true }];
    job.restore = () => { session.tokens = [...session.tokens.filter((t) => t.key !== key), ...parts]; };
  }
  session.pending.push(job);
  session.held = null;
  say('info', `Trying ${listNames(ids)}${tool}…`);
  render();
  const res = await Promise.race([resolver.resolve(toolId, inputs), new Promise((r) => { setTimeout(r, ANSWER_MS, { status: 'error', kind: 'slow' }); })]);
  await pointerFree(); // never redraw under the player's finger
  if (session !== s0 || !session.pending.includes(job)) return; // undone, started over or gone meanwhile
  session.pending = session.pending.filter((j) => j !== job);
  job.restore();
  const focus = (key) => render(document.activeElement && document.activeElement !== document.body ? {} : { focus: key });
  if (session.state.won) { focus(); return; }
  const fail = (text) => {
    const board = root.querySelector('.board').getBoundingClientRect();
    bounceOff(returnTo ? ids.map((i) => `i:${i}`) : bounceKey, returnTo ? returnTo.px : { x: at.x * board.width, y: at.y * board.height });
    say('bad', text);
    focus(bounceKey ? `tok:${bounceKey}` : `tok:i:${ids[0]}`);
  };
  if (res.status === 'ok') {
    const l = learn(session.puzzle, session.state, res.entry, ids);
    if (!l.ok) { fail(l.message); return; }
    record({ type: 'learn', entry: res.entry, inputs: ids }, l);
    const r = applyTool(session.puzzle, session.state, toolId, ids);
    record({ type: 'tool', tool: toolId, inputs: ids }, r);
    if (!r.ok) { fail(r.message); return; }
    reconcile({ x: at.x, y: at.y });
    session.anim = toolId;
    session.skip = settings?.minutes || 0;
    const fresh = res.source === 'model' ? ' New discovery, added to the cookbook!' : '';
    const lost = !session.state.won && !nextUsefulStep(session.puzzle, session.state);
    say('ok', `${r.message}${fresh}${lost ? ' But the recipe needed something you just used.' : ''}`, { undo: lost });
    focus(`tok:i:${r.transition.output}`);
  } else if (res.status === 'no-combination') {
    const r = rejectCombination(session.state, res.reason);
    record({ type: 'reject', tool: toolId, inputs: ids, reason: r.message }, r);
    fail(r.message);
  } else {
    fail({
      'not-configured': 'That isn\'t a step here, and new combinations are switched off here.',
      offline: 'That\'s a new combination, and you seem to be offline.',
      'rate-limited': res.message,
    }[res.kind] || 'That didn\'t work out this time.');
  }
}

// ---------- serving, and the review ----------
const targetLabel = () => itemInfo(session.puzzle, session.puzzle.target).label;
const readyText = () => `${targetLabel()} is ready! Drag it to the Serve box at the top.`;
const reviewKey = () => prefKey(`review/${session.puzzle.id}/${session.dateKey}`);

/** Food dropped in (or carried to) the serving box. */
function serveDish(key) {
  const tok = tokenByKey(key);
  if (!tok || session.state.served) { render(); return; }
  session.held = null;
  session.review = null;
  const r = tok.items.length === 1 ? serve(session.puzzle, session.state, tok.items[0]) : { ok: false, message: `That's not ${targetLabel()} yet.` };
  if (!r.ok) { bounceOff(key); say('bad', r.message); render({ focus: `tok:${key}` }); return; }
  record({ type: 'serve' }, r);
  session.tokens = session.tokens.filter((t) => t.key !== key);
  markTutorialDone();
  say('ok', r.message);
  judge();
  render({ focus: 'win' });
}
function activateServe() {
  if (session.held) serveDish(session.held);
  else { say('info', session.state.won ? readyText() : `When ${targetLabel()} is finished, drag it here to serve it.`); render({ focus: 'serve' }); }
}

/** The review: saved with the dish, else from the server's AI, else from the fixed rules. */
async function judge() {
  const s0 = session;
  try { const old = JSON.parse(store.get(reviewKey()) || 'null'); if (old?.n === session.actions.length) { session.review = old.review; return; } } catch { /* ask again */ }
  const looked = isRecipe() && Boolean(store.get(peekKey(recipeId())));
  const n = session.actions.length;
  let review;
  try {
    const r = await (await gameFetch('/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(14000), body: JSON.stringify({ puzzleId: session.puzzle.id, actions: session.actions, looked }) })).json();
    if (r.status !== 'ok') throw new Error(r.message);
    review = { flames: r.flames, text: r.text, by: 'ai' };
  } catch (e) {
    if (!IS_STATIC) console.warn(`No AI review: ${e.message}`);
    review = ruleReview(processOf(s0.puzzle, s0.actions.slice(0, n), { looked }));
  }
  await pointerFree();
  if (session !== s0 || !session.state.served || session.actions.length !== n) return;
  session.review = review;
  if (review.by === 'ai') store.set(reviewKey(), JSON.stringify({ n, review }));
  render();
}

function unstack(key) {
  const tok = tokenByKey(key);
  if (!tok) return;
  session.tokens = session.tokens.filter((t) => t.key !== key);
  tok.items.forEach((id) => session.tokens.push({ key: `i:${id}`, items: [id], ...freeSpot(tok, session.tokens) }));
  session.held = null;
  say('info', 'Unstacked.');
  render({ focus: `tok:i:${tok.items[0]}` });
}

function activateToken(key) {
  const tok = tokenByKey(key);
  if (!tok || tok.busy) return;
  ui.info = null;
  if (!session.held) {
    session.held = key;
    say('info', `Holding ${listNames(tokenByKey(key).items)}. Now choose another item to put it with, an appliance, or the Serve box. Esc lets go.`);
    render({ focus: `tok:${key}` });
  } else if (session.held === key) {
    session.held = null;
    say('info', 'Let go.');
    render({ focus: `tok:${key}` });
  } else {
    dropOnto(session.held, key);
  }
}

function activateAppliance(toolId) {
  if (session.state.won) return;
  if (session.held) useAppliance(toolId, session.held);
  else if (toolId === 'blender' && session.equip.blender.jar.length) blend();
  else if (TIMED.includes(toolId) && session.equip.timed[toolId].items.length) render({ focus: `minutes:${toolId}` });
  else if (toolId === 'whisk' && session.equip.bowl.items.length) { say('info', 'Grab the whisk and move it from side to side to mix. On a keyboard, press W for each stroke.'); render({ focus: 'whisk' }); }
  else if (toolId === 'knife' && session.equip.board.item) { say('info', `Grab the knife and move it up and down to chop ${label(session.equip.board.item)}. On a keyboard, press K for each chop.`); render({ focus: 'knife' }); }
  else if (toolId === 'oven' && !ovenIsOn(session.equip.dial)) { say('info', 'Turn the oven dial to switch it on: drag it, or use the arrow keys.'); render({ focus: 'dial' }); }
  else { say('info', `${TOOLS[toolId].what} Drag something onto it, or pick an item first.`); render({ focus: `tool:${toolId}` }); }
}

function doUndo() {
  dropPending();
  const last = session.state.history.at(-1);
  const t = last && session.puzzle.transitions.find((x) => x.id === last.transitionId);
  const out = t && session.tokens.find((k) => k.items.includes(t.output));
  const r = undo(session.puzzle, session.state);
  if (r.ok) {
    record({ type: 'undo' }, r);
    session.equip.blender = pruneJar(session.equip.blender, session.state.inventory);
    session.equip.board = pruneBoard(session.equip.board, session.state.inventory);
    session.equip.timed = pruneTimed(session.equip.timed, session.state.inventory);
    session.equip.bowl = pruneBowl(session.equip.bowl, session.state.inventory);
    reconcile(out ? { x: out.x, y: out.y } : undefined);
  }
  ui.info = null;
  session.held = null;
  say(r.ok ? 'info' : 'bad', r.message);
  render();
}

function doReset() {
  dropPending();
  ui.info = null;
  const r = reset(session.puzzle, session.state);
  record({ type: 'reset' }, r);
  session.tokens = scatter(session.puzzle, session.state.inventory);
  session.equip.blender = createBlender(); // everything is back with the other ingredients
  session.equip.board = createCuttingBoard();
  session.equip.timed = createTimed();
  session.equip.bowl = createBowl();
  session.held = null;
  say('info', r.message);
  render();
}

function doHint() {
  const r = hint(session.puzzle, session.state);
  record({ type: 'hint' }, r);
  say(r.ok ? 'info' : 'bad', r.message);
  render();
}

function cookAgain() {
  store.remove(peekKey(recipeId()));
  clearProgress(store, session.puzzle, session.dateKey);
  store.remove(reviewKey());
  startSession(session.puzzle, session.dateKey, session.daily);
  render();
}

function openRecipeSheet() {
  if (!session.state.won) store.set(peekKey(recipeId()), '1'); // looked it up: not from memory
  openSheet(session.puzzle.title, renderRecipe);
}

function doErase() {
  clearProgress(store, session.puzzle, session.dateKey);
  store.remove(reviewKey());
  startSession(session.puzzle, session.dateKey, session.daily);
  say('info', 'Saved progress and stats for this puzzle were erased.');
  render();
}

// ---------- drag (pointer events: mouse, pen and touch) ----------
function startDrag(e, key) {
  if (e.button !== 0 || !e.isPrimary || tokenByKey(key)?.busy) return;
  const btn = e.currentTarget;
  const wrap = btn.parentElement;
  wrap.getAnimations().forEach((a) => a.cancel()); // caught while it was still moving away
  const rect = root.querySelector('.board').getBoundingClientRect();
  const start = { x: e.clientX, y: e.clientY };
  let dragging = false;
  let over = null;
  let x = null; // where the finger is, for sliding the kitchen at the screen's edge
  let dwell = 0;
  const stopPan = edgePan(() => (btn.isConnected ? x : null));
  const ahead = (t) => {
    const d = t?.dataset.drop || '';
    const items = tokenByKey(key)?.items || [];
    if (d.startsWith('token:')) { const other = tokenByKey(d.slice(6)); if (other && !IS_STATIC) askAhead('assemble', [...other.items, ...items]); }
  };
  btn.setPointerCapture(e.pointerId);

  // Under the finger, or else the nearest appliance close by.
  const NEAR = 45;
  const hits = [...root.querySelectorAll('.appliance-hit, .door-hit, .serve-box')];
  const targetAt = (x, y) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-drop]');
    if (el && el.dataset.drop !== `token:${key}`) return el.dataset.drop.startsWith('token:') ? el : hits.find((b) => b.dataset.drop === el.dataset.drop);
    let best = null;
    for (const b of hits) {
      const r = b.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d <= NEAR && (!best || d < best.d)) best = { b, d };
    }
    return best?.b || null;
  };
  const move = (ev) => {
    if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
    if (!dragging) { dragging = true; wrap.classList.add('dragging'); root.querySelector('.info-card')?.remove(); ui.info = null; }
    wrap.style.left = `${ev.clientX - rect.left}px`;
    wrap.style.top = `${ev.clientY - rect.top}px`;
    x = ev.clientX;
    const t = targetAt(ev.clientX, ev.clientY);
    const valid = t && t.dataset.drop !== `token:${key}` ? t : null;
    if (valid !== over) { over?.classList.remove('over'); valid?.classList.add('over'); over = valid; clearTimeout(dwell); if (valid) dwell = setTimeout(ahead, 100, valid); }
  };
  const up = (ev) => {
    btn.removeEventListener('pointermove', move);
    btn.removeEventListener('pointerup', up);
    btn.removeEventListener('pointercancel', up);
    stopPan();
    clearTimeout(dwell);
    over?.classList.remove('over');
    if (!dragging) return; // a tap: the click handler takes it
    btn.dataset.justDragged = '1';
    if (!session) return;
    if (ev.type !== 'pointerup' || !tokenByKey(key)) { render(); return; } // interrupted: back where it was
    const t = targetAt(ev.clientX, ev.clientY);
    const drop = t?.dataset.drop || '';
    dropAt = { x: ev.clientX, y: ev.clientY };
    if (drop === 'serve') serveDish(key);
    else if (drop.startsWith('tool:')) useAppliance(drop.slice(5), key);
    else if (drop.startsWith('token:') && drop.slice(6) !== key) dropOnto(key, drop.slice(6));
    else {
      const tok = tokenByKey(key);
      tok.x = clamp((ev.clientX - rect.left) / rect.width, 0.06, 0.94);
      tok.y = clamp((ev.clientY - rect.top) / rect.height, 0.12, 0.92);
      session.fresh = new Set();
      render({ focus: `tok:${key}` });
    }
    dropAt = null;
  };
  btn.addEventListener('pointermove', move);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
}

// ---------- rendering ----------
function render({ focus } = {}) {
  const prevFocus = focus || document.activeElement?.dataset?.key;
  const { puzzle, state } = session;
  const target = itemInfo(puzzle, puzzle.target);

  const goal = h('header', { class: 'goal' },
    svgOf(puzzle, puzzle.target, 4),
    h('div', {},
      h('div', { class: 'make' }, session.daily || puzzle.kind === 'daily' ? 'Dish of the day · make' : isRecipe() ? 'Custom dish · make' : 'Tutorial · make'),
      h('h1', {}, target.label),
      h('div', { class: 'sub' }, isRecipe()
        ? `${plural(optimalMoves(puzzle), 'step')}${puzzle.servings ? ` · serves ${puzzle.servings}` : ''}`
        : `${puzzle.difficulty.label} · best ${optimalMoves(puzzle)} moves`)),
    state.served ? null : h('button', {
      type: 'button', class: `serve-box${state.won ? ' ready' : ''}`, dataset: { drop: 'serve', key: 'serve' }, onclick: activateServe,
      'aria-label': state.won ? `Serve ${target.label}` : `Serving box, for the finished ${target.label}`,
    }, h('span', { class: 'plate', 'aria-hidden': 'true' }), 'Serve'));

  const board = h('main', { class: 'board', 'aria-label': `Ingredients. Goal: make ${target.label}.` },
    session.tokens.map((tok) => tokenView(tok)));

  const toast = h('div', { class: `toast ${session.message.kind}`, role: 'status', 'aria-live': 'polite' }, session.message.text,
    session.message.undo ? h('button', { type: 'button', class: 'btn toast-undo', dataset: { key: 'toast-undo' }, onclick: doUndo }, 'Undo') : null);

  const heldItems = session.held ? tokenByKey(session.held)?.items || [] : [];
  const e = eff();
  const counter = counterView({
    h, equip: session.equip, heldItems, won: state.won, running: new Set(session.pending.map((j) => j.toolId)), anim: session.anim,
    labelOf: label,
    colorOf: (id) => visualFor(e, id).bands.find((b) => b.kind !== 'sep')?.color || '#999',
    onAppliance: activateAppliance, onKnifeDown: grabKnife, onKnifePress: pressKnife, onTakeOffBoard: takeOffBoard,
    onWhiskDown: grabWhisk, onWhiskPress: pressWhisk, onTakeOutOfBowl: takeOutOfBowl,
    onMinutes: (tool, m) => setMinutes(tool, clampMinutes(m)), onStepMinutes: changeMinutes, onStart: startTimer, onTakeOut: takeOutOfTimed, onTakeOutOfJar: takeOutOfJar, onDial: setDial,
  });

  const menuBtn = h('button', {
    type: 'button', class: 'menu-btn', 'aria-expanded': String(ui.menuOpen), 'aria-controls': 'menu', dataset: { key: 'menu' },
    onclick: () => { ui.menuOpen = !ui.menuOpen; render({ focus: 'menu' }); },
  }, h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), ui.menuOpen ? 'Close' : 'Menu');

  const skip = session.skip ? h('div', { class: 'time-skip', 'aria-hidden': 'true' }, h('span', { class: 'clock' }), `${fmtMinutes(session.skip)} later`) : null;

  root.classList.toggle('crowded', ui.crowded);
  root.classList.toggle('packed', ui.packed);
  root.replaceChildren(...[goal, board, toast, ...counter, ...panButtons(), skip, infoCard(), state.served ? winCard() : null, menuView(), menuBtn].filter(Boolean));
  for (const key of session.bounce?.keys || []) {
    const el = root.querySelector(`[data-key="${CSS.escape(`tok:${key}`)}"]`)?.parentElement;
    if (el) shakeAway(el, session.bounce.from);
  }
  if (session.shakeStation) shakeInPlace(root.querySelector(`[data-key="${`tool:${session.shakeStation}`}"]`)?.closest('.station, .st-fridge'));
  placeInfoCard();
  if (!session.laidOut) { // a long name makes the goal card taller: keep the ingredients clear of it
    session.laidOut = true;
    const top = Math.max(132, goal.getBoundingClientRect().bottom + 44);
    if (top !== ui.top) { ui.top = top; session.tokens = scatter(puzzle, state.inventory); render({ focus }); return; }
  }
  session.shakeStation = null;
  session.skip = 0;
  session.bounce = null;
  session.anim = null;

  const el = prevFocus && root.querySelector(`[data-key="${CSS.escape(prevFocus)}"]`);
  if (el && !el.disabled) el.focus({ preventScroll: true });
  else if (state.served && document.activeElement === document.body) root.querySelector('.win h2')?.focus({ preventScroll: true });
}

/** Narrow screens: slide along the kitchen (or swipe an empty part of it). */
const panButtons = () => (canPan() && !session.state.won ? [[-1, '‹', 'Slide the kitchen to the left'], [1, '›', 'Slide the kitchen to the right']].map(([dir, sign, name]) =>
  h('button', { type: 'button', class: `pan pan-${dir < 0 ? 'left' : 'right'}`, 'aria-label': name, dataset: { key: `pan${dir}` }, onclick: () => panStep(dir) }, sign)) : []);

/** The whole recipe as the level taught it. */
function renderRecipe(el) {
  const { puzzle } = session;
  const I = puzzle.items;
  el.replaceChildren(
    h('section', { class: 'panel' }, h('h2', {}, 'Ingredients'),
      h('p', { class: 'small muted' }, puzzle.servings ? `Serves ${puzzle.servings}.` : ''),
      h('ul', {}, puzzle.start.map((id) => h('li', {}, I[id].amount ? `${I[id].amount} ` : '', h('strong', {}, I[id].label))))),
    h('section', { class: 'panel' }, h('h2', {}, 'Steps'),
      h('ol', {}, puzzle.transitions.map((t) => h('li', { style: { marginBottom: '10px' } }, t.do,
        t.bake ? h('strong', {}, ` ${fmtTemp(t.bake.tempF)}, ${fmtRange(t.bake)}.`) : null,
        h('span', { class: 'why small muted', style: { display: 'block' } }, t.why))))),
    creditLine(puzzle));
}

function tokenView(tok) {
  const puzzle = eff();
  const isPile = tok.items.length > 1;
  const held = session.held === tok.key;
  const btn = h('button', {
    type: 'button',
    class: `token${isPile ? ' pile' : ''}${held ? ' held' : ''}${tok.busy ? ' busy' : ''}${session.state.won && tok.items[0] === session.puzzle.target ? ' done' : ''}`,
    dataset: { drop: `token:${tok.key}`, key: `tok:${tok.key}` },
    'aria-label': `${isPile ? 'Stack: ' : ''}${tok.items.map((id) => `${itemInfo(puzzle, id).amount ? `${itemInfo(puzzle, id).amount} ` : ''}${label(id)}, ${STATE_WORDS[itemInfo(puzzle, id).state]}${puzzle.items[id]?.discovered ? ', discovered' : ''}`).join('; ')}`,
    'aria-pressed': String(held),
    disabled: session.state.served ? true : null,
    onpointerdown: (e) => startDrag(e, tok.key),
    onclick: (e) => {
      if (e.currentTarget.dataset.justDragged) { delete e.currentTarget.dataset.justDragged; return; }
      if (e.detail === 0 || session.held) activateToken(tok.key); // keyboard, or something is already in hand
      else showInfo(tok.key);
    },
  }, tok.items.map((id) => h('span', { class: 'part' },
    svgOf(puzzle, id, 6), h('span', { class: 'word' }, label(id)), h('span', { class: `state${itemInfo(puzzle, id).amount ? ' amount' : ''}` }, itemInfo(puzzle, id).amount || STATE_WORDS[itemInfo(puzzle, id).state]))));
  return h('div', {
    class: `token-wrap${session.fresh.has(tok.key) ? ' fresh' : ''}`,
    style: { left: `${tok.x * 100}%`, top: `${tok.y * 100}%` },
  }, btn, isPile && !tok.busy && !session.state.won ? h('button', {
    type: 'button', class: 'unstack', 'aria-label': `Unstack ${listNames(tok.items)}`, title: 'Unstack', dataset: { key: `unstack:${tok.key}` },
    onclick: () => unstack(tok.key),
  }, '×') : null);
}

// ---------- what is it made of? ----------
function showInfo(key) {
  if (tokenByKey(key)?.busy) return;
  ui.info = ui.info === key ? null : key;
  session.fresh = new Set();
  render({ focus: `tok:${key}` });
}
const MADE_BY = { knife: 'cut', whisk: 'mixed', blender: 'blended', stovetop: 'cooked', oven: 'baked', grill: 'grilled', steamer: 'steamed', fryer: 'fried', fridge: 'chilled', freezer: 'frozen', assemble: 'put together' };
function infoCard() {
  const tok = ui.info && tokenByKey(ui.info);
  if (!tok) { ui.info = null; return null; }
  const name = (c) => [c.amount ? `${c.amount} ` : '', h('strong', {}, c.label)];
  const line = (c) => h('li', {}, name(c), c.base ? null : [h('span', { class: 'muted' }, `, ${MADE_BY[c.tool]} from`), h('ul', {}, c.parts.map(line))]);
  return h('div', { class: 'info-card', role: 'dialog', 'aria-label': `What's in ${listNames(tok.items)}` },
    tok.items.map((id) => composition(session.puzzle, session.state, id)).map((c) => h('section', {},
      h('h3', {}, name(c)),
      c.base ? h('p', {}, 'Base ingredient. It isn\'t made of anything else here.') : [h('p', {}, `Made here, ${MADE_BY[c.tool]} from:`), h('ul', {}, c.parts.map(line))])),
    h('button', { type: 'button', class: 'btn', dataset: { key: 'pick-up' }, onclick: () => activateToken(tok.key) }, 'Pick up'));
}
/** Next to its ingredient, inside the screen. */
function placeInfoCard() {
  const card = root.querySelector('.info-card');
  const tok = card && root.querySelector(`[data-key="${CSS.escape(`tok:${ui.info}`)}"]`)?.getBoundingClientRect();
  if (!tok) return;
  const r = card.getBoundingClientRect();
  const below = tok.bottom + 8 + r.height < window.innerHeight - 8;
  card.style.left = `${clamp(tok.left + tok.width / 2 - r.width / 2, 8, Math.max(8, window.innerWidth - r.width - 8))}px`;
  card.style.top = `${below ? tok.bottom + 8 : Math.max(8, tok.top - r.height - 8)}px`;
}

const flames = (n) => h('div', { class: 'flames', role: 'img', 'aria-label': `${n} out of ${MAX_FLAMES} flames` },
  Array.from({ length: MAX_FLAMES }, (_, i) => h('img', { src: 'assets/brand/logo-onion-fire.svg', alt: '', class: i < n ? 'lit' : '', style: { '--i': i } })));
function reviewView() {
  const { review } = session;
  if (!review) return h('div', { class: 'review', role: 'status' }, h('img', { class: 'tasting', src: 'assets/brand/animation-logo-onion-fire.svg', alt: '' }), h('p', {}, 'Tasting, and comparing it with the real recipe…'));
  return h('div', { class: 'review', role: 'status' }, flames(review.flames), h('p', {}, review.text),
    h('p', { class: 'small muted' }, review.by === 'ai' ? 'Review written by AI from what you did.' : IS_STATIC && !HAS_HELPER ? 'Scored by fixed rules from what you did.' : 'The AI judge couldn\'t be reached, so this score comes from fixed rules.'));
}
const historyView = (d) => (d?.history ? h('div', { class: 'history' }, h('h3', {}, d.holiday ? `A little history · ${d.holiday}` : 'A little history'), h('p', {}, d.history)) : null);

function winCard() {
  const { puzzle, state } = session;
  const w = state.firstWin || state.stats;
  if (isRecipe()) {
    const memory = fromMemory();
    return h('section', { class: 'win', 'aria-labelledby': 'win-title' },
      h('h2', { id: 'win-title', tabindex: '-1' }, `${itemInfo(puzzle, puzzle.target).label} is served!`),
      reviewView(),
      historyView(session.daily),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: cookAgain }, memory ? 'Cook it again' : 'Cook it from memory'),
        h('button', { type: 'button', class: 'btn', onclick: openRecipeSheet }, 'The whole recipe'),
        h('button', { type: 'button', class: 'btn', onclick: () => openSheet('Cookbook', renderCookbook) }, 'Cookbook')),
      h('p', { class: 'small', style: { margin: '12px 0 0' } }, h('a', { href: puzzle.source.url, target: '_blank', rel: 'noopener' }, 'Recipe by Forkue')));
  }
  return h('section', { class: 'win', 'aria-labelledby': 'win-title' },
    h('h2', { id: 'win-title', tabindex: '-1' }, `${itemInfo(puzzle, puzzle.target).label} is served!`),
    reviewView(),
    h('p', {}, `First finish: ${plural(w.moves, 'move')} (best ${optimalMoves(puzzle)}), ${plural(w.undos, 'undo')}, ${plural(w.hints, 'hint')}, ${plural(w.invalid, 'try', 'tries')} that did nothing.`),
    puzzle.source.url ? h('p', {}, 'Cook the real thing: ', h('a', { href: puzzle.source.url, target: '_blank', rel: 'noopener' }, `${puzzle.source.name}, recipe by Forkue`), '.') : null,
    h('div', { class: 'row' },
      puzzle.kind === 'tutorial'
        ? h('button', { type: 'button', class: 'btn primary', onclick: () => go('today') }, 'Cook the dish of the day')
        : h('span', { class: 'muted small' }, 'A new dish arrives after midnight.'),
      h('button', { type: 'button', class: 'btn', onclick: doUndo }, 'Undo last step'),
      h('button', { type: 'button', class: 'btn', onclick: doReset }, 'Play again')));
}

function menuView() {
  const { puzzle, state } = session;
  const s = state.stats;
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, String(v))];
  return h('aside', { id: 'menu', class: `menu${ui.menuOpen ? ' open' : ''}`, 'aria-label': 'Menu', inert: ui.menuOpen ? null : true },
    h('button', { type: 'button', class: 'brand', 'aria-label': 'Dish of the Day: start screen', onclick: () => go('home') }, h('img', { src: 'assets/brand/logo-dish-of-the-day-wide-on-light.svg', alt: '' })),

    h('h2', {}, 'Puzzle'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => go('home') }, 'Start screen'),
      h('button', { type: 'button', class: 'btn', 'aria-current': String(Boolean(session.daily) || puzzle.kind === 'daily'), onclick: () => go('today') }, 'Dish of the day'),
      h('button', { type: 'button', class: 'btn', 'aria-current': String(puzzle.kind === 'tutorial'), onclick: () => go('tutorial') }, 'Tutorial'),
      h('button', { type: 'button', class: 'btn', 'aria-current': String(isRecipe() && !session.daily), onclick: pickCustomDish }, 'Custom dish'),
      isRecipe() ? h('button', { type: 'button', class: 'btn', onclick: openRecipeSheet }, 'The whole recipe') : null),

    h('h2', {}, 'Actions'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: doUndo, disabled: state.history.length ? null : true }, 'Undo'),
      h('button', { type: 'button', class: 'btn', onclick: doHint, disabled: state.won ? true : null }, 'Hint'),
      h('button', { type: 'button', class: 'btn', onclick: doReset }, 'Start over')),

    h('h2', {}, 'How to play'),
    h('ol', {},
      h('li', {}, 'Drag an ingredient to an appliance and let go when it lights up: grill it, fry it, steam it, chill it, freeze it, cook it on the stove.'),
      h('li', {}, 'To mix, put things in the bowl, grab the whisk and move it from side to side.'),
      h('li', {}, 'To cut something, put it on the cutting board, grab the knife and move it up and down until it\'s chopped.'),
      h('li', {}, 'Cooking, chilling and freezing take real time: set the minutes the real recipe takes (and the oven\'s temperature on its dial), then start. The time passes at once, but the wrong time or heat won\'t work.'),
      h('li', {}, 'Drag ingredients onto each other to put them together. Things that belong in the same step form a stack; a stack becomes food as soon as it\'s complete, or you can drop it on an appliance.'),
      h('li', {}, 'When something works, the ingredients are used up and the new food appears. When it can\'t be done, the food shakes and moves back, and nothing is used up.'),
      h('li', {}, 'Make the dish named in the top-left corner, then drag it to the Serve box there. Your cooking is compared with the real recipe and gets up to five flames.'),
      h('li', {}, 'Click any food to see what it\'s made of.')),
    h('p', { class: 'note' }, 'No mouse? Tab to an item, press Enter to pick it up, then Enter on another item or an appliance. With food on the cutting board, each press of K is one chop; with food in the bowl, each press of W is one stir. Shortcuts: ',
      ...APPLIANCES.flatMap((t) => [h('kbd', {}, TOOLS[t].shortcut.toUpperCase()), ` ${TOOLS[t].label.toLowerCase()} · `]),
      h('kbd', {}, 'U'), ' undo · ', h('kbd', {}, 'H'), ' hint · ', h('kbd', {}, 'Esc'), ' let go.'),

    h('h2', {}, 'What you did'),
    state.history.length
      ? h('ol', {}, state.history.map(({ transitionId }) => {
        const t = eff().transitions.find((x) => x.id === transitionId);
        return h('li', {}, h('strong', {}, t.tool === 'assemble' ? 'Put together' : TOOLS[t.tool].label), t.discovered ? ' (discovered)' : '', ': ',
          listNames(t.inputs), ' → ', h('strong', {}, label(t.output)), h('span', { class: 'why' }, t.why));
      }))
      : h('p', { class: 'note' }, 'Nothing yet.'),

    h('h2', {}, 'Your stats'),
    h('dl', {}, row('Moves', s.moves), row('Tries that did nothing', s.invalid), row('Undos', s.undos), row('Hints', s.hints), row('Restarts', s.resets)),
    h('p', { class: 'note' }, 'Kept for this puzzle all day; Undo and Start over don\'t erase them.'),
    store.persistent ? null : h('p', { class: 'note status-bad' }, 'This browser blocks saving, so progress lasts only until you close the tab.'),
    h('button', { type: 'button', class: 'btn', style: { marginTop: '8px' }, onclick: doErase }, 'Erase saved progress'),

    h('h2', {}, 'Recipe'),
    creditLine(puzzle),
    historyView(session.daily),

    h('h2', {}, 'New combinations'),
    h('p', { class: 'note', style: { marginTop: 0 } }, {
      checking: 'Checking the kitchen server…',
      on: `On. New combinations are worked out by OpenAI (${server.model}) once, then remembered. Known: ${knownCache.size()}.`,
      off: `Off${IS_STATIC ? ' on this website' : ': the server has no OpenAI key'}. Puzzle steps and the ${knownCache.size()} known combinations still work.`,
      offline: `Can't reach the server. Puzzle steps and the ${knownCache.size()} known combinations still work offline.`,
    }[server.status]),
    h('h2', {}, 'More'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => openSheet('Cookbook', renderCookbook) }, 'Cookbook & discoveries'),
      h('button', { type: 'button', class: 'btn', onclick: () => openSheet('Tools & rules', renderTools) }, 'Tools & rules'),
      h('button', { type: 'button', class: 'btn', onclick: () => openSheet('Puzzle lab', (el) => renderLab(el, { h })) }, 'Puzzle lab')));
}

function creditLine(puzzle) {
  const s = puzzle.source;
  if (s.type === 'local-curated') {
    return h('p', { class: 'note' }, 'Tutorial recipe written for this game. ',
      s.related ? h('a', { href: s.related.url, target: '_blank', rel: 'noopener' }, 'A fuller version on Forkue') : null, '.');
  }
  return h('p', { class: 'note' },
    h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name), ' · Recipe by ',
    h('a', { href: 'https://forkue.com/', target: '_blank', rel: 'noopener' }, 'Forkue'), ' (',
    h('a', { href: s.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY 4.0'),
    puzzle.kind === 'recipe' ? '). The steps here were written by AI from that recipe, in its own words. Check the original before you cook.' : '). The puzzle steps are a game simplification, not Forkue\'s method.');
}

// ---------- sheets (dialogs on the same page) ----------
function openSheet(title, fill) {
  ui.menuOpen = false;
  document.querySelector('dialog.sheet')?.close();
  if (session) render();
  const body = h('div', { class: 'sheet-body' });
  const dlg = h('dialog', { class: 'sheet', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h1', {}, title), h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Close')),
    body);
  document.body.append(dlg);
  const cleanup = fill(body);
  dlg.addEventListener('close', () => { if (typeof cleanup === 'function') cleanup(); dlg.remove(); });
  dlg.showModal();
}

// ---------- cookbook ----------
/** Puzzle steps the player has already made, read (without side effects) from saves. */
function madeSteps() {
  const made = new Set();
  const today = localDateKey();
  for (const p of [TUTORIAL, ...DAILY_POOL]) {
    let actions = [];
    try { actions = JSON.parse(store.get(progressKey(p, p.kind === 'tutorial' ? 'tutorial' : today)) || 'null')?.actions || []; } catch { /* ignore */ }
    if (session?.puzzle.id === p.id) actions = session.actions;
    for (const a of actions) {
      if (a.type !== 'tool' || !a.ok) continue;
      const t = p.transitions.find((x) => x.tool === a.tool && x.inputs.length === a.inputs.length && x.inputs.every((i) => a.inputs.includes(i)));
      if (t) made.add(`${p.id}:${t.id}`);
    }
  }
  return made;
}

const toolName = (tool) => (tool === 'assemble' ? 'put together' : TOOLS[tool].label.toLowerCase());
const withState = (item) => (item.state && item.state !== 'raw' && !normWordsInclude(item.label, STATE_WORDS[item.state]) ? `${item.label} (${STATE_WORDS[item.state]})` : item.label);
const normWordsInclude = (label, word) => label.toLowerCase().includes(String(word).toLowerCase());

function renderCookbook(el) {
  let showAll = false;
  const top = h('div', {});
  el.replaceChildren(top, forkueCookbookSection());
  const draw = () => {
    const known = knownCache.all().sort((a, b) => a.output.label.localeCompare(b.output.label));
    const made = madeSteps();
    const puzzles = [TUTORIAL, ...DAILY_POOL];
    const totalSteps = puzzles.reduce((n, p) => n + p.transitions.length, 0);
    const row = (inputs, tool, out, why, extra) => h('li', {},
      inputs.join(' + '), ` → ${toolName(tool)} → `, h('strong', {}, out), extra ? h('span', { class: 'muted small' }, ` ${extra}`) : null,
      why ? h('span', { class: 'why small muted', style: { display: 'block' } }, why) : null);
    top.replaceChildren(
      h('section', { class: 'panel' },
        h('p', {}, `Every recipe the game knows: ${known.length} discovered combination${known.length === 1 ? '' : 's'}, ${totalSteps} puzzle steps, and the recipes below. This page updates by itself when something new is discovered.`),
        h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: showAll ? true : null, onchange: (e) => { showAll = e.target.checked; draw(); } }), ' Show puzzle steps I haven\'t made yet (spoilers)')),
      h('section', { class: 'panel' },
        h('h2', {}, `Discovered combinations (${known.length})`),
        known.length
          ? h('ol', {}, known.map((e) => row(e.inputs.map(withState), e.tool, withState(e.output), e.why, `· found ${String(e.source?.createdAt || '').slice(0, 10)}`)))
          : h('p', { class: 'muted small' }, 'None yet. Try something the puzzle doesn\'t ask for, like dropping an ingredient on the oven.')),
      ...puzzles.map((p) => {
        const shown = p.transitions.filter((t) => showAll || made.has(`${p.id}:${t.id}`));
        return h('section', { class: 'panel' },
          h('h2', {}, `${p.title}${p.kind === 'tutorial' ? ' (tutorial)' : ''}`),
          h('p', { class: 'small muted' }, `${shown.length} of ${p.transitions.length} steps shown.${p.source.url ? ' ' : ''}`, p.source.url ? h('a', { href: p.source.url, target: '_blank', rel: 'noopener' }, 'Recipe by Forkue') : null),
          shown.length ? h('ol', {}, shown.map((t) => row(t.inputs.map((i) => withState(p.items[i])), t.tool, withState(p.items[t.output]), t.why))) : null);
      }));
  };
  draw();
  resolver.sync().then(draw);
  return knownCache.subscribe(draw);
}

// Every Forkue recipe, from the offline copy (assets/data/forkue-cookbook.json, refreshed by `npm run cookbook`).
let forkueCookbook = null; // Promise, loaded once per page
function loadForkueCookbook() {
  forkueCookbook ??= fetch(COOKBOOK_FILE)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((json) => { const { meta, recipes } = readCookbook(json); return { meta, recipes: indexForSearch(recipes) }; })
    .then(async (d) => { // without the helper, the website can only offer dishes that are ready
      if (!IS_STATIC || HAS_HELPER) return d;
      const ready = new Set(await (await fetch('site/levels.json', { cache: 'no-cache' })).json());
      return { ...d, recipes: d.recipes.filter((r) => ready.has(r.id)) };
    })
    .catch((e) => { forkueCookbook = null; throw e; });
  return forkueCookbook;
}

const PAGE = 40;
function forkueCookbookSection() {
  const puzzleIds = new Set([TUTORIAL, ...DAILY_POOL].filter((p) => p.source?.url?.startsWith('https://forkue.com/recipe/')).map((p) => p.source.recipeId));
  const status = h('p', { class: 'small muted', role: 'status' }, 'Loading Forkue recipes…');
  const list = h('ol', { class: 'fk-list' });
  const more = h('button', { type: 'button', class: 'btn', hidden: true }, 'Show more');
  const search = h('input', { type: 'search', class: 'fk-search', placeholder: 'Search by dish or ingredient, e.g. garlic', 'aria-label': 'Search Forkue recipes', disabled: true });
  const cuisine = h('select', { 'aria-label': 'Cuisine', disabled: true }, h('option', { value: '' }, 'All cuisines'));
  const credit = h('p', { class: 'small muted' });
  const section = h('section', { class: 'panel', 'aria-labelledby': 'fk-title' },
    h('h2', { id: 'fk-title' }, 'Forkue recipes'),
    credit,
    h('div', { class: 'lab-pick' }, search, cuisine),
    status, list, more);

  let data = null; let matches = []; let shown = 0;
  const entry = (r) => h('li', { class: 'fk-item' },
    h('button', { type: 'button', class: 'fk-name', 'aria-label': `Cook ${r.name}`, onclick: () => playRecipe(r.id) }, r.name),
    store.get(badgeKey(r.id)) ? h('span', { class: 'chip fk-chip' }, BADGES[store.get(badgeKey(r.id))]) : null,
    puzzleIds.has(r.id) ? h('span', { class: 'chip fk-chip' }, 'Splice puzzle') : null,
    h('span', { class: 'small muted', style: { display: 'block' } },
      [r.cuisine, r.course, r.total ? `${r.total} min` : null, r.servings ? `serves ${r.servings}` : null].filter(Boolean).join(' · '),
      ' · ', h('a', { href: r.url, target: '_blank', rel: 'noopener' }, 'Recipe by Forkue')),
    h('details', { class: 'small' },
      h('summary', {}, `Ingredients (${r.ingredients.length})`),
      h('ul', {}, r.ingredients.map((i) => h('li', {}, i))),
      h('p', { class: 'muted' }, 'Method: ', h('a', { href: r.url, target: '_blank', rel: 'noopener' }, 'on Forkue'))));
  const showMore = () => {
    list.append(...matches.slice(shown, shown + PAGE).map(entry));
    shown = Math.min(shown + PAGE, matches.length);
    more.hidden = shown >= matches.length;
    more.textContent = `Show ${Math.min(PAGE, matches.length - shown)} more`;
  };
  const apply = () => {
    matches = searchCookbook(data.recipes, { query: search.value, cuisine: cuisine.value });
    shown = 0; list.replaceChildren();
    const filtered = search.value.trim() || cuisine.value;
    status.textContent = filtered
      ? (matches.length ? `${matches.length} of ${data.recipes.length} recipes match.` : 'No Forkue recipe matches. Try one ingredient, or another cuisine.')
      : `All ${data.recipes.length} recipes, A to Z.`;
    showMore();
  };
  more.addEventListener('click', showMore);
  search.addEventListener('input', apply);
  cuisine.addEventListener('change', apply);

  const load = () => loadForkueCookbook().then((d) => {
    data = d;
    credit.replaceChildren(
      IS_STATIC && !HAS_HELPER ? 'Dishes that are ready to cook here; past dishes of the day are added as they go by. Click one to start. Recipes by '
        : `Every recipe in Forkue's open dataset (${d.meta.count}, dataset of ${d.meta.built}, saved ${d.meta.fetched} so it works offline). Click a recipe to cook it here. The first time takes a few seconds while the real recipe is turned into a level. Recipes by `,
      h('a', { href: 'https://forkue.com/', target: '_blank', rel: 'noopener' }, 'Forkue'), ', ',
      h('a', { href: d.meta.licenseUrl, target: '_blank', rel: 'noopener' }, 'CC BY 4.0'), '.');
    cuisine.append(...cuisineCounts(d.recipes).map(([c, n]) => h('option', { value: c }, `${c} (${n})`)));
    search.disabled = false; cuisine.disabled = false;
    apply();
  }, () => {
    status.replaceChildren('Couldn\'t load the saved Forkue recipes. ', h('button', { type: 'button', class: 'btn', onclick: () => { status.textContent = 'Loading Forkue recipes…'; load(); } }, 'Try again'));
  });
  load();
  return section;
}

const PREFERRED_EXAMPLE = { blender: 'smoothie-bowl' };
function exampleFor(toolId) {
  const pool = [TUTORIAL, ...DAILY_POOL].sort((a, b) => (b.id === PREFERRED_EXAMPLE[toolId]) - (a.id === PREFERRED_EXAMPLE[toolId]));
  for (const p of pool) {
    const t = p.transitions.find((x) => x.tool === toolId);
    if (t) return { puzzle: p, t };
  }
  return null;
}

const TOOL_PICTURE = { knife: 'assets/equipment/knife.svg', blender: 'assets/equipment/blender-closed.svg', stovetop: 'assets/equipment/stovetop.svg', oven: 'assets/equipment/oven-on.svg', whisk: 'assets/kitchen/bowl-only.svg', grill: 'assets/kitchen/grill-closed.svg', steamer: 'assets/kitchen/steamer-lid-on.svg', fryer: 'assets/kitchen/fryer-basket-up.svg', fridge: 'assets/equipment/fridge-closed.svg', freezer: 'assets/equipment/fridge-closed.svg' };
const EQUIPMENT_HOW = {
  knife: `Drop one thing on the cutting board, then grab the knife and move it up and down through the food ${CHOPS_NEEDED} times (or press K ${CHOPS_NEEDED} times). It isn\'t used up until the last chop, and × takes it back.`,
  blender: 'Drag ingredients to the blender. It starts by itself once everything that belongs together is in the jar.',
  stovetop: 'Drag food to the hob, set how many minutes it cooks, and start.',
  grill: 'Drag food to the grill, set the minutes, and start.',
  steamer: 'Drag food to the steamer, set the minutes, and start.',
  fryer: 'Drag food to the fryer, set the minutes, and start.',
  fridge: 'Drag food to the top door, set how long it chills, and start. Longer does no harm.',
  freezer: 'Drag food to the bottom door, set how long it freezes, and start. Longer does no harm.',
  oven: 'Drag food to the oven, turn the dial to a temperature (or use the arrow keys, 25°F a stop), set the minutes, and start.',
  whisk: `Drag things to the bowl (they wait there, nothing is used yet), then grab the whisk and move it from side to side ${STIRS_NEEDED} times, or press W ${STIRS_NEEDED} times.`,
};
function renderTools(el) {
  const looks = { knife: 'striped (cut into pieces)', blender: 'one smooth merged band', stovetop: 'darker, with a dark sear line at the bottom', oven: 'darker, with a golden crust on top', whisk: 'swirled into two shades of one colour', grill: 'darker, with dark char lines on both sides', steamer: 'paler', fryer: 'golden crust on both sides', fridge: 'a thin icy line on top', freezer: 'paler, with icy lines on both sides', assemble: 'stacked, with thin dark lines between parts' };
  const cards = TOOL_ORDER.map((tid) => {
    const tool = TOOLS[tid];
    const ex = exampleFor(tid);
    const mini = (p, id) => h('span', { class: 'mini' }, svgOf(p, id, 5), itemInfo(p, id).label);
    const isAssemble = tid === 'assemble';
    return h('section', { class: 'panel' },
      TOOL_PICTURE[tid] ? h('img', { class: 'tool-pic', src: TOOL_PICTURE[tid], alt: '' }) : null,
      h('h2', {}, isAssemble ? 'Putting together (no appliance)' : tool.label),
      h('p', {}, isAssemble ? 'Drag ingredients onto each other. They stack while the step is incomplete, then turn into the new food.' : tool.what),
      EQUIPMENT_HOW[tid] ? h('p', { class: 'small' }, EQUIPMENT_HOW[tid]) : null,
      h('p', { class: 'small muted' }, `Takes ${tool.minInputs === tool.maxInputs ? tool.minInputs : `${tool.minInputs}–${tool.maxInputs}`} item${tool.maxInputs > 1 ? 's' : ''}. Result looks ${looks[tid]}.`),
      ex ? [h('p', { class: 'eyebrow' }, `Example from “${ex.puzzle.title}”`),
        h('div', { class: 'equation' },
          ex.t.inputs.flatMap((id, i) => (i ? [h('span', { class: 'op' }, '+'), mini(ex.puzzle, id)] : [mini(ex.puzzle, id)])),
          h('span', { class: 'op' }, '→'), mini(ex.puzzle, ex.t.output)),
        h('p', { class: 'small muted' }, ex.t.why)] : null);
  });
  el.replaceChildren(
    h('section', { class: 'panel' },
      h('ul', {},
        h('li', {}, 'Today\'s recipe steps always work the same way. You can also try anything else: a combination the game has never seen is worked out once, then remembered for everyone and repeated exactly (see Cookbook).'),
        h('li', {}, h('strong', {}, 'Used up: '), 'when it works, the items are replaced by the new one. When it doesn\'t, nothing is used and you see a reason.'),
        h('li', {}, 'Stacks are just a way to carry several things at once. Unstack them with ×. They never use anything up.')),
      h('p', { class: 'small muted' }, 'These rules are provisional choices (see README → Assumptions).')),
    h('div', { class: 'guide-grid' }, cards),
    h('section', { class: 'panel', style: { marginTop: '14px' } },
      h('h2', {}, 'How words become bars'),
      h('p', {}, 'Every ingredient is one coloured band; the colour comes from its food group. Tools change the bands in fixed ways, so you can read what happened. The word and its state are always written too, so colour is never the only clue.'),
      h('ul', { class: 'legend' }, Object.entries(CATEGORY_COLORS).map(([cat, color]) =>
        h('li', {}, h('span', { class: 'swatch', style: { background: color }, 'aria-hidden': 'true' }), cat === 'unknown' ? 'unknown word (grey, dashed)' : cat)))));
}

// ---------- mode switching ----------
function playRecipe(id) {
  document.querySelector('dialog.sheet')?.close();
  if (location.hash === `#/recipe/${id}`) route(); else location.hash = `#/recipe/${id}`;
}

function go(mode) {
  location.hash = `#/${mode}`;
}

/** Custom dish: any recipe in the cookbook. */
function pickCustomDish() { openSheet('Pick a dish', (el) => { el.replaceChildren(forkueCookbookSection()); }); }

const longDate = (key) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${key}T12:00:00`));

// Today's dish comes from the server, which only ever gives out today's. It is
// kept for the day, so it still opens offline. No answer: the offline collection.
let dailyNow = null;
const DAILY_KEY = prefKey('daily-dish');
function savedDaily(dateKey) {
  try { const d = JSON.parse(store.get(DAILY_KEY) || 'null'); return d?.date === dateKey && validatePuzzle(d.level, LEVEL_LIMITS).ok ? d : null; } catch { return null; }
}
async function loadDaily(dateKey) {
  const kept = savedDaily(dateKey);
  if (kept) return kept;
  try {
    const r = await (await gameFetch('/api/daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000), body: JSON.stringify({ date: dateKey }) })).json();
    if (r.status !== 'ok' || !validatePuzzle(r.level, LEVEL_LIMITS).ok) throw new Error(r.message || 'unusable level');
    dailyNow = { date: dateKey, level: r.level, history: r.history, holiday: r.holiday };
    store.set(DAILY_KEY, JSON.stringify(dailyNow));
  } catch (e) {
    console.warn(`No planned dish: ${e.message}`);
    dailyNow = { date: dateKey, level: pickDaily(DAILY_POOL, dateKey).puzzle, history: null, holiday: null, offline: true };
  }
  return dailyNow;
}

/** The start screen. */
function renderHome() {
  session = null;
  document.title = 'Dish of the Day';
  const dateKey = localDateKey();
  const dish = savedDaily(dateKey) || dailyNow;
  const today = dish?.date === dateKey ? dish.level : null;
  const saved = today ? loadProgress(store, today, dateKey) : null;
  const progress = saved?.state?.served ? 'Cooked today' : saved?.state?.history.length ? 'Carry on cooking' : null;
  const option = (cls, title, text, tag, onclick) => h('button', { type: 'button', class: `home-option ${cls}`, onclick },
    h('span', { class: 'home-title' }, title), h('span', { class: 'home-text' }, text), tag ? h('span', { class: 'home-tag' }, tag) : null);
  root.classList.remove('crowded', 'packed');
  root.replaceChildren(h('main', { class: 'home' },
    h('h1', {}, h('img', { src: 'assets/brand/animation-logo-dish-of-the-day-wide-on-dark.svg', alt: 'Dish of the Day' })),
    h('p', { class: 'home-date' }, h('time', { datetime: dateKey }, longDate(dateKey))),
    h('nav', { class: 'home-options', 'aria-label': 'What do you want to cook?' },
      option('main', 'Dish of the day', today ? `${itemInfo(today, today.target).label}${dish.holiday ? `, for ${dish.holiday}` : ''}` : 'Looking up today\'s dish…', progress, () => go('today')),
      option('', 'Custom dish', IS_STATIC && !HAS_HELPER ? 'Pick one from the cookbook' : 'Any recipe from the cookbook', null, pickCustomDish),
      option('', 'Learn to cook', 'A short tutorial: grilled cheese', store.get(prefKey('tutorial-done')) ? null : 'New here?', () => go('tutorial'))),
    today ? h('div', { class: 'home-history' }, dish.offline ? h('p', {}, 'Today\'s planned dish can\'t be reached, so this one comes from the offline collection.') : historyView({ history: dish.history })) : null));
  if (!today) loadDaily(dateKey).then(() => { if (root.querySelector('.home')) renderHome(); });
}

let routeNo = 0;
async function openRecipe(id) {
  const mine = ++routeNo;
  session = null;
  root.replaceChildren(h('div', { class: 'loading-card', role: 'status' }, h('img', { class: 'loading-logo', src: 'assets/brand/animation-logo-onion-fire.svg', alt: '' }),
    h('div', {}, h('h1', {}, 'Getting the recipe ready…'), h('p', {}, 'Reading the real recipe and laying out the ingredients. The first time can take up to half a minute; after that it opens at once.'))));
  let r;
  try {
    r = await (await gameFetch('/api/level', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json();
    if (r.status === 'ok' && !validatePuzzle(r.level, LEVEL_LIMITS).ok) r = { status: 'error', message: 'The saved level is damaged.' };
  } catch { r = { status: 'error', message: 'The game server can\'t be reached.' }; }
  if (mine !== routeNo) return; // the player went somewhere else meanwhile
  if (r.status !== 'ok') {
    const why = r.kind === 'not-configured' ? 'New recipes need an OpenAI key on the server.' : r.message;
    root.replaceChildren(h('div', { class: 'loading-card', role: 'alert' }, h('div', {}, h('h1', {}, 'That recipe isn\'t ready'), h('p', {}, why),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => route() }, 'Try again'),
        h('button', { type: 'button', class: 'btn', onclick: pickCustomDish }, 'Pick another'),
        h('button', { type: 'button', class: 'btn', onclick: () => go('home') }, 'Start screen')))));
    return;
  }
  startSession(r.level, 'recipe');
  if (session.state.served) judge();
  document.title = `${r.level.title} · Dish of the Day`;
  render();
}

async function openToday() {
  const mine = ++routeNo;
  const dateKey = localDateKey();
  let dish = savedDaily(dateKey);
  if (!dish) {
    session = null;
    root.replaceChildren(h('div', { class: 'loading-card', role: 'status' }, h('img', { class: 'loading-logo', src: 'assets/brand/animation-logo-onion-fire.svg', alt: '' }), h('div', {}, h('h1', {}, 'Getting today\'s dish…'))));
    dish = await loadDaily(dateKey);
    if (mine !== routeNo) return;
  }
  startSession(dish.level, dateKey, dish.offline ? null : { date: dateKey, history: dish.history, holiday: dish.holiday });
  if (session.state.served) judge();
  document.title = `${targetLabel()} · Dish of the Day`;
  render();
}

function route() {
  const recipe = location.hash.match(/^#\/recipe\/([a-z0-9-]{1,120})$/);
  if (recipe) { ui.menuOpen = false; openRecipe(recipe[1]).catch(showError); return; }
  routeNo += 1;
  const mode = (location.hash.match(/^#\/(\w+)/) || [])[1];
  ui.menuOpen = false;
  document.querySelector('dialog.sheet')?.close();
  try {
    if (mode !== 'tutorial' && mode !== 'today') { renderHome(); return; }
    if (mode === 'today') { openToday().catch(showError); return; }
    startSession(TUTORIAL, 'tutorial');
    if (session.state.served) judge();
    document.title = `${itemInfo(session.puzzle, session.puzzle.target).label} · Dish of the Day`;
    render();
  } catch (e) {
    showError(e);
  }
}

function showError(e) {
  console.error(e);
  root.replaceChildren(h('div', { style: { padding: '24px', maxWidth: '640px' } },
    h('h1', {}, 'Something broke while loading'),
    h('p', {}, 'The puzzle could not be shown. Your saved progress is untouched.'),
    h('pre', { class: 'code' }, String(e?.message || e)),
    h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, 'Reload the page')));
}

document.addEventListener('keydown', (e) => {
  if (!session || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') {
    if (ui.menuOpen) { ui.menuOpen = false; render({ focus: 'menu' }); }
    else if (ui.info) { ui.info = null; render(); }
    else if (session.held) { session.held = null; say('info', 'Let go.'); render(); }
    return;
  }
  if (ui.menuOpen) return;
  const tool = APPLIANCES.find((t) => TOOLS[t].shortcut === k);
  if (tool && !session.state.won) {
    e.preventDefault();
    showStation(tool);
    if (tool === 'whisk') { if (!e.repeat) pressWhisk(); }
    else if (tool !== 'knife') activateAppliance(tool);
    else if (!e.repeat) pressKnife(); // holding K down isn't chopping
  }
  else if (k === 'u') { e.preventDefault(); doUndo(); }
  else if (k === 'h' && !session.state.won) { e.preventDefault(); doHint(); }
});

// Clicking the board while the menu is open closes it.
root.addEventListener('pointerdown', (e) => {
  if (ui.menuOpen && !e.target.closest('.menu, .menu-btn')) { ui.menuOpen = false; render(); }
  if (ui.info && !e.target.closest('.info-card, .token')) { ui.info = null; root.querySelector('.info-card')?.remove(); }
}, true);

// A tab left open past midnight moves to the new day's puzzle when shown again.
let lastDateKey = localDateKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && localDateKey() !== lastDateKey) {
    lastDateKey = localDateKey();
    if (session?.daily || session?.puzzle.kind === 'daily' || root.querySelector('.home')) route();
  }
});
enableSwipe(root);
let couldPan = canPan();
window.addEventListener('resize', () => { if (canPan() !== couldPan) { couldPan = canPan(); if (session) render(); } });
window.addEventListener('hashchange', route);
// A mistake in one move must not take the kitchen away: put the board back and carry on.
function recover(e) {
  if (!session) { showError(e); return; }
  console.error(e);
  try { render(); } catch (again) { showError(again); }
}
window.addEventListener('error', (e) => recover(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => recover(e.reason));

// Keep the known-combination cache in step with the server and other tabs.
async function checkServer() {
  try {
    const r = await gameFetch('/api/status', { headers: { Accept: 'application/json' } });
    const st = await r.json();
    server.status = st.modelConfigured ? 'on' : 'off';
    server.model = st.model;
  } catch {
    server.status = 'offline';
  }
  await resolver.sync();
  await pointerFree();
  if (session && !document.querySelector('dialog[open]')) render();
}
window.addEventListener('storage', (e) => { if (e.key === knownCache.storageKey) knownCache.reload(); });
window.addEventListener('online', checkServer);

if (!TUTORIAL) showError(new Error('Tutorial puzzle missing from published-puzzles.js. Run: npm run build:puzzles'));
else {
  route();
  checkServer();
  loadEquipmentArt().then(pointerFree).then(() => session && render()).catch((e) => console.warn(e.message));
}
