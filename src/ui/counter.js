// Everything standing in the kitchen: the real equipment art, placed on the
// kitchen background at one shared scale (CSS --cm = pixels per real centimetre;
// positions are centimetres from the background's top-left, see styles.css).
//
//   fridge / freezer | bowl | knife + board | blender | stovetop / oven | grill | steamer | fryer
//
// On narrow screens the kitchen is wider than the screen and slides (src/ui/pan.js).
// Every appliance is a drop target ([data-drop="tool:ID"]) and a keyboard
// button. Equipment state (lid, jar, dial) lives in src/equipment.js.
import {
  ART, OVEN_DIAL, BLENDER_JAR, cm, ovenIsOn, ovenTemp, dialText, dialAfterKey, dialAngleFromPointer,
  DIAL, stripOvenDial, decorative, CHOPS_NEEDED, STIRS_NEEDED,
} from '../equipment.js';
import { TOOLS } from '../data/tools.js';
import { fmtMinutes } from '../time.js';

const art = {}; // name -> inline SVG markup (decorative)

/** Fetch the equipment art once. The two oven frames lose their built-in dial
 *  (the separate dial is drawn on top), so the dial is never drawn twice. */
export async function loadEquipmentArt(fetchImpl = fetch) {
  await Promise.all(Object.entries(ART).map(async ([name, a]) => {
    const res = await fetchImpl(a.file);
    if (!res.ok) throw new Error(`Missing equipment art ${a.file} (HTTP ${res.status})`);
    let svg = await res.text();
    if (name === 'oven-off' || name === 'oven-on') svg = stripOvenDial(svg);
    art[name] = decorative(svg).replace(/\swidth="[^"]*"\sheight="[^"]*"/, ' width="100%" height="100%" preserveAspectRatio="none"');
  }));
  return art;
}

// Appliances drawn as plain images: a still frame, and an animation file while
// cooking (`calm` = the still used instead when the player prefers reduced motion).
const K = 'assets/kitchen/';
export const COOKERS = {
  grill: { w: 1200, h: 880, off: `${K}grill-closed.svg`, on: `${K}animation-grill-flames.svg`, calm: `${K}grill-open.svg` },
  steamer: { w: 520, h: 680, off: `${K}steamer-lid-on.svg`, on: `${K}animation-steamer-steaming.svg`, calm: `${K}steamer-lid-off.svg` },
  fryer: { w: 720, h: 680, off: `${K}fryer-basket-up.svg`, on: `${K}animation-fryer-basket-dipping.svg`, calm: `${K}fryer-basket-down.svg` },
};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const COOK_MS = 2200; // how long an appliance keeps moving after it worked

function cookerViews(ctx, holding, dis) {
  const { h } = ctx;
  const active = (id) => ctx.running.has(id) || ctx.anim === id;
  const views = Object.entries(COOKERS).map(([id, s]) => {
    const img = h('img', { src: !active(id) ? s.off : calm() ? s.calm : s.on, alt: '', draggable: 'false', style: { '--w': cm(s.w), '--h': cm(s.h) } });
    if (ctx.anim === id) setTimeout(() => { img.src = s.off; }, COOK_MS);
    return h('div', { class: `station st-${id}`, style: { '--sw': cm(s.w) } },
      h('button', {
        type: 'button', class: 'appliance-hit cooker', disabled: dis, dataset: { drop: `tool:${id}`, key: `tool:${id}` },
        'aria-label': `${TOOLS[id].label}. ${TOOLS[id].what}${holding}`, onclick: () => ctx.onAppliance(id),
      }, img), timerPanel(ctx, id),
      h('div', { class: 'caption' }, h('span', {}, id === 'fryer' ? 'Fryer' : TOOLS[id].label)));
  });
  const door = (id, cls) => h('button', {
    type: 'button', class: `door-hit ${cls}-hit`, disabled: dis, dataset: { drop: `tool:${id}`, key: `tool:${id}` },
    'aria-label': `${TOOLS[id].label}. ${TOOLS[id].what}${holding}`, onclick: () => ctx.onAppliance(id),
  }, h('span', { class: 'door-label' }, TOOLS[id].label, ' '));
  const fridge = h('div', { class: `st-fridge${active('fridge') ? ' fr' : ''}${active('freezer') ? ' fz' : ''}` },
    artBox(h, 'fridge-closed'), door('fridge', 'fr'), door('freezer', 'fz'),
    h('div', { class: 'fr-panel' }, timerPanel(ctx, 'fridge')), h('div', { class: 'fz-panel' }, timerPanel(ctx, 'freezer')));
  if (['fridge', 'freezer'].includes(ctx.anim)) setTimeout(() => fridge.classList.remove('fr', 'fz'), 1100);
  return [fridge, ...views];
}

