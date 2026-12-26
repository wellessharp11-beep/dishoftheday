// Words -> abstract stacked bars (inspired by the "Visuals" grid in the notes:
// vertical columns of coloured horizontal bands).
//
// THE MAPPING (provisional, but fully deterministic):
// - Each base ingredient is ONE band. Its colour comes from its CATEGORY
//   (table below). Thickness: 2 units, or 1 for small-amount categories
//   (seasoning, citrus).
// - A tool changes the bands in a fixed way, so every result is predictable:
//     knife     -> bands become STRIPED (cut into pieces, white gaps)
//     assemble  -> input columns are STACKED in the order the step lists them, with
//                  thin dark SEPARATOR lines between them
//     blender   -> all bands MERGE into one smooth band (average colour)
//     stovetop  -> colours DARKEN 15% + a dark SEAR line at the bottom
//     whisk     -> all bands MERGE, as two swirled halves
//     grill     -> colours DARKEN 15% + a dark SEAR line on both sides
//     steamer   -> colours LIGHTEN 20%
//     fryer     -> a golden CRUST on both sides
//     fridge    -> a pale blue COLD line on top; freezer -> a thick one on both sides
//     oven      -> colours DARKEN 10% + a golden CRUST band on top
// - Unknown words get a neutral grey HATCHED band.
// - Colour is never the only signal: every item also shows its word and a
//   state label ("cut", "cooked"...) as text.

export const CATEGORY_COLORS = {
  grain: '#D9A441',
  cheese: '#F2C230',
  dairy: '#EDE3CC',
  fat: '#F4E58C',
  aromatic: '#C9B6E4',
  herb: '#2E7D32',
  vegetable: '#7CB342',
  fruit: '#E04B5A',
  citrus: '#C6E03A',
  legume: '#C08A4A',
  seed: '#8D6E63',
  protein: '#D9806B',
  sweet: '#D98BB0',
  seasoning: '#6D4C41',
  unknown: '#9AA0A6',
};
const SMALL_CATEGORIES = new Set(['seasoning', 'citrus']);
const SEAR = '#4A2E17';
const CRUST = '#B5651D';
const COLD = '#A9DCEB';
const SEPARATOR = '#1F1F1F';
const MAX_WEIGHT = 14;

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const darken = (hex, f) => rgbToHex(hexToRgb(hex).map((v) => v * (1 - f)));
export const lighten = (hex, f) => rgbToHex(hexToRgb(hex).map((v) => v + (255 - v) * f));
export function mixColors(bands) {
  const total = bands.reduce((a, b) => a + b.weight, 0) || 1;
  const sum = [0, 0, 0];
  for (const b of bands) hexToRgb(b.color).forEach((v, i) => { sum[i] += v * b.weight; });
  return rgbToHex(sum.map((v) => v / total));
}

function baseBands(item) {
  const category = CATEGORY_COLORS[item.category] ? item.category : 'unknown';
  return [{ color: CATEGORY_COLORS[category], weight: SMALL_CATEGORIES.has(category) ? 1 : 2, kind: category === 'unknown' ? 'hatched' : 'solid', category }];
}

const TRANSFORMS = {
  knife: ([bands]) => bands.map((b) => (b.kind === 'solid' || b.kind === 'hatched' ? { ...b, kind: 'striped' } : b)),
  assemble: (inputs) => inputs.flatMap((bands, i) => (i === 0 ? bands : [{ color: SEPARATOR, weight: 0.3, kind: 'sep' }, ...bands])),
  blender: (inputs) => {
    const all = inputs.flat().filter((b) => b.kind !== 'sep');
    return [{ color: mixColors(all), weight: Math.min(6, all.reduce((a, b) => a + b.weight, 0)), kind: 'smooth', category: 'blend' }];
  },
  stovetop: (inputs) => [...inputs.flat().map((b) => ({ ...b, color: darken(b.color, 0.15) })), { color: SEAR, weight: 0.6, kind: 'sear' }],
  whisk: (inputs) => {
    const all = inputs.flat().filter((b) => b.kind !== 'sep');
    const color = mixColors(all);
    const weight = Math.min(6, all.reduce((a, b) => a + b.weight, 0)) / 2;
    return [{ color: lighten(color, 0.18), weight, kind: 'solid', category: 'blend' }, { color, weight, kind: 'solid', category: 'blend' }];
  },
  grill: (inputs) => [{ color: SEAR, weight: 0.5, kind: 'sear' }, ...inputs.flat().map((b) => ({ ...b, color: darken(b.color, 0.15) })), { color: SEAR, weight: 0.5, kind: 'sear' }],
  steamer: (inputs) => inputs.flat().map((b) => ({ ...b, color: lighten(b.color, 0.2) })),
  fryer: (inputs) => [{ color: CRUST, weight: 0.8, kind: 'crust' }, ...inputs.flat(), { color: CRUST, weight: 0.8, kind: 'crust' }],
  fridge: (inputs) => [{ color: COLD, weight: 0.5, kind: 'cold' }, ...inputs.flat()],
  freezer: (inputs) => [{ color: COLD, weight: 1, kind: 'cold' }, ...inputs.flat().map((b) => ({ ...b, color: lighten(b.color, 0.25) })), { color: COLD, weight: 1, kind: 'cold' }],
  oven: (inputs) => [{ color: CRUST, weight: 0.8, kind: 'crust' }, ...inputs.flat().map((b) => ({ ...b, color: darken(b.color, 0.1) }))],
};

