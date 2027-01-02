// Kitchen tools: what each one does, in data.
// The engine never lets "anything + anything" happen: an action only succeeds if
// the puzzle has a transition with exactly that tool and exactly those inputs.
// These tool rules are used for (1) friendly feedback when an action fails and
// (2) the pipeline's "does this step make sense for this tool?" check.
//
// PROVISIONAL: the notes name the four tools but not their exact behaviour.
// Everything below is an assumption that is easy to change here.

export const TOOL_ORDER = ['knife', 'whisk', 'blender', 'stovetop', 'oven', 'grill', 'steamer', 'fryer', 'fridge', 'freezer', 'assemble'];

export const TOOLS = {
  knife: {
    id: 'knife',
    label: 'Knife',
    icon: '🔪', // placeholder icon (see art-request.json)
    iconFile: 'assets/tools/knife.png',
    verb: 'cut',
    what: 'Cuts ONE solid ingredient into a prepared form: slices, chunks, or chopped bits.',
    example: { inputs: ['Bread'], output: 'Bread slices' },
    minInputs: 1,
    maxInputs: 1,
    acceptsForms: ['solid'],
    rejectStates: ['cut', 'blended', 'mixed', 'combined'],
    outputState: 'cut',
    shortcut: 'k',
  },
  blender: {
    id: 'blender',
    label: 'Blender',
    icon: '🌀',
    iconFile: 'assets/tools/blender.png',
    verb: 'blend',
    what: 'Whirls one or more ingredients together into a smooth mix or purée.',
    example: { inputs: ['Strawberries', 'Banana slices', 'Greek yogurt', 'Milk'], output: 'Smoothie base' },
    minInputs: 1,
    maxInputs: 8,
    acceptsForms: ['solid', 'liquid', 'paste', 'powder'],
    rejectStates: ['blended', 'cooked', 'baked'],
    outputState: 'blended',
    shortcut: 'b',
  },
  stovetop: {
    id: 'stovetop',
    label: 'Stovetop',
    icon: '🔥',
    iconFile: 'assets/tools/stovetop.png',
    verb: 'cook',
    what: 'Heats food in a pan on a burner: toasting, frying, or melting it.',
    example: { inputs: ['Uncooked sandwich'], output: 'Grilled cheese' },
    minInputs: 1,
    maxInputs: 3,
    acceptsForms: ['solid', 'liquid', 'paste'],
    rejectStates: ['cooked', 'baked'],
    outputState: 'cooked',
    shortcut: 's',
  },
  oven: {
    id: 'oven',
    label: 'Oven',
    icon: '♨️',
    iconFile: 'assets/tools/oven.png',
    verb: 'bake',
    what: 'Bakes or roasts food with dry heat all around it until it turns golden.',
    example: { inputs: ['Seasoned potatoes'], output: 'Roasted potatoes' },
    minInputs: 1,
    maxInputs: 3,
    acceptsForms: ['solid', 'paste'],
    rejectStates: ['cooked', 'baked'],
    outputState: 'baked',
    shortcut: 'o',
  },
  whisk: {
    id: 'whisk',
    label: 'Mixing bowl',
    icon: '🥣',
    iconFile: 'assets/tools/whisk.png',
    verb: 'mix',
    what: 'Whisks, beats, stirs, tosses or kneads things together in a bowl.',
    example: { inputs: ['Eggs', 'Milk'], output: 'Egg mixture' },
    minInputs: 1,
    maxInputs: 8,
    acceptsForms: ['solid', 'liquid', 'paste', 'powder'],
    rejectStates: [],
    outputState: 'mixed',
    shortcut: 'w',
  },
  grill: {
    id: 'grill',
    label: 'Grill',
    icon: '♨️',
    iconFile: 'assets/tools/grill.png',
    verb: 'grill',
    what: 'Cooks food over open flames, with char marks and a smoky edge.',
    example: { inputs: ['Seasoned lamb'], output: 'Grilled lamb' },
    minInputs: 1,
    maxInputs: 4,
    acceptsForms: ['solid', 'paste'],
    rejectStates: ['grilled'],
    outputState: 'grilled',
    shortcut: 'g',
  },
  steamer: {
    id: 'steamer',
    label: 'Steamer',
    icon: '🫕',
    iconFile: 'assets/tools/steamer.png',
    verb: 'steam',
    what: 'Cooks food gently in hot steam, without browning it.',
    example: { inputs: ['Dumplings'], output: 'Steamed dumplings' },
    minInputs: 1,
    maxInputs: 4,
    acceptsForms: ['solid', 'paste'],
    rejectStates: ['steamed'],
    outputState: 'steamed',
    shortcut: 't',
  },
  fryer: {
    id: 'fryer',
    label: 'Deep fryer',
    icon: '🍟',
    iconFile: 'assets/tools/fryer.png',
    verb: 'fry',
    what: 'Cooks food fast in hot oil until it is crisp and golden.',
    example: { inputs: ['Potato sticks'], output: 'Fries' },
    minInputs: 1,
    maxInputs: 4,
    acceptsForms: ['solid', 'paste'],
    rejectStates: ['fried'],
    outputState: 'fried',
    shortcut: 'r',
  },
  fridge: {
    id: 'fridge',
    label: 'Fridge',
    icon: '🧊',
    iconFile: 'assets/tools/fridge.png',
    verb: 'chill',
    what: 'Chills, sets, rests or marinates food in the cold.',
    example: { inputs: ['Pie dough'], output: 'Chilled pie dough' },
    minInputs: 1,
    maxInputs: 6,
    acceptsForms: ['solid', 'liquid', 'paste', 'powder'],
    rejectStates: ['chilled', 'frozen'],
    outputState: 'chilled',
    shortcut: 'f',
  },
  freezer: {
    id: 'freezer',
    label: 'Freezer',
    icon: '❄️',
    iconFile: 'assets/tools/freezer.png',
    verb: 'freeze',
    what: 'Freezes food solid.',
    example: { inputs: ['Banana slices'], output: 'Frozen banana slices' },
    minInputs: 1,
    maxInputs: 6,
    acceptsForms: ['solid', 'liquid', 'paste', 'powder'],
    rejectStates: ['frozen'],
    outputState: 'frozen',
    shortcut: 'z',
  },
  assemble: {
    id: 'assemble',
    label: 'Assemble',
    icon: '🤲',
    iconFile: 'assets/tools/assemble.png',
    verb: 'put together',
    what: 'Puts two or more things together by hand (layering, stirring, tossing, or topping). No blade, no heat.',
    example: { inputs: ['Bread slices', 'Cheese slices'], output: 'Uncooked sandwich' },
    minInputs: 2,
    maxInputs: 8,
    acceptsForms: ['solid', 'liquid', 'paste', 'powder'],
    rejectStates: [],
    outputState: 'combined',
    shortcut: 'a',
  },
};