/** The bowl: put things in, then stir with the whisk. */
function bowlView(ctx, holding, dis) {
  const { h, equip } = ctx;
  const { items, stirs } = equip.bowl;
  return h('div', { class: 'station st-whisk' },
    items.length ? h('ul', { class: 'jar-list', 'aria-label': 'In the bowl' }, items.map((id) => h('li', {}, h('button', {
      type: 'button', class: 'jar-chip', dataset: { key: `bowl:${id}` }, disabled: dis,
      'aria-label': `Take ${ctx.labelOf(id)} out of the bowl`, onclick: () => ctx.onTakeOutOfBowl(id),
    }, ctx.labelOf(id), h('span', { 'aria-hidden': 'true' }, ' ×'))))) : null,
    h('button', {
      type: 'button', class: `whisk${items.length && !stirs ? ' ready' : ''}`, disabled: dis, dataset: { drop: 'tool:whisk', key: 'whisk' },
      'aria-label': items.length ? 'Whisk. Press Enter to stir.' : 'Whisk. Put something in the bowl first.',
      onpointerdown: ctx.onWhiskDown, onclick: (e) => { if (e.detail === 0) ctx.onWhiskPress(); },
    }, artBox(h, 'whisk-only')),
    h('button', {
      type: 'button', class: 'appliance-hit bowl-hit', disabled: dis, dataset: { drop: 'tool:whisk', key: 'tool:whisk' },
      'aria-label': `Mixing bowl. ${items.length ? `Holding ${items.map(ctx.labelOf).join(', ')}. ${stirs} of ${STIRS_NEEDED} stirs done.` : TOOLS.whisk.what}${holding}`,
      onclick: () => ctx.onAppliance('whisk'),
    }, items.length ? h('span', { class: 'bowl-fill', 'aria-hidden': 'true' }, items.map((id) => h('i', { style: { background: ctx.colorOf(id) } }))) : null,
    artBox(h, 'bowl-only')),
    h('div', { class: `caption${items.length ? ' in-use' : ''}` }, h('span', {}, 'Mixing bowl'), items.length ? h('span', { class: 'stir-count' }, `${stirs}/${STIRS_NEEDED}`) : null));
}
export function showStirs(root, stirs) {
  const el = root.querySelector('.stir-count');
  if (el) el.textContent = `${stirs}/${STIRS_NEEDED}`;
}

const pct = (v, of) => `${(v / of) * 100}%`;

/** One piece of art, sized from its own viewBox at the shared scale.
 *  Until the art loads, a placeholder box of the same size stands in. */
function artBox(h, name, extra = {}) {
  const a = ART[name];
  return h('span', {
    class: `art art-${name}${art[name] ? '' : ' art-loading'}`,
    'aria-hidden': 'true',
    style: { '--w': cm(a.w), '--h': cm(a.h), ...(extra.style || {}) },
    html: art[name] || '',
  });
}

/**
 * ctx: { h, equip, heldItems, won, running (Set of appliances at work), anim, labelOf, colorOf,
 *        onAppliance(id), onKnifeDown(e), onKnifePress(), onTakeOffBoard(),
 *        onWhiskDown(e), onWhiskPress(), onTakeOutOfBowl(itemId), onTakeOutOfJar(itemId),
 *        onDial(angle, {commit}), onMinutes(tool, m), onStepMinutes(tool, dir), onStart(tool), onTakeOut(tool, itemId) }
 */
