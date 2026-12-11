import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HOOK_CARDS } from '../server/content/hooks.js';
import { FORMAT_CARDS } from '../server/content/formats.js';
import { INTEL_CARDS } from '../server/content/intel.js';
import { PROMPT_CARDS, ANGLE_TEMPLATES } from '../server/content/prompts.js';
import { MO_LINES, ALGO_LINES } from '../server/content/mo.js';

const PLATFORMS = ['youtube', 'tiktok', 'bilibili', 'x', 'threads', 'bluesky', 'substack', 'medium', 'instagram', 'rednote'];
const ARCHETYPES = ['educator', 'entertainer', 'storyteller', 'curator', 'builder', 'artist'];
const HOOK_TYPES = ['curiosity', 'bold_claim', 'story', 'number_list', 'how_to', 'contrarian', 'question', 'result_first', 'callout', 'warning'];
const RARITIES = ['common', 'rare', 'epic', 'legendary'];
const KINDS = ['post', 'thread', 'article', 'short', 'video', 'image', 'carousel'];

const str = (v) => typeof v === 'string' && v.trim().length > 0;
const hasPlaceholder = (s) => /\{[^{}]+\}/.test(s);
const hasCJK = (s) => /[一-鿿]/.test(s);

function assertUniqueIds(list, prefix, label) {
  const seen = new Set();
  for (const c of list) {
    assert.ok(str(c.id), `${label}: missing id`);
    assert.ok(c.id.startsWith(prefix), `${label}: id "${c.id}" must start with ${prefix}`);
    assert.match(c.id, /^[a-z0-9_]+$/, `${label}: id "${c.id}" must be snake_case`);
    assert.ok(!seen.has(c.id), `${label}: duplicate id ${c.id}`);
    seen.add(c.id);
  }
}

function assertSubset(arr, allowed, label) {
  assert.ok(Array.isArray(arr) && arr.length > 0, `${label}: must be a non-empty array`);
  for (const v of arr) assert.ok(allowed.includes(v), `${label}: invalid value "${v}"`);
  assert.equal(new Set(arr).size, arr.length, `${label}: duplicate values`);
}

// Target mix ≈ 50 / 30 / 15 / 5.
function assertRarityMix(list, label) {
  const n = list.length;
  const share = (r) => list.filter((c) => c.rarity === r).length / n;
  for (const c of list) assert.ok(RARITIES.includes(c.rarity), `${label}: ${c.id} bad rarity "${c.rarity}"`);
  const [c, r, e, l] = RARITIES.map(share);
  assert.ok(c >= 0.38 && c <= 0.62, `${label}: common share ${c.toFixed(2)} off target`);
  assert.ok(r >= 0.2 && r <= 0.4, `${label}: rare share ${r.toFixed(2)} off target`);
  assert.ok(e >= 0.08 && e <= 0.24, `${label}: epic share ${e.toFixed(2)} off target`);
  assert.ok(l >= 0.02 && l <= 0.1, `${label}: legendary share ${l.toFixed(2)} off target`);
}

test('hook cards', () => {
  assert.ok(HOOK_CARDS.length >= 54, `need ≥54 hook cards, got ${HOOK_CARDS.length}`);
  assertUniqueIds(HOOK_CARDS, 'hk_', 'hooks');
  assertRarityMix(HOOK_CARDS, 'hooks');
  const names = new Set();
  for (const c of HOOK_CARDS) {
    for (const f of ['name', 'template', 'example', 'why']) assert.ok(str(c[f]), `hooks: ${c.id} missing ${f}`);
    assert.ok(HOOK_TYPES.includes(c.type), `hooks: ${c.id} bad type "${c.type}"`);
    assert.ok(hasPlaceholder(c.template), `hooks: ${c.id} template needs a {placeholder}`);
    assert.ok(!hasPlaceholder(c.example), `hooks: ${c.id} example still has a {placeholder}`);
    assertSubset(c.bestFor, PLATFORMS, `hooks: ${c.id} bestFor`);
    assertSubset(c.kinds, KINDS, `hooks: ${c.id} kinds`);
    if (c.lang !== undefined) assert.ok(['en', 'zh'].includes(c.lang), `hooks: ${c.id} bad lang`);
    if (c.lang === 'zh') {
      assert.ok(hasCJK(c.example) && hasCJK(c.template), `hooks: ${c.id} zh card must be written in Chinese`);
    } else {
      assert.ok(!hasCJK(c.example), `hooks: ${c.id} has Chinese text but lang is not 'zh'`);
    }
    assert.ok(c.example.length <= 140, `hooks: ${c.id} example too long (${c.example.length})`);
    assert.ok(!names.has(c.name), `hooks: duplicate name "${c.name}"`);
    names.add(c.name);
  }
  for (const t of HOOK_TYPES) {
    const n = HOOK_CARDS.filter((c) => c.type === t).length;
    assert.ok(n >= 5, `hooks: type ${t} needs ≥5 cards, got ${n}`);
  }
  const zh = HOOK_CARDS.filter((c) => c.lang === 'zh').length;
  assert.ok(zh >= 8, `hooks: need ≥8 zh cards, got ${zh}`);
});

