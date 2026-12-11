// Aggregates content packs. Packs are loaded defensively so the engine still
// boots (with a tiny fallback deck) if a pack is missing or broken.
async function load(path, fallback) {
  try { return await import(path); } catch (e) {
    if (e.code !== 'ERR_MODULE_NOT_FOUND') console.error(`[content] failed to load ${path}:`, e.message);
    return fallback;
  }
}

const hooksMod = await load('./hooks.js', { HOOK_CARDS: [
  { id: 'hk_open_loop', name: 'The Open Loop', type: 'curiosity', rarity: 'common', template: 'I {did a specific thing} for {timeframe}. Here\'s what nobody tells you.', example: 'I posted every day for 90 days. Here\'s what nobody tells you.', why: 'It promises insider knowledge and withholds it.', bestFor: ['x', 'threads', 'youtube'], kinds: ['post', 'short', 'video'] },
  { id: 'hk_number_list', name: 'The Countdown', type: 'number_list', rarity: 'common', template: '{number} {things} I wish I knew before {milestone}', example: '7 things I wish I knew before my first marathon', why: 'A number sets a clear, finite promise.', bestFor: ['youtube', 'medium'], kinds: ['video', 'article', 'thread'] },
  { id: 'hk_stop', name: 'The Stop Sign', type: 'warning', rarity: 'common', template: 'Stop {common habit}. {Do this instead}.', example: 'Stop stretching before you run. Do this instead.', why: 'A direct command to stop triggers loss aversion.', bestFor: ['tiktok', 'instagram'], kinds: ['short', 'carousel', 'post'] },
] });
const formatsMod = await load('./formats.js', { FORMAT_CARDS: [
  { id: 'fm_listicle', name: 'The Listicle', rarity: 'common', kinds: ['post', 'thread', 'article', 'short', 'video', 'carousel'], structure: ['Hook with a number', 'Item 1 — strongest first', 'Items 2..n — one idea each', 'Closing takeaway + CTA'], example: '7 kitchen tools I regret buying', why: 'Finite, skimmable, easy to finish.', bestFor: ['x', 'youtube'], effort: 1 },
  { id: 'fm_story_lesson', name: 'Story → Lesson', rarity: 'common', kinds: ['post', 'thread', 'article', 'short', 'video'], structure: ['Drop into the moment', 'What went wrong', 'The turn', 'The lesson, stated plainly', 'Question for the reader'], example: 'I got fired on a Tuesday. By Friday I had my first client.', why: 'Stories earn attention; the lesson earns the share.', bestFor: ['x', 'substack'], effort: 2 },
] });
const intelMod = await load('./intel.js', { INTEL_CARDS: [
  { id: 'in_general_first_line', platform: 'general', name: 'Line One Is The Post', rarity: 'common', tip: 'On almost every feed, the first line decides whether anything else is seen.', action: 'Spend half your writing time on the first line.' },
] });
const promptsMod = await load('./prompts.js', { PROMPT_CARDS: [
  { id: 'pr_wish_i_knew', archetype: 'any', text: 'Teach the one thing you wish you knew a year ago — in 3 steps.', formatHint: 'fm_listicle', kinds: ['post', 'short', 'video'] },
  { id: 'pr_mistake', archetype: 'any', text: 'Confess a specific mistake you made recently and what it cost you.', formatHint: 'fm_story_lesson', kinds: ['post', 'thread', 'article'] },
], ANGLE_TEMPLATES: ['What {trend} means for people who care about {niche}', '{trend}, explained in 60 seconds for {niche} people', 'Hot take: {trend} is being misread — here\'s the {niche} angle'] });
const moMod = await load('./mo.js', { MO_LINES: {}, ALGO_LINES: ['i do not hate you. i simply have not met you yet. post again.'] });

export const HOOK_CARDS = hooksMod.HOOK_CARDS || [];
export const FORMAT_CARDS = formatsMod.FORMAT_CARDS || [];
export const INTEL_CARDS = intelMod.INTEL_CARDS || [];
export const PROMPT_CARDS = promptsMod.PROMPT_CARDS || [];
export const ANGLE_TEMPLATES = promptsMod.ANGLE_TEMPLATES || [];
export const MO_LINES = moMod.MO_LINES || {};
export const ALGO_LINES = moMod.ALGO_LINES || [];

export const ALL_CARDS = [
  ...HOOK_CARDS.map((c) => ({ ...c, deck: 'hook' })),
  ...FORMAT_CARDS.map((c) => ({ ...c, deck: 'format' })),
  ...INTEL_CARDS.map((c) => ({ ...c, deck: 'intel' })),
];
export const CARD_BY_ID = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));