export const STATE_WORDS = {
  raw: 'whole',
  cut: 'cut',
  combined: 'put together',
  blended: 'blended',
  cooked: 'cooked',
  baked: 'baked',
  mixed: 'mixed',
  grilled: 'grilled',
  steamed: 'steamed',
  fried: 'fried',
  chilled: 'chilled',
  frozen: 'frozen',
};

/** Why a tool cannot accept this set of items, judged by the tool's own rules
 *  (count, form, state). Returns null if the tool's rules allow it. */
export function toolRuleProblem(tool, items) {
  if (items.length < tool.minInputs) {
    return tool.minInputs === 2
      ? `${tool.label} needs at least two things to put together.`
      : `${tool.label} needs at least ${tool.minInputs} ingredient.`;
  }
  if (items.length > tool.maxInputs) {
    return tool.maxInputs === 1
      ? `${tool.label} works on one ingredient at a time.`
      : `That is too many things for the ${tool.label.toLowerCase()} at once.`;
  }
  for (const it of items) {
    if (!tool.acceptsForms.includes(it.form)) {
      return `You can't ${tool.verb} a ${it.form} like ${it.label.toLowerCase()} with the ${tool.label.toLowerCase()}.`;
    }
    if (tool.rejectStates.includes(it.state)) {
      if (it.state === tool.outputState) return `${it.label} is already ${STATE_WORDS[it.state]}.`;
      return `${it.label} is already ${STATE_WORDS[it.state]}, so the ${tool.label.toLowerCase()} won't help it.`;
    }
  }
  return null;
}