test('format cards', () => {
  assert.ok(FORMAT_CARDS.length >= 26, `need ≥26 format cards, got ${FORMAT_CARDS.length}`);
  assertUniqueIds(FORMAT_CARDS, 'fm_', 'formats');
  assertRarityMix(FORMAT_CARDS, 'formats');
  for (const c of FORMAT_CARDS) {
    for (const f of ['name', 'example', 'why']) assert.ok(str(c[f]), `formats: ${c.id} missing ${f}`);
    assert.ok(Array.isArray(c.structure) && c.structure.length >= 3, `formats: ${c.id} needs ≥3 structure beats`);
    for (const s of c.structure) assert.ok(str(s), `formats: ${c.id} has an empty structure beat`);
    assertSubset(c.kinds, KINDS, `formats: ${c.id} kinds`);
    assertSubset(c.bestFor, PLATFORMS, `formats: ${c.id} bestFor`);
    assert.ok([1, 2, 3].includes(c.effort), `formats: ${c.id} effort must be 1|2|3`);
  }
  // every content kind must be reachable through at least 3 formats
  for (const k of KINDS) {
    const n = FORMAT_CARDS.filter((c) => c.kinds.includes(k)).length;
    assert.ok(n >= 3, `formats: kind ${k} covered by only ${n} formats`);
  }
});

test('intel cards', () => {
  assert.ok(INTEL_CARDS.length >= 60, `need ≥60 intel cards, got ${INTEL_CARDS.length}`);
  assertUniqueIds(INTEL_CARDS, 'in_', 'intel');
  assertRarityMix(INTEL_CARDS, 'intel');
  for (const c of INTEL_CARDS) {
    for (const f of ['name', 'tip', 'action']) assert.ok(str(c[f]), `intel: ${c.id} missing ${f}`);
    assert.ok([...PLATFORMS, 'general'].includes(c.platform), `intel: ${c.id} bad platform "${c.platform}"`);
    assert.ok(c.id.startsWith(`in_${c.platform}_`), `intel: ${c.id} id must start with in_${c.platform}_`);
    assert.ok(c.tip.length <= 320, `intel: ${c.id} tip too long (${c.tip.length})`);
    assert.ok(c.action.length <= 220, `intel: ${c.id} action too long (${c.action.length})`);
  }
  for (const p of PLATFORMS) {
    const n = INTEL_CARDS.filter((c) => c.platform === p).length;
    assert.ok(n >= 5, `intel: platform ${p} needs ≥5 cards, got ${n}`);
  }
  const g = INTEL_CARDS.filter((c) => c.platform === 'general').length;
  assert.ok(g >= 10, `intel: need ≥10 general cards, got ${g}`);
});