export function counterView(ctx) {
  const { h, equip, heldItems, won } = ctx;
  const holding = heldItems.length ? ` Use on ${heldItems.map(ctx.labelOf).join(' + ')}.` : '';
  const on = ovenIsOn(equip.dial);
  const b = equip.blender;
  const jarNames = b.jar.map(ctx.labelOf).join(', ');
  const dis = won ? true : null;

  // ---- cutting board, and the knife you pick up ----
  const { item, chops } = equip.board;
  const knifeStation = h('div', { class: 'station st-knife' },
    h('span', { class: 'knife-rack', 'aria-hidden': 'true' }), // placeholder art (art-request.json: knife-rack)
    h('button', {
      type: 'button', class: 'appliance-hit board-hit', disabled: dis,
      dataset: { drop: 'tool:knife', key: 'tool:knife' },
      'aria-label': `Cutting board. ${item ? `${ctx.labelOf(item)} is on it, ${chops} of ${CHOPS_NEEDED} chops done.` : `Empty. ${TOOLS.knife.what}`}${holding}`,
      onclick: () => ctx.onAppliance('knife'),
    }, item ? h('span', { class: 'chop-food', 'aria-hidden': 'true', style: { '--food': ctx.colorOf(item) } },
      Array.from({ length: CHOPS_NEEDED + 1 }, () => h('i'))) : null,
    artBox(h, 'cutting-board')),
    h('button', {
      type: 'button', class: `knife${item && !chops ? ' ready' : ''}`, disabled: dis,
      dataset: { drop: 'tool:knife', key: 'knife' },
      'aria-label': `Chef's knife. ${item ? `Press Enter to chop ${ctx.labelOf(item)}.` : 'Put an ingredient on the cutting board first.'}`,
      onpointerdown: ctx.onKnifeDown,
      onclick: (e) => { if (e.detail === 0) ctx.onKnifePress(); }, // keyboard / assistive tech; the mouse has to chop
    }, artBox(h, 'knife')),
    h('div', { class: `caption${item ? ' in-use' : ''}` }, h('span', { class: 'what' }, item ? ctx.labelOf(item) : 'Cutting board'),
      item ? h('span', { class: 'chop-count' }, `${chops}/${CHOPS_NEEDED}`) : null,
      item ? h('button', {
        type: 'button', class: 'take-back', disabled: dis, dataset: { key: 'take-back' },
        'aria-label': `Take ${ctx.labelOf(item)} off the cutting board`, title: 'Take back', onclick: () => ctx.onTakeOffBoard(),
      }, '×') : null));
  showChops(knifeStation, chops);

  // ---- blender: lid opens to add, closes to blend ----
  const blenderFrame = b.open ? 'blender-open' : 'blender-closed';
  const jarFill = b.jar.length ? h('span', {
    class: 'jar-fill', 'aria-hidden': 'true',
    style: { left: pct(BLENDER_JAR.x, 360), top: pct(BLENDER_JAR.y, 920), width: pct(BLENDER_JAR.w, 360), height: pct(BLENDER_JAR.h, 920) },
  }, b.jar.map((id) => h('i', { style: { background: ctx.colorOf(id) } }))) : null;
  const blenderStation = h('div', { class: `station st-blender${b.open ? ' open' : ''}${ctx.running.has('blender') ? ' blending' : ''}${ctx.anim === 'blender' ? ' blended' : ''}` },
    b.jar.length && b.open ? h('ul', { class: 'jar-list', 'aria-label': 'In the blender' },
      b.jar.map((id) => h('li', {}, h('button', {
        type: 'button', class: 'jar-chip', dataset: { key: `jar:${id}` }, disabled: dis,
        'aria-label': `Take ${ctx.labelOf(id)} out of the blender`, onclick: () => ctx.onTakeOutOfJar(id),
      }, ctx.labelOf(id), h('span', { 'aria-hidden': 'true' }, ' ×'))))) : null,
    h('button', {
      type: 'button', class: 'appliance-hit blender-hit', disabled: dis,
      dataset: { drop: 'tool:blender', key: 'tool:blender' },
      'aria-label': `Blender jar, lid ${b.open ? 'open' : 'closed'}. ${b.jar.length ? `Holding ${jarNames}.` : 'Empty.'} ${TOOLS.blender.what}${holding}`,
      onclick: () => ctx.onAppliance('blender'),
    }, artBox(h, blenderFrame), jarFill),
    h('div', { class: 'caption' }, h('span', {}, 'Blender')));

  // ---- range: stovetop on top of the oven ----
  const stove = h('button', {
    type: 'button', class: `appliance-hit stove-hit${ctx.running.has('stovetop') ? ' running' : ''}${ctx.anim === 'stovetop' ? ' cooked' : ''}`, disabled: dis,
    dataset: { drop: 'tool:stovetop', key: 'tool:stovetop' },
    'aria-label': `Stovetop. ${TOOLS.stovetop.what}${holding}`,
    onclick: () => ctx.onAppliance('stovetop'),
  }, artBox(h, 'stovetop'));

  const dial = h('div', {
    class: 'dial', role: 'slider', tabindex: won ? '-1' : '0',
    'aria-label': 'Oven dial', 'aria-valuemin': String(DIAL.min), 'aria-valuemax': String(DIAL.max),
    'aria-valuenow': String(equip.dial), 'aria-valuetext': dialText(equip.dial),
    'aria-disabled': won ? 'true' : null,
    dataset: { key: 'dial', drop: 'tool:oven' },
    style: {
      left: pct(OVEN_DIAL.cx - OVEN_DIAL.r, 1520), top: pct(OVEN_DIAL.cy - OVEN_DIAL.r, 1440),
      width: pct(OVEN_DIAL.r * 2, 1520), '--a': `${equip.dial}deg`,
    },
    onkeydown: (e) => {
      if (won) return;
      const next = dialAfterKey(equip.dial, e.key);
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      ctx.onDial(next, { commit: true });
    },
    onpointerdown: (e) => {
      if (won || e.button !== 0) return;
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      el.focus({ preventScroll: true });
      const r = el.getBoundingClientRect();
      const at = (ev) => dialAngleFromPointer(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
      ctx.onDial(at(e), { commit: false });
      const move = (ev) => ctx.onDial(at(ev), { commit: false });
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        ctx.onDial(equip.dial, { commit: true });
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    },
  }, artBox(h, 'oven-dial'));

  const oven = h('div', { class: `oven${on ? ' is-on' : ''}` },
    h('button', {
      type: 'button', class: 'appliance-hit oven-hit', disabled: dis,
      dataset: { drop: 'tool:oven', key: 'tool:oven' },
      'aria-label': `Oven, ${on ? 'on' : 'off'}. ${on ? TOOLS.oven.what : 'Turn the dial to switch it on.'}${holding}`,
      onclick: () => ctx.onAppliance('oven'),
    }, artBox(h, on ? 'oven-on' : 'oven-off')),
    dial, timerPanel(ctx, 'oven'));

  const rangeStation = h('div', { class: 'station st-range' }, stove, oven,
    h('div', { class: 'hob-panel' }, timerPanel(ctx, 'stovetop')),
    h('div', { class: 'caption cap-stove' }, 'Stovetop'),
    h('div', { class: `caption cap-oven${on ? ' in-use' : ''}` },
      h('span', {}, 'Oven'), h('span', { class: `oven-state${on ? ' on' : ''}`, dataset: { ovenState: '' } }, on ? `${ovenTemp(equip.dial)}°F` : 'off')));

  // The fridge stands behind the ingredient cards, so it never hides one.
  const [fridge, ...cookers] = cookerViews(ctx, holding, dis);
  return [h('section', { class: 'counter behind', 'aria-label': 'Fridge and freezer' }, fridge),
    h('section', { class: 'counter', 'aria-label': 'Kitchen counter' }, cookers, bowlView(ctx, holding, dis), knifeStation, blenderStation, rangeStation)];
}

/** Food in or on an appliance that takes time: what it is, a timer, and the start. */
const GO = { stovetop: 'Cook', oven: 'Bake', grill: 'Grill', steamer: 'Steam', fryer: 'Fry', fridge: 'Chill', freezer: 'Freeze' };
export const goText = (tool, minutes, dial) => `${GO[tool]}${tool === 'oven' && ovenIsOn(dial) ? ` at ${ovenTemp(dial)}°F` : ''}${minutes ? ` for ${fmtMinutes(minutes)}` : ''}`;
function timerPanel({ h, equip, won, labelOf, onMinutes, onStepMinutes, onStart, onTakeOut }, tool) {
  const { items, minutes } = equip.timed[tool];
  if (!items.length || won) return null;
  const step = (dir, name, sign) => h('button', { type: 'button', class: 'step', 'aria-label': name, dataset: { key: `min${dir}:${tool}` }, onclick: () => onStepMinutes(tool, dir) }, sign);
  return h('div', { class: 'bake-panel', role: 'group', 'aria-label': `${TOOLS[tool].label} timer`, dataset: { drop: `tool:${tool}`, panel: tool } },
    h('div', { class: 'in-oven' }, items.map((id) => h('button', {
      type: 'button', dataset: { key: `in:${tool}:${id}` }, 'aria-label': `Take ${labelOf(id)} back`, onclick: () => onTakeOut(tool, id),
    }, labelOf(id), h('span', { 'aria-hidden': 'true' }, ' ×')))),
    h('div', { class: 'timer' },
      step(-1, 'Less time', '−'),
      h('label', {}, h('input', {
        type: 'text', inputmode: 'numeric', maxlength: '4', value: String(minutes), 'aria-label': `Minutes, ${TOOLS[tool].label.toLowerCase()}`, dataset: { key: `minutes:${tool}` },
        onfocus: (e) => e.target.select(), oninput: (e) => onMinutes(tool, e.target.value), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); onStart(tool); } },
      }), ' min'),
      step(1, 'More time', '+')),
    h('button', { type: 'button', class: 'bake-btn', dataset: { key: `go:${tool}` }, onclick: () => onStart(tool) }, goText(tool, minutes, equip.dial)));
}
/** Keep the start button's words right while the time or the dial changes. */
export function updateGo(root, equip) {
  root.querySelectorAll('[data-panel]').forEach((el) => { el.querySelector('.bake-btn').textContent = goText(el.dataset.panel, equip.timed[el.dataset.panel].minutes, equip.dial); });
}