/** Visual spec for an item in a puzzle. Pure and deterministic: inputs are
 *  stacked in the order the puzzle's step lists them. */
export function visualFor(puzzle, itemId, memo = new Map()) {
  if (memo.has(itemId)) return memo.get(itemId);
  const item = puzzle.items[itemId] || { label: itemId, category: 'unknown' };
  const t = item.madeBy ? puzzle.transitions.find((x) => x.id === item.madeBy) : null;
  let bands;
  if (!t || !TRANSFORMS[t.tool]) bands = baseBands(item);
  else bands = TRANSFORMS[t.tool](t.inputs.map((i) => visualFor(puzzle, i, memo).bands));
  const total = bands.reduce((a, b) => a + b.weight, 0);
  if (total > MAX_WEIGHT) bands = bands.map((b) => ({ ...b, weight: (b.weight * MAX_WEIGHT) / total }));
  const spec = { itemId, bands, totalWeight: Math.min(total, MAX_WEIGHT), tool: t ? t.tool : null };
  memo.set(itemId, spec);
  return spec;
}

/** Visual for a bare word (no puzzle), e.g. for the Lab or unknown words. */
export const visualForWord = (category) => ({ itemId: null, bands: baseBands({ category }), totalWeight: 2, tool: null });

/** Render a spec as an SVG string. Decorative (aria-hidden): the text label carries meaning. */
export function renderSVG(spec, { unit = 7, width = 26 } = {}) {
  const pad = 2;
  const height = Math.max(8, Math.round(spec.totalWeight * unit));
  let y = pad;
  const parts = [];
  spec.bands.forEach((b) => {
    const h = Math.max(1.5, b.weight * unit);
    if (b.kind === 'striped') {
      const n = Math.max(2, Math.round(h / 4));
      const sh = h / n;
      for (let i = 0; i < n; i++) parts.push(`<rect x="${pad}" y="${(y + i * sh).toFixed(2)}" width="${width}" height="${Math.max(0.5, sh - 1.2).toFixed(2)}" fill="${b.color}"/>`);
    } else if (b.kind === 'smooth') {
      parts.push(`<rect x="${pad}" y="${y.toFixed(2)}" width="${width}" height="${h.toFixed(2)}" rx="5" fill="${b.color}"/>`);
    } else if (b.kind === 'hatched') {
      parts.push(`<rect x="${pad}" y="${y.toFixed(2)}" width="${width}" height="${h.toFixed(2)}" fill="${b.color}"/>`);
      parts.push(`<line x1="${pad}" y1="${(y + h / 2).toFixed(2)}" x2="${pad + width}" y2="${(y + h / 2).toFixed(2)}" stroke="#ffffff" stroke-width="2" stroke-dasharray="3 3"/>`);
    } else {
      parts.push(`<rect x="${pad}" y="${y.toFixed(2)}" width="${width}" height="${h.toFixed(2)}" fill="${b.color}"/>`);
    }
    y += h;
  });
  const H = Math.ceil(Math.max(y, height) + pad);
  const W = width + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false">${parts.join('')}<rect x="${pad - 0.5}" y="${pad - 0.5}" width="${width + 1}" height="${(y - pad + 1).toFixed(2)}" fill="none" stroke="#333" stroke-opacity=".35"/></svg>`;
}