test('prompt cards + angle templates', () => {
  assert.ok(PROMPT_CARDS.length >= 72, `need ≥72 prompts, got ${PROMPT_CARDS.length}`);
  assertUniqueIds(PROMPT_CARDS, 'pr_', 'prompts');
  const formatIds = new Set(FORMAT_CARDS.map((f) => f.id));
  const texts = new Set();
  for (const p of PROMPT_CARDS) {
    assert.ok(str(p.text), `prompts: ${p.id} missing text`);
    assert.ok(p.text.length >= 30 && p.text.length <= 160, `prompts: ${p.id} text length ${p.text.length} out of range`);
    assert.ok([...ARCHETYPES, 'any'].includes(p.archetype), `prompts: ${p.id} bad archetype "${p.archetype}"`);
    assert.ok(formatIds.has(p.formatHint), `prompts: ${p.id} formatHint "${p.formatHint}" is not a format id`);
    assertSubset(p.kinds, KINDS, `prompts: ${p.id} kinds`);
    assert.ok(!texts.has(p.text), `prompts: duplicate text in ${p.id}`);
    texts.add(p.text);
  }
  for (const a of ARCHETYPES) {
    const n = PROMPT_CARDS.filter((p) => p.archetype === a).length;
    assert.ok(n >= 8, `prompts: archetype ${a} needs ≥8, got ${n}`);
  }
  const any = PROMPT_CARDS.filter((p) => p.archetype === 'any').length;
  assert.ok(any >= 20, `prompts: need ≥20 'any', got ${any}`);

  assert.ok(ANGLE_TEMPLATES.length >= 16, `need ≥16 angle templates, got ${ANGLE_TEMPLATES.length}`);
  assert.equal(new Set(ANGLE_TEMPLATES).size, ANGLE_TEMPLATES.length, 'angles: duplicates');
  for (const t of ANGLE_TEMPLATES) {
    assert.ok(t.includes('{trend}'), `angle missing {trend}: ${t}`);
    assert.ok(t.includes('{niche}'), `angle missing {niche}: ${t}`);
    const others = (t.match(/\{[^{}]+\}/g) || []).filter((m) => m !== '{trend}' && m !== '{niche}');
    assert.equal(others.length, 0, `angle has unknown placeholder: ${t}`);
  }
});

test('mo + algorithm lines', () => {
  // key → extra placeholders allowed besides {name}
  const KEYS = {
    welcome: [], firstHook: [], gradeS: [], gradeA: [], gradeB: [], gradeC: [], gradeD: [],
    improved: ['from', 'to'], draftDone: [], packageDone: [], preflightDone: [], banked: [],
    shippedReal: [], firstShipReal: [], levelUp: ['level', 'title'], unlockApp: ['app'],
    streakKept: ['days'], streakLost: [], comeback: [], comebackSameDay: [], gutWin: [], gutLose: [],
    gutStreak: ['n'], teardownDone: [], trendSaved: [], ideaSaved: [], packOpened: [],
    rareCard: ['card'], linkAccount: ['platform'], rivalAdded: ['rival'], rivalAhead: ['rival', 'gap'],
    followersUp: ['n', 'platform'], followersFlat: [], dailyDone: [], dailyAllDone: [], bountyDone: [],
    achievement: ['title'], idleNudge: [], nextNudge: ['thing', 'xp'], logoff: [], lowCoins: [],
    revenueFirst: [], flowHigh: [],
  };
  const emoji = /\p{Extended_Pictographic}/gu;
  for (const [key, extras] of Object.entries(KEYS)) {
    const lines = MO_LINES[key];
    assert.ok(Array.isArray(lines), `mo: missing key ${key}`);
    assert.ok(lines.length >= 6, `mo: ${key} needs ≥6 variants, got ${lines.length}`);
    assert.equal(new Set(lines).size, lines.length, `mo: ${key} has duplicate lines`);
    for (const line of lines) {
      assert.ok(str(line), `mo: ${key} has an empty line`);
      assert.ok(line.length <= 200, `mo: ${key} line too long (${line.length}): ${line}`);
      assert.ok((line.match(emoji) || []).length <= 1, `mo: ${key} line has more than one emoji: ${line}`);
      const used = (line.match(/\{([^{}]+)\}/g) || []).map((m) => m.slice(1, -1));
      for (const u of used) {
        assert.ok(u === 'name' || extras.includes(u), `mo: ${key} uses unknown placeholder {${u}}: ${line}`);
      }
      // required placeholders must appear in every variant so the engine can always fill them
      for (const e of extras) assert.ok(used.includes(e), `mo: ${key} line is missing {${e}}: ${line}`);
    }
  }
  for (const key of Object.keys(MO_LINES)) assert.ok(key in KEYS, `mo: unexpected key ${key}`);

  assert.ok(ALGO_LINES.length >= 24, `need ≥24 algorithm lines, got ${ALGO_LINES.length}`);
  assert.equal(new Set(ALGO_LINES).size, ALGO_LINES.length, 'algo: duplicates');
  for (const l of ALGO_LINES) {
    assert.ok(str(l) && l.length <= 200, `algo: bad line: ${l}`);
    assert.equal(l, l.toLowerCase(), `algo: must be lowercase: ${l}`);
    assert.ok(!hasPlaceholder(l), `algo: no placeholders allowed: ${l}`);
  }
});
