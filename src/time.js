// Cooking time and temperature: real numbers, but time passes instantly. Pure.
export const toC = (f) => Math.round(((f - 32) * 5) / 9 / 5) * 5;
export const fmtTemp = (f) => `${f}°F (${toC(f)}°C)`;
export function fmtMinutes(m) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return [h ? `${h} h` : '', r || !h ? `${r} min` : ''].filter(Boolean).join(' ');
}
export const fmtRange = ({ min, max }) => (max > min ? `${fmtMinutes(min)} to ${fmtMinutes(max)}` : fmtMinutes(min));

export const TEMP_TOLERANCE_F = 15; // the dial moves in 25°F stops, so: the nearest stop
/** A little slack around the recipe's time: 10%, at least 1 and at most 10 minutes. */
export const slack = (m) => Math.min(10, Math.max(1, Math.round(m * 0.1)));

/** What goes wrong with these oven settings, said the way the food would show it; null if right. */
export function bakeProblem(bake, { tempF, minutes }, name = 'It') {
  const short = minutes < bake.min - slack(bake.min);
  const long = minutes > bake.max + slack(bake.max);
  const cold = tempF < bake.tempF - TEMP_TOLERANCE_F;
  const hot = tempF > bake.tempF + TEMP_TOLERANCE_F;
  if (!short && !long && !cold && !hot) return null;
  const heat = cold ? `${fmtTemp(tempF)} is too cool` : hot ? `${fmtTemp(tempF)} is too hot` : '';
  const time = short ? `${fmtMinutes(minutes)} is too short` : long ? `${fmtMinutes(minutes)} is too long` : '';
  const result = hot && long ? 'burnt' : hot ? 'dark outside and raw in the middle' : long ? 'dry and overdone' : cold ? 'pale and underbaked' : 'still raw in the middle';
  return `${name}: ${result}. ${[heat, time].filter(Boolean).join(', and ')}. Nothing is lost: change the setting and bake again.`;
}

/** Appliances with a timer: the player sets how long. */
export const TIMED = ['stovetop', 'oven', 'grill', 'steamer', 'fryer', 'fridge', 'freezer'];
const OUTCOME = {
  stovetop: ['not cooked through yet', 'overcooked'], grill: ['still raw in the middle', 'charred and dry'], steamer: ['not cooked through yet', 'overcooked and falling apart'],
  fryer: ['pale and not done yet', 'burnt'], fridge: ['not cold enough yet'], freezer: ['not frozen yet'],
};
/** What's wrong with the player's settings for a step, or null. A step whose recipe
 *  gives no time takes any time. Longer in the fridge or freezer does no harm. */
export function timeProblem(t, settings, name = 'It') {
  if (t.bake) return bakeProblem(t.bake, settings, name);
  if (!t.minutes?.min || !TIMED.includes(t.tool)) return null;
  const { minutes } = settings;
  const [under, over] = OUTCOME[t.tool];
  if (minutes < t.minutes.min - slack(t.minutes.min)) return `${name}: ${under}. ${fmtMinutes(minutes)} is too short. Nothing is lost: change the time and try again.`;
  if (over && minutes > t.minutes.max + slack(t.minutes.max)) return `${name}: ${over}. ${fmtMinutes(minutes)} is too long. Nothing is lost: change the time and try again.`;
  return null;
}

/** Real minutes a finished step takes (the low end), 0 if none. */
export const minutesOf = (t) => t.bake?.min ?? t.minutes?.min ?? 0;
