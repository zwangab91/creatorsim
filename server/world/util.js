// Small pure helpers shared by the world adapters. No network in here.
import { createHash } from 'node:crypto';

export const PLATFORM_IDS = ['youtube', 'tiktok', 'bilibili', 'x', 'threads', 'bluesky', 'substack', 'medium', 'instagram', 'rednote'];

export function shortHash(s) {
  return createHash('sha1').update(String(s)).digest('base64url').slice(0, 10);
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·', bull: '•', copy: '©', trade: '™',
};

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** HTML → readable plain text (block tags become spaces/newlines, entities decoded). */
export function stripTags(html) {
  return decodeEntities(
    String(html ?? '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t\r\f]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

/** Trim, drop control + bidi marks, collapse whitespace, optionally clip with an ellipsis. */
const INVISIBLE = new RegExp(
  '[' + [[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]]
    .map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('') + ']',
  'gu'
);
export function cleanText(s, max = 0) {
  let t = String(s ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  if (max && t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

const UNIT = {
  k: 1e3, thousand: 1e3, '千': 1e3,
  m: 1e6, million: 1e6, mil: 1e6,
  b: 1e9, billion: 1e9,
  w: 1e4, '万': 1e4, '萬': 1e4,
  '亿': 1e8, '億': 1e8,
};

/**
 * Parse a human display count into a number.
 * "1.2M subscribers" → 1200000, "12.3万" → 123000, "1,234 views" → 1234, "2K+" → 2000, "1.5 million" → 1500000.
 * Returns null when there is no number in the input.
 */
export function parseCount(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input) : null;
  if (input == null) return null;
  const s = cleanText(input);
  const m = s.match(/(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(thousand|million|billion|mil(?![a-z])|[kmbw](?![a-z])|千|万|萬|亿|億)?/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const mult = UNIT[(m[2] || '').toLowerCase()] || 1;
  return Math.round(n * mult);
}

// ---------- tiny XML / HTML metadata readers (regex-based; inputs are feeds and <head> metadata) ----------

function unCdata(s) {
  const m = String(s).match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return m ? m[1] : s;
}

/** Inner blocks of every <tag>…</tag> in xml. */
export function xmlBlocks(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

/** Decoded text content of the first <tag> in block, or ''. */
export function xmlText(block, tag) {
  const m = String(block).match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? decodeEntities(unCdata(m[1])).trim() : '';
}

/** Attribute value of the first <tag … attr="…"> in block, or ''. */
export function xmlAttr(block, tag, attr) {
  const m = String(block).match(new RegExp(`<${tag}\\s[^>]*?\\b${attr}="([^"]*)"`));
  return m ? decodeEntities(m[1]) : '';
}

/** content of <meta property|name|itemprop="key" content="…"> (either attribute order), or ''. */
export function metaContent(html, key) {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const a = String(html).match(new RegExp(`<meta[^>]*?(?:property|name|itemprop)=["']${k}["'][^>]*?content=["']([^"']*)["']`, 'i'));
  if (a) return decodeEntities(a[1]).trim();
  const b = String(html).match(new RegExp(`<meta[^>]*?content=["']([^"']*)["'][^>]*?(?:property|name|itemprop)=["']${k}["']`, 'i'));
  return b ? decodeEntities(b[1]).trim() : '';
}

export function toIso(v) {
  if (v == null || v === '') return undefined;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Keep only finite, non-negative numeric stats ("only keys we truly got"). */
export function pickStats(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[k] = Math.round(n);
  }
  return out;
}

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const fail = (error, extra = {}) => ({ ok: false, error, ...extra });
