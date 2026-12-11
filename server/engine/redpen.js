// Red pen: the second pass an editor makes on a draft that already reads well.
// The Lab's meters say whether a draft has the parts. These notes are the next job: name the source of a
// figure, explain a term, cut the longest paragraph, drop a hedge. Every note quotes the writer's own words,
// asks for one concrete change, and can be checked again after the edit, so a cleared note is a real edit.
// Pure functions, English and Chinese, no network.

const CJK = /[㐀-鿿]/;
const isZh = (s) => (s.match(/[㐀-鿿]/g) || []).length > s.length * 0.2;
const words = (s) => (s.match(/[A-Za-z0-9][A-Za-z0-9'’%.-]*/g) || []);
const zi = (s) => (s.match(/[㐀-鿿]/g) || []).length;
const sizeOf = (s, zh) => (zh ? zi(s) : words(s).length);
const clip = (s, n) => { const a = [...String(s)]; return a.length > n ? `${a.slice(0, n - 1).join('')}…` : String(s); };
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const head = (s, zh) => (zh ? [...s.replace(/\s+/g, '')].slice(0, 8).join('') : words(s).slice(0, 5).join(' ').toLowerCase());

export function splitSentences(text) {
  const out = [];
  for (const para of String(text).split(/\n+/)) {
    const p = para.trim(); if (!p) continue;
    const parts = p.match(/[^.!?。！？…]+(?:[.!?。！？…]+["'”’）)]*|$)/g) || [p];
    for (const x of parts) { const t = x.trim(); if (t.length > 1) out.push(t); }
  }
  return out;
}
const paragraphs = (text) => String(text).split(/\n\s*\n+|\n(?=\S)/).map((p) => p.trim()).filter(Boolean);

// A source is named, not gestured at: "a study found" does not count, "a 2022 study in the Lancet" does.
const SOURCE_CUE = /\b[Aa]ccording to\b|\b[Dd]ata from\b|\b[Pp]ublished (in|by)\b|\b[Pp]er the\b|\b[Ss]ource:|\bvia [A-Z@]|\b(Journal|Annals|University|Institute|Bureau|Agency|Department|Ministry|Commission|Copernicus|NASA|NOAA|CDC|FDA|OECD|IMF|WHO|Pew|Gallup|Reuters|Bloomberg|Lancet|NEJM|JAMA|BMJ|arXiv|GitHub|Census)\b|\b(study|survey|report|paper|trial|analysis|poll|dataset|benchmark)\b[^.]{0,60}\b(19|20)\d{2}\b|\b(19|20)\d{2}\b[^.]{0,60}\b(study|survey|report|paper|trial|analysis|poll)\b|\b(study|survey|report|paper|trial|analysis|poll) (by|from|in|of the) [A-Z]|https?:\/\/|\[link/;
const SOURCE_CUE_ZH = /据|根据|研究|数据显示|数据来自|报告|调查|来源|发布|期刊|论文|大学|官方|统计|实测|测评|https?:\/\/|\[链接/;
const OWN = /\b(i|i'm|i've|my|me|we|our|mine)\b/i;
const OWN_ZH = /我|我们|自己|亲测|实测/;
// a figure a reader could ask "says who?" about: a percent, a big count, or a count of people/years/money
const STAT = /\b\d[\d,.]*\s?%|\b\d{1,3}(,\d{3})+\b|\b\d+(\.\d+)?\s?(million|billion|thousand|percent|people|participants|patients|users|adults|children|studies|countries|deaths|cases|x|times|°c|°f|degrees)\b|\$\s?\d[\d,.]*\s?(million|billion|k|m|bn)?\b/i;
const STAT_ZH = /\d[\d,.]*\s?(%|万|亿|倍|人|名|例|度|℃|元|块|年)|百分之/;

const HEDGES = ['may', 'might', 'could', 'perhaps', 'possibly', 'probably', 'maybe', 'somewhat', 'sort of', 'kind of', 'i think', 'i guess', 'it seems', 'seems to', 'arguably', 'apparently', 'likely', 'tends to', 'in some ways'];
const HEDGES_ZH = ['可能', '也许', '大概', '好像', '似乎', '或许', '应该是', '感觉', '差不多', '基本上', '有点'];
const FILLER = ['very', 'really', 'actually', 'basically', 'just', 'literally', 'quite', 'simply', 'totally', 'honestly', 'definitely', 'in order to', 'the fact that', 'kind of', 'a bit'];
const FILLER_ZH = ['非常', '真的', '其实', '然后', '就是说', '的话', '特别', '超级', '真的是', '说实话', '基本上'];
const EXPLAIN_CUE = /\(|（|—|–| - |, or |which (means|is)|that is|meaning|called|known as|i\.e\.|short for|stands for|in plain|：|，也就是|也就是|指的是|就是|意思是|简称|全称/i;
const JARGON_SUFFIX = /(ization|isation|ology|ological|genic|genesis|metric|metrics|itis|ivity|ality|ification|aneous|morphic|kinetic|omics|ostasis|scopic)$/i;
const COMMON_LONG = new Set(['international', 'understanding', 'unfortunately', 'approximately', 'environmental', 'opportunities', 'relationships', 'organizations', 'organisation', 'organization', 'communication', 'communications', 'entertainment', 'recommendation', 'recommendations', 'responsibility', 'administration', 'professional', 'professionals', 'conversation', 'conversations', 'particularly', 'significantly', 'specifically', 'automatically', 'traditionally', 'approximately', 'personality', 'possibility', 'productivity', 'sustainability', 'accountability', 'technology', 'psychology', 'methodology', 'biology', 'ecology', 'reality', 'quality', 'activity', 'creativity', 'sensitivity', 'electricity', 'community', 'nationality', 'university', 'realization', 'civilization', 'monetization', 'optimization', 'visualization', 'notification']);
const ACRONYM_OK = new Set(['I', 'A', 'OK', 'US', 'USA', 'UK', 'EU', 'UN', 'TV', 'PC', 'AI', 'CEO', 'DIY', 'FAQ', 'PDF', 'URL', 'USB', 'GPS', 'ATM', 'AM', 'PM', 'ID', 'IT', 'HR', 'PR', 'VS', 'RSS', 'API', 'APP', 'FYI', 'ASAP', 'NASA', 'FBI', 'CIA', 'BBC', 'CNN', 'NFL', 'NBA', 'GTA', 'RPG', 'FPS', 'NPC', 'PS', 'XP', 'HP', 'IG', 'YT', 'LOL', 'OMG', 'RIP', 'POV', 'TBH', 'IRL', 'DM', 'VIP', 'KPI', 'ROI', 'SEO', 'CTA', 'PSA', 'TL', 'DR', 'TLDR', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);

const countOf = (text, list, zh) => {
  const lower = text.toLowerCase(); const found = [];
  for (const w of list) {
    const n = zh ? lower.split(w).length - 1 : (lower.match(new RegExp(`(^|[^a-z'])${w.replace(/ /g, '\\s+')}(?![a-z'])`, 'g')) || []).length;
    if (n) found.push([w, n]);
  }
  return found;
};

/**
 * Notes for a second pass. ctx: { kind, platform, hook, topic }.
 * Returns [{ id, kind, quote, ask, why }] — most useful first, at most `max`.
 */
export function redPen(body, ctx = {}, { max = 6 } = {}) {
  const text = String(body || '').replace(/\r/g, ''); if (text.trim().length < 40) return [];
  const zh = isZh(text);
  const long = ['article', 'newsletter', 'essay', 'video', 'script', 'post_long'].includes(ctx.kind) || sizeOf(text, zh) >= (zh ? 500 : 280);
  const sents = splitSentences(text); const paras = paragraphs(text);
  const notes = []; const add = (kind, key, quote, ask, why, extra = {}) => notes.push({ id: `${kind}:${hash(key)}`, kind, quote: clip(quote, 160), ask, why, ...extra });
  const T = (en, cn) => (zh ? cn : en);

  // 1. A figure with no source. Own measurements ("I tracked…") need none.
  let srcN = 0; const figs = new Set();
  sents.forEach((s, i) => {
    const m = s.match(zh ? STAT_ZH : STAT); if (!m) return;
    const fig = m[0].replace(/\s+/g, '').toLowerCase(); const again = figs.has(fig); figs.add(fig);
    if (again || srcN >= 2) return;   // a figure repeated later is a back-reference, not a new claim
    const near = `${sents[i - 1] || ''} ${s} ${sents[i + 1] || ''}`;
    if ((zh ? SOURCE_CUE_ZH : SOURCE_CUE).test(near) || (zh ? OWN_ZH : OWN).test(s)) return;
    if (/^\s*(\[\d+\]|\d+[.)、]|#\d+)/.test(s) && !/%|million|billion|万|亿/.test(m[0])) return; // a numbered beat, not a statistic
    srcN++;
    add('source', `${head(s, zh)}|${m[0]}`, s, T(/\b(study|studies|survey|report|research|researchers|scientists|experts)\b/i.test(near) ? `Which one? “${m[0].trim()}” leans on a study you don't name. Give the journal, the year or who ran it, or link it.` : `Says who? Name where “${m[0].trim()}” comes from in this sentence (a study, a report, your own count), or link it.`, `“${m[0].trim()}”是谁说的？在这句里点明出处（研究、报告、你自己的实测），或者贴上链接。`),
      T('A reader who doubts one number stops trusting the rest.', '读者只要怀疑一个数字，后面的就都不信了。'), { fig: m[0].trim(), head: head(s, zh) });
  });

  // 2. A term a newcomer may not know, with no gloss near it.
  if (!zh) {
    const seen = new Set(); let jn = 0;
    for (const s of sents) {
      if (jn >= 2) break;
      for (const w of words(s)) {
        const bare = w.replace(/[^A-Za-z-]/g, ''); if (bare.length < 2) continue;
        const acr = long && /^[A-Z]{2,6}s?$/.test(bare) && !ACRONYM_OK.has(bare.replace(/s$/, ''));
        const jar = !acr && bare.length >= 11 && /^[a-z-]+$/.test(bare) && JARGON_SUFFIX.test(bare) && !COMMON_LONG.has(bare.toLowerCase());
        if (!(acr || jar)) continue;
        const key = bare.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
        if ((ctx.hook || '').toLowerCase().includes(key) && acr) continue; // the piece is about it
        if (EXPLAIN_CUE.test(s)) continue;
        jn++;
        add('jargon', key, s, acr ? `Spell out “${bare}” the first time you use it, or say in five words what it is.` : `Would a newcomer know “${bare}”? Add a half-sentence that explains it, or swap in plain words.`,
          'Every unexplained term is a place a new reader quietly leaves.', { term: bare });
        break;
      }
    }
  } else {
    const seen = new Set(); let jn = 0;
    for (const s of sents) {
      if (jn >= 2) break;
      const m = s.match(/[A-Za-z]{2,8}\+*/g) || [];
      for (const w of m) {
        const key = w.toUpperCase(); if (!long || seen.has(key) || ACRONYM_OK.has(key) || /^(vlog|plog|up|ok|app|diy|ootd|pk|vs|bgm|emo|get|ins|cp|spf|pa|uv|led|usb|wifi|ip|pdf|ppt|kol|kpi|hr|ai|pc|tv|id)\+*$/i.test(w)) continue; seen.add(key);
        if ((ctx.hook || '').toUpperCase().includes(key)) continue;
        if (EXPLAIN_CUE.test(s)) continue;
        jn++;
        add('jargon', key, s, `新读者知道“${w}”是什么吗？第一次出现时用半句话解释一下，或者换成大白话。`, '每个没解释的术语，都是新读者悄悄划走的地方。', { term: w });
        break;
      }
    }
  }

  // 3. The longest paragraph.
  if (paras.length >= 3) {
    const sizes = paras.map((p) => sizeOf(p, zh)); const sorted = [...sizes].sort((a, b) => a - b); const med = sorted[Math.floor(sorted.length / 2)] || 1;
    const big = Math.max(...sizes); const i = sizes.indexOf(big);
    if (big >= (zh ? 110 : 70) && big >= med * 1.6) {
      const target = Math.round(big * 0.8);
      add('cut', head(paras[i], zh), paras[i], T(`Your longest paragraph runs ${big} words, about ${(big / med).toFixed(1)}× your usual. Cut it to ${target} or split it in two.`, `最长的一段有 ${big} 字，是你平常段落的 ${(big / med).toFixed(1)} 倍。删到 ${target} 字以内，或者拆成两段。`),
        T('The longest paragraph is where skimmers bail.', '最长的那段，就是读者开始跳读的地方。'), { head: head(paras[i], zh), size: big, target });
    }
  }

  // 4. A sentence that runs on.
  const limit = long ? (zh ? 70 : 38) : (zh ? 48 : 26);
  const longest = sents.map((s) => [s, sizeOf(s, zh)]).sort((a, b) => b[1] - a[1])[0];
  if (longest && longest[1] > limit) {
    add('runon', head(longest[0], zh), longest[0], T(`This sentence runs ${longest[1]} words. Split it where it turns (“and”, “which”, “but”) so each half makes one point.`, `这句有 ${longest[1]} 字。在转折的地方断开（“而且”“但是”“所以”），一句只说一件事。`),
      T('Long sentences are fine. One that carries three ideas loses two of them.', '长句没问题，但一句塞三个意思，会丢掉两个。'), { head: head(longest[0], zh), limit: Math.round(limit * 0.85) });
  }

  // 5. Two hedges in one sentence.
  for (const s of sents) {
    const h = countOf(s, zh ? HEDGES_ZH : HEDGES, zh); const n = h.reduce((a, [, c]) => a + c, 0);
    if (n >= 2) {
      const names = h.map(([w]) => `“${w}”`).slice(0, 3).join(zh ? '、' : ', ');
      add('hedge', head(s, zh), s, T(`${n} hedges in one sentence (${names}). Keep the one you need and commit to the rest.`, `一句话里有 ${n} 处留余地（${names}）。留下必要的那一个，其余的说死。`),
        T('One hedge is honesty. Two reads as not knowing.', '留一处余地是严谨，留两处像是没把握。'), { head: head(s, zh) });
      break;
    }
  }

  // 6. Filler words across the draft.
  const fill = countOf(text, zh ? FILLER_ZH : FILLER, zh).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]); const fillN = fill.reduce((a, [, c]) => a + c, 0);
  const per = sizeOf(text, zh) / (zh ? 200 : 120);
  if (fillN >= Math.max(3, Math.round(per * 1.5))) {
    const names = fill.slice(0, 3).map(([w, n]) => `“${w}” ×${n}`).join(zh ? '、' : ', '); const target = Math.floor(fillN / 2);
    add('filler', 'filler', names, T(`Filler: ${names}. Cut them down to ${target} or fewer in total. Most sentences read stronger without them.`, `口水词：${names}。总数删到 ${target} 个以内，大多数句子去掉它们反而更有力。`),
      T('Each one is a small apology for the sentence it sits in.', '每个口水词都在替那句话道歉。'), { words: fill.map(([w]) => w), n: fillN, target });
  }

  // 7. A pet word.
  if (!zh) {
    const freq = new Map(); const skip = new Set(words(`${ctx.hook || ''} ${ctx.topic || ''}`).map((w) => w.toLowerCase()));
    for (const w of words(text)) { const k = w.toLowerCase().replace(/[^a-z]/g, ''); if (k.length >= 7 && !skip.has(k) && !FILLER.includes(k)) freq.set(k, (freq.get(k) || 0) + 1); }
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 5 && top[1] >= sizeOf(text, zh) / 90) add('pet', `pet:${top[0]}`, `“${top[0]}” ×${top[1]}`, `“${top[0]}” appears ${top[1]} times. Vary or cut it until it shows up ${Math.ceil(top[1] / 2)} times or fewer.`, 'A repeated word starts to sound like a tic by the third use.', { word: top[0], n: top[1], target: Math.ceil(top[1] / 2) });
  }

  // 8. Long-form with figures or claims and not one link.
  if (long && ['article', 'newsletter', 'essay'].includes(ctx.kind) && !/https?:\/\/|\[link|\[链接/i.test(text) && (srcN || (zh ? SOURCE_CUE_ZH : SOURCE_CUE).test(text))) {
    add('link', 'link', T('No links in this draft.', '全文没有一个链接。'), T('Link your main source once: paste the URL after the sentence it supports. A placeholder like [link: journal name] is fine until you have it.', '给主要出处加一个链接：把网址贴在它支撑的那句话后面。暂时没有的话，写个占位符也行，比如 [链接：期刊名]。'),
      T('A link is the cheapest proof there is, and readers check.', '链接是最省事的证据，读者真的会点。'));
  }

  // 9. "There is / It is" openers.
  if (!zh) {
    const weak = sents.filter((s) => /^(there (is|are|was|were)|it (is|was) (a |an |the |not |also |very |really |important|clear|true|worth))/i.test(s));
    if (weak.length >= 3) add('weak', 'weak', weak[0], `${weak.length} sentences open with “There is…” or “It is…”. Put the actor first in at least ${weak.length - 1 > 2 ? 2 : 1} of them.`, 'Those openers delay the subject by three words every time.', { n: weak.length, target: Math.max(1, weak.length - 2) });
  }

  const order = { source: 0, jargon: 1, cut: 2, runon: 3, hedge: 4, filler: 5, link: 6, pet: 7, weak: 8 };
  return notes.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, max);
}

/** Is this note still true of the edited body? Returns { open: bool, how } — `how` says what the edit did. */
export function stillOpen(note, body, ctx = {}) {
  const text = String(body || '').replace(/\r/g, ''); const zh = isZh(text); const sents = splitSentences(text);
  const find = (h) => sents.find((s) => head(s, zh) === h);
  switch (note.kind) {
    case 'source': {
      const i = sents.findIndex((s) => s.includes(note.fig)); if (i < 0) return { open: false, how: 'cut' };
      const near = `${sents[i - 1] || ''} ${sents[i]} ${sents[i + 1] || ''}`;
      return (zh ? SOURCE_CUE_ZH : SOURCE_CUE).test(near) || (zh ? OWN_ZH : OWN).test(sents[i]) ? { open: false, how: 'sourced' } : { open: true };
    }
    case 'jargon': {
      const hit = sents.filter((s) => s.toLowerCase().includes(String(note.term).toLowerCase())); if (!hit.length) return { open: false, how: 'cut' };
      return EXPLAIN_CUE.test(hit[0]) ? { open: false, how: 'explained' } : { open: true };
    }
    case 'cut': {
      const p = paragraphs(text).find((x) => head(x, zh) === note.head); if (!p) return { open: false, how: 'rewritten' };
      return sizeOf(p, zh) <= note.target ? { open: false, how: 'cut' } : { open: true };
    }
    case 'runon': { const s = find(note.head); return !s || sizeOf(s, zh) <= note.limit ? { open: false, how: s ? 'tightened' : 'split' } : { open: true }; }
    case 'hedge': { const s = find(note.head); if (!s) return { open: false, how: 'rewritten' }; const n = countOf(s, zh ? HEDGES_ZH : HEDGES, zh).reduce((a, [, c]) => a + c, 0); return n <= 1 ? { open: false, how: 'committed' } : { open: true }; }
    case 'filler': { const n = countOf(text, note.words || [], zh).reduce((a, [, c]) => a + c, 0); return n <= note.target ? { open: false, how: 'cut' } : { open: true, left: n }; }
    case 'pet': { const n = (text.toLowerCase().match(new RegExp(`\\b${note.word}\\b`, 'g')) || []).length; return n <= note.target ? { open: false, how: 'varied' } : { open: true, left: n }; }
    case 'link': return /https?:\/\/|\[link|\[链接/i.test(text) ? { open: false, how: 'linked' } : { open: true };
    case 'weak': { const n = sents.filter((s) => /^(there (is|are|was|were)|it (is|was) (a |an |the |not |also |very |really |important|clear|true|worth))/i.test(s)).length; return n <= note.target ? { open: false, how: 'rewritten' } : { open: true, left: n }; }
    default: return { open: false, how: 'gone' };
  }
}

export const RED_PEN_NAMES = { source: 'Source the figure', jargon: 'Explain the term', cut: 'Cut the longest paragraph', runon: 'Split the run-on', hedge: 'Commit', filler: 'Cut the filler', pet: 'Vary the pet word', link: 'Link the source', weak: 'Lead with the actor' };
export { CJK as RED_PEN_CJK };