/** Show how far the food on the board is chopped, in place (the knife is being
 *  held, so nothing may be re-rendered). Slices fall away from the right. */
export function showChops(root, chops) {
  const pieces = [...root.querySelectorAll('.chop-food i')];
  pieces.forEach((p, i) => p.classList.toggle('cut', i >= pieces.length - chops));
  const count = root.querySelector('.chop-count');
  if (count) count.textContent = `${chops}/${CHOPS_NEEDED}`;
}

/** Cheap in-place update while the dial is being dragged (no full re-render,
 *  so pointer capture survives). Returns true if the on/off state flipped. */
export function updateDialDom(root, h, angle, wasOn) {
  const dial = root.querySelector('.dial');
  if (!dial) return false;
  dial.style.setProperty('--a', `${angle}deg`);
  dial.setAttribute('aria-valuenow', String(angle));
  dial.setAttribute('aria-valuetext', dialText(angle));
  const on = ovenIsOn(angle);
  root.querySelectorAll('[data-oven-state]').forEach((el) => { el.textContent = on ? `${ovenTemp(angle)}°F` : 'off'; });
  if (on === wasOn) return false;
  const oven = root.querySelector('.oven');
  oven.classList.toggle('is-on', on);
  const box = oven.querySelector('.oven-hit');
  box.replaceChildren(artBox(h, on ? 'oven-on' : 'oven-off'));
  box.setAttribute('aria-label', `Oven, ${on ? 'on' : 'off'}. ${on ? TOOLS.oven.what : 'Turn the dial to switch it on.'}`);
  const st = root.querySelector('.oven-state');
  if (st) { st.classList.toggle('on', on); st.parentElement.classList.toggle('in-use', on); }
  return true;
}
