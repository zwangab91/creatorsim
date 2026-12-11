import { G, esc, num, compact, ago, clip, plat, card, unlocked, keep, meter, gradeBadge, chip, platChip, rewardText } from './core.js';

const STAGES = [['hook', 'Hook'], ['draft', 'Draft'], ['package', 'Package'], ['preflight', 'Pre-flight'], ['ship', 'Ship']];
export function stageOf(p) {
  if (p.status === 'shipped') return 'shipped';
  if (p.status === 'banked') return 'ship';
  if (!p.hooks.length) return 'hook';
  if (!p.draftDone) return 'draft';
  if (!p.packageDone) return 'package';
  if (!p.preflight) return 'preflight';
  return 'ship';
}
const btn = (label, act, attrs = '', cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" ${attrs}>${label}</button>`;
const quest = (q, kind = '') => `<div class="quest ${q.done ? 'done' : ''} ${kind}" data-card>
  <div class="quest-text">${q.done ? '✓ ' : ''}${esc(q.text)}</div>
  ${q.done ? '' : meter('progress', q.progress, q.goal, 'slim')}
  <div class="quest-reward">${esc(rewardText(q.reward))}</div></div>`;

// ---------------- shell ----------------
export function shell(inner) {
  const { S, V } = G; const cur = G.route;
  const apps = V.apps.map((a) => {
    const badge = V.badges[a.id] ? `<span class="badge" aria-label="${V.badges[a.id]} waiting">${V.badges[a.id]}</span>` : '';
    if (!a.unlocked) return `<button type="button" class="app locked" data-act="lockedApp" data-id="${a.id}" aria-label="${esc(a.name)} — locked until level ${a.level}"><span class="app-icon">🔒</span><span class="app-name">${esc(a.name)}</span><span class="app-lock">Lv ${a.level}</span></button>`;
    return `<button type="button" class="app ${cur === a.id ? 'active' : ''}" data-act="nav" data-to="${a.id}" aria-label="${esc(a.name)}${V.badges[a.id] ? ` (${V.badges[a.id]})` : ''}"${cur === a.id ? ' aria-current="page"' : ''}><span class="app-icon">${a.icon}</span><span class="app-name">${esc(a.name)}</span>${badge}</button>`;
  }).join('');
  const f = V.flow;
  return `
  <header class="top">
    <div class="brand" data-act="nav" data-to="home">▶ Creator<span>OS</span></div>
    <div class="who"><b>${esc(S.profile.name)}</b><span class="title">${esc(V.level.title)}</span></div>
    <div class="lvl"><span class="lvl-n">Lv ${V.level.level}</span>${meter('XP', V.level.into, V.level.need, 'xp')}</div>
    <div class="stat" title="Time in this session" aria-label="Session time ${V.session?.minutes ?? 0} minutes">⏱ <b id="sessclock" data-start="${V.session?.start || Date.now()}">${V.session?.minutes ?? 0}m</b></div>
    <div class="stat" title="Creation streak" aria-label="Streak ${S.streak.current} days">🔥 <b>${S.streak.current}</b></div>
    <div class="stat coins" title="Coins" aria-label="${S.coins} coins">¢ <b>${num(S.coins)}</b></div>
    <div class="stat flow ${f.chain > 1 ? 'on' : ''}" title="Flow: every creative action within 4 minutes of the last adds +5% XP (max ×1.5). The bar is the time you have left." aria-label="Flow multiplier ${f.mult}">Flow <b>×${f.mult.toFixed(2).replace(/0$/, '')}</b><span class="flowbar" data-pb="skip"><i id="flowbar" data-left="${f.msLeft}" data-window="${f.window}" style="width:${f.window ? (f.msLeft / f.window) * 100 : 0}%"></i></span></div>
    ${btn('Log off', 'logoffAsk', '', 'ghost small')}
  </header>
  <nav class="dock" aria-label="Apps">${apps}</nav>
  <main id="main" aria-label="${esc(V.apps.find((a) => a.id === cur)?.name || 'App')}">${inner}</main>
  ${rail()}`;
}

function lootBar(wide) {
  if (G.S.settings?.focus && !wide) return '';   // Focus mode: loot waits quietly on the Cards and Quests pages
  const L = G.V.loot; if (!L || (!L.chests.length && !L.packs && !L.rarePacks)) return '';
  return `<section class="loot ${wide ? 'panel' : ''}" aria-label="Loot waiting"><div class="eyebrow">Loot waiting</div><div class="loot-btns">
    ${L.chests.map((c) => btn(`🎁 Open ${esc(c.name)}`, 'openChest', `data-id="${c.id}"`, 'small primary')).join('')}
    ${L.packs ? btn(`▚ Open a pack (${L.packs})`, 'openPack', '', 'small') : ''}${L.rarePacks ? btn(`▚ Open a RARE pack (${L.rarePacks})`, 'openPack', 'data-rare="1"', 'small rare') : ''}</div></section>`;
}
function encoreBlock(en) {
  if (!en) return '';
  const done = en.quests.filter((q) => q.done).length; const open = en.quests.filter((q) => !q.done);
  const prize = (i) => (i < (en.steps || []).length ? rewardText(en.steps[i]) : `the chest: ${rewardText(en.reward)}`);
  // one number at a time: the next one up in full with its own prize, the rest as a single line
  return `<section aria-label="Encore board"><div class="eyebrow">Encore${en.n > 1 ? ' ×2' : ''} ${en.chest === 'ready' ? '· chest ready!' : en.chest === 'opened' ? '· cleared ✓' : `· ${done} of ${en.quests.length} played`}</div>
    ${open.length ? `<div class="dim small">Next one you finish pays <b>${esc(prize(done))}</b> on top of its own reward. Any of these counts, a few minutes each:</div>${quest(open[0], 'encore')}${open.length > 1 ? `<div class="dim small">or: ${open.slice(1).map((q) => `${esc(q.text)} (${q.progress}/${q.goal})`).join(' · ')}</div>` : ''}` : ''}</section>`;
}
function rail() {
  const { S, V } = G; const o = V.objective;
  const lastMo = [...S.inbox].reverse().find((m) => m.from === 'mo');
  const dailies = V.daily ? V.daily.quests.map((q) => quest(q)).join('') : '';
  const bounties = V.bounties.map((q) => quest(q, 'bounty')).join('');
  return `<aside class="rail" aria-label="Mo's desk">
    <section class="next" aria-label="Next up">
      <div class="eyebrow">Next up</div>
      <div class="next-text">${esc(o.text)}</div>
      ${o.sub ? `<div class="next-sub">${esc(o.sub)}</div>` : ''}${o.hint ? `<div class="next-sub">${esc(o.hint)}</div>` : ''}
      ${btn(esc(o.cta || 'Go') + ' →', 'go', `data-to="${o.go}" ${o.pieceId ? `data-piece="${o.pieceId}"` : ''}`, 'primary wide')}
    </section>
    ${lootBar()}
    ${V.nextUnlock ? `<section class="unlock" aria-label="Next unlock"><div class="eyebrow">Next unlock · Lv ${V.nextUnlock.level}</div><b>${esc(V.nextUnlock.name)}</b> in ${num(V.nextUnlock.xpLeft)} XP<div class="dim">${esc(V.nextUnlock.blurb || '')}</div></section>` : ''}
    <section aria-label="Daily quests"><div class="eyebrow">Today ${V.daily?.chest === 'ready' ? '· chest ready!' : V.daily?.chest === 'opened' ? '· chest opened ✓' : ''}</div>${dailies}</section>
    ${encoreBlock(V.daily?.encore)}
    <section aria-label="Bounties"><div class="eyebrow">Bounties ${V.bountyHeat > 1 ? `· heat ×${V.bountyHeat}` : ''}</div>${bounties || '<div class="dim">No contracts right now.</div>'}</section>
    ${lastMo ? `<section class="mo-last" aria-label="Mo"><div class="eyebrow">Mo</div><div class="bubble">${esc(lastMo.text)}</div></section>` : ''}
  </aside>`;
}

// ---------------- onboarding ----------------
export function onboarding() {
  const m = G.meta; const sel = keep('ob:platforms', '').split(',').filter(Boolean);
  const arch = keep('ob:arch', 'educator');
  return `<main class="onboard" aria-label="Create your creator">
    <div class="ob-card" data-form="onboard">
      <div class="ob-logo">▶ Creator<span>OS</span></div>
      <h1>The creator game where the internet is real.</h1>
      <p class="lede">No simulated audience. You write real hooks, publish on real platforms, and level up on real numbers. CreatorOS just makes the work feel like a game.</p>
      <label>Creator name<input name="name" data-keep="ob:name" value="${esc(keep('ob:name'))}" maxlength="40" placeholder="The name on the channel" autocomplete="off"></label>
      <div class="row2">
        <label>Your niche<select name="niche" data-keep="ob:niche">${m.niches.map((n) => `<option value="${n.id}" ${keep('ob:niche', 'general') === n.id ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}</select></label>
        <label>In your own words (optional)<input name="nicheLabel" data-keep="ob:nicheLabel" value="${esc(keep('ob:nicheLabel'))}" maxlength="60" placeholder="e.g. sourdough for busy parents"></label>
      </div>
      <fieldset><legend>What kind of creator are you?</legend>
        <div class="arch-grid">${m.archetypes.map((a) => `<label class="pick ${arch === a.id ? 'on' : ''}"><input type="radio" name="archetype" value="${a.id}" data-keep="ob:arch" ${arch === a.id ? 'checked' : ''}><b>${esc(a.name)}</b><span>${esc(a.blurb)}</span></label>`).join('')}</div>
      </fieldset>
      <fieldset><legend>Where do you want to grow? (pick 1–3 to start; you can add more later)</legend>
        <div class="plat-grid">${Object.values(m.platforms).map((p) => `<label class="pick plat ${sel.includes(p.id) ? 'on' : ''}" style="--pc:${p.color}"><input type="checkbox" name="platforms" value="${p.id}" data-act-change="obPlat" ${sel.includes(p.id) ? 'checked' : ''}><b>${esc(p.glyph)} ${esc(p.name)}</b><span>${p.kinds.map((k) => m.kinds[k].name).join(' · ')}</span></label>`).join('')}</div>
      </fieldset>
      <div class="row2">
        <label>Content language<select name="lang" data-keep="ob:lang"><option value="en" ${keep('ob:lang', 'en') === 'en' ? 'selected' : ''}>English</option><option value="zh" ${keep('ob:lang') === 'zh' ? 'selected' : ''}>中文 (adds Bilibili trends)</option></select></label>
        <label>Your goal (optional)<input name="goal" data-keep="ob:goal" value="${esc(keep('ob:goal'))}" maxlength="160" placeholder="e.g. 1,000 true fans by summer"></label>
      </div>
      ${btn('Boot CreatorOS →', 'onboard', '', 'primary big')}
      <p class="dim small">Saves live on this machine. No account needed to start — link your real ones whenever you're ready.</p>
    </div></main>`;
}

// What the sitting actually produced: the work, not the chores.
function madeThisSession(s) {
  const { S } = G; const t0 = s.start || 0; const rows = [];
  const hooks = S.pieces.flatMap((p) => (p.hooks || []).filter((h) => h.ts >= t0 && !h.carried).map((h) => ({ ...h, topic: p.topic })));
  const sprintLines = (S.sprint?.lines || []).filter((h) => h.ts >= t0).map((h) => ({ ...h, sprint: true }));
  const best = [...hooks, ...sprintLines].sort((a, b) => b.score - a.score)[0];
  const done = S.pieces.filter((p) => p.finishedAt >= t0);
  const wip = S.pieces.find((p) => p.status === 'wip');
  if (done.length) rows.push(`<li><b>${done.length} piece${done.length > 1 ? 's' : ''} finished:</b> ${done.slice(0, 4).map((p) => `“${esc(clip(p.topic, 48))}” (${esc(plat(p.platform).name)} ${esc((G.meta.kinds[p.kind]?.name || p.kind).toLowerCase())}, craft ${esc(p.craft?.grade || '—')})`).join(' · ')}</li>`);
  const marquee = (S.marquee || []).find((x) => x.ts >= t0);
  if (marquee) rows.push(`<li><b>On the Marquee tonight (Headliner, ${esc(marquee.grade)} ${marquee.craft}):</b> “${esc(clip(marquee.line, 120))}”</li>`);
  if (best && !(marquee && marquee.line === best.text)) rows.push(`<li><b>${marquee ? 'Best other line' : 'Best line this session'} (${esc(best.grade)} ${best.score}${best.sprint ? ', from a Sprint' : ''}):</b> “${esc(clip(best.text, 120))}”</li>`);
  const vault = S.pieces.filter((p) => p.status === 'banked').length;
  if (vault) rows.push(`<li><b>${vault} in the Vault</b>, ready to post whenever you are.</li>`);
  if (wip) rows.push(`<li><b>Half-built and waiting:</b> “${esc(clip(wip.topic, 60))}” — ${wip.draftDone ? 'needs packaging' : wip.hook ? 'hook locked, needs a draft' : 'needs a hook'}.</li>`);
  const ideas = S.ideas.filter((i) => i.ts >= t0).length; if (ideas) rows.push(`<li>${ideas} new idea${ideas > 1 ? 's' : ''} in the bank.</li>`);
  return rows.length ? `<div class="tomorrow made"><div class="eyebrow">What you made</div><ul>${rows.join('')}</ul></div>` : '';
}
// Chinese creators count 字, not words: two 字 are one word of credit.
const wordsLabel = (n) => (G.S?.profile?.lang === 'zh' ? `${num(n * 2)} 字` : `${num(n)} words`);
export function loggedOff() {
  const { S, V } = G; const s = S.sessions[S.sessions.length - 1] || {};
  const mins = Math.floor(((s.end || s.last || Date.now()) - (s.start || Date.now())) / 60000);
  return `<main class="onboard" aria-label="Logged off"><div class="ob-card center">
    <div class="ob-logo">▶ Creator<span>OS</span></div>
    <h1>Session saved.</h1>
    <p class="lede">${mins} min · +${num((s.xpEnd ?? S.xp) - (s.xpStart || 0))} XP · Level ${V.level.level} ${esc(V.level.rank)} · 🔥 ${S.streak.current}-day streak</p>
    ${madeThisSession(s)}
    <div class="tomorrow"><div class="eyebrow">Waiting for you next time</div>
      <ul><li>3 fresh daily quests + a chest</li><li>Your streak: come back tomorrow to make it ${S.streak.current + 1}${(() => { const r = (V.streakLadder || []).find((x) => x.day === S.streak.current + 1); return r ? ` — day-${r.day} reward: ${esc(rewardText(r.reward))}` : ''; })()}</li>${Object.keys(S.platforms).length ? '<li>Real numbers to collect from your linked accounts</li>' : '<li>Link a real account and your next post counts for real</li>'}${V.nextUnlock ? `<li>${esc(V.nextUnlock.name)} unlocks in ${num(V.nextUnlock.xpLeft)} XP</li>` : ''}${(() => { const pl = S.pieces.filter((p) => p.status !== 'shipped' && p.plan?.day).sort((a, b) => (a.plan.day < b.plan.day ? -1 : 1)); const shelf = S.pieces.filter((p) => p.status === 'banked' && !p.plan?.day).length; return pl.length ? `<li>Posting day: “${esc(clip(pl[0].topic, 40))}” — ${esc(dayLabel(pl[0].plan.day, V.today))}${pl.length > 1 ? ` (+${pl.length - 1} more on the calendar)` : ''}</li>` : shelf ? `<li>${shelf} finished piece${shelf > 1 ? 's' : ''} in the Vault without a posting day</li>` : ''; })()}${V.headliner && !V.headliner.won ? '<li>A new Headliner: one prompt, one take, a rare pack</li>' : ''}</ul></div>
    ${btn('Start a new session →', 'resume', '', 'primary big')}
  </div></main>`;
}

// ---------------- home ----------------
export function home() {
  const { S, V } = G; const o = V.objective;
  const linked = Object.values(S.platforms);
  return `
  <section class="hero" aria-label="Mo's next move">
    <div class="eyebrow">Mo says — next up</div>
    <h1>${esc(o.text)}</h1>
    <p>${esc([o.sub, o.hint].filter(Boolean).join(' · '))}</p>
    ${btn(esc(o.cta || 'Go') + ' →', 'go', `data-to="${o.go}" ${o.pieceId ? `data-piece="${o.pieceId}"` : ''}`, 'primary big')}
    ${S.profile.goal ? `<div class="dim small goal-line">Your goal: “${esc(S.profile.goal)}” · ${num(S.counters.pieces_done || 0)} piece${(S.counters.pieces_done || 0) === 1 ? '' : 's'} finished, ${num(S.counters.shipped || 0)} shipped for real, ${wordsLabel(S.counters.words || 0)} drafted so far.</div>` : ''}
  </section>
  ${lootBar(true)}
  <div class="grid4">
    <section class="tile" aria-label="Level"><div class="eyebrow">Level ${V.level.level}</div><div class="big">${esc(V.level.rank)}</div>${meter('XP to next level', V.level.into, V.level.need, 'xp')}</section>
    <section class="tile" aria-label="Streak"><div class="eyebrow">Creation streak</div><div class="big">🔥 ${S.streak.current} <small>day${S.streak.current === 1 ? '' : 's'}</small></div><div class="dim small">Best ${S.streak.best} · ${S.streak.lastDay === V.today ? 'today is safe ✓' : 'write one hook today to keep it'}${S.streak.freezes ? ` · ❄ ${S.streak.freezes}` : ''}</div>${streakStrip()}</section>
    <section class="tile" aria-label="Real fame"><div class="eyebrow">Real followers</div>${linked.length ? `<div class="big">${compact(V.fame.total)}</div><div class="dim small">${esc(V.fame.tier)} · +${num(V.fame.gain)} since you joined</div>` : `<div class="big">—</div><div class="dim small">Not linked yet. ${btn('Link a real account', 'nav', 'data-to="channels"', 'link')}</div>`}</section>
    <section class="tile" aria-label="Session"><div class="eyebrow">This session</div><div class="big">+${num(V.session?.xp || 0)} <small>XP</small></div><div class="dim small">${V.session?.minutes ?? 0} min in · ${wordsLabel(S.counters.words || 0)} written all-time · ${num(S.counters.pieces_done || 0)} piece${(S.counters.pieces_done || 0) === 1 ? '' : 's'} finished</div></section>
  </div>
  ${calendarBlock()}
  <div class="grid2">
    <section class="panel" aria-label="Story"><h2>Story</h2>${storyBlock(true)}</section>
    <section class="panel" aria-label="Activity"><h2>Activity</h2><ul class="feed">${S.feed.slice(0, 12).map((f) => `<li><span class="feed-icon">${esc(f.icon)}</span>${esc(f.text)} <span class="dim">${ago(f.ts)}</span></li>`).join('') || '<li class="dim">Nothing yet. Go make something.</li>'}</ul></section>
  </div>`;
}

function storyBlock(compactMode) {
  const { V } = G;
  const chapters = V.story.filter((c) => c.active || (!compactMode && c.done));
  const upcoming = V.story.filter((c) => !c.active && !c.done);
  let out = chapters.map((c) => `<div class="chapter ${c.done ? 'done' : ''}" data-card>
    <div class="chapter-head"><b>${esc(c.name)}</b> ${c.real ? chip('real world', 'real') : ''} <span class="dim">${c.steps.filter((s) => s.done).length}/${c.steps.length}</span></div>
    ${compactMode ? '' : `<div class="dim small">${esc(c.intro)} Chapter reward: ${esc(rewardText(c.reward))}</div>`}
    ${c.steps.filter((s) => !s.hidden && (!compactMode || !s.done)).slice(0, compactMode ? 4 : 99).map((s) => `<div class="step ${s.done ? 'done' : ''} ${s.boss ? 'boss' : ''}">
      <span class="step-mark">${s.done ? '✓' : s.boss ? '☠' : '○'}</span><span class="step-text">${esc(s.text)}${s.goal > 1 && !s.done ? ` <span class="dim">(${num(s.progress)}/${num(s.goal)})</span>` : ''}</span><span class="step-reward">${esc(rewardText(s.reward))}</span>
      ${!s.done && s.current ? btn('Go', 'go', `data-to="${s.go}"`, 'small') : ''}</div>`).join('')}
    ${c.sequential && c.active ? `<div class="dim small">${c.steps.filter((s) => s.hidden).length} more step(s) after this…</div>` : ''}
  </div>`).join('');
  if (!compactMode && upcoming.length) out += `<div class="dim small">Locked chapters: ${upcoming.map((c) => esc(c.name)).join(' → ')}</div>`;
  return out || '<div class="dim">All chapters complete. You are the story now.</div>';
}

// ---------------- studio ----------------
export function studio() {
  const { S } = G;
  const p = G.arg ? S.pieces.find((x) => x.id === G.arg) : null;
  if (p) return pieceEditor(p);
  const wip = S.pieces.filter((x) => x.status === 'wip');
  const vault = S.pieces.filter((x) => x.status === 'banked');
  const shipped = S.pieces.filter((x) => x.status === 'shipped');
  const row = (x) => `<div class="piece-row" data-card>
    <div>${platChip(x.platform, x.kind)} <b>${esc(clip(x.topic, 70))}</b>${x.remixOf ? ' ' + chip('remix') : ''}${seriesChip(x)}</div>
    <div class="dim small">${x.hook ? `“${esc(clip(x.hook, 90))}”` : 'No hook yet'}${x.craft ? ` · craft ${x.craft.grade}` : ''}${x.status === 'shipped' ? ` · ${x.verified ? 'verified live ✓' : 'on your honor'}${lastStats(x)}` : ''}</div>
    <div class="piece-actions">${btn(x.status === 'wip' ? `Continue → ${esc(STAGES.find((s) => s[0] === stageOf(x))?.[1] || '')}` : x.status === 'banked' ? 'Open — polish, produce or ship' : 'Open / log numbers', 'openPiece', `data-id="${x.id}"`, x.status === 'wip' ? 'primary small' : 'small')}${x.status === 'wip' ? btn('Delete', 'delPiece', `data-id="${x.id}"`, 'ghost small') : ''}</div></div>`;
  return `
  <h1>Studio</h1>
  ${newPieceForm(!S.pieces.length || G.ui.studio.newOpen)}
  ${wip.length ? `<section class="panel" aria-label="In progress"><h2>In progress (${wip.length})</h2>${wip.map(row).join('')}</section>` : ''}
  <section class="panel" aria-label="Idea Bank"><h2>Idea Bank (${S.ideas.filter((i) => !i.used).length})</h2>
    <div class="inline" data-form="idea"><input name="text" data-keep="idea:text" value="${esc(keep('idea:text'))}" maxlength="280" placeholder="Capture an idea before it escapes…" aria-label="New idea">${btn('Save idea', 'addIdea', '', 'small')}</div>
    ${S.ideas.filter((i) => !i.used).slice(0, 12).map((i) => `<div class="idea" data-card><span class="idea-text">${esc(i.text)}</span> ${chip(i.source, 'src')}${i.ref?.title ? `<span class="dim small"> ↳ ${esc(clip(i.ref.title, 60))}</span>` : ''}<span class="piece-actions">${btn('Start piece', 'ideaToPiece', `data-id="${i.id}"`, 'small')}${btn('✕', 'delIdea', `data-id="${i.id}" aria-label="Delete idea"`, 'ghost small')}</span></div>`).join('') || '<div class="dim">Empty. Ideas come from Scout, Teardowns, or your own head.</div>'}
  </section>
  ${vault.length ? `<section class="panel" aria-label="Vault"><h2>Vault — ready to ship (${vault.length})</h2>${vault.map(row).join('')}</section>` : ''}
  ${shipped.length ? `<section class="panel" aria-label="Shipped"><h2>Shipped on the real internet (${shipped.length})</h2>${shipped.map(row).join('')}</section>` : ''}`;
}
function seriesChip(x) { const sr = x.seriesId ? (G.S.series || []).find((z) => z.id === x.seriesId) : null; return sr ? ' ' + chip(`▤ ${clip(sr.name, 24)}${x.episode ? ` · Ep ${x.episode}` : ''}`, 'fmt') : ''; }
function lastStats(x) {
  const s = x.stats[x.stats.length - 1]; if (!s) return '';
  return ' · ' + ['views', 'likes', 'comments', 'shares'].filter((k) => s[k] != null).map((k) => `${compact(s[k])} ${k}`).join(', ');
}

function newPieceForm(open) {
  const { S } = G; const m = G.meta;
  if (!open) return `<div class="bar">${btn('+ New piece', 'toggleNew', '', 'primary')}</div>`;
  const mains = S.profile.mains.filter((p) => m.platforms[p]);
  const order = [...mains, ...Object.keys(m.platforms).filter((p) => !mains.includes(p))];
  const pf = keep('np:platform', order[0]); const P = plat(pf);
  const kind = P.kinds.includes(keep('np:kind')) ? keep('np:kind') : P.kinds[0];
  const formats = Object.keys(S.cards).map(card).filter((c) => c && c.deck === 'format' && c.kinds?.includes(kind));
  const prompt = G.ui.studio.prompt;
  const fromSeries = G.ui.studio.fromIdea?.seriesId ? (S.series || []).find((z) => z.id === G.ui.studio.fromIdea.seriesId) : null;
  return `<section class="panel newpiece" aria-label="New piece" data-form="newPiece"><h2>New piece${fromSeries ? ` — next episode of “${esc(fromSeries.name)}”` : ''}</h2>
    <div class="row3">
      <label>Platform<select name="platform" data-keep="np:platform" data-rerender>${order.map((id) => `<option value="${id}" ${pf === id ? 'selected' : ''}>${esc(plat(id).name)}${mains.includes(id) ? '' : ' (not a main)'}</option>`).join('')}</select></label>
      <label>Format<select name="kind" data-keep="np:kind" data-rerender>${P.kinds.map((k) => `<option value="${k}" ${kind === k ? 'selected' : ''}>${esc(m.kinds[k].name)} — ${esc(m.kinds[k].blurb)}</option>`).join('')}</select></label>
      <label>Structure card (optional)<select name="formatId" data-keep="np:format"><option value="">Freestyle</option>${formats.map((c) => `<option value="${c.id}" ${keep('np:format') === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    </div>
    <label>Topic — what is it about?<input name="topic" data-keep="np:topic" value="${esc(keep('np:topic'))}" maxlength="200" placeholder="e.g. why most sourdough collapses in the oven"></label>
    <label>Promise — after this, your audience will… (optional, sharpens scoring)<input name="promise" data-keep="np:promise" value="${esc(keep('np:promise'))}" maxlength="200" placeholder="e.g. know the one test that tells you when to bake"></label>
    ${prompt ? `<div class="prompt-card" data-card><span class="eyebrow">Prompt card</span> ${esc(prompt.text)} ${btn('Use as topic', 'usePrompt', '', 'small')}</div>` : ''}
    <div class="bar">${btn('Start piece →', 'newPiece', '', 'primary')}${btn('Stuck? Draw a prompt', 'drawPrompt', '', 'small')}${S.pieces.length ? btn('Cancel', 'toggleNew', '', 'ghost small') : ''}</div>
  </section>`;
}

function stepper(p, active) {
  const cur = stageOf(p); const idx = STAGES.findIndex((s) => s[0] === (cur === 'shipped' ? 'ship' : cur));
  return `<nav class="stepper" aria-label="Piece stages">${STAGES.map(([id, name], i) => {
    const done = i < idx || p.status !== 'wip'; const reach = i <= idx;
    return `<button type="button" class="stage ${active === id ? 'active' : ''} ${done ? 'done' : ''}" ${reach ? `data-act="stage" data-stage="${id}"` : 'disabled'} aria-label="${name}${done ? ' (done)' : ''}"${active === id ? ' aria-current="step"' : ''}><span class="stage-n">${done ? '✓' : i + 1}</span>${name}</button>`;
  }).join('')}</nav>`;
}
function gradeLine(score) {
  const g = G.meta.grades || []; const up = [...g].reverse().find(([, n]) => score < n);
  return `<div class="dim small">${g.map(([k, n]) => `${k} ${n}+`).join(' · ')}${up ? ` — <b>${up[1] - score} point${up[1] - score === 1 ? '' : 's'} to ${up[0]}</b>` : ' — top grade'}</div>`;
}
// The player's hook next to real posts on the same subject, with the numbers those really earned.
function benchBlock(p) {
  const b = G.ui.studio.bench; const mine = b && b.pid === p.id ? b : null; const T = G.meta.hookTypes;
  if (!mine) return `<div class="bench" aria-label="Real posts on this topic"><div class="bar">${btn('See real posts on this topic', 'bench', `data-id="${p.id}"`, 'small')}<span class="dim small">Your line next to ones that are already out there, with their real numbers.</span></div></div>`;
  if (mine.loading) return '<div class="bench" aria-label="Real posts on this topic"><div class="loading">Searching the real web for this topic…</div></div>';
  if (mine.error) return `<div class="bench" aria-label="Real posts on this topic"><div class="note bad">${esc(mine.error)}</div><div class="bar">${btn('Try again', 'bench', `data-id="${p.id}"`, 'small')}</div></div>`;
  const stale = mine.hook !== p.hook; const on = mine.words?.length ? ` · searched on ${mine.words.map((w) => `“${esc(w)}”`).join(', ')}` : '';
  if (!mine.items.length) return `<div class="bench" aria-label="Real posts on this topic"><div class="eyebrow">Real posts on this topic${on}</div><p class="dim small">Nothing on the public sources shares these words. That is either an open lane or words nobody searches for: try the plainest name for the subject in your topic line.</p><div class="bar">${btn('Search again', 'bench', `data-id="${p.id}"`, 'small')}</div></div>`;
  const moves = mine.items.map((i) => i.labRead).filter(Boolean); const top = Object.entries(moves.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0];
  const myType = p.hooks.find((h) => h.text === p.hook)?.type;
  const read = top && top[1] >= 2 ? `${top[1]} of these ${mine.items.length} open as <b>${esc(T[top[0]] || top[0])}</b>${myType ? `; yours reads as <b>${esc(T[myType] || myType)}</b>${myType === top[0] ? ', the same door, so the difference has to be in the specifics' : ', a different door into the same room'}` : ''}.` : `No two of these open the same way${myType ? `; yours reads as <b>${esc(T[myType] || myType)}</b>` : ''}.`;
  return `<div class="bench" aria-label="Real posts on this topic"><div class="eyebrow">Real posts on this topic${on}</div>
    ${mine.items.map((i) => `<div class="bench-row" data-card>${chip(i.sourceLabel, 'src')} <b>${esc(clip(i.title, 140))}</b> <span class="dim small">${i.metricValue != null ? `${compact(i.metricValue)} ${esc(i.metricLabel || '')}` : ''}${agoDays(i) ? ` · ${esc(agoDays(i))}` : ''}${i.labRead && T[i.labRead] ? ` · reads as ${esc(T[i.labRead])}` : ''}${G.S.profile.lang !== 'zh' && i.match?.length ? ` · shares ${i.match.map((w) => `“${esc(w)}”`).join(', ')}` : ''}</span> ${i.url ? `<a class="linkbtn" href="${esc(i.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</div>`).join('')}
    <p class="dim small">${read} These numbers are theirs, earned with their audience on their day. Read them for what they put first, not as a target.</p>
    <div class="bar">${btn(stale ? 'Search again for the new hook' : 'Search again', 'bench', `data-id="${p.id}"`, 'small')}</div></div>`;
}
function resultPanel(r, title, extra = '') {
  if (!r) return '';
  const why = r.why || {}; const cls = (v) => 'dim-' + (v >= 80 ? 'hi' : v >= 60 ? 'mid' : 'lo');
  const dims = r.dims ? Object.entries(r.dims).map(([k, v]) => `${meter((r.labels && r.labels[k]) || k, v, 100, cls(v))}${why[k] ? `<div class="why-line">${esc(why[k])}</div>` : ''}`).join('')
    : (r.checks || []).map((c) => `${meter(clip(c.label.split('(')[0].split('—')[0], 28), c.score, 100, cls(c.score))}${c.why ? `<div class="why-line">${esc(c.why)}</div>` : ''}`).join('');
  return `<div class="result" aria-label="${esc(title)}" data-card>
    <div class="result-head">${gradeBadge(r.grade, 'xl')}<div><div class="eyebrow">${esc(title)}</div><div class="score">${r.score}<small>/100</small></div>${gradeLine(r.score)}</div></div>
    <div class="dims">${dims}</div>
    ${extra}
    <ul class="tips">${(r.tips || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <div class="dim small">${esc(r.calibration || 'Craft checks, not a view prediction. Only the real platform knows how it lands.')}</div></div>`;
}

function pieceEditor(p) {
  const cur = stageOf(p);
  let active = G.ui.studio.stage && p.status !== 'shipped' ? G.ui.studio.stage : cur;
  const order = STAGES.map((s) => s[0]);
  if (cur !== 'shipped' && order.indexOf(active) > order.indexOf(cur)) active = cur;
  const spec = plat(p.platform).specs[p.kind] || {};
  let body = '';
  if (p.status === 'shipped') body = shippedPanel(p);
  else if (active === 'hook') body = hookPanel(p, spec);
  else if (active === 'draft') body = draftPanel(p, spec);
  else if (active === 'package') body = packagePanel(p);
  else if (active === 'preflight') body = preflightPanel(p);
  else body = shipPanel(p);
  return `
  <div class="crumbs">${btn('← Studio', 'nav', 'data-to="studio"', 'link')}</div>
  <h1>${esc(p.topic)}</h1>
  <div class="piece-meta">${platChip(p.platform, p.kind)}${seriesChip(p)}${p.promise ? ` <span class="dim">Promise: ${esc(p.promise)}</span>` : ''}${p.formatId && card(p.formatId) ? ' ' + chip(card(p.formatId).name, 'fmt') : ''}</div>
  ${p.status === 'shipped' ? '' : stepper(p, active === 'shipped' ? 'ship' : active)}
  ${p.status === 'banked' && active !== 'ship' ? '<div class="note">This piece is in the Vault. Polish it all you like — the craft score updates as you go.</div>' : ''}
  ${body}`;
}

function hookPanel(p, spec) {
  const { S } = G;
  const mains = S.profile.mains;
  const owned = Object.keys(S.cards).map(card).filter((c) => c && c.deck === 'hook').sort((a, b) => (a.bestFor?.some((x) => mains.includes(x)) ? 0 : 1) - (b.bestFor?.some((x) => mains.includes(x)) ? 0 : 1));
  const fid = keep(`formula:${p.id}`, ''); const f = fid ? card(fid) : null;
  const last = p.hooks[p.hooks.length - 1];
  const text = keep(`hook:${p.id}`, last ? last.text : (p.seedHook || ''));
  const onF = last && last.formula ? (last.onFormula === false ? chip('formula move not detected — the +20% still applied', '') : last.onFormula ? chip('formula move landed', 'ok') : '') : '';
  return `<section class="panel stagepanel" aria-label="Hook Lab" data-form="hook">
    <h2>Hook Lab</h2>
    <p class="help"><b>${esc(spec.hookLabel || 'Hook')}</b> — ${esc(spec.hookHelp || '')} Aim for ${G.S.profile.lang === 'zh' ? `${Math.ceil((spec.hookIdeal?.[0] || 0) / 2)}–${Math.floor((spec.hookIdeal?.[1] || 0) / 2)} 字` : `${spec.hookIdeal?.[0]}–${spec.hookIdeal?.[1]} characters`}.</p>
    ${p.seedHook && !p.hooks.length ? `<p class="dim small">Starting point from your idea — rewrite it for this platform.</p>` : ''}
    ${last?.carried && p.hooks.length === 1 ? `<p class="dim small">Carried over from the original and re-scored for ${esc(plat(p.platform).name)}. Keep it, or write a better one for this room.</p>` : ''}
    <label>Formula card (optional — +20% hook XP)<select name="formulaId" data-keep="formula:${p.id}" data-rerender><option value="">No formula — freestyle</option>${owned.map((c) => `<option value="${c.id}" ${fid === c.id ? 'selected' : ''}>${esc(c.name)} · ${esc(G.meta.hookTypes[c.type] || c.type)}</option>`).join('')}</select></label>
    ${f ? `<div class="formula" data-card><div><span class="eyebrow">Template</span> ${esc(f.template)}</div><div><span class="eyebrow">Example</span> ${esc(f.example)}</div><div class="dim small">${esc(f.why)}</div></div>` : ''}
    <label>Your hook<textarea name="text" rows="3" data-keep="hook:${p.id}" data-count="c" maxlength="320" placeholder="${['article'].includes(p.kind) ? 'Write the headline a reader would open…' : p.kind === 'video' ? 'Write the title someone would click…' : 'Write the line that stops the scroll…'}">${esc(text)}</textarea></label>
    <div class="bar"><span class="count" data-count-for="hook:${p.id}" data-pb="skip"></span>${btn('Score hook', 'scoreHook', `data-id="${p.id}"`, 'primary')}${p.hooks.length ? btn(p.draftDone ? 'Back to draft →' : 'Lock it in → Draft', 'stage', 'data-stage="draft"', '') : ''}</div>
    ${last ? resultPanel(last, `Latest hook · ${G.meta.hookTypes[last.type] || last.type}`, onF) : ''}
    ${last ? benchBlock(p) : ''}
    ${p.hooks.length ? `<div class="variants" aria-label="Your scored hooks"><div class="eyebrow">Your attempts (${p.hooks.length}) — best one is used unless you pick another</div>${p.hooks.map((h, i) => `<div class="variant ${p.hook === h.text ? 'on' : ''}" data-card>${gradeBadge(h.grade)}<span class="variant-text">${esc(h.text)}</span><span class="dim small">${h.score}</span>${p.hook === h.text ? chip('in use', 'ok') : btn('Use this one', 'pickHook', `data-id="${p.id}" data-idx="${i}"`, 'small')}</div>`).reverse().join('')}</div>` : ''}
  </section>`;
}

function intelFor(p, n = 2) {
  const mine = Object.keys(G.S.cards).map(card).filter((c) => c && c.deck === 'intel' && (c.platform === p.platform || c.platform === 'general'));
  if (!mine.length) return '';
  const pickd = mine.sort((a, b) => (a.platform === p.platform ? -1 : 1) - (b.platform === p.platform ? -1 : 1)).slice(0, n);
  return `<div class="intel" aria-label="Intel from your cards"><div class="eyebrow">Intel from your cards</div>${pickd.map((c) => `<div class="intel-line"><b>${esc(c.name)}:</b> ${esc(c.action)}</div>`).join('')}</div>`;
}

function notesBlock(ds, p) {
  if (!ds || !Array.isArray(ds.notes)) return '';
  const wv = p?.waived || []; const left = (G.meta.waiveMax || 3) - wv.length; const can = (n) => p && p.status !== 'shipped' && !n.positive && n.key && (ds.waivable || []).includes(n.key) && left > 0;
  const fixes = ds.notes.filter((n) => !n.positive); const keeps = ds.notes.filter((n) => n.positive);
  const row = (n) => `<div class="note-row sev-${n.positive ? 'good' : esc(n.severity || 'mid')}" data-card>${n.quote ? `<div class="note-quote">“${esc(clip(n.quote, 160))}”</div>` : ''}<div class="note-text">${n.positive ? '✓ ' : ''}${esc(n.note || '')}</div>${n.fix ? `<div class="dim small">${n.positive ? '' : 'Try: '}${esc(n.fix)}</div>` : ''}${can(n) ? `<div class="bar">${btn('The editor is wrong here — overrule', 'waiveNote', `data-id="${p.id}" data-key="${esc(n.key)}"`, 'ghost small')}</div>` : ''}</div>`;
  const struck = wv.length ? `<div class="dim small">Overruled by you (${wv.length} of ${G.meta.waiveMax || 3}): ${wv.map((w) => `“${esc(clip(w.note, 70))}”`).join(' · ')}. The draft is read without ${wv.length > 1 ? 'them' : 'it'}.</div>` : '';
  if (!fixes.length && !keeps.length) return ds.complete ? `<div class="notes clean" aria-label="Editor's notes"><div class="eyebrow">Editor's notes</div><div class="dim small">${ds.score >= 91 ? 'Nothing flagged. Clean draft.' : 'No single line to fix. What is left is about the draft as a whole — see below.'}</div></div>` : '';
  const head = fixes.length ? `Editor's notes (${fixes.length}) — fix one, score again, +7 XP for each note you clear` : `Editor's notes — nothing left to fix line by line`;
  return `<div class="notes" aria-label="Editor's notes"><div class="eyebrow">${head}</div>${fixes.some(can) ? `<div class="dim small">The editor is a set of rules and it misreads drafts. You are the author: overrule up to ${G.meta.waiveMax || 3} judgement notes per draft and it is read again without them.</div>` : ''}${fixes.map(row).join('')}${keeps.map(row).join('')}${struck}</div>`;
}

// Mirrors the scorer: Chinese text is measured in 字 (a 字 fills two character slots and two 字 read as one word).
function bodyLim(spec, zh) {
  const u = spec.bodyUnit; let min = spec.bodyMin, ideal = spec.bodyIdeal || [0, 0], max = spec.bodyMax, unit = 'words';
  if (u === 'c') { unit = zh ? '字' : 'characters'; if (zh) { min = Math.ceil(min / 2); ideal = [Math.ceil(ideal[0] / 2), Math.floor(ideal[1] / 2)]; max = max ? Math.floor(max / 2) : max; } }
  else if (u === 'posts') unit = 'posts'; else if (u === 'lines') unit = 'lines';
  else if (zh) { unit = '字'; min *= 2; ideal = [ideal[0] * 2, ideal[1] * 2]; max = max ? max * 2 : max; }
  return { min, ideal, max, unit };
}
// Outline desk: for anything long enough to get lost in. Five lines, then the stubs go into the draft.
function outlineDesk(p) {
  if (!['article', 'video', 'thread'].includes(p.kind) || p.status === 'shipped') return '';
  const o = p.outline || {}; const k = (f) => `ol:${p.id}:${f}`; const v = (f, d = '') => esc(keep(k(f), d));
  const pts = o.points || []; const zh = G.S.profile.lang === 'zh';
  const open = keep(`ol:${p.id}:open`, !p.body && !p.outline ? '1' : '') === '1';
  const field = (f, label, ph, val) => `<label>${label}<input name="${f}" data-keep="${k(f)}" value="${v(f, val)}" maxlength="240" placeholder="${esc(ph)}"></label>`;
  return `<details class="outline" data-card ${open ? 'open' : ''} data-form="outline"><summary>Outline desk — five lines before the first paragraph${p.outlinePaid ? ' ✓' : ' (optional, +12 XP once)'}</summary>
    <p class="dim small">A long piece is easier to write when it already knows where it ends. Fill these in a phrase each, then drop them into the draft as section stubs.</p>
    ${field('claim', 'The claim, in one sentence', zh ? '例如：油皮卡粉的原因是妆前叠太多，不是粉底不好' : 'e.g. A brain scan can show amyloid without telling you much about your own risk', o.claim || '')}
    <div class="row3">${[0, 1, 2].map((i) => field(`p${i}`, `Point ${i + 1}`, ['the evidence or example that carries it', 'what it changes or explains', 'the detail most people miss'][i], pts[i] || '')).join('')}</div>
    <div class="row3">${field('objection', 'The strongest objection', 'what a smart sceptic says back', o.objection || '')}${field('payoff', 'What the reader walks away with', 'a decision, a number, a way to check', o.payoff || '')}${field('sources', 'Sources to cite (names, years, links)', 'e.g. Jack 2018; NIA-AA framework', o.sources || '')}</div>
    <div class="bar">${btn('Save outline', 'outlineSave', `data-id="${p.id}"`, 'small')}${btn('Put it in the draft as section stubs', 'outlineInsert', `data-id="${p.id}"`, 'small primary')}<span class="dim small">${p.kind === 'article' ? 'Stubs are subheads you can rename.' : p.kind === 'video' ? 'Stubs are beat markers: [1], [2], [TURN], [CTA].' : 'Stubs are one post each.'}</span></div>
  </details>`;
}
function draftPanel(p, spec) {
  const starters = { post: `${p.hook}\n\n`, thread: `${p.hook}\n\n`, short: `${p.hook}\n`, article: '', video: `[HOOK] ${p.hook}\n\n`, carousel: `${p.hook}\n` };
  const text = keep(`body:${p.id}`, p.body || starters[p.kind] || '');
  const fmt = p.formatId ? card(p.formatId) : null;
  const zh = /[\u4e00-\u9fff]/.test(p.hook || '') || G.S.profile.lang === 'zh';
  const L = bodyLim(spec, zh); const unit = L.unit;
  return `<section class="panel stagepanel" aria-label="Draft" data-form="draft">
    <h2>Draft</h2>
    <div class="hookline">${gradeBadge(p.hookScore?.grade)} <span>“${esc(p.hook)}”</span> ${btn('change', 'stage', 'data-stage="hook"', 'link')}</div>
    ${p.remixOf && !p.draftScore ? '<p class="dim small">Remix head start: your original, re-cut for this format. Rewrite it for this room — only new writing counts toward word quests.</p>' : ''}
    <p class="help"><b>${esc(spec.bodyLabel || 'Draft')}</b> — aim for ${L.ideal?.[0]}–${L.ideal?.[1]} ${unit} (minimum ${L.min}${L.max ? `, max ${L.max}` : ''}).${p.kind === 'thread' ? ' Separate posts with a blank line.' : ''}${p.kind === 'carousel' ? ' One slide per line. The caption comes next, in Package.' : ''}${p.kind === 'video' || p.kind === 'short' ? ' Mark beats like [HOOK], [1], [CTA].' : ''}</p>
    ${fmt ? `<div class="formula" data-card><span class="eyebrow">${esc(fmt.name)} structure</span><ol>${fmt.structure.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>${btn('Add skeleton below my text', 'insertSkeleton', `data-id="${p.id}"`, 'small')}</div>` : ''}
    ${intelFor(p)}
    ${outlineDesk(p)}
    <label>${esc(spec.bodyLabel || 'Draft')}<textarea name="body" rows="${p.kind === 'article' || p.kind === 'video' ? 18 : 10}" data-keep="body:${p.id}" data-count="${spec.bodyUnit || 'w'}"${spec.perPostMax ? ` data-per-post="${spec.perPostMax}"` : ''} placeholder="Ugly first drafts welcome.">${esc(text)}</textarea></label>
    <div class="bar"><span class="count" data-count-for="body:${p.id}" data-pb="skip"></span>${btn('Save & score draft', 'scoreDraft', `data-id="${p.id}"`, 'primary')}${p.draftDone ? btn(p.status === 'banked' ? 'Back to the Vault →' : p.packageDone ? 'Continue →' : 'Continue → Package', 'stage', `data-stage="${p.status === 'banked' ? 'ship' : p.packageDone ? (p.preflight ? 'ship' : 'preflight') : 'package'}"`, '') : ''}</div>
    ${p.draftScore ? resultPanel(p.draftScore, `Draft · ${p.draftScore.measure?.n} ${p.draftScore.measure?.unit}${p.draftDone ? ' · complete ✓' : ' · not complete yet'}`, notesBlock(p.draftScore, p)) : ''}
    ${redPenBlock(p)}
    ${dareBlock(p)}
    ${sourceDesk(p)}
  </section>`;
}
// Source desk: the checkable sentences of the player's own draft, each searched on real public indexes.
function sourceDesk(p) {
  if (!String(p.body || '').trim() || !p.draftScore) return '';
  const d = G.ui.studio.desk; const mine = d && d.pid === p.id ? d : null; const settled = p.claims || {};   // the saved piece is the record, not the last answer from the desk
  const all = Object.values(p.claims || {}); const nS = all.filter((x) => x.status === 'sourced').length, nO = all.filter((x) => x.status === 'own').length, nT = all.filter((x) => x.status === 'todo').length;
  const tally = all.length ? `<div class="dim small">${nS} sourced · ${nO} your own data · ${nT} to read before posting</div>` : '';
  const KIND = { figure: 'figure', study: 'study', attribution: 'who said it', superlative: 'absolute', date: 'dated event' };
  if (!mine) return `<div class="desk" data-card aria-label="Source desk"><span class="eyebrow">Source desk · optional</span><div>Pull the sentences a careful reader would check: figures, studies, “first” and “only”. For each one the desk searches real public indexes (research papers, Wikipedia, Hacker News) and you decide what backs it.</div>${tally}<div class="bar">${btn(all.length ? 'Open the desk again' : 'Pull the claims from my draft', 'deskOpen', `data-id="${p.id}"`, 'small primary')}</div></div>`;
  if (mine.loading) return '<div class="desk" data-card aria-label="Source desk"><div class="loading">Reading your draft for claims…</div></div>';
  if (mine.error) return `<div class="desk" data-card aria-label="Source desk"><div class="note bad">${esc(mine.error)}</div><div class="bar">${btn('Try again', 'deskOpen', `data-id="${p.id}"`, 'small')}</div></div>`;
  if (!mine.claims.length) return `<div class="desk" data-card aria-label="Source desk"><span class="eyebrow">Source desk</span><div>Nothing in this draft needs a source: no figures, studies or absolutes. If that surprises you, the draft may be short on specifics.</div></div>`;
  const rows = mine.claims.map((c) => {
    const st = settled[c.id]; const f = mine.finds?.[c.id];
    const state = !st ? '' : st.status === 'sourced' ? `<div class="ok small">✓ Sourced: <a href="${esc(st.source?.url || '#')}" target="_blank" rel="noopener">${esc(clip(st.source?.title || 'source', 110))}</a></div>` : st.status === 'own' ? '<div class="ok small">✓ Your own data. Say so in the piece: “my numbers”, “in my case”.</div>' : '<div class="small"><b>On the read-before-posting list.</b> It shows up again at pre-flight.</div>';
    const found = !f ? '' : f.loading ? '<div class="loading">Searching research papers, Wikipedia and Hacker News…</div>' : f.error ? `<div class="note bad">${esc(f.error)}</div>`
      : !f.items.length ? `<div class="dim small">Nothing on the public indexes shares these words${f.searched ? ` (searched: “${esc(f.searched)}”)` : ''}. That does not make the sentence wrong. It means you need your own link before this goes out, or a softer claim.</div>`
      : `<div class="dim small">Searched: “${esc(f.searched || '')}”${f.errors?.length ? ` · no answer from ${f.errors.map(esc).join(', ')}` : ''}</div>${f.items.map((i) => `<div class="src"><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(clip(i.title, 140))}</a> <span class="chip">${esc(i.kind || '')}</span><div class="dim small">${esc(i.note || [i.year, i.venue].filter(Boolean).join(' · '))}${i.shared?.length ? ` · shares ${i.shared.map((w) => `“${esc(w)}”`).join(', ')}` : ''}</div>${btn('Attach this one', 'deskMark', `data-claim="${esc(c.id)}" data-status="sourced" data-url="${esc(i.url)}"`, 'small')}</div>`).join('')}`;
    return `<div class="claim ${st ? 'settled' : ''}"><div class="rp-kind">${esc(KIND[c.kind] || c.kind)}${c.inHook ? ' · also in your hook' : ''}${c.own ? ' · reads as your own experience' : ''}</div><blockquote>${esc(c.quote)}</blockquote>${state}
      <div class="bar">${btn(f?.items ? 'Search again' : 'Find sources', 'deskFind', `data-claim="${esc(c.id)}"`, st ? 'small' : 'small primary')}${st?.status === 'own' ? '' : btn('It is my own number', 'deskMark', `data-claim="${esc(c.id)}" data-status="own"`, 'small')}${st?.status === 'todo' ? '' : btn('Read before posting', 'deskMark', `data-claim="${esc(c.id)}" data-status="todo"`, 'small')}</div>${found}</div>`;
  }).join('');
  const lines = Object.values(settled).filter((x) => x.status === 'sourced' && x.source).map((x) => x.source.line || `${x.source.title}. ${x.source.url}`);
  return `<div class="desk on" data-card aria-label="Source desk"><span class="eyebrow">Source desk · ${mine.claims.length} sentence${mine.claims.length > 1 ? 's' : ''} worth checking · +${G.meta.claimXp || 8} XP for each one you settle</span>
    <div class="dim small">The desk matches on words, not on meaning. Open a link and read it before you lean on it. A source with a different number than yours is the desk doing its job.</div>${rows}${tally}
    ${lines.length ? `<div class="eyebrow">Sources block: paste it under the post or in the description</div><pre class="sources">${esc(lines.map((l) => `- ${l}`).join('\n'))}</pre>` : ''}</div>`;
}
// Once a draft grades A or S the notes run dry; the dare is the harder ask that keeps a good writer working.
const DARE_NAMES = { meter: 'Lift the low meter', cut: 'Cut 15%', tight: 'No long sentences', number: 'One more figure', question: 'End on a question' };
// Red pen: the second pass. Notes quote the writer's own lines; each is fixed by an edit or kept as written.
const RED_PEN_NAMES = { source: 'Source the figure', vague: 'Name the authority', relative: 'Show the real numbers', claim: 'Defend it or scale it back', jargon: 'Explain the term', cut: 'Cut the longest paragraph', runon: 'Split the run-on', hedge: 'Say the doubt once', this: 'Name the “this”', filler: 'Cut the filler', pet: 'Vary the pet word', link: 'Link the source', weak: 'Lead with the actor' };
function redPenBlock(p) {
  if (!p.draftDone || p.status === 'shipped' || !p.draftScore || !['B', 'A', 'S'].includes(p.draftScore.grade)) return '';
  const rp = p.redpen || { passes: 0, notes: [] }; const open = rp.notes.filter((n) => n.state === 'open'); const fixed = rp.notes.filter((n) => n.state === 'fixed'); const stet = rp.notes.filter((n) => n.state === 'stet');
  const tally = rp.notes.length ? `<div class="dim small">${fixed.length} fixed${stet.length ? ` · ${stet.length} kept as written` : ''}${p.cleanCopy ? ' · <b>✓ clean copy</b>' : ''} · pass ${rp.passes} of 3</div>` : '';
  if (open.length) return `<div class="redpen on" data-card aria-label="Second pass"><span class="eyebrow">Red pen, read ${rp.passes} of 3${rp.lensName ? ` — ${esc(rp.lensName)}` : ''} · ${open.length} note${open.length > 1 ? 's' : ''} · +12 XP each, +45 XP and +25¢ for the pass</span>
    ${(rp.cleanLenses || []).length ? `<div class="dim small">Nothing to mark for ${rp.cleanLenses.map((x) => esc(x.toLowerCase())).join(' or ')}, so this read moved on.</div>` : ''}
    ${open.map((n) => `<div class="rp-note"><div class="rp-kind">${esc(RED_PEN_NAMES[n.kind] || n.kind)}</div><blockquote>${esc(n.quote)}</blockquote><div><b>${esc(n.ask)}</b></div><div class="dim small">${esc(n.why || '')}</div><div class="bar">${btn('Keep as written', 'redpenStet', `data-id="${p.id}" data-note="${esc(n.id)}"`, 'ghost small')}</div></div>`).join('')}
    <div class="dim small">Edit the draft above, then Save &amp; score. A note clears when the edit removes the problem.</div>${tally}</div>`;
  if (rp.passes >= 3) return `<div class="redpen" data-card aria-label="Second pass"><span class="eyebrow">Second pass</span> Three passes done. This is an edited piece now.${tally}</div>`;
  return `<div class="redpen" data-card aria-label="Second pass"><span class="eyebrow">Second pass · optional</span><div>${rp.passes ? `Ready for the next read? ${['', 'The second one is for clarity: terms, long sentences, hedges, filler.', 'The third is for structure: the paragraph to cut, the link, the pet word.'][Math.min(2, rp.lens ?? rp.passes)] || 'Your edits may have opened new things.'}` : `The meters say this draft has its parts (${esc(p.draftScore.grade)}). The red pen is the editor's read, in three passes: claims and sources first, then clarity, then structure and cuts.`}</div><div class="bar">${btn(rp.passes ? 'Read it again' : 'Ask for the red pen', 'redpenAsk', `data-id="${p.id}"`, 'small primary')}</div>${tally}</div>`;
}
function dareBlock(p) {
  const done = p.daresDone || []; const top = ['A', 'S'].includes(p.draftScore?.grade);
  if (!p.draftDone || p.status === 'shipped' || (!top && !done.length)) return '';
  const doneLine = done.length ? `<div class="dim small">Beaten on this piece: ${done.map((d) => `✓ ${esc(DARE_NAMES[d] || d)}`).join(' · ')}</div>` : '';
  if (done.length >= 3) return `<div class="dare" data-card aria-label="Editor's dare"><span class="eyebrow">Editor's dares</span> All three beaten on this piece. It is as tight as the editor can measure.${doneLine}</div>`;
  if (!top) return `<div class="dare" data-card aria-label="Editor's dare"><span class="eyebrow">Editor's dares</span> Dares come back when this draft is graded A or S again.${doneLine}</div>`;
  if (p.dare) return `<div class="dare on" data-card aria-label="Editor's dare"><span class="eyebrow">Editor's dare · +30 XP · +12¢</span><div><b>${esc(p.dare.text)}</b></div><div class="dim small">Edit the draft above, then Save &amp; score to check it.</div><div class="bar">${btn('Different dare', 'dareTake', `data-id="${p.id}"`, 'small')}${btn('Drop it', 'dareDrop', `data-id="${p.id}"`, 'ghost small')}</div>${doneLine}</div>`;
  return `<div class="dare" data-card aria-label="Editor's dare"><span class="eyebrow">Editor's dare · optional</span><div>This draft already grades <b>${esc(p.draftScore.grade)}</b>${p.draftScore.grade === 'S' && !(p.draftScore.notes || []).some((n) => !n.positive) ? ', so the notes have nothing left to say' : p.draftScore.grade === 'S' ? '. The notes above are polish' : ''}. Want a harder ask? One checkable challenge on this same draft — +30 XP and +12¢ if you beat it, ${3 - done.length} left on this piece.</div><div class="bar">${btn('Take a dare', 'dareTake', `data-id="${p.id}"`, 'small primary')}</div>${doneLine}</div>`;
}

// Chinese platforms name the parts of a post differently; show their own words next to ours.
const PKG_LABELS = {
  bilibili: { title: '标题 · final title', thumbText: '封面文字 · cover text (≤ 10 字, NOT the title again)', thumbVisual: '封面画面 · cover image (what is in the frame?)', description: '简介 · description, first two lines', tags: '标签 · tags (your 分区 counts as one)', onScreen: '首帧文字 · on-screen text in the first frame', caption: '简介 · caption', sound: 'BGM · sound note (optional)' },
  rednote: { title: '封面标题 · cover text / note title', coverVisual: '封面图 · cover image (what is the photo?)', caption: '正文 · note text', tags: '话题 · topics', onScreen: '首帧文字 · on-screen text in the first frame', sound: '音乐 · sound note (optional)' },
};
function packagePanel(p) {
  const fields = (G.meta.packageFields[p.kind] || []).map((f) => (PKG_LABELS[p.platform]?.[f.id] ? { ...f, label: PKG_LABELS[p.platform][f.id] } : f));
  const capLine = (String(p.body || '').split('\n').find((x) => /^\s*caption\s*[:：]/i.test(x)) || '').replace(/^\s*caption\s*[:：]\s*/i, '');
  const val = (f) => keep(`pkg:${p.id}:${f.id}`, p.pkg?.[f.id] ?? (f.from === 'hook' ? p.hook : (f.id === 'caption' ? capLine : '')));
  return `<section class="panel stagepanel" aria-label="Package" data-form="package">
    <h2>Package</h2>
    <p class="help">The wrapping decides whether the work gets opened. Fields marked * are required.${p.remixOf && Object.keys(p.pkg || {}).length && !p.packageScore ? ' Carried over from the original — adjust for this platform.' : ''}</p>
    ${fields.map((f) => {
      const k = `pkg:${p.id}:${f.id}`; const v = val(f); const label = `${esc(f.label)}${f.required ? ' *' : ''}`;
      if (f.options) return `<label>${label}<select name="${f.id}" data-keep="${k}"><option value="">Choose…</option>${f.options.map((o) => `<option value="${o}" ${v === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
      if (f.id === 'caption' || f.id === 'description' || f.id === 'reply') return `<label>${label}<textarea name="${f.id}" rows="3" data-keep="${k}">${esc(v)}</textarea></label>`;
      return `<label>${label}<input name="${f.id}" data-keep="${k}" value="${esc(v)}"${f.tags ? ' placeholder="#one #two"' : ''}></label>`;
    }).join('')}
    ${intelFor(p, 1)}
    <div class="bar">${btn('Save & score package', 'scorePackage', `data-id="${p.id}"`, 'primary')}${p.packageDone ? btn(p.preflight ? 'Continue →' : 'Continue → Pre-flight', 'stage', `data-stage="${p.preflight ? 'ship' : 'preflight'}"`, '') : ''}</div>
    ${p.packageScore ? resultPanel(p.packageScore, `Package${p.packageDone ? ' · complete ✓' : ''}`) : ''}
  </section>`;
}

function preflightPanel(p) {
  const checks = G.meta.preflight[p.kind] || [];
  const proj = Math.round((p.hookScore?.score || 0) * 0.4 + (p.draftScore?.score || 0) * 0.4 + (p.packageScore?.score || 0) * 0.2);
  return `<section class="panel stagepanel" aria-label="Pre-flight" data-form="preflight">
    <h2>Pre-flight</h2>
    <div class="scoreline"><div>${gradeBadge(p.hookScore?.grade)} Hook ${p.hookScore?.score ?? '–'}</div><div>${gradeBadge(p.draftScore?.grade)} Draft ${p.draftScore?.score ?? '–'}</div><div>${gradeBadge(p.packageScore?.grade)} Package ${p.packageScore?.score ?? '–'}</div><div class="proj">Craft score <b>${p.craft?.score ?? proj}</b></div></div>
    <p class="help">Last look before it meets the world. Tick only what is true right now — anything you leave open goes on your to-do list for posting day. No points for ticking.</p>
    ${checks.map((c, i) => `<label class="check"><input type="checkbox" name="pf${i}" data-keep="pf:${p.id}:${i}" ${keep(`pf:${p.id}:${i}`, false) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
    ${(() => { const todo = Object.values(p.claims || {}).filter((x) => x.status === 'todo'); return todo.length ? `<div class="note" role="note"><b>Read before posting</b> (from the Source desk):<ul>${todo.map((x) => `<li>“${esc(clip(x.quote, 140))}”</li>`).join('')}</ul></div>` : ''; })()}
    ${intelFor(p, 3)}
    <div class="bar">${btn('Clear for launch →', 'preflight', `data-id="${p.id}" data-n="${checks.length}"`, 'primary')}</div>
  </section>`;
}

function shipText(p) {
  if (p.kind === 'video') return [p.pkg?.title || p.hook, '', p.pkg?.description || '', p.pkg?.tags || ''].join('\n').trim();
  if (p.kind === 'article') return [p.pkg?.title || p.hook, p.pkg?.subtitle || '', '', p.body].join('\n').trim();
  if (p.kind === 'short' || p.kind === 'carousel') return [p.pkg?.caption || p.pkg?.title || p.hook, p.pkg?.tags || ''].join('\n').trim();
  return [p.body, p.pkg?.tags || ''].join('\n').trim();
}
export { shipText };

function productionBoard(p) {
  const list = G.V.production?.[p.kind] || []; if (!list.length) return ''; const done = p.prod || [];
  return `<div class="prod" aria-label="Production board"><div class="eyebrow">Production — from script to live (${done.length}/${list.length})</div>
    ${list.map((t, i) => `<label class="check"><input type="checkbox" data-act-change="prod" data-id="${p.id}" data-i="${i}" ${done.includes(i) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
    <div class="dim small">Tick these as you really do them. A few XP each, and it keeps your streak alive on days when the work is filming or editing, not writing.</div></div>`;
}
// A script with beat markers ([HOOK], [1], [CTA]) is already a shot list: one row per beat, with how long it runs when spoken.
function shotList(p) {
  if (p.kind !== 'video' && p.kind !== 'short') return '';
  const beats = []; let cur = null;
  for (const raw of String(p.body || '').split('\n')) {
    const l = raw.trim(); if (!l) continue;
    const m = /^[\[【]([^\]】]{1,40})[\]】]\s*(.*)$/.exec(l);
    if (m) { cur = { name: m[1], text: m[2] }; beats.push(cur); } else if (cur) cur.text += ` ${l}`; else { cur = { name: 'Open', text: l }; beats.push(cur); }
  }
  if (beats.length < 2) return '';
  const secs = (t) => { const zi = (t.match(/[\u3400-\u9fff]/g) || []).length; const w = (t.replace(/[\u3400-\u9fff]/g, ' ').match(/[\p{L}\p{N}'’]+/gu) || []).length; return Math.max(1, Math.round((w / 150 + zi / 270) * 60)); };
  const total = beats.reduce((a, b) => a + secs(b.text), 0);
  return `<details class="shots"><summary>Shot list — ${beats.length} beats, about ${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} spoken</summary><table class="board"><thead><tr><th>Shot</th><th>Beat</th><th>What is said</th><th>Runs</th><th>Got it</th></tr></thead><tbody>${beats.map((b, i) => `<tr><td>${i + 1}</td><td><b>${esc(b.name)}</b></td><td class="dim small">${esc(clip(b.text, 110))}</td><td>${secs(b.text)}s</td><td><input type="checkbox" data-keep="shot:${p.id}:${i}" aria-label="Shot ${i + 1} filmed" ${keep(`shot:${p.id}:${i}`, false) ? 'checked' : ''}></td></tr>`).join('')}</tbody></table><div class="dim small">Timings assume a speaking pace of 150 words a minute. Tick shots as you film them; the ticks stay on this device.</div></details>`;
}
// Posting day: a banked piece gets a date instead of a shelf.
const dayLabel = (day, today) => { const d = Math.round((Date.parse(day) - Date.parse(today)) / 86400000); const wd = new Date(`${day}T12:00:00Z`).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); return d === 0 ? `today (${wd})` : d === 1 ? `tomorrow (${wd})` : d < 0 ? `${wd} — ${-d} day${d === -1 ? '' : 's'} ago` : `${wd} — in ${d} days`; };
const plusDays = (today, n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
function planBar(p) {
  if (p.status === 'shipped') return '';
  const today = G.V.today; const pl = p.plan;
  const quick = [['Today', 0], ['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]].map(([t, n]) => btn(t, 'planDay', `data-id="${p.id}" data-day="${plusDays(today, n)}"`, 'small')).join('');
  if (pl?.day) return `<div class="plan set" aria-label="Posting day" data-card><div><span class="eyebrow">🗓 Posting day</span> <b>${esc(dayLabel(pl.day, today))}</b>${pl.day < today ? ' ' + chip('overdue', 'warn') : ''}</div><div class="dim small">Ship it on or before that day for +30 XP and +20¢ on top of the ship loot. Home shows it on the calendar.</div><div class="bar">${quick}${btn('Clear', 'planDay', `data-id="${p.id}" data-day=""`, 'ghost small')}</div></div>`;
  return `<div class="plan" aria-label="Posting day" data-card><div><span class="eyebrow">🗓 Not posting tonight?</span> <b>Give it a posting day.</b></div><div class="dim small">A piece with a date gets made. It goes on your Home calendar, and shipping on or before the day pays extra.</div><div class="bar">${quick}<input type="date" min="${today}" aria-label="Pick another date" data-act-change="planPick" data-id="${p.id}"></div></div>`;
}
function calendarBlock() {
  const { S, V } = G; const today = V.today;
  const planned = S.pieces.filter((p) => p.status !== 'shipped' && p.plan?.day).sort((a, b) => (a.plan.day < b.plan.day ? -1 : 1));
  const shelf = S.pieces.filter((p) => p.status === 'banked' && !p.plan?.day);
  if (!planned.length && !shelf.length) return '';
  return `<section class="panel" aria-label="Posting calendar"><h2>Posting calendar</h2>
    ${planned.map((p) => `<div class="cal-row ${p.plan.day < today ? 'late' : p.plan.day === today ? 'today' : ''}" data-card><span class="cal-day">${esc(dayLabel(p.plan.day, today))}</span><span>${platChip(p.platform, p.kind)} <b>${esc(clip(p.topic, 60))}</b>${p.craft ? ` <span class="dim small">craft ${esc(p.craft.grade)}</span>` : ''}${(G.V.production?.[p.kind] || []).length ? ` <span class="dim small">· production ${(p.prod || []).length}/${G.V.production[p.kind].length}</span>` : ''}</span>${btn('Open', 'go', `data-to="studio" data-piece="${p.id}"`, 'small')}</div>`).join('')}
    ${shelf.length ? `<div class="dim small">${planned.length ? 'Also in' : 'In'} the Vault with no date: ${shelf.slice(0, 3).map((p) => `<button type="button" class="linkbtn" data-act="go" data-to="studio" data-piece="${p.id}">${esc(clip(p.topic, 40))}</button>`).join(' · ')}${shelf.length > 3 ? ` and ${shelf.length - 3} more` : ''}. Open one and pick a posting day.</div>` : ''}
  </section>`;
}
function shipPanel(p) {
  const P = plat(p.platform); const caps = G.meta.caps[p.platform] || {};
  const text = shipText(p);
  const compose = (G.meta.composeText[p.platform] || '').replace('__TEXT__', encodeURIComponent(p.kind === 'post' ? text : ''));
  const linked = G.S.platforms[p.platform];
  const needsMaking = ['video', 'short', 'carousel'].includes(p.kind);
  return `<section class="panel stagepanel shipit" aria-label="Ship" data-form="ship">
    <h2>${p.status === 'banked' ? 'In the Vault — ship it when you\'re ready' : 'Ship it'}</h2>
    <div class="scoreline">${gradeBadge(p.craft?.grade, 'xl')}<div><div class="eyebrow">Craft score</div><div class="score">${p.craft?.score ?? '–'}<small>/100</small></div></div></div>
    ${p.craft?.capped ? `<div class="dim small">Held back by the hook (${p.hookScore?.grade} ${p.hookScore?.score}): the rest of the piece scores ${p.craft.uncapped}, but nobody reads a strong draft behind a weak first line. Reopen the Hook stage to lift the cap.</div>` : ''}
    ${p.todo?.length ? `<div class="note">Still open from pre-flight: ${p.todo.map(esc).join(' · ')}</div>` : ''}
    ${planBar(p)}
    ${needsMaking ? productionBoard(p) : ''}
    ${shotList(p)}
    <ol class="shipsteps">
      <li><b>${needsMaking ? 'Copy your script and packaging.' : 'Copy your work.'}</b> ${btn('Copy text', 'copy', `data-id="${p.id}"`, 'small')} ${btn('Download .txt', 'downloadPiece', `data-id="${p.id}"`, 'small')}${p.kind === 'video' || p.kind === 'short' ? ` ${btn('Teleprompter', 'prompterOpen', `data-id="${p.id}"`, 'small')}` : ''}</li>
      <li><b>${needsMaking ? `Make it, then publish it on ${esc(P.name)} — for real.` : `Publish it on ${esc(P.name)} — for real.`}</b> <a class="btn small" href="${esc(compose)}" target="_blank" rel="noopener">Open ${esc(P.name)} ↗</a></li>
      <li><b>Paste the live link here.</b>
        <div class="inline"><input name="url" data-keep="ship:${p.id}" value="${esc(keep(`ship:${p.id}`))}" placeholder="https://…" aria-label="Live post URL">${btn('Verify & ship', 'ship', `data-id="${p.id}"`, 'primary')}</div>
        <div class="dim small">${caps.verifyPost ? `CreatorSim checks the post is really live${caps.postStats ? ' and pulls its real numbers' : ''}.` : `${esc(P.name)} can't be read from outside, so this one is on your honor.`}${linked ? ` Linked as ${esc(linked.handle)}.` : ' Your account gets linked automatically on first ship.'}</div></li>
    </ol>
    ${needsMaking ? '' : productionBoard(p)}
    <details class="preview"><summary>Preview what you're shipping</summary><pre>${esc(text)}</pre></details>
    ${p.status === 'wip' ? `<div class="or">not posting right now?</div>
    <div class="bar">${btn('Bank it in the Vault', 'bank', `data-id="${p.id}"`, '')}<span class="dim small">Counts as finished for quests and streaks. Ship loot waits until it's live.</span></div>` : `<div class="bar">${remixBar(p)}${seriesBar(p)}</div>`}
  </section>`;
}

function seriesBar(p) {
  if (!unlocked('series') || !p.finishedAt || p.seriesId) return '';
  return btn('▤ Make this episode 1 of a series', 'seriesFrom', `data-id="${p.id}"`, 'small');
}
function remixBar(p) {
  if (!unlocked('remix')) return `<span class="dim small">🔒 Remix (re-cut this for another platform) unlocks at Lv 5.</span>`;
  const mains = G.S.profile.mains; const opts = [];
  const all = Object.values(G.meta.platforms).sort((a, b) => (mains.includes(a.id) ? 0 : 1) - (mains.includes(b.id) ? 0 : 1));
  for (const P of all) for (const k of P.kinds) if (!(P.id === p.platform && k === p.kind)) opts.push([`${P.id}:${k}`, `${P.name} · ${G.meta.kinds[k].name}${mains.includes(P.id) ? '' : ' (not one of your platforms)'}`]);
  const cur = keep(`remix:${p.id}`, opts[0]?.[0]);
  return `<span class="inline" data-form="remix"><select name="target" data-keep="remix:${p.id}" aria-label="Remix target">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${btn('⟳ Remix for this', 'remix', `data-id="${p.id}"`, 'small')}</span>`;
}

function shippedPanel(p) {
  const s = p.stats[p.stats.length - 1] || {}; const caps = G.meta.caps[p.platform] || {};
  return `<section class="panel stagepanel" aria-label="Shipped piece">
    <h2>Shipped ${p.verified ? chip('verified live', 'ok') : chip('on your honor', 'src')}</h2>
    <div class="scoreline">${gradeBadge(p.craft?.grade, 'xl')}<div><div class="eyebrow">Craft score</div><div class="score">${p.craft?.score ?? '–'}<small>/100</small></div></div><div class="hookline"><span>“${esc(p.hook)}”</span></div></div>
    <p><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(clip(p.url, 80))} ↗</a> <span class="dim">shipped ${ago(p.shippedAt)}</span></p>
    <div class="grid4">${['views', 'likes', 'comments', 'shares'].map((k) => `<div class="tile"><div class="eyebrow">Real ${k}</div><div class="big">${s[k] != null ? compact(s[k]) : '—'}</div></div>`).join('')}</div>
    <div class="dim small">${p.stats.length ? `Last checked ${ago(s.ts)} (${s.source === 'auto' ? 'pulled from the platform' : 'logged by you'}).` : 'No numbers yet.'} ${caps.postStats ? 'Use “Sync real numbers” in Channels to refresh.' : 'This platform needs manual check-ins.'}</div>
    <div class="inline" data-form="stats" aria-label="Log real numbers">
      ${['views', 'likes', 'comments', 'shares'].map((k) => `<input name="${k}" type="number" min="0" placeholder="${k}" aria-label="${k}" data-keep="st:${p.id}:${k}" value="${esc(keep(`st:${p.id}:${k}`))}">`).join('')}
      ${btn('Log real numbers', 'logStats', `data-id="${p.id}"`, 'primary small')}</div>
    <details class="preview"><summary>What you shipped</summary><pre>${esc(shipText(p))}</pre></details>
    <div class="bar">${remixBar(p)}${seriesBar(p)}</div>
  </section>`;
}

// ---------------- quests ----------------
export function quests() {
  const { S, V } = G;
  const groups = {}; for (const a of V.achievements) (groups[a.group] ||= []).push(a);
  // Trophies you are close to come first; the long tail folds away so the page is a to-do list, not a catalogue.
  const closeness = (list) => { const next = list.find((a) => !a.done); if (!next) return -1; return (next.progress || 0) / Math.max(1, next.goal) + (list.some((a) => a.done) ? 0.25 : 0); };
  const ordered = Object.values(groups).sort((a, b) => closeness(b) - closeness(a));
  const tiles = ordered.map((list) => {
    const next = list.find((a) => !a.done) || list[list.length - 1]; const doneN = list.filter((a) => a.done).length;
    return `<div class="trophy ${doneN ? 'has' : ''} ${doneN === list.length ? 'max' : ''}" data-card><div class="trophy-name">${doneN ? '🏆' : '○'} ${esc(next.name)}</div><div class="dim small">${esc(next.blurb)}</div>${next.done ? '<div class="dim small">Complete</div>' : meter('progress', next.progress, next.goal, 'slim')}<div class="dim small">${doneN}/${list.length} tiers · +${next.coins}¢</div></div>`;
  });
  const near = ordered.filter((l) => closeness(l) > 0).length; const showN = Math.max(6, Math.min(12, near));
  const trophies = tiles.slice(0, showN).join('');
  const moreTrophies = tiles.length > showN ? `<details class="more-trophies"><summary>${tiles.length - showN} more trophy lines</summary><div class="trophy-grid">${tiles.slice(showN).join('')}</div></details>` : '';
  return `
  <h1>Quests</h1>
  ${S.chests.length ? `<section class="panel chests" aria-label="Chests"><h2>Loot waiting</h2>${S.chests.map((c) => `<div class="chest" data-card><b>🎁 ${esc(c.name)}</b> <span class="dim">${esc(rewardText(c.reward))}</span> ${btn('Open', 'openChest', `data-id="${c.id}"`, 'primary small')}</div>`).join('')}</section>` : ''}
  <div class="grid2">
    <section class="panel" aria-label="Story"><h2>Story</h2>${storyBlock(false)}</section>
    <div>
      <section class="panel" aria-label="Daily quests"><h2>Daily quests</h2>${V.daily.quests.map((q) => quest(q)).join('')}<div class="dim small">Finish all three for the daily chest (${esc(rewardText(G.meta.dailyChest))}). ${V.daily.chest === 'opened' ? 'Opened today ✓ — new dailies tomorrow.' : 'Opening it unlocks tonight\'s Encore board.'}</div></section>
      ${V.daily.encore ? `<section class="panel" aria-label="Encore board"><h2>Encore${V.daily.encore.n > 1 ? ' ×2' : ''}</h2>${V.daily.encore.quests.map((q) => quest(q, 'encore')).join('')}<div class="dim small">A short set of three, a few minutes each. The first one you finish also pays ${esc(rewardText((V.daily.encore.steps || [])[0] || {}))}, the second ${esc(rewardText((V.daily.encore.steps || [])[1] || {}))}, and the third opens the Encore chest (${esc(rewardText(V.daily.encore.reward))}).${V.daily.encore.chest === 'opened' ? ' Cleared ✓' : ''}</div></section>` : ''}
      <section class="panel" aria-label="Bounty board"><h2>Bounty board</h2>${V.bounties.map((q) => quest(q, 'bounty')).join('')}<div class="dim small">Endless contracts. Each one you finish today heats the board (+10% reward, now ×${V.bountyHeat}); every 5th drops a card pack. Done today: ${S.bountyHeat?.n || 0}.</div></section>
      <section class="panel" aria-label="Weekly quests"><h2>This week</h2>${V.weekly.map((q) => quest(q)).join('')}</section>
    </div>
  </div>
  <section class="panel" aria-label="Trophies"><h2>Trophies ${V.trophies.done}/${V.trophies.total}</h2><div class="dim small">Closest first.</div><div class="trophy-grid">${trophies}</div>${moreTrophies}</section>`;
}

// ---------------- channels ----------------
export function channels() {
  const { S, V } = G; const m = G.meta; const ui = G.ui.channels;
  const linked = Object.values(S.platforms);
  const acct = (L) => {
    const P = plat(L.platform); const caps = m.caps[L.platform] || {};
    const delta = L.followers != null && L.baseline != null ? L.followers - L.baseline : null;
    return `<div class="acct" data-card style="--pc:${P.color}">
      <div class="acct-head"><b>${esc(P.glyph)} ${esc(P.name)}</b> <span>${esc(L.name || L.handle)}</span> ${L.auto ? chip('live data', 'ok') : chip('manual', 'src')}</div>
      <div class="acct-num">${L.followers != null ? num(L.followers) : '—'} <small>${esc(P.followerWord)}${L.approx ? ' (rounded by platform)' : ''}</small></div>
      <div class="dim small">${delta != null ? `${delta >= 0 ? '+' : ''}${num(delta)} since you joined · ` : ''}checked ${ago(L.lastSync)} · ${esc(caps.note || '')}</div>
      <div class="inline" data-form="manual"><input type="number" min="0" name="followers" placeholder="${esc(P.followerWord.split(' ')[0])} right now" aria-label="${esc(P.name)} ${esc(P.followerWord)} now" data-keep="mf:${L.platform}" value="${esc(keep(`mf:${L.platform}`))}">${btn('Log number', 'manualFollowers', `data-platform="${L.platform}"`, 'small')}${btn('Unlink', 'unlink', `data-platform="${L.platform}"`, 'ghost small')}</div>
      ${L.catalog?.length ? `<details><summary>Channel audit — your ${L.catalog.length} most recent real posts, graded</summary>${auditSummary(L.catalog)}${L.catalog.slice(0, 15).map((c) => `<div class="cat">${auditChip(c)}<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(clip(c.title || c.url, 80))}</a> <span class="dim small">${Object.entries(c.stats || {}).map(([k, v]) => `${compact(v)} ${k}`).join(' · ')}</span></div>`).join('')}</details>` : ''}
    </div>`;
  };
  const lf = keep('link:platform', S.profile.mains.find((p) => !S.platforms[p]) || 'youtube');
  const rivalsOpen = unlocked('rivals');
  const board = rivalsOpen ? [...linked.map((L) => ({ you: true, platform: L.platform, name: `${S.profile.name} (you)`, followers: L.followers })), ...S.rivals.map((r) => ({ id: r.id, platform: r.platform, name: r.name, followers: r.followers, recent: r.recent, handle: r.handle }))].sort((a, b) => (b.followers || 0) - (a.followers || 0)) : [];
  const total = S.revenue.reduce((a, r) => a + r.amount, 0);
  return `
  <h1>Channels</h1>
  <p class="help">This is the real world. Numbers here come from the actual platforms${linked.some((l) => !l.auto) ? ' or from you, by hand' : ''} — CreatorSim never invents an audience.</p>
  <div class="grid4">
    <section class="tile"><div class="eyebrow">Real followers</div><div class="big">${linked.length ? compact(V.fame.total) : '—'}</div><div class="dim small">${esc(V.fame.tier)}</div></section>
    <section class="tile"><div class="eyebrow">Gained since joining</div><div class="big">+${num(V.fame.gain)}</div><div class="dim small">5 XP per real follower</div></section>
    <section class="tile"><div class="eyebrow">Shipped for real</div><div class="big">${num(S.counters.shipped || 0)}</div><div class="dim small">${num(S.counters.shipped_verified || 0)} verified live</div></section>
    <section class="tile"><div class="eyebrow">Real revenue</div><div class="big">${total ? num(Math.round(total * 100) / 100) : '—'}</div><div class="dim small">${S.revenue.length} payment(s) logged</div></section>
  </div>
  <section class="panel" aria-label="Your accounts"><h2>Your accounts</h2>
    ${linked.map(acct).join('') || '<div class="dim">No accounts linked. Link one and the game starts counting for real.</div>'}
    ${linked.length ? `<div class="bar">${btn(ui.syncing ? 'Syncing…' : '⟳ Sync real numbers', 'sync', ui.syncing ? 'disabled' : '', 'primary')}<span class="dim small">${S.lastSync ? `Last sync ${ago(S.lastSync)}` : 'Pulls follower counts, your latest posts and stats for shipped pieces.'}</span></div>` : ''}
    ${ui.syncReport ? `<div class="dim small">${ui.syncReport.map((r) => `${esc(plat(r.platform).name)}: ${r.ok ? `${num(r.followers)} ✓` : esc(r.note || 'manual')}`).join(' · ')}</div>` : ''}
    <div class="linkform" data-form="link"><h3>Link an account</h3>
      <div class="row3"><label>Platform<select name="platform" data-keep="link:platform" data-rerender>${Object.values(m.platforms).map((p) => `<option value="${p.id}" ${lf === p.id ? 'selected' : ''}>${esc(p.name)}${S.platforms[p.id] ? ' (linked)' : ''}</option>`).join('')}</select></label>
      <label>Handle or profile URL<input name="handle" data-keep="link:handle" value="${esc(keep('link:handle'))}" placeholder="${esc(plat(lf).handleHint || '')}"></label>
      ${ui.needManual ? `<label>${esc(plat(lf).followerWord)} right now<input name="followers" type="number" min="0" data-keep="link:followers" value="${esc(keep('link:followers'))}" placeholder="type the number from your profile"></label>` : '<div></div>'}</div>
      ${ui.linkNote ? `<div class="note">${esc(ui.linkNote)}</div>` : ''}
      <div class="bar">${btn(ui.linking ? 'Checking the real platform…' : 'Link account', 'link', ui.linking ? 'disabled' : '', 'primary')}<span class="dim small">${esc(m.caps[lf]?.note || '')}</span></div>
    </div>
  </section>
  <section class="panel" aria-label="Rivals"><h2>Rivals ${rivalsOpen ? '' : '🔒'}</h2>
    ${rivalsOpen ? `
    <p class="help">Pick real creators a step or two ahead of you. Their real numbers sit next to yours. YouTube, Bluesky and Bilibili are read live; for the rest, type the number you see on their profile.</p>
    ${board.length ? `<table class="board"><thead><tr><th>#</th><th>Creator</th><th>Platform</th><th>Followers</th><th></th></tr></thead><tbody>${board.map((r, i) => `<tr class="${r.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(plat(r.platform).name)}</td><td>${r.followers != null ? num(r.followers) : '—'}</td><td>${r.you ? '' : btn('Drop', 'delRival', `data-id="${r.id}"`, 'ghost small')}</td></tr>`).join('')}</tbody></table>` : ''}
    ${S.rivals.filter((r) => r.recent?.length).map((r) => `<details><summary>${esc(r.name)} — latest real posts and what each title leans on</summary>${auditSummary(r.recent, true)}${r.recent.map((c) => `<div class="cat">${rivalChip(c)}<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(clip(c.title || c.url, 80))}</a> <span class="dim small">${Object.entries(c.stats || {}).map(([k, v]) => `${compact(v)} ${k}`).join(' · ')}${G.V.audit?.[c.url]?.why ? ` · ${esc(G.V.audit[c.url].why)}` : ''}</span> ${unlocked('teardown') ? btn('Tear down', 'teardownRival', `data-title="${esc(c.title)}" data-url="${esc(c.url)}" data-source="${esc(plat(r.platform).name)}" data-metric="${c.stats?.views ?? c.stats?.likes ?? ''}" data-label="${c.stats?.views != null ? 'views' : 'likes'}"`, 'small') : ''}</div>`).join('')}</details>`).join('')}
    <div class="inline" data-form="rival"><select name="platform" data-keep="rv:platform" aria-label="Rival platform">${Object.values(m.platforms).map((p) => `<option value="${p.id}" ${keep('rv:platform', S.profile.mains[0] || 'youtube') === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input name="handle" data-keep="rv:handle" value="${esc(keep('rv:handle'))}" placeholder="their handle or profile URL" aria-label="Rival handle"><input name="followers" type="number" min="0" data-keep="rv:followers" value="${esc(keep('rv:followers', ''))}" placeholder="followers (only if we can't read it)" aria-label="Rival follower count, if the platform can't be read">${btn(ui.addingRival ? 'Looking them up…' : 'Add rival', 'addRival', ui.addingRival ? 'disabled' : '', 'small primary')}</div>` : '<div class="dim">Unlocks at level 6 — or when the Go Live chapter asks for it.</div>'}
  </section>
  <div class="grid2">
    <section class="panel" aria-label="Engage log" data-form="engage"><h2>Engage</h2>
      <p class="help">Replying thoughtfully to other creators is the most underrated growth lever. Go leave a real comment, then log it. ${num(S.counters.engage || 0)} logged.</p>
      <label>Link to the post you commented on<input name="url" data-keep="eg:url" value="${esc(keep('eg:url'))}" placeholder="https://…"></label>
      <label>What you said<input name="note" data-keep="eg:note" value="${esc(keep('eg:note'))}" maxlength="300" placeholder="paste or summarise your comment"></label>
      <div class="bar">${btn('Log comment', 'engage', '', 'primary small')}</div>
      ${S.engage.slice(0, 4).map((e) => `<div class="cat dim small">${ago(e.ts)} — ${esc(clip(e.note, 80))}</div>`).join('')}
    </section>
    <section class="panel" aria-label="Revenue" data-form="revenue"><h2>Revenue</h2>
      <p class="help">Log real money your content earned: ads, sponsors, subscriptions, affiliate, products.</p>
      <div class="row3"><label>Amount<input name="amount" type="number" min="0" step="0.01" data-keep="rev:amount" value="${esc(keep('rev:amount'))}"></label><label>Currency<input name="currency" data-keep="rev:cur" value="${esc(keep('rev:cur', S.profile.lang === 'zh' ? 'CNY' : 'USD'))}" maxlength="6"></label><label>Source<select name="source" data-keep="rev:src">${['ads', 'sponsor', 'subscriptions', 'affiliate', 'product', 'tips', 'other'].map((o) => `<option ${keep('rev:src') === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label></div>
      <div class="bar">${btn('Log revenue', 'revenue', '', 'primary small')}</div>
      ${S.revenue.slice(0, 5).map((r) => `<div class="cat dim small">${ago(r.ts)} — ${num(r.amount)} ${esc(r.currency)} · ${esc(r.source)}</div>`).join('')}
    </section>
  </div>`;
}

// ---------------- gut check ----------------
const agoDays = (x) => (x?.ageDays != null ? (x.ageDays < 1 ? 'today' : x.ageDays < 60 ? `${Math.round(x.ageDays)}d ago` : x.ageDays < 730 ? `${Math.round(x.ageDays / 30)}mo ago` : `${Math.round(x.ageDays / 365)}y ago`) : (x?.publishedAt ? ago(Date.parse(x.publishedAt)) : ''));
function labRead(text, type) {
  const t = String(text || ''); const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  const n = cjk > t.length / 3 ? `${[...t].length} 字` : `${t.trim().split(/\s+/).length} words`;
  const bits = [G.meta.hookTypes[type] || 'Plain statement', n];
  if (/\d/.test(t)) bits.push('has a number'); if (/[?？](?:\s|$|["'”’)])/.test(String(t).replace(/https?:\/\/\S+/g, ' '))) bits.push('asks a question'); if (/\b(I|my|me|we)\b|我/.test(t)) bits.push('first person');
  return bits.join(' · ');
}
export function gut() {
  const { S } = G; const ui = G.ui.gut; const m = G.meta;
  const played = S.counters.gut_played || 0; const acc = played ? Math.round(((S.counters.gut_correct || 0) / played) * 100) : 0;
  const stakes = unlocked('stakes'); const free = ui.free ?? Math.max(0, 3 - (S.caps?.gutskip?.day === G.V.today ? S.caps.gutskip.n : 0));
  let body;
  if (ui.error) body = `<div class="note bad">${esc(ui.error)}</div><div class="bar">${btn('Try again', 'gutNext', '', 'primary')}</div>`;
  else if (ui.loading || !ui.pair) body = `<div class="loading">Pulling two real posts off the live internet…</div>`;
  else if (ui.reveal) {
    const r = ui.reveal; const side = (k) => { const x = r[k]; const win = r.winner === k; const mine = ui.choice === k; const when = agoDays(x);
      return `<div class="gut-card revealed ${win ? 'win' : 'lose'} ${mine ? 'mine' : ''}" data-card aria-label="Option ${k.toUpperCase()}${win ? ' — winner' : ''}"><div class="gut-tag">${k.toUpperCase()}${mine ? ' · your pick' : ''}${win ? ' · WINNER' : ''}</div><div class="gut-text">${esc(x.text)}</div><div class="gut-num">${num(x.value)} <small>${esc(r.metricLabel)}</small></div><div class="dim small">${esc(labRead(x.text, k === 'a' ? r.typeA : r.typeB))}</div><div class="dim small">${x.author ? `${esc(x.author)}` : ''}${when ? ` · posted ${esc(when)}` : ''} ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}</div></div>`; };
    const save = r.save && !ui.saved ? r.save : null;
    body = `<div class="gut-verdict ${r.correct ? 'ok' : 'bad'}" role="status">${r.correct ? `✓ Correct — streak ${S.gut.streak}${r.wild ? ' · and that was a wildcard' : ''}` : r.held ? `✗ Wildcard — ${r.wild === 'tie' ? 'the wording could not have told you' : 'the better-written line lost'}, so your ${S.gut.streak}-streak holds` : ui.saved ? `✗ Missed it — second wind used, streak ${S.gut.streak} still alive` : '✗ Missed it — streak reset'} · the winner did ${r.ratio}× better${r.ratio < 1.5 ? ' (a close one)' : ''}</div>
      <div class="gut-pair">${side('a')}${side('b')}</div>
      ${r.lab?.line ? `<div class="labread" data-card aria-label="The Lab's read"><span class="eyebrow">The Lab's read</span> ${esc(r.lab.line)}</div>` : ''}
      ${r.note ? `<div class="dim small">${esc(r.note)}</div>` : ''}
      ${save ? `<div class="note">${btn(`Second wind — keep your ${save.streak}-streak for ${save.cost}¢`, 'gutSave', '', 'small primary')} <span class="dim small">Once per run. You have ¢${num(S.coins)}.</span></div>` : ''}
      <div class="why" aria-label="Why did the winner win?"><div class="eyebrow">Why do you think the winner won? (logs a theory, +2 XP)</div>${m.whyTags.map((t) => `<button type="button" class="chipbtn ${ui.why === t ? 'on' : ''}" data-act="gutWhy" data-tag="${esc(t)}" ${ui.why ? 'disabled' : ''}>${esc(t)}</button>`).join('')}</div>
      <div class="bar">${btn('Next round →', 'gutNext', '', 'primary big')}${unlocked('teardown') ? btn('Tear down the winner', 'teardownGut', '', 'small') : ''}</div>`;
  } else {
    const p = ui.pair; const side = (k) => `<button type="button" class="gut-card pick" data-act="gutPick" data-choice="${k}" aria-label="Pick ${k.toUpperCase()}: ${esc(p[k].text)}"><div class="gut-tag">${k.toUpperCase()}</div><div class="gut-text">${esc(p[k].text)}</div>${(p[k].author && !p.context) || agoDays(p[k]) ? `<div class="dim small">${[p[k].author && !p.context ? esc(p[k].author) : '', agoDays(p[k]) ? `posted ${esc(agoDays(p[k]))}` : ''].filter(Boolean).join(' · ')}</div>` : ''}</button>`;
    const noun = { video: 'videos', article: 'articles', post: 'posts', topic: 'topics' }[p.kind] || 'posts';
    body = `<div class="gut-q">Two real ${noun} from <b>${esc(p.sourceLabel)}</b>${p.context ? ` — ${esc(p.context)}` : ''}. Which one got more <b>${esc(p.metricLabel)}</b>?</div><div class="gut-pair">${side('a')}${side('b')}</div>
      ${ui.hint ? `<div class="labread" data-card aria-label="Lab hint"><span class="eyebrow">Lab hint</span> ${esc(ui.hint.text)}</div>` : ''}
      <div class="bar" data-form="gutbar">${stakes ? `<label class="inline">Stake <select name="stake" data-keep="gut:stake" aria-label="Coins staked on this call">${[0, 10, 25, 50, 100, 150, 200, 300].filter((n) => n <= Math.min(300, 100 + 50 * Math.max(0, G.V.level.level - 9))).map((n) => `<option value="${n}" ${String(keep('gut:stake', '0')) === String(n) ? 'selected' : ''}>${n ? n + '¢' : 'nothing'}</option>`).join('')}</select></label>` : ''}${ui.hint ? '' : btn(`Lab hint — ${m.gutHintCost || 10}¢`, 'gutHint', '', 'small')}${btn(`Skip — not my world ${free > 0 ? `(${free} free today)` : '(10¢)'}`, 'gutSkip', '', 'ghost small')}<span class="dim small">Real data, pulled live. Your pick is locked the moment you click. A skip never breaks a streak.</span></div>`;
  }
  const lad = S.gut.ladder && S.gut.ladder.day === G.V.today ? S.gut.ladder : { ok: 0, paid: 0 }; const rungs = m.gutLadder || [];
  const nextRung = rungs[lad.paid]; const lootText = (l) => (l.rare ? 'a RARE pack' : l.packs ? 'a pack' : `${l.coins}¢`);
  const ladder = rungs.length ? `<section class="panel ladder" aria-label="Tonight's ladder"><div class="ladder-row"><span class="eyebrow">Tonight's ladder</span> ${rungs.map((g, i) => `<span class="rung ${i < lad.paid ? 'done' : i === lad.paid ? 'next' : ''}">${i < lad.paid ? '✓' : g.at} · ${esc(lootText(g.loot))}</span>`).join('')}</div>
    <div class="dim small">${nextRung ? `<b>${lad.ok} right tonight</b> — ${nextRung.at - lad.ok} more for ${esc(lootText(nextRung.loot))}. ` : `<b>${lad.ok} right tonight</b> — ladder cleared. `}Right calls count, in any order. A miss never takes a rung back. Every pair is read by the Lab before it is dealt: about three rounds in four are ones where the stronger wording really won, starting with the widest gaps. The rest are wildcards, decided by topic, timing or packaging, and a wildcard never breaks a streak.</div></section>` : '';
  return `<h1>Gut Check</h1>
  <div class="grid4"><section class="tile"><div class="eyebrow">Streak</div><div class="big">⚡ ${S.gut.streak}</div></section><section class="tile"><div class="eyebrow">Best streak</div><div class="big">${S.counters.gut_streak_best || 0}</div></section><section class="tile"><div class="eyebrow">Accuracy</div><div class="big">${played ? acc + '%' : '—'}</div><div class="dim small">${num(S.counters.gut_correct || 0)}/${num(played)} calls${(S.counters.gut_lab_n || 0) >= 3 ? ` · wording alone called ${S.counters.gut_lab_right || 0}/${S.counters.gut_lab_n}` : ''}</div></section><section class="tile"><div class="eyebrow">Streak loot</div><div class="dim small">Every 5 in a row: +25¢. Every 10: a card pack + 30¢. XP per call grows with the streak.</div></section></div>
  ${ladder}<section class="panel gut" aria-label="Round">${body}</section>
  ${Object.keys(S.gut.tags || {}).length ? `<section class="panel" aria-label="Your theories"><h2>Your theory log</h2><div class="dim small">What you think makes winners win — ${Object.entries(S.gut.tags).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)} ×${n}`).join(' · ')}</div></section>` : ''}`;
}

// ---------------- sprint ----------------
export function sprint() {
  const { S } = G; const m = G.meta; const sp = S.sprint || {}; const run = sp.run; const cfg = m.sprint; const ui = G.ui.sprint;
  const n = run?.rounds.length || cfg.rounds; const lim = run?.limitMs || cfg.limitMs; const max = n * 120; const hard = run?.mode === 'gauntlet';
  const ranksFor = (k) => cfg.ranks.map(([g, v]) => `${g} ${Math.round((v * k) / cfg.rounds)}`).join(' · ');
  const tiles = `<div class="grid4"><section class="tile"><div class="eyebrow">Personal best</div><div class="big">⏱ ${num(sp.best || 0)}</div><div class="dim small">out of ${cfg.rounds * 120}${sp.gbest ? ` · Gauntlet best ${num(sp.gbest)}` : ''}</div></section><section class="tile"><div class="eyebrow">Runs</div><div class="big">${num(sp.runs || 0)}</div></section><section class="tile"><div class="eyebrow">Last run</div><div class="big">${sp.last ? `${sp.last.total} · ${sp.last.rank}` : '—'}</div></section><section class="tile"><div class="eyebrow">Ranks</div><div class="dim small">${ranksFor(run && !run.done && run.mode !== 'headliner' ? run.rounds.length : cfg.rounds)}<br>Per hook: craft 0–100, +10 on the requested move, up to +10 for speed.</div></section></div>`;
  const hist = (sp.history || []).length > 1 ? `<div class="spark" aria-label="Your last runs">${sp.history.map((t) => `<span class="spark-bar" style="height:${Math.max(6, Math.round((t / (cfg.rounds * 120)) * 56))}px" title="${t}"></span>`).join('')}<span class="dim small"> last ${sp.history.length} runs: ${sp.history.join(' → ')}</span></div>` : '';
  const guide = (type) => { const g = (S.profile.lang === 'zh' && ZH_MOVES[type]) || m.hookGuide[type] || {}; return `<div class="formula" data-card aria-label="Requested move"><div><span class="eyebrow">Your move</span> <b>${esc(m.hookTypes[type])}${S.profile.lang === 'zh' && ZH_MOVES[type] ? ` · ${esc(ZH_MOVES[type].name)}` : ''}</b> <span class="dim small">(+10 if you land it)</span></div>${(S.counters[`hooks_type_${type}`] || 0) >= 3 ? '' : `<div>${esc(g.how || '')}</div>`}<div class="dim small">e.g. ${esc(g.example || '')}</div></div>`; };
  const roundRow = (r, i, keepable) => `<div class="variant" data-card>${gradeBadge(r.grade)}<span class="variant-text"><span class="dim small">${esc(clip(r.title, 60))} → ${esc(m.hookTypes[r.type])}${r.typeHit ? ' ✓' : ''}</span><br>${r.text ? esc(r.text) : '<i class="dim">(blank)</i>'}</span><span class="pts" title="Points = craft + 10 for landing the move + up to 10 for speed. The letter is the craft grade alone.">${r.pts}${r.pts != null && (r.typeHit || r.speed) ? `<small class="pts-how">${r.craft}${r.typeHit ? '+10' : ''}${r.speed ? `+${r.speed}` : ''}</small>` : ''}</span>${keepable && r.text && r.text.length >= 6 ? (r.kept ? chip('in Idea Bank', 'ok') : btn('Keep', 'sprintKeep', `data-i="${i}"`, 'small')) : ''}</div>`;
  let body;
  if (ui.loading) body = `<div class="loading">Pulling real prompts off the live internet…</div>`;
  else if (!run || (run.done && ui.dismissed === run.id)) {
    body = `${ui.error ? `<div class="note bad">${esc(ui.error)}</div>` : ''}
      <p class="help">Five rounds. Each one shows you something real people are watching, searching or arguing about <b>right now</b> and asks for one hook — your niche, your voice — using a specific move. Hit Keep on any line you like and it goes to your Idea Bank. Hooks you write here count for every hook quest.</p>
      ${unlocked('callshot') ? `<div class="callshot" data-form="callshot" data-card aria-label="Call Your Shot"><span class="eyebrow">Call your shot</span> I will hit rank <select name="rank" data-keep="call:rank" aria-label="Rank you are calling">${Object.entries(m.calls || {}).map(([r, x]) => `<option value="${r}" ${keep('call:rank', 'A') === r ? 'selected' : ''}>${r} — pays ${x}×</option>`).join('')}</select> for <select name="stake" data-keep="call:stake" aria-label="Coins on the call">${[0, 25, 50, 100, 200, 300].map((n) => `<option value="${n}" ${String(keep('call:stake', '0')) === String(n) ? 'selected' : ''}>${n ? n + '¢' : 'no bet'}</option>`).join('')}</select><span class="dim small"> Timed runs only. Miss the rank and the stake is gone. You have ¢ ${num(S.coins)}.</span></div>` : (G.V.level.level >= 8 ? '<div class="dim small">🔒 Call Your Shot (bet coins on the rank you will hit) opens at Lv 10.</div>' : '')}
      ${headlinerPanel()}${circuitPanel()}${fightPanel()}
      <div class="bar">${btn(`Start a sprint — ${Math.round(cfg.limitMs / 1000)}s per hook`, 'sprintStart', 'data-timed="1"', 'primary big')}${btn('No clock (no speed bonus)', 'sprintStart', 'data-timed="0"', '')}${unlocked('gauntlet') ? btn(`Gauntlet — ${cfg.gauntlet.rounds} prompts, ${cfg.gauntlet.limitMs / 1000}s each, double loot`, 'sprintStart', 'data-mode="gauntlet"', 'rare') : '<span class="dim small">🔒 Gauntlet (hard mode): rank A in a Sprint, or reach Lv 8</span>'}</div>
      <p class="dim small">This is a drill: invent whatever detail the move needs. If you keep a line, swap in your true numbers before you post it.</p>${hist}`;
  } else if (run.done && run.mode === 'fight') {
    const o = run.opp; const pd = run.paid || {}; const purse = m.fight?.purse?.[o.cls];
    body = `<div class="result" aria-label="Fight result" data-card><div class="result-head">${gradeBadge(run.won ? 'W' : 'L', 'xl')}<div><div class="eyebrow">🥊 Title Fight · ${esc(o.name)} · ${esc(FIGHT_CLASS[o.cls] || o.cls)}</div><div class="score">${run.w}–${run.l}<small> ${run.won ? 'to you' : `to ${esc(o.name)}`}</small></div></div></div>
      <div class="chase">${run.won ? `<b>${pd.sweep ? 'Clean sweep.' : 'Your fight.'}</b> +${pd.coins ?? 0}¢${pd.sweep && pd.first ? ' and a card pack for the sweep' : ''}${pd.half ? ' (a rematch you had already won pays half: the full purse is for a new name)' : ''}${pd.capped ? ' (after four fights in a day the purse is halved)' : ''}. ${pd.first ? `${esc(o.name)} goes on your record, and tonight's Headliner is open to you.` : ''}` : `<b>${run.l - run.w === 1 ? 'One round short.' : 'Their card held.'}</b> +${pd.coins ?? 0}¢ for going the distance. The same five titles are waiting in a rematch${purse ? `, and the ${purse.coins}¢ purse is still unclaimed` : ''}.`}</div>
      <div class="dim small">Both lines were graded by the same rules, on wording alone. Their views and their audience are theirs; this says who wrote the tighter title, not who would win on the platform.</div></div>
      <div class="variants" aria-label="The card, round by round"><div class="eyebrow">Round by round</div>${run.rounds.map((r, i) => fightRow(r, i, o.name)).join('')}</div>
      <div class="bar">${run.won ? btn('Back to the card →', 'sprintDismiss', '', 'primary big') : btn(`Rematch ${esc(clip(o.name, 24))} →`, 'sprintStart', `data-mode="fight" data-opp="${esc(o.key)}"`, 'primary big')}${run.won ? '' : btn('Back to the card', 'sprintDismiss', '', '')}</div>`;
  } else if (run.done && run.mode === 'headliner') {
    const r = run.rounds[0]; const h = G.V.headliner || {};
    body = `<div class="result" aria-label="Headliner result" data-card><div class="result-head">${gradeBadge(r.grade, 'xl')}<div><div class="eyebrow">🎤 Tonight's Headliner — ${run.won ? 'every lock open' : 'the locks held'}</div><div class="score">${r.craft}<small> craft</small></div></div></div>
      <div class="dim small">${esc(r.source)} · “${esc(clip(r.title, 90))}”</div><div class="dim">“${esc(r.text || '(blank)')}”</div>
      <ul class="locks">${(r.checks || []).map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul>
      ${run.won ? `<div class="chase"><b>On the Marquee.</b> +${h.reward?.xp} XP, +${h.reward?.coins}¢ and a rare pack. A new Headliner opens tomorrow.</div>` : `<div class="chase"><b>${(r.checks || []).filter((c) => !c.ok).length} lock${(r.checks || []).filter((c) => !c.ok).length > 1 ? 's' : ''} short.</b> ${h.left > 0 ? (h.free ? `One short is the take that stings, so the next one is on the house. Same prompt, same locks (${h.left} left tonight).` : `Same prompt, same locks, and now you know them: another take costs ${h.retry}¢ (${h.left} left tonight).`) : 'No takes left tonight.'}</div>`}
      ${r.drill ? `<div class="dim small drillnote">Drill rule: only the first figure in a line counts. ${r.drill.figures.map((f) => `“${esc(f)}”`).join(', ')} neither helped nor hurt (${r.drill.full} with, ${r.drill.bare} without).</div>` : ''}<ul class="tips">${(r.tips || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
      <div class="bar">${!run.won && h.left > 0 ? btn(h.free ? 'Another take — free' : `Another take — ${h.retry}¢`, 'sprintStart', `data-mode="headliner"${!h.free && S.coins < h.retry ? ' disabled' : ''}`, 'rare big') : ''}${r.text && r.text.length >= 6 ? (r.kept ? chip('in Idea Bank', 'ok') : btn('Keep in Idea Bank', 'sprintKeep', 'data-i="0"', 'small')) : ''}${btn('Done', 'sprintDismiss', '', '')}</div>`;
  } else if (run.done) {
    const rank = sp.last?.rank || 'D'; const best = hard ? sp.gbest : sp.best; const pb = run.total >= (best || 0) && (sp.runs || 0) > 1;
    body = `<div class="result" aria-label="Sprint result" data-card><div class="result-head">${gradeBadge(rank, 'xl')}<div><div class="eyebrow">${hard ? 'Gauntlet' : 'Run'} complete${pb ? ' · personal best' : ''}</div><div class="score">${run.total}<small>/${max}</small></div></div></div>
      <div class="dim small">Best ${num(best || 0)} · ${ranksFor(n)}</div>
      ${(() => { const up = [...cfg.ranks].reverse().map(([g, v]) => [g, Math.round((v * n) / cfg.rounds)]).find(([, v]) => v > run.total); const weak = [...run.rounds].sort((a, b) => (a.pts || 0) - (b.pts || 0))[0]; return up ? `<div class="chase"><b>${up[1] - run.total} points to rank ${esc(up[0])}.</b> Round ${run.rounds.indexOf(weak) + 1} was your weakest: ${weak?.pts ?? 0} of 120 points (craft ${weak?.craft ?? 0}${weak?.typeHit ? ' + 10 move' : ''}${weak?.speed ? ` + ${weak.speed} speed` : ''})${weak && !weak.typeHit ? '. It missed its move, which is +10' : ''}.</div>` : `<div class="chase"><b>Top rank.</b> ${max - run.total} points were still on the table.</div>`; })()}
      ${!hard && unlocked('gauntlet') && (S.counters.gauntlets || 0) === 0 ? `<div class="chase">The Gauntlet is open: ${cfg.gauntlet.rounds} prompts, ${cfg.gauntlet.limitMs / 1000} seconds each, double loot. ${btn('Enter the Gauntlet', 'sprintStart', 'data-mode="gauntlet"', 'rare small')}</div>` : ''}</div>
      ${unlocked('fight') && !(S.counters.fights_started) ? `<div class="chase">🥊 <b>Title Fight is open.</b> Five rounds against one real creator in your niche: their strongest recent titles, your wording on the same subject, one grader for both. ${btn('See tonight\'s card', 'sprintDismiss', '', 'small')}</div>` : ''}
      ${run.photo && !run.photo.live && !run.photo.skipped ? `<div class="chase photo">📸 Photo finish: the retake of round ${run.photo.idx + 1} scored ${run.photo.tryPts} against ${run.photo.was}. ${run.photo.gain > 0 ? `<b>+${run.photo.gain} points${run.photo.up ? `, and that took rank ${esc(run.photo.up)}` : ''}.</b>` : 'The first take stood, so nothing was lost.'}</div>` : ''}
      ${circuitPanel(true)}
      <div class="variants" aria-label="Your sprint hooks"><div class="eyebrow">Your hooks — keep the ones worth making</div>${run.rounds.map((r, i) => roundRow(r, i, true)).join('')}</div>
      <div class="bar">${btn(hard ? 'Run the Gauntlet again →' : 'Run it back →', 'sprintStart', hard ? 'data-mode="gauntlet"' : `data-timed="${run.timed ? 1 : 0}"`, 'primary big')}${hard ? btn('Back to the 5-round Sprint', 'sprintDismiss', '', '') : ''}${btn('Done', 'sprintDismiss', '', '')}</div>${hist}`;
  } else {
    const r = run.rounds[run.idx]; const k = `sprint:${run.id}:${run.idx}`;
    const LOCK_TEXT = { short: '9 words or fewer (16 字)', number: 'has a number in it', nohype: 'no exclamation marks, no ALL-CAPS words', statement: 'a statement, not a question', noI: 'no “I”, “my” or “me” (不用“我”)', you: 'speaks to “you” (对“你”说)' };
    const head = run.mode === 'headliner'
      ? `<div class="sprint-head"><span class="eyebrow">🎤 Tonight's Headliner · one take</span></div><ul class="locks"><li>🔒 grade A or better (${G.V.headliner?.need || 80}+)</li><li>🔒 land the move below</li><li>🔒 beat the clock</li>${(run.locks || []).map((k) => `<li>🔒 ${esc(LOCK_TEXT[k] || k)}</li>`).join('')}</ul>`
      : run.photo?.live
        ? `<div class="sprint-head"><span class="eyebrow">📸 Photo finish · free retake of round ${run.idx + 1}</span><span class="pts">${run.total + (run.photo.old?.pts || 0)} pts on the board</span></div>
          <div class="chase photo"><b>${run.photo.need} point${run.photo.need === 1 ? '' : 's'} short of rank ${esc(run.photo.next)}.</b> Round ${run.photo.last?.n || n} came in at +${run.photo.last?.pts ?? 0}. Your weakest round scored ${run.photo.old?.pts || 0}${run.photo.old?.text ? ` with “${esc(clip(run.photo.old.text, 90))}”` : ''}. Write one new line on the same prompt: the better of the two takes counts, so this can only help. ${(run.photo.old?.pts || 0) + run.photo.need} or more on this take and rank ${esc(run.photo.next)} is yours.</div>`
        : run.mode === 'fight'
          ? `<div class="sprint-head"><span class="eyebrow">🥊 Title Fight vs ${esc(run.opp.name)} · Round ${run.idx + 1} of ${n}</span><span class="pts" aria-label="Rounds so far">${run.rounds.map((x) => (x.pts == null ? '○' : x.won ? '●' : '✕')).join(' ')} · you ${run.w}–${run.l}</span></div>`
          : `<div class="sprint-head"><span class="eyebrow">${hard ? 'Gauntlet · ' : ''}Round ${run.idx + 1} of ${n}</span><span class="pts">${run.total} pts so far</span></div>`;
    const isFight = run.mode === 'fight';
    const prompt = `<div class="gut-card sprint-prompt" data-card aria-label="Real prompt"><div class="gut-tag">${esc(r.source)}${r.metric ? ` · ${esc(r.metric)}` : ''} · ${isFight ? 'THEIR TITLE' : 'LIVE'}</div><div class="gut-text">${esc(r.title)}</div>${r.url ? `<div class="dim small"><a href="${esc(r.url)}" target="_blank" rel="noopener">open ↗</a></div>` : ''}</div>`;
    if (r.pts == null) {
      body = `${head}${run.call ? `<div class="chase">🎯 Called rank <b>${esc(run.call.rank)}</b> for ${run.call.stake}¢ — pays ${Math.round(run.call.stake * (m.calls?.[run.call.rank] || 1))}¢.</div>` : ''}${prompt}${isFight ? `<div class="formula" data-card aria-label="The rule"><div><span class="eyebrow">The rule</span> <b>Same subject, your wording.</b></div><div>Write the title you would have put on this. The higher grade takes the round; a level score stays with them.</div>${(r.keys || []).filter((k) => !/^[\d.,%]+$/.test(k)).length ? `<div class="dim small">Keep at least one of their words: ${r.keys.filter((k) => !/^[\d.,%]+$/.test(k)).map((k) => chip(esc(k))).join(' ')}</div>` : '<div class="dim small">Keep at least one word from their title (至少用上对方标题里的一个词).</div>'}</div>` : guide(r.type)}
        <div data-form="sprint">${run.timed ? `<div class="sprint-clock" aria-label="Time left"><div class="sprint-clock-bar"><i id="sprintbar"></i></div><span id="sprintclock" class="pts">…</span></div><div class="dim small">${Math.round(lim / 1000)} seconds per hook. The clock starts when the round appears.</div>` : ''}
        <label>${isFight ? 'Your title for the same subject' : 'Your hook — riff on it for your niche'}<textarea name="text" rows="3" data-keep="${k}" data-count="c" maxlength="320" placeholder="${isFight ? 'Beat their wording.' : 'Don\'t polish. Land the move.'}">${esc(keep(k, ''))}</textarea></label>
        <div class="bar"><span class="count" data-count-for="${k}" data-pb="skip"></span>${btn(run.photo?.live ? 'Submit the retake' : isFight ? 'Submit title' : 'Submit hook', 'sprintSubmit', '', 'primary')}${run.photo?.live ? btn('Keep my run as it is', 'sprintPhotoSkip', '', 'ghost small') : btn('Quit run', 'sprintQuit', '', 'ghost small')}</div></div>`;
    } else if (isFight) {
      body = `${head}<div class="result" aria-label="Round result" data-card><div class="result-head">${gradeBadge(r.grade, 'xl')}<div><div class="eyebrow">${r.won ? 'Round to you' : r.their && r.craft === r.their.score ? `Level, so it stays with ${esc(run.opp.name)}` : `Round to ${esc(run.opp.name)}`}</div><div class="score">${r.craft}<small> against ${r.their?.score ?? '–'}</small></div></div></div>
        ${fightRow(r, run.idx, run.opp.name, true)}
        ${r.late ? `<div class="sprint-break">${chip('over time — craft halved')}</div>` : ''}
        ${r.drill ? `<div class="dim small drillnote">Drill rule: only the first figure in a line counts. ${r.drill.figures.map((f) => `“${esc(f)}”`).join(', ')} neither helped nor hurt (${r.drill.full} with, ${r.drill.bare} without).</div>` : ''}<ul class="tips">${(r.tips || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
        ${whyScore(run, r)}
        <div class="bar">${btn('Next round →', 'sprintNext', '', 'primary big')}${r.text && r.text.length >= 6 ? (r.kept ? chip('in Idea Bank', 'ok') : btn('Keep in Idea Bank', 'sprintKeep', `data-i="${run.idx}"`, 'small')) : ''}</div>`;
    } else {
      const last = run.idx >= n - 1;
      body = `${head}${prompt}<div class="result" aria-label="Round result" data-card><div class="result-head">${gradeBadge(r.grade, 'xl')}<div><div class="eyebrow">+${r.pts} points</div><div class="score">${r.craft}<small> craft</small></div></div></div>
        <div class="dim">“${esc(r.text || '(blank)')}”</div>
        <div class="sprint-break">${chip(`craft ${r.craft}`)} ${chip(r.typeHit ? `${m.hookTypes[r.type]} landed +10${r.got && r.got !== r.type && m.hookTypes[r.got] ? ` (also reads as ${m.hookTypes[r.got]})` : ''}` : `${m.hookTypes[r.type]} missed${r.got ? ` — read as ${m.hookTypes[r.got] || r.got}` : ''}`, r.typeHit ? 'ok' : '')} ${run.timed ? chip(r.late ? 'over time — craft halved' : `speed +${r.speed}`, r.late ? '' : 'ok') : ''}</div>
        ${r.drill ? `<div class="dim small drillnote">Drill rule: only the first figure in a line counts. ${r.drill.figures.map((f) => `“${esc(f)}”`).join(', ')} neither helped nor hurt (${r.drill.full} with, ${r.drill.bare} without).</div>` : ''}<ul class="tips">${(r.tips || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
        ${whyScore(run, r)}
        ${ghostLine(run)}
        <div class="bar">${last ? '' : btn('Next round →', 'sprintNext', '', 'primary big')}${r.text && r.text.length >= 6 ? (r.kept ? chip('in Idea Bank', 'ok') : btn('Keep in Idea Bank', 'sprintKeep', `data-i="${run.idx}"`, 'small')) : ''}</div>`;
    }
  }
  return `<h1>Hook Sprint</h1>${tiles}<section class="panel sprint" aria-label="Sprint">${body}</section>`;
}

// Title Fight: one real creator's strongest recent titles against the player's wording on the same subjects.
const FIGHT_CLASS = { light: 'Lightweight', middle: 'Middleweight', heavy: 'Heavyweight' };
function fightRow(r, i, name, bare = false) {
  const m = G.meta; const th = r.their || {};
  return `<div class="variant fightrow" data-card>${bare ? '' : `<span class="pts">${r.won ? '●' : '✕'}</span>`}<span class="variant-text">${bare ? '' : `<span class="dim small">Round ${i + 1}${r.won ? ' · yours' : ' · theirs'}</span><br>`}<b>You ${r.craft ?? 0}</b> ${gradeBadge(r.grade)} ${r.text ? `“${esc(r.text)}”` : '<i class="dim">(blank)</i>'}${r.got && m.hookTypes[r.got] ? ` <span class="dim small">${esc(m.hookTypes[r.got])}</span>` : ''}<br><b>${esc(clip(name, 28))} ${th.score ?? '–'}</b> ${gradeBadge(th.grade)} “${esc(r.title)}”${th.type && m.hookTypes[th.type] ? ` <span class="dim small">${esc(m.hookTypes[th.type])}</span>` : ''}${r.url ? ` <a class="small" href="${esc(r.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}</span>${!bare && r.text && r.text.length >= 6 ? (r.kept ? chip('in Idea Bank', 'ok') : btn('Keep', 'sprintKeep', `data-i="${i}"`, 'small')) : ''}</div>`;
}
function fightPanel() {
  const { S } = G; const m = G.meta; const ui = G.ui.sprint; const lv = m.fight?.level || 4;
  if (!unlocked('fight')) return `<div class="dim small" aria-label="Title Fight locked">🔒 Title Fight: five rounds against one real creator's titles. Opens at Lv ${lv}.</div>`;
  const book = S.sprint?.fights || {}; const recs = Object.values(book); const beaten = recs.filter((x) => x.w > 0);
  const won = S.counters.fights_won || 0; const lost = (S.counters.fights || 0) - won;
  const record = recs.length ? `<div class="dim small">Your record: <b>${won}–${lost}</b>${beaten.length ? ` · out-titled: ${beaten.slice(-6).map((x) => esc(x.name)).join(', ')}${beaten.length > 6 ? ` and ${beaten.length - 6} more` : ''}` : ''}</div>` : '';
  const row = (o) => {
    const rec = book[o.key]; const purse = o.purse || m.fight?.purse?.[o.cls] || {}; const beat = rec && rec.w > 0;
    return `<div class="variant fightcard" data-card><span class="variant-text"><b>${esc(o.name)}</b> <span class="dim small">${esc(o.source)}</span> ${chip(FIGHT_CLASS[o.cls] || o.cls, o.cls === 'heavy' ? 'rare' : '')}<br><span class="dim small">${o.n < 5 ? `A short card: three rounds. Their strongest recent titles average ${o.avg} on this game's grader` : `Their five strongest recent titles average ${o.avg} on this game's grader`}${rec ? ` · you are ${rec.w}–${rec.l} against them (last: ${esc(rec.score || '')})` : ''}</span></span>${btn(`${rec && rec.lastWon === false ? 'Rematch' : beat ? 'Fight again' : 'Fight'} — ${beat ? Math.round((purse.coins || 0) / 2) : purse.coins}¢ purse`, 'sprintStart', `data-mode="fight" data-opp="${esc(o.key)}"`, o.cls === 'heavy' ? 'rare small' : 'primary small')}</div>`;
  };
  const card = ui.card;
  return `<div class="fight" data-card aria-label="Title Fight"><div class="eyebrow">🥊 Title Fight</div>
    <p class="help">Five rounds against one real creator in your niche. Each round shows one of their strongest recent titles and you write your own for the same subject. One grader reads both lines; the higher score takes the round and three rounds take the fight. It compares wording only: their views stay theirs.</p>
    ${record}${ui.cardError ? `<div class="note bad">${esc(ui.cardError)}</div>` : ''}
    ${ui.cardLoading ? '<div class="loading">Reading real channels for tonight\'s card…</div>' : card ? `${card.opps.map(row).join('')}<div class="bar">${card.pool > card.opps.length ? btn('Draw other names', 'fightCard', 'data-fresh="1"', 'ghost small') : ''}<span class="dim small">${card.pool} creator${card.pool === 1 ? '' : 's'} in your niche have a full card right now.</span></div>` : `<div class="bar">${btn('Show tonight\'s card', 'fightCard', '', 'primary small')}</div>`}</div>`;
}

// Tonight's circuit: three heats, each with its prize in sight, so a second and a third run have a reason.
function circuitPanel(after = false) {
  const { S } = G; const sp = S.sprint || {}; const cz = sp.circuit && sp.circuit.day === G.V.today ? sp.circuit : { mark: 0, heats: {} };
  const h = cz.heats || {}; const gOpen = unlocked('gauntlet');
  const row = (done, n, text, prize, hint) => `<li class="${done ? 'ok' : ''}">${done ? '✓' : '○'} <b>Heat ${n}</b> · ${text} <span class="prize">${prize}</span>${!done && hint ? ` <span class="dim small">${hint}</span>` : ''}</li>`;
  const left = [h.qualify, h.beat, h.long].filter((x) => !x).length;
  return `<div class="circuit" data-card aria-label="Tonight's circuit"><div class="eyebrow">🏁 Tonight's circuit${left ? ` · ${left} heat${left > 1 ? 's' : ''} left` : ' · cleared'}</div><ul class="locks">
    ${row(h.qualify, 1, 'finish a Sprint at rank B or better', '40¢', '')}
    ${row(h.beat, 2, cz.mark ? `beat tonight's mark of <b>${cz.mark}</b> in another Sprint` : 'run a second Sprint and beat your first', 'a pack', cz.mark ? (after ? 'Run it back.' : '') : 'Your first run tonight sets the mark.')}
    ${row(h.long, 3, 'finish a Gauntlet at rank B or better', 'a RARE pack', gOpen ? '' : 'The Gauntlet opens with a rank-A Sprint, or at level 8.')}
  </ul>${left ? '' : '<div class="dim small">All three heats done. A new circuit opens tomorrow.</div>'}</div>`;
}
// Every meter with the words that drove it, and one overrule per five rounds when the grader misread the line.
function whyScore(run, r) {
  if (!r.why || !r.dims || !Object.keys(r.dims).length) return '';
  const cls = (v) => 'dim-' + (v >= 80 ? 'hi' : v >= 60 ? 'mid' : 'lo');
  const allowed = Math.ceil(run.rounds.length / (G.meta.sprint.rounds || 5)); const left = allowed - (run.appeals || 0);
  const vals = Object.values(r.dims); const can = run.mode !== 'headliner' && !r.appeal && left > 0 && !r.late && r.w;
  const low = can ? Object.entries(r.dims).filter(([k, v]) => { const o = vals.reduce((n, x) => n + x, 0) - v; return v < o / Math.max(1, vals.length - 1) - 4; }) : [];
  return `<details class="whyscore" ${G.S.settings?.focus || r.appeal ? 'open' : ''}><summary>Why this score: each meter and the words behind it</summary>
    <div class="dims">${Object.entries(r.dims).map(([k, v]) => `${meter(k, v, 100, cls(v))}${r.appeal?.dim === k ? `<div class="why-line">overruled by you: the grader read ${r.appeal.was} (+${r.appeal.gain} points)</div>` : r.why[k] ? `<div class="why-line">${esc(r.why[k])}</div>` : ''}`).join('')}</div>
    ${low.length ? `<div class="appeal"><span class="dim small">The grader is a set of rules and it misreads lines. If it misread this one, overrule a meter (${left} left this run; the misread is kept on file):</span> ${low.map(([k, v]) => btn(`${k} was not ${v}`, 'sprintAppeal', `data-dim="${k}"`, 'small')).join('')}</div>` : r.appeal ? '' : can ? '' : (run.mode !== 'headliner' && left <= 0 ? '<div class="dim small">Overrule spent for this run.</div>' : '')}</details>`;
}
// Racing your own best run: where you stand against it after each round.
function ghostLine(run) {
  const g = G.S.sprint?.ghost; if (!g || !g.pts || run.mode === 'gauntlet' || run.mode === 'headliner' || run.rounds.length !== g.pts.length) return '';
  const upTo = run.idx; const sum = (a) => a.slice(0, upTo + 1).reduce((n, x) => n + (x || 0), 0);
  const me = sum(run.rounds.map((x) => x.pts)); const them = sum(g.pts); const d = me - them;
  return `<div class="ghost dim small" aria-label="Ghost of your best run">👻 Your best run (${g.total}) had <b>${them}</b> after round ${upTo + 1}. You have <b>${me}</b>: ${d === 0 ? 'dead level' : d > 0 ? `<span class="up">${d} ahead</span>` : `<span class="down">${-d} behind</span>`}.</div>`;
}

// The subject of a real post, short enough to sit inside a sentence: the first clause, cut at a word, never mid-word.
function subjectOf(title, zh) {
  let t = String(title || '').replace(/\s+/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/^[^\p{L}\p{N}“"'(]+/u, '').trim();
  if (zh) { const head = t.split(/[！!？?。，,：:｜|—~…]/).find((x) => [...x.trim()].length >= 5) || t; return [...head.trim()].slice(0, 18).join(''); }
  const lead = t.match(/^[^:—–|]{3,40}[:—–|]\s+(.{12,})$/); if (lead && lead[1].split(' ').length >= 3) t = lead[1];
  // a full stop only ends the clause when a space follows it: "PJ.2.1", "GPT-4.5" and "$1.2M" stay whole
  t = t.replace(/[“”"]/g, '’').replace(/^’|’(?=\s|$)/g, (q, i) => (i === 0 ? '‘' : '’')).replace(/(\s)’(?=\S)/g, '$1‘');
  const clause = t.split(/[.!?;](?=\s|$)| [—–|] /)[0].trim(); const words = (clause.split(' ').length >= 3 ? clause : t).split(' ');
  const out = words.slice(0, 9).join(' ').replace(/[,:;'"“”(]+$/, '');
  return `“${out}${words.length > 9 ? '…' : ''}”`;
}

// The ten moves, said the way a Chinese-language creator would say them, with examples from that internet.
const ZH_MOVES = {
  curiosity: { name: '留悬念', how: '先把事情摆出来，再指向一个你没说破的具体东西：“第17天发现一个没人提的问题”“只改了一个设置”。万能结尾（“原因很尴尬”“看到最后”）不加分。', example: '我连续30天只用一支防晒，第17天发现一个没人提的问题' },
  bold_claim: { name: '立旗', how: '用一个绝对的说法把话说死：唯一、最、所有、从不、没有人。', example: '这是油皮唯一不会翻车的底妆顺序' },
  story: { name: '讲经历', how: '从一个具体的时刻开始，第一人称、已经发生的事：“上周我…”“昨天在柜台…”“我删掉了…”。', example: '上周我在柜台试了8支粉底，回家卸妆的时候哭了' },
  number_list: { name: '数字清单', how: '开头给一个数和被数的东西：“5支粉底”“3个坑”“第3个绝了”。', example: '油皮平价粉底5支，第3支8小时不斑驳' },
  how_to: { name: '教程', how: '用“如何…”“怎么…”“我是怎么…”开头，或者直接承诺步骤、方法、教程。', example: '如何3步上底妆，油皮一整天不卡粉' },
  contrarian: { name: '反常识', how: '把一个大家都信的说法翻过来：“你不需要X”“X是智商税”“别再信X”“问题不在X，在Y”。', example: '你不需要妆前乳，油皮越叠越卡粉' },
  question: { name: '提问', how: '直接问出来，以问号结尾，或者用“为什么”“到底”“是不是”开头。', example: '为什么你的粉底一到下午就斑驳？' },
  result_first: { name: '先说结果', how: '先把结果用数字说出来：“30天从…到…”“省了一半”“涨了2000粉”。', example: '30天从烂脸到素颜敢出门，我只改了一件事' },
  callout: { name: '点名', how: '说清楚这条是给谁的：“如果你是…”“混油皮的姐妹”“预算有限的学生党”。', example: '如果你是混油皮又预算有限，这条是给你的' },
  warning: { name: '避坑', how: '立一块警示牌：千万别、别再、不要、避坑、踩雷。', example: '千万别在冬天这样上底妆，油皮也会起皮' },
};
// Tonight's Headliner: the panel on the Sprint screen, and the Marquee of lines that won one.
function headlinerPanel() {
  const { S, V } = G; const h = V.headliner; if (!h) return '';
  const wall = (S.marquee || []).length ? `<details class="marquee"><summary>Your Marquee — ${S.marquee.length} winning line${S.marquee.length > 1 ? 's' : ''}</summary>${S.marquee.slice(0, 20).map((w) => `<div class="marquee-row"><b>#${w.n}</b> “${esc(w.line)}” <span class="dim small">${esc(w.grade)} ${w.craft} · on “${esc(clip(w.title, 50))}” · ${ago(w.ts)}</span></div>`).join('')}</details>` : '';
  const prize = `+${h.reward.xp} XP · +${h.reward.coins}¢ · a rare pack · your line on the Marquee`;
  if (!h.open) return `<div class="headliner locked" data-card aria-label="Tonight's Headliner"><span class="eyebrow">🎤 Tonight's Headliner · locked</span><div>One real prompt, one take, ${Math.round(h.limitMs / 1000)} seconds, five locks. It opens when today's daily quests are done, or the moment you finish a Sprint at rank B or better today. <span class="dim small">Prize: ${prize}.</span></div>${wall}</div>`;
  if (h.won) return `<div class="headliner won" data-card aria-label="Tonight's Headliner"><span class="eyebrow">🎤 Tonight's Headliner · won</span><div>It is yours tonight. A new one opens tomorrow.</div>${wall}</div>`;
  if (h.left <= 0) return `<div class="headliner" data-card aria-label="Tonight's Headliner"><span class="eyebrow">🎤 Tonight's Headliner · closed</span><div>That was the last take for tonight. A new one opens tomorrow.</div>${wall}</div>`;
  return `<div class="headliner open" data-card aria-label="Tonight's Headliner"><span class="eyebrow">🎤 Tonight's Headliner · open</span><div><b>One real prompt. One take. ${Math.round(h.limitMs / 1000)} seconds.</b> Your hook has to grade A, land the move it is asked for, beat the clock and get through two more locks${h.locks ? '' : ' you only see when the curtain goes up'}.</div>${h.locks ? `<ul class="locks">${h.locks.map((t) => `<li>🔒 ${esc(t)}</li>`).join('')}</ul>${h.prompt ? `<div class="dim small">Tonight's prompt: “${esc(clip(h.prompt.title, 90))}”</div>` : ''}` : ''}<div class="dim small">Prize: ${prize}. ${h.tries ? (h.free ? `Take ${h.tries + 1} of 4 is free: the last one was a single lock short.` : `Take ${h.tries + 1} of 4 costs ${h.retry}¢. Same prompt, same locks. Miss by one and the next take is free.`) : 'The first take is free. A retake is the same prompt and the same locks, and costs coins unless you missed by one.'}</div><div class="bar">${btn(h.tries ? (h.free ? 'Another take — free' : `Another take — ${h.retry}¢`) : 'Step on stage', 'sprintStart', `data-mode="headliner"${h.tries && !h.free && S.coins < h.retry ? ' disabled' : ''}`, 'rare big')}</div>${wall}</div>`;
}

// ---------------- series ----------------
export function series() {
  const { S } = G; const m = G.meta; const ui = G.ui.series || (G.ui.series = {});
  const list = S.series || []; const mains = S.profile.mains.filter((p) => m.platforms[p]);
  const from = ui.fromPiece ? S.pieces.find((p) => p.id === ui.fromPiece) : null;
  const pf = keep('sr:platform', from?.platform || mains[0] || 'youtube'); const P = plat(pf);
  const order = [...mains, ...Object.keys(m.platforms).filter((p) => !mains.includes(p))];
  const form = `<section class="panel" aria-label="New series" data-form="series"><h2>${from ? `Start a series from “${esc(clip(from.topic, 50))}”` : 'Start a series'}</h2>
    <p class="help">A series is one repeatable idea: same premise, new episode each time. Audiences follow shows, not posts.</p>
    <div class="row3"><label>Series name<input name="name" data-keep="sr:name" value="${esc(keep('sr:name', ''))}" maxlength="60" placeholder="e.g. Worst Jokers Only"></label>
    ${from ? '<div></div><div></div>' : `<label>Platform<select name="platform" data-keep="sr:platform" data-rerender>${order.map((id) => `<option value="${id}" ${pf === id ? 'selected' : ''}>${esc(plat(id).name)}</option>`).join('')}</select></label>
    <label>Format<select name="kind" data-keep="sr:kind">${P.kinds.map((k) => `<option value="${k}" ${keep('sr:kind') === k ? 'selected' : ''}>${esc(m.kinds[k].name)}</option>`).join('')}</select></label>`}</div>
    <label>Premise — the rule every episode follows<input name="premise" data-keep="sr:premise" value="${esc(keep('sr:premise', ''))}" maxlength="200" placeholder="e.g. I try to win a run using only the cards everyone skips"></label>
    <div class="bar">${btn('Create series', 'seriesNew', '', 'primary')}${from ? btn('Cancel', 'seriesCancel', '', 'ghost small') : ''}</div></section>`;
  const one = (sr) => {
    const eps = sr.eps.map((id) => S.pieces.find((p) => p.id === id)).filter(Boolean);
    const open = S.pieces.filter((p) => p.seriesId === sr.id && !p.finishedAt);
    const plans = sr.plans.filter((x) => !x.used); const nextN = sr.eps.length + 1;
    return `<section class="panel series" aria-label="Series: ${esc(sr.name)}" data-card data-form="plan-${sr.id}">
      <h2>▤ ${esc(sr.name)} <span class="dim small">${platChip(sr.platform, sr.kind)} · ${sr.eps.length} episode${sr.eps.length === 1 ? '' : 's'}</span></h2>
      ${sr.premise ? `<div class="dim">${esc(sr.premise)}</div>` : ''}
      <div class="dim small">Episode ${nextN} pays +${20 + 10 * Math.min(nextN, 8)} bonus XP when you finish it${nextN % 3 === 0 ? ' — and drops a card pack' : `; every 3rd episode drops a card pack (next at Ep ${Math.ceil(nextN / 3) * 3})`}.</div>
      ${open.map((p) => `<div class="piece-row" data-card><div>${chip('in progress', 'src')} <b>${esc(clip(p.topic, 70))}</b></div><div class="piece-actions">${btn('Continue →', 'openPiece', `data-id="${p.id}"`, 'primary small')}</div></div>`).join('')}
      <div class="eyebrow">Episode board (${plans.length} planned)</div>
      ${plans.map((x) => `<div class="idea" data-card><span class="idea-text">${esc(x.text)}</span><span class="piece-actions">${btn('Start this episode →', 'seriesStart', `data-id="${sr.id}" data-plan="${x.id}"`, 'small primary')}${btn('✕', 'seriesUnplan', `data-id="${sr.id}" data-plan="${x.id}" aria-label="Remove planned episode"`, 'ghost small')}</span></div>`).join('') || '<div class="dim small">Nothing planned. Three working titles now saves three blank pages later.</div>'}
      <div class="inline"><input name="text" data-keep="plan:${sr.id}" value="${esc(keep(`plan:${sr.id}`, ''))}" maxlength="160" placeholder="Working title for a future episode…" aria-label="Plan an episode for ${esc(sr.name)}">${btn('Plan episode', 'seriesPlan', `data-id="${sr.id}"`, 'small')}${btn('Start a blank episode', 'seriesStart', `data-id="${sr.id}"`, 'small')}</div>
      ${eps.length ? `<details ${eps.length <= 4 ? 'open' : ''}><summary>Episodes so far</summary>${eps.map((p, i) => `<div class="cat">Ep ${i + 1} · ${btn(esc(clip(p.topic, 70)), 'openPiece', `data-id="${p.id}"`, 'link')} ${gradeBadge(p.craft?.grade)} <span class="dim small">${p.status === 'shipped' ? 'shipped' : 'in the Vault'}</span></div>`).join('')}</details>` : ''}
      <div class="bar">${btn('End this series', 'seriesDel', `data-id="${sr.id}"`, 'ghost small')}</div>
    </section>`;
  };
  return `<h1>Series</h1>${from || !list.length || ui.newOpen ? form : `<div class="bar">${btn('+ New series', 'seriesToggle', '', 'primary')}</div>`}${list.map(one).join('')}`;
}

// ---------------- scout ----------------
const ZH_ANGLES = ['「{trend}」刷屏了，做{niche}的人该怎么看？', '从{niche}的角度聊聊「{trend}」：三个没人提的点', '「{trend}」火了，但大家可能都理解错了', '如果你也关心{niche}，「{trend}」里只有这一点值得看', '借「{trend}」聊一个{niche}的老问题', '我用{niche}的思路拆了一下「{trend}」', '「{trend}」给{niche}新手的一个提醒', '「{trend}」之后，{niche}会有什么变化？', '关于「{trend}」，我想说点不一样的'];
export function scout() {
  const { S } = G; const ui = G.ui.scout; const m = G.meta;
  const nicheName = (m.niches.find((n) => n.id === S.profile.niche)?.name || 'your niche').split('&')[0].trim().toLowerCase();
  const head = String(S.profile.nicheLabel || '').split(/\s+(?:for|to|that|who|with|in|on|and|without|when|from)\s+|[,;:—–(]/i)[0].trim();
  const niche = head && head.split(/\s+/).length <= 3 ? head : nicheName;
  const item = (t) => {
    const open = ui.angleFor === t.id; const rOpen = ui.replyFor === t.id; const rr = rOpen ? (ui.replyRes || {})[t.id] : null;
    const logged = rr && (S.replies || []).find((x) => x.id === rr.id)?.posted;
    const zh = S.profile.lang === 'zh'; const videoish = ['video', 'short', 'carousel'].includes(plat(S.profile.mains[0]).kinds?.[0]);
    const tpl = (zh ? ZH_ANGLES : m.angles).filter((a) => videoish || !/60 seconds|Reacting to|60秒|reaction/i.test(a)); const at = ui.angleSeed % Math.max(1, tpl.length - 4);
    const angles = open ? tpl.slice(at, at + 5).map((a) => a.replaceAll('{trend}', t.kind === 'post' && t.author ? (zh ? `${t.author}这条动态` : `${t.author}’s post`) : subjectOf(t.title, zh)).replaceAll('{niche}', zh ? (S.profile.nicheLabel && [...S.profile.nicheLabel].length <= 6 && !/[和与、，,及跟]/.test(S.profile.nicheLabel) ? S.profile.nicheLabel : '我这个领域') : (S.profile.nicheLabel && S.profile.nicheLabel.split(/\s+/).length <= 4 && !/[,;:]/.test(S.profile.nicheLabel) ? S.profile.nicheLabel : `people into ${niche}`))) : [];
    return `<div class="trend ${open || rOpen ? 'open' : ''}" data-card>
      <div class="trend-head">${chip(t.sourceLabel, 'src')} <b>${esc(clip(t.title, 120))}</b>${t.metricValue != null ? ` <span class="dim small">${compact(t.metricValue)} ${esc(t.metricLabel || '')}</span>` : ''}${t.author || agoDays(t) ? ` <span class="dim small">${[t.author ? esc(t.author) : '', agoDays(t) ? esc(agoDays(t)) : ''].filter(Boolean).join(' · ')}</span>` : ''}</div>
      ${t.blurb ? `<div class="dim small">${esc(clip(t.blurb, 160))}</div>` : ''}
      <div class="piece-actions">${t.url ? `<a class="btn ghost small" href="${esc(t.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}${btn(open ? 'Close' : 'Angle it', 'angle', `data-id="${t.id}"`, 'small' + (open ? '' : ' primary'))}${btn(rOpen ? 'Close' : 'Reply drill', 'replyOpen', `data-id="${t.id}"`, 'small')}</div>
      ${rOpen ? `<div class="angle" data-form="reply"><div class="eyebrow">Reply drill — the reply you would leave under this</div>
        <p class="help small">A useful reply under a bigger account is how a small one gets seen. Read the post first, then add one thing it did not say: a number you measured, a case where it fails, your own example, or the question it leaves open. No links, no “great post”.</p>
        <label>Your reply<textarea name="text" rows="3" maxlength="1200" data-keep="reply:${t.id}" placeholder="${zh ? '写一句原帖没说的…' : 'One thing the post did not say…'}">${esc(keep(`reply:${t.id}`))}</textarea></label>
        <div class="bar">${btn(rr ? 'Grade the rewrite' : 'Grade reply', 'replyScore', `data-id="${t.id}"`, 'primary small')}${t.url ? `<a class="btn ghost small" href="${esc(t.url)}" target="_blank" rel="noopener">Read the post ↗</a>` : ''}${rr && t.url && rr.grade !== 'D' ? (logged ? chip('logged as a real comment ✓', 'ok') : btn('I posted it — log it', 'replyPosted', `data-rid="${rr.id}"`, 'small')) : ''}</div>
        ${rr ? resultPanel(rr, 'Reply') : ''}</div>` : ''}
      ${open ? `<div class="angle" data-form="angle"><div class="eyebrow">Pick a starting angle, then make it yours</div>${angles.map((a) => `<button type="button" class="chipbtn" data-act="angleUse" data-text="${esc(a)}">${esc(clip(a, 120))}</button>`).join('')}
        <label>Your angle<textarea name="text" rows="2" maxlength="280" data-keep="angle:${t.id}">${esc(keep(`angle:${t.id}`))}</textarea></label>
        <div class="bar">${btn('Save angle to Idea Bank', 'angleSave', `data-id="${t.id}"`, 'primary small')}${btn('Start a piece from it now', 'anglePiece', `data-id="${t.id}"`, 'small')}</div></div>` : ''}
    </div>`;
  };
  return `<h1>Scout</h1>
  <p class="help">What the real internet is talking about right now. Find something your audience would care about, then find <i>your</i> angle on it.</p>
  <section class="panel" aria-label="Demand radar" data-form="suggest"><h2>Demand radar</h2>
    <p class="help">Type a topic. See what real people actually type into search — in their words.</p>
    <div class="inline"><input name="q" data-keep="sg:q" value="${esc(keep('sg:q'))}" placeholder="e.g. sourdough" aria-label="Topic" maxlength="80"><select name="platform" data-keep="sg:platform" aria-label="Search engine"><option value="youtube" ${keep('sg:platform', 'youtube') === 'youtube' ? 'selected' : ''}>YouTube search</option><option value="google" ${keep('sg:platform') === 'google' ? 'selected' : ''}>Google search</option><option value="bilibili" ${keep('sg:platform') === 'bilibili' ? 'selected' : ''}>Bilibili 搜索</option></select>${btn(ui.suggesting ? 'Pinging…' : 'Ping', 'suggest', ui.suggesting ? 'disabled' : '', 'primary small')}</div>
    ${ui.suggestions ? `<div class="suggestions" aria-label="Real searches">${ui.suggestions.length ? ui.suggestions.map((s) => `<div class="sugg"><span>${esc(s)}</span>${G.S.ideas.some((i) => i.text.toLowerCase() === s.toLowerCase()) ? chip('saved ✓', 'ok') : btn('Save as idea', 'suggSave', `data-text="${esc(s)}"`, 'small')}</div>`).join('') : '<div class="dim">No suggestions came back for that. Try a broader word.</div>'}</div>` : ''}
  </section>
  <section class="panel" aria-label="Trend radar"><h2>Trend radar</h2>
    <div class="bar">${btn(ui.loading ? 'Scanning…' : '⟳ Rescan', 'scoutLoad', ui.loading ? 'disabled' : '', 'small')}<span class="dim small">${ui.at ? `Scanned ${ago(ui.at)} · live from the real web, your niche first` : ''}</span></div>
    ${ui.error ? `<div class="note bad">${esc(ui.error)}</div>` : ''}
    ${ui.loading && !ui.items ? '<div class="loading">Scanning the live internet…</div>' : ''}
    ${(() => { const shown = (ui.items || []).slice(0, ui.more ? 40 : 14); const own = shown.filter((t) => !t.general); const wide = shown.filter((t) => t.general);
      return `${own.length ? `<div class="eyebrow">In ${esc(nicheName)}</div>${own.map(item).join('')}` : (shown.length ? `<div class="dim small">Nothing niche-specific came back this scan — these are the general boards.</div>` : '')}${wide.length ? `<div class="eyebrow wide-head">The wider internet today <span class="dim">— not your niche; use it only if you can find an honest bridge</span></div>${wide.map(item).join('')}` : ''}`; })()}
    ${ui.partial ? '<div class="dim small">Still pulling more sources — this list fills in by itself.</div>' : ''}
    ${ui.items && !ui.items.length && !ui.loading && !ui.error ? '<div class="dim">Nothing came back just now. Rescan in a moment.</div>' : ''}
    ${ui.items && ui.items.length > 14 && !ui.more ? `<div class="bar">${btn(`Show ${ui.items.length - 14} more`, 'scoutMore', '', 'small')}</div>` : ''}
  </section>`;
}

// ---------------- teardown ----------------
// X-ray: for a real essay, call its length first, then read how it is built (sections, paragraph sizes, first figure, first and last line).
function xrayBlock(t, ui) {
  if (!/^https:\/\/[^/]+\/p\/[\w-]+\/?$/.test(t.url || '') || !/substack/i.test(`${t.source || ''} ${t.sourceLabel || ''}`)) return '';
  const x = ui.xray; const B = G.meta.xrayBuckets || [];
  if (!x) return `<div class="xray" data-card aria-label="X-ray"><div class="eyebrow">X-ray · how is this essay built?</div><div>Before you look: how long do you think it is?</div><div class="types">${B.map((b) => `<button type="button" class="chipbtn" data-act="tdXray" data-guess="${b.id}">${esc(b.label)}</button>`).join('')}</div><div class="dim small">Then you get its skeleton: sections, paragraph sizes, where the first figure lands, the first and last line. A right call pays double.</div></div>`;
  if (x.loading) return '<div class="xray" data-card aria-label="X-ray"><div class="loading">Reading the essay…</div></div>';
  if (x.error) return `<div class="xray" data-card aria-label="X-ray"><div class="note bad">${esc(x.error)}</div></div>`;
  const k = x.sk; const mine = B.find((b) => b.id === x.guess)?.label; const real = B.find((b) => b.id === x.verdict?.bucket)?.label;
  const top = Math.max(...k.sections.map((s2) => s2.words), 1);
  return `<div class="xray on" data-card aria-label="X-ray"><div class="eyebrow">X-ray · the skeleton</div>
    <div class="gut-verdict ${x.verdict?.right ? 'ok' : 'bad'}" role="status">${x.verdict?.right ? `✓ Right: ${esc(real || '')}` : `✗ You said ${esc(mine || '?')}; it is ${esc(real || '')}`} — ${num(k.words)} words, about ${k.readMin} min to read</div>
    <div class="xray-facts">${[`${k.paragraphs} paragraphs`, `median ${k.medianPara} words, longest ${k.longestPara}`, k.subheads ? `${k.subheads} subheads` : 'no subheads', `${k.figures} exact figure${k.figures === 1 ? '' : 's'}${k.firstFigurePct != null ? ` (first one ${k.firstFigurePct}% of the way in)` : ''}`, `${k.images} image${k.images === 1 ? '' : 's'}`, `${k.links} links`, k.quotes ? `${k.quotes} block quotes` : '', k.questions ? `${k.questions} questions asked` : ''].filter(Boolean).map((f) => `<span>${esc(f)}</span>`).join('')}</div>
    ${k.opening ? `<div class="xray-line"><span class="eyebrow">Opens</span> “${esc(k.opening)}”</div>` : ''}
    ${k.sections.length > 1 ? `<table class="board xray-outline"><thead><tr><th>Section</th><th>Words</th><th>Share of the piece</th></tr></thead><tbody>${k.sections.map((s2) => `<tr><td>${s2.heading ? esc(s2.heading) : '<span class="dim">(before the first subhead)</span>'}</td><td>${num(s2.words)}</td><td><div class="xray-bar"><i style="width:${Math.round((s2.words / top) * 100)}%"></i></div> <span class="dim small">${Math.round((s2.words / k.words) * 100)}%</span></td></tr>`).join('')}</tbody></table>` : '<div class="dim small">One unbroken run: no subheads at all.</div>'}
    ${k.closing ? `<div class="xray-line"><span class="eyebrow">Closes</span> “${esc(k.closing)}”</div>` : ''}
    <div class="dim small">Facts about the structure, read from the public essay. Use them in step 2: what does the shape do for the reader?</div></div>`;
}
export function teardown() {
  const { S } = G; const ui = G.ui.teardown; const m = G.meta;
  if (ui.item) {
    const t = ui.item;
    return `<div class="crumbs">${btn('← All hits', 'tdClose', '', 'link')}</div><h1>Teardown</h1>
    <section class="panel td" aria-label="The hit" data-form="teardown">
      <div class="td-hit" data-card>${chip(t.sourceLabel || t.source || 'web', 'src')} ${t.metricValue != null && t.metricValue !== '' ? `<span class="td-metric">${compact(Number(t.metricValue))} ${esc(t.metricLabel || '')}</span>` : ''}<div class="td-title">“${esc(t.title)}”</div>${t.author || agoDays(t) ? `<div class="dim small">${[t.author ? `by ${esc(t.author)}` : '', agoDays(t) ? `posted ${esc(agoDays(t))}` : '', t.evergreen ? 'an all-time hit, so it has had years to collect views' : ''].filter(Boolean).join(' · ')}</div>` : ''}${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">Open the original ↗</a>` : ''}</div>
      ${xrayBlock(t, ui)}
      <h3>1 · What kind of hook is this?</h3>
      <div class="types">${Object.entries(m.hookTypes).map(([id, name]) => `<button type="button" class="chipbtn ${ui.hookType === id ? 'on' : ''}" data-act="tdType" data-type="${id}" aria-pressed="${ui.hookType === id}">${esc(name)}</button>`).join('')}</div>
      ${ui.hookType ? `<div class="dim small">The Lab's read: <b>${esc(m.hookTypes[t.labRead] || '—')}</b>. ${t.labRead === ui.hookType ? 'You agree.' : 'You see it differently — hooks often blend types, and your read counts.'}</div>` : ''}
      <h3>2 · Why did it work?</h3>
      <label class="sr">Why it works<textarea name="why" rows="3" maxlength="1200" data-keep="td:why" placeholder="What does it promise? What does it withhold? Who is it for? Be specific.">${esc(keep('td:why'))}</textarea></label>
      <h3>3 · Steal the structure — write it for <i>your</i> niche</h3>
      <label class="sr">Your version<textarea name="remix" rows="2" maxlength="300" data-keep="td:remix" placeholder="Same skeleton, your topic. This goes straight into your Idea Bank.">${esc(keep('td:remix'))}</textarea></label>
      <div class="bar">${btn('Submit teardown', 'tdSubmit', '', 'primary')}</div>
    </section>`;
  }
  const L = ui.last; const rs = L?.remixScore; const fb = L?.feedback;
  const lastPanel = L ? `<section class="panel td-fb" aria-label="Teardown feedback" data-card><h2>Teardown filed${fb?.grade ? ` — ${esc(fb.grade)}${fb.score != null ? ` · ${fb.score}/100` : ''}` : ''}</h2>
    <div class="dim small">The hit: “${esc(clip(L.title, 110))}”</div>
    ${fb?.lines?.length ? `<ul class="tips">${fb.lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="hookline">${gradeBadge(rs?.grade)} <span>Your version: “${esc(L.remix)}”</span> <span class="dim small">${rs?.score ?? ''} — the grade the Hook Lab would give this line</span></div>
    ${rs?.tips?.length ? `<ul class="tips">${rs.tips.slice(0, 2).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${L.card ? `<div class="dim small">Card drop: <b>${esc(L.card.name)}</b> (${esc(L.card.rarity)})</div>` : ''}
    <div class="bar"><span class="dim small">Saved to your Idea Bank as a ready-made hook.</span>${btn('Next hit', 'tdDismiss', '', 'small primary')}</div></section>` : '';
  return `<h1>Teardown Lab</h1>
  <p class="help">Real hits, pulled live. Pick one, work out why it worked, then steal the structure — never the sentence.</p>
  ${lastPanel}
  <section class="panel" aria-label="Bring your own" data-form="tdUrl"><h2>Bring your own</h2>
    <div class="inline"><input name="url" data-keep="td:url" value="${esc(keep('td:url'))}" placeholder="Paste a link to a post that stopped your scroll (YouTube, Bluesky, Bilibili, X, TikTok, Substack, Medium)" aria-label="Post URL">${btn(ui.fetching ? 'Fetching…' : 'Fetch', 'tdFetch', ui.fetching ? 'disabled' : '', 'small primary')}</div>
    <div class="inline"><input name="title" data-keep="td:manual" value="${esc(keep('td:manual'))}" placeholder="…or type the hook / title you saw" aria-label="Hook text" maxlength="300">${btn('Tear this down', 'tdManual', '', 'small')}</div>
    ${ui.fetchError ? `<div class="note bad">${esc(ui.fetchError)}</div>` : ''}
  </section>
  <section class="panel" aria-label="Live hits"><h2>Live hits</h2>
    <div class="bar">${btn(ui.loading ? 'Loading…' : '⟳ Refresh', 'tdLoad', ui.loading ? 'disabled' : '', 'small')}</div>
    ${ui.error ? `<div class="note bad">${esc(ui.error)}</div>` : ''}${ui.loading && !ui.hits ? '<div class="loading">Fetching real hits…</div>' : ''}${ui.partial ? '<div class="dim small">Still pulling more sources — this list fills in by itself.</div>' : ''}${ui.hits && !ui.hits.length && !ui.loading && !ui.error && !ui.partial ? '<div class="dim">No live hits came back just now. Refresh in a moment, or bring your own above.</div>' : ''}
    ${(ui.hits || []).slice(0, ui.more ? 30 : 12).map((t, i) => `<div class="trend" data-card><div class="trend-head">${chip(t.sourceLabel, 'src')} <b>${esc(clip(t.title, 130))}</b> <span class="dim small">${compact(t.metricValue)} ${esc(t.metricLabel || '')}${t.author ? ` · ${esc(t.author)}` : ''}${agoDays(t) ? ` · ${esc(agoDays(t))}` : ''}${t.evergreen ? ' · all-time hit' : ''}</span></div><div class="piece-actions">${t.url ? `<a class="btn ghost small" href="${esc(t.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}${btn('Tear down', 'tdOpen', `data-i="${i}"`, 'primary small')}</div></div>`).join('')}
    ${ui.hits && ui.hits.length > 12 && !ui.more ? `<div class="bar">${btn('Show more', 'tdMore', '', 'small')}</div>` : ''}
  </section>
  ${S.teardowns.length ? `<section class="panel" aria-label="Your teardowns"><h2>Your teardowns (${S.teardowns.length})</h2>${S.teardowns.slice(0, 8).map((t) => `<div class="cat" data-card><b>“${esc(clip(t.title, 80))}”</b> ${chip(m.hookTypes[t.hookType] || t.hookType)} <div class="dim small">${esc(clip(t.why, 140))}</div><div class="small">Your version: “${esc(t.remix)}” ${gradeBadge(t.remixGrade)}</div></div>`).join('')}</section>` : ''}`;
}

// ---------------- cards ----------------
export function cardFace(c, owned, count) {
  if (!owned) return `<div class="card locked rarity-${c.rarity}" data-card aria-label="Locked ${c.rarity} card"><div class="card-rarity">${esc(G.meta.rarity[c.rarity]?.label || c.rarity)}</div><div class="card-name">???</div><div class="dim small">${c.deck === 'intel' ? esc(c.platform === 'general' ? 'General intel' : plat(c.platform).name) : c.deck === 'hook' ? esc(G.meta.hookTypes[c.type] || '') : 'Format'}</div></div>`;
  const isNew = G.S.newCards.includes(c.id);
  let body = '';
  if (c.deck === 'hook') body = `<div class="card-line"><span class="eyebrow">Template</span>${esc(c.template)}</div><div class="card-line"><span class="eyebrow">Example</span>${esc(c.example)}</div><div class="dim small">${esc(c.why)}</div>`;
  else if (c.deck === 'format') body = `<ol>${c.structure.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div class="card-line"><span class="eyebrow">Example</span>${esc(c.example)}</div><div class="dim small">${esc(c.why)}</div>`;
  else body = `<div class="card-line">${esc(c.tip)}</div><div class="card-line"><span class="eyebrow">Do this</span>${esc(c.action)}</div>`;
  const sub = c.deck === 'intel' ? (c.platform === 'general' ? 'General' : plat(c.platform).name) : c.deck === 'hook' ? (G.meta.hookTypes[c.type] || c.type) : `Format · effort ${'●'.repeat(c.effort || 1)}`;
  return `<div class="card rarity-${c.rarity} ${isNew ? 'new' : ''}" data-card aria-label="${esc(c.name)} (${c.rarity})"><div class="card-rarity">${esc(G.meta.rarity[c.rarity]?.label || c.rarity)}${isNew ? ' · NEW' : ''}${count > 1 ? ` · ×${count}` : ''}</div><div class="card-name">${esc(c.name)}</div><div class="card-sub">${esc(sub)}</div>${body}</div>`;
}
export function cards() {
  const { S } = G; const m = G.meta; const tab = G.ui.cards.tab;
  const decks = { hook: 'Hook formulas', format: 'Formats', intel: 'Algorithm intel' };
  const all = m.cards.filter((c) => c.deck === tab);
  const ownedN = (d) => m.cards.filter((c) => c.deck === d && S.cards[c.id]).length;
  const totalOwned = Object.keys(S.cards).length;
  const rank = { legendary: 0, epic: 1, rare: 2, common: 3 };
  const sorted = [...all].sort((a, b) => (S.cards[b.id] ? 1 : 0) - (S.cards[a.id] ? 1 : 0) || rank[a.rarity] - rank[b.rarity]);
  const owned = sorted.filter((c) => S.cards[c.id]); const missing = sorted.filter((c) => !S.cards[c.id]);
  // sets: the hook formulas of one move; three is a trio, all of them a full set
  const setRows = Object.keys(m.hookTypes).map((t) => { const cs = m.cards.filter((c) => c.deck === 'hook' && c.type === t && (S.profile.lang === 'zh' || (c.lang || 'en') !== 'zh')); const have = cs.filter((c) => S.cards[c.id]).length; const stage = (S.sets || {})[t] || 0; return { t, have, total: cs.length, stage }; }).filter((x) => x.total);
  const nearest = [...setRows].filter((x) => x.stage < 2).sort((a, b) => (a.stage === 0 ? Math.max(0, 3 - a.have) : a.total - a.have) - (b.stage === 0 ? Math.max(0, 3 - b.have) : b.total - b.have))[0];
  const setsPanel = tab === 'hook' && setRows.length ? `<section class="panel sets" aria-label="Sets"><h2>Sets</h2><p class="help">Three formulas of one move is a <b>trio</b> (${m.setRewards?.trio?.coins || 40}¢). Every formula of a move is a <b>full set</b> (${m.setRewards?.full?.coins || 100}¢ and a pack).${nearest ? ` Closest: <b>${esc(m.hookTypes[nearest.t])}</b>, ${nearest.stage === 0 ? `${Math.max(0, 3 - nearest.have)} card${3 - nearest.have === 1 ? '' : 's'} from a trio` : `${nearest.total - nearest.have} from the full set`}.` : ''}</p>
    <div class="set-grid">${setRows.map((x) => `<div class="set ${x.stage === 2 ? 'full' : x.stage === 1 ? 'trio' : ''}" data-card><b>${esc(m.hookTypes[x.t])}</b> <span class="dim small">${x.have}/${x.total}</span><div class="pips">${Array.from({ length: x.total }, (_, i) => `<i class="${i < x.have ? 'on' : ''}${i === 2 ? ' mark' : ''}"></i>`).join('')}</div><div class="dim small">${x.stage === 2 ? 'full set ✓' : x.stage === 1 ? `trio ✓ · ${x.total - x.have} to the full set` : `${Math.max(0, 3 - x.have)} to a trio`}</div></div>`).join('')}</div></section>` : '';
  return `<h1>Cards</h1>
  <p class="help">Collectibles that are actually useful: equip hook formulas in the Hook Lab, structure cards when you start a piece, and intel shows up in your pre-flight.</p>
  <section class="panel packs" aria-label="Packs">
    <div class="packline"><div><b>${S.packs}</b> pack${S.packs === 1 ? '' : 's'} · <b>${S.rarePacks}</b> rare pack${S.rarePacks === 1 ? '' : 's'}</div>
    ${S.packs > 0 ? btn('Open a pack', 'openPack', '', 'primary big') : ''}${S.rarePacks > 0 ? btn('Open a RARE pack', 'openPack', 'data-rare="1"', 'primary big rare') : ''}
    ${S.packs + S.rarePacks === 0 ? `<span class="dim">No packs right now. They drop from quests, level-ups, chests, Gut Check streaks and real ships${unlocked('shop') ? ' — or buy one in the Shop' : ''}.</span>` : ''}</div>
    ${meter('Collection', totalOwned, m.cards.length, 'xp')}
  </section>
  <nav class="tabs" aria-label="Decks">${Object.entries(decks).map(([id, name]) => `<button type="button" class="tab ${tab === id ? 'active' : ''}" data-act="cardsTab" data-tab="${id}"${tab === id ? ' aria-current="true"' : ''}>${name} ${ownedN(id)}/${m.cards.filter((c) => c.deck === id).length}</button>`).join('')}</nav>
  ${owned.length ? '' : '<p class="dim">Nothing from this deck yet. Open a pack: every card is a formula, a structure or a platform fact you can use in the Studio.</p>'}
  ${setsPanel}
  <section class="card-grid" aria-label="${decks[tab]}">${[...owned, ...missing.slice(0, 3)].map((c) => cardFace(c, !!S.cards[c.id], S.cards[c.id])).join('')}</section>
  ${missing.length > 3 ? `<p class="dim small">…and ${missing.length - 3} more still to find in this deck (${['legendary', 'epic', 'rare', 'common'].map((r) => [r, missing.slice(3).filter((c) => c.rarity === r).length]).filter(([, n]) => n).map(([r, n]) => `${n} ${r}`).join(' · ')}).</p>` : ''}`;
}

// ---------------- shop ----------------
export function shop() {
  const { S } = G; const m = G.meta;
  return `<h1>Shop</h1>
  <p class="help">You have <b>¢ ${num(S.coins)}</b>. Coins come from quests, bounties, trophies and duplicate cards — never from real money.</p>
  ${(() => { const h = G.V.headliner; return h && unlocked('sprint') && !h.won && h.left > 0 && !h.free ? `<div class="note" role="note">🎤 Tonight's Headliner: ${h.tries ? 'another take' : 'a retake, if the first one misses,'} costs <b>${h.retry}¢</b>. ${S.coins < h.retry ? `You are ${h.retry - S.coins}¢ short of one right now.` : `Keep ${h.retry}¢ back if you plan to go for it.`}</div>` : ''; })()}
  <section class="panel" aria-label="Items"><h2>Supplies</h2><div class="shop-grid">${m.shop.map((i) => `<div class="shop-item" data-card><b>${esc(i.name)}</b><div class="dim small">${esc(i.blurb)}${i.id === 'freeze' ? ` You hold ${S.streak.freezes}.` : ''}</div>${btn(`Buy · ¢ ${i.price}`, 'buy', `data-item="${i.id}" ${S.coins < i.price ? 'disabled' : ''}`, 'primary small')}</div>`).join('')}</div></section>
  ${(G.V.loot?.market || []).length ? `<section class="panel" aria-label="Card counter"><h2>Card counter — today's three</h2><p class="help">Formulas you do not own, picked to finish the sets you are closest to. New stock tomorrow. A trio pays ${m.setRewards?.trio?.coins || 40}¢, a full set ${m.setRewards?.full?.coins || 100}¢ and a pack.</p><div class="shop-grid">${G.V.loot.market.map((o) => { const c = card(o.id); if (!c) return ''; const left = o.set ? (o.set.stage < 1 ? Math.max(0, Math.min(3, o.set.total) - o.set.have) : o.set.total - o.set.have) : 0;
    return `<div class="shop-item" data-card>${cardFace(c, true, 1)}<div class="dim small">${esc(m.hookTypes[o.type] || '')} set: ${o.set ? `${o.set.have}/${o.set.total}` : ''}${!o.bought && left === 1 ? ` · <b>this one ${o.set.stage < 1 ? 'makes the trio' : 'completes the set'}</b>` : ''}</div>${o.bought ? chip('in your binder', 'ok') : btn(`Buy · ¢ ${o.price}`, 'marketBuy', `data-id="${o.id}" ${S.coins < o.price ? 'disabled' : ''}`, 'primary small')}</div>`; }).join('')}</div></section>` : ''}
  <section class="panel" aria-label="Themes"><h2>CreatorOS themes</h2><div class="shop-grid">${m.themes.map((t) => { const own = S.shop.themes.includes(t.id); const on = S.shop.theme === t.id;
    return `<div class="shop-item theme-swatch" data-card data-theme-preview="${t.id}"><b>${esc(t.name)}</b><div class="dim small">${esc(t.blurb)}</div>${on ? chip('in use', 'ok') : own ? btn('Use', 'theme', `data-id="${t.id}"`, 'small') : btn(`Buy · ¢ ${t.price}`, 'buy', `data-item="${t.id}" ${S.coins < t.price ? 'disabled' : ''}`, 'primary small')}</div>`; }).join('')}</div></section>`;
}

// ---------------- inbox ----------------
export function inbox() {
  const { S } = G;
  return `<h1>Inbox</h1><div class="bar">${btn(S.settings.quietMo ? 'Quiet Mo is on — let Mo talk again' : 'Too chatty? Quiet Mo (milestones only)', 'quietMo', `data-on="${S.settings.quietMo ? 0 : 1}"`, 'small')}<span class="dim small">${S.settings.quietMo ? 'Mo only speaks at unlocks, level-ups, streak changes and real results.' : 'Mo comments at most every couple of minutes.'}</span></div><section class="panel chat" aria-label="Messages">${[...S.inbox].reverse().slice(0, 60).map((m) => `<div class="msg ${m.from} ${m.letter ? 'letter' : ''}" data-card><div class="msg-from">${m.from === 'algo' ? 'the algorithm' : 'Mo'}${m.gift ? ' · envelope' : ''} <span class="dim">${ago(m.ts)}</span></div><div class="bubble">${esc(m.text)}${m.gift ? `<div class="bar">${m.claimed ? `<span class="dim small">Opened: ${esc(rewardText(m.gift))}</span>` : btn(`Open the envelope (${rewardText(m.gift)})`, 'claimEnvelope', `data-id="${m.id}"`, 'small primary')}</div>` : ''}</div></div>`).join('') || '<div class="dim">Quiet in here.</div>'}</section>`;
}

// Channel audit helpers: a craft grade next to the real number for posts that already exist.
function auditChip(c) { const a = G.V.audit?.[c.url]; return a ? `<span class="audit-g g-${a.g}" title="Hook craft ${a.s}/100 · ${esc(G.meta.hookTypes[a.t] || 'Plain statement')}">${a.g}</span> ` : ''; }
// A rival's title is not homework to grade. Show the move it makes; a plain title on a big channel is a fact about
// the channel (it wins on topic, face and audience), not a mistake.
function rivalChip(c) { const a = G.V.audit?.[c.url]; if (!a) return ''; const t = G.meta.hookTypes[a.t] || 'Plain statement'; return `<span class="chip rival-move" title="${esc(a.why || 'The Lab reads the wording only: it cannot see the topic, the thumbnail or the audience.')}">${esc(a.s >= 68 ? t : a.t && a.t !== 'plain' ? t : 'names the topic')}</span> `; }
function auditSummary(list, rival = false) {
  if (rival) {
    const rows = (list || []).map((c) => G.V.audit?.[c.url]).filter(Boolean); if (!rows.length) return '';
    const plain = rows.filter((a) => a.s < 68).length; const moves = {}; for (const a of rows) if (a.s >= 68 && a.t && a.t !== 'plain') moves[a.t] = (moves[a.t] || 0) + 1;
    const top = Object.entries(moves).sort((x, y) => y[1] - x[1])[0];
    return `<div class="dim small">${plain >= rows.length * 0.6 ? `${plain} of ${rows.length} titles just name the topic. This channel wins on subject, face and an audience that already shows up — wording is not what carries it, so there is little to copy from the titles. Look at what they choose to cover.` : top ? `The move this channel leans on most: <b>${esc(G.meta.hookTypes[top[0]] || top[0])}</b> (${top[1]} of ${rows.length}). Tear one down to borrow the shape.` : 'A mix of moves and plain titles. Tear one down to see what carries it.'} The Lab reads wording only; it cannot see the topic's pull, the thumbnail or the audience.</div>`;
  }

  const rows = (list || []).map((c) => ({ a: G.V.audit?.[c.url], v: c.stats?.views ?? c.stats?.likes })).filter((r) => r.a && typeof r.v === 'number');
  if (rows.length < 6) return '<div class="dim small">Each title gets the same craft check your Studio hooks do. With six or more posts that have public numbers, the pattern shows up here.</div>';
  const hi = rows.filter((r) => r.a.s >= 68); const lo = rows.filter((r) => r.a.s < 68); const med = (xs) => { const s = xs.map((r) => r.v).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  if (hi.length < 2 || lo.length < 2) return `<div class="dim small">${hi.length < 2 ? 'Almost none of these titles reach grade B — that is the cheapest thing to fix on the next one.' : 'Nearly every title here is B or better. The titles are not the bottleneck.'}</div>`;
  const mh = med(hi), ml = med(lo); const word = rows[0] && (list.find((c) => c.stats?.views != null) ? 'views' : 'likes');
  const ratio = ml > 0 ? mh / ml : 0;
  return `<div class="dim small">Titles graded B or better: median <b>${compact(mh)}</b> ${word} (${hi.length} posts). Below B: median <b>${compact(ml)}</b> (${lo.length} posts).${ratio >= 1.3 ? ` The stronger titles did ${ratio.toFixed(1)}× better here.` : ratio > 0 && ratio <= 0.77 ? ' Here the lower-graded titles did better — topic, timing and thumbnail are outweighing the title.' : ' No clear gap: on this channel the title is not what separates hits from misses.'} A small sample, so treat it as a hint.</div>`;
}

// The next rungs of the streak ladder, so "come back tomorrow" has a price tag on it.
function streakStrip() {
  const { S, V } = G; const cur = S.streak.current || 0; const ladder = V.streakLadder || [];
  const upcoming = ladder.filter((r) => r.day > cur).slice(0, 3); if (!upcoming.length) return '';
  const safe = S.streak.lastDay === V.today;
  return `<div class="streak-strip" aria-label="Streak rewards">${upcoming.map((r) => `<span class="rung${r.day === cur + 1 ? ' next' : ''}"><b>Day ${r.day}</b> ${esc(rewardText(r.reward))}</span>`).join('')}</div>${safe && upcoming[0].day === cur + 1 ? `<div class="dim small">Come back tomorrow for the day-${cur + 1} reward.</div>` : ''}`;
}

// ---------------- profile ----------------
function craftAnalytics() {
  const { S } = G; const m = G.meta; const L = S.log || {}; const hooks = L.hooks || []; const drafts = L.drafts || [];
  if (hooks.length < 3) return '<div class="dim small">Write a few more hooks and your patterns show up here.</div>';
  const by = {}; for (const h of hooks) { const b = (by[h.t || 'plain'] ||= { n: 0, sum: 0 }); b.n++; b.sum += h.s; }
  const rows = Object.entries(by).map(([t, b]) => ({ t, n: b.n, avg: Math.round(b.sum / b.n) })).sort((a, b) => b.avg - a.avg);
  const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + x.s, 0) / xs.length) : null);
  const recent = avg(hooks.slice(-10)); const prev = hooks.slice(-20, -10); const before = prev.length >= 5 ? avg(prev) : null;
  const best = rows.find((r) => r.n >= 2) || null; const least = rows.length > 2 ? [...rows].filter((r) => r !== best).sort((a, b) => a.n - b.n)[0] : null;
  const dims = {}; for (const d of drafts) for (const [k, v] of Object.entries(d.d || {})) { const b = (dims[k] ||= { n: 0, sum: 0 }); b.n++; b.sum += v; }
  const drow = Object.entries(dims).map(([k, b]) => ({ k, avg: Math.round(b.sum / b.n) })).sort((a, b) => a.avg - b.avg);
  const src = Object.entries(S.gut?.bySource || {}).filter(([, v]) => v.n >= 3).map(([k, v]) => `${esc(k)} ${Math.round((v.ok / v.n) * 100)}% (${v.n})`).join(' · ');
  return `<div class="grid2"><div><div class="eyebrow">Your hook moves (last ${hooks.length})</div><table class="board"><thead><tr><th>Move</th><th>Hooks</th><th>Avg score</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(m.hookTypes[r.t] || 'Plain statement')}</td><td>${r.n}</td><td>${r.avg}</td></tr>`).join('')}</tbody></table>
    <div class="dim small">Last ${Math.min(10, hooks.length)} hooks average <b>${recent}</b>${before != null ? ` — the 10 before that: ${before} (${recent >= before ? '+' : ''}${recent - before})` : ''}.${best ? ` Best move so far: ${esc(m.hookTypes[best.t] || 'Plain statement')}.` : ''}${least ? ` Least practiced: ${esc(m.hookTypes[least.t] || 'Plain statement')}.` : ''}</div></div>
    <div><div class="eyebrow">Where your drafts lose points (${drafts.length} scored)</div>${drow.length ? drow.map((r) => meter(r.k, r.avg, 100, 'dim-' + (r.avg >= 80 ? 'hi' : r.avg >= 60 ? 'mid' : 'lo'))).join('') : '<div class="dim small">Score a draft to see this.</div>'}
    ${src ? `<div class="eyebrow">Gut Check accuracy by source</div><div class="dim small">${src}</div>` : ''}</div></div>`;
}
export function profile() {
  const { S, V } = G; const m = G.meta; const c = S.counters;
  const done = S.pieces.filter((p) => p.finishedAt);
  const analytics = unlocked('analytics');
  const byGrade = {}; for (const p of done) (byGrade[p.craft?.grade || '?'] ||= []).push(p);
  return `<h1>${esc(S.profile.name)}</h1>
  <p class="help">${esc(m.archetypes.find((a) => a.id === S.profile.archetype)?.name || '')} · ${esc(S.profile.nicheLabel || m.niches.find((n) => n.id === S.profile.niche)?.name || '')}${S.profile.goal ? ` · Goal: ${esc(S.profile.goal)}` : ''}</p>
  <div class="grid2">
    <section class="panel" aria-label="Skills"><h2>Skills</h2>${V.skills.map((s) => `<div class="skill"><div class="skill-name"><b>${esc(s.name)}</b> Lv ${s.level} <span class="dim small">${esc(s.blurb)} · +${(s.level - 1) * 2}% XP</span></div>${meter(s.name, s.into, s.need, 'slim')}</div>`).join('')}</section>
    <section class="panel" aria-label="Career stats"><h2>Career</h2>
      <table class="board"><tbody>
        <tr><td>Hooks written</td><td>${num(c.hooks || 0)} <span class="dim small">(${num(c.hooks_s || 0)} S · ${num(c.hooks_a || 0)} A or better)</span></td></tr>
        <tr><td>Words drafted</td><td>${num(c.words || 0)}</td></tr>
        <tr><td>Pieces finished</td><td>${num(c.pieces_done || 0)} <span class="dim small">(${num(c.shipped || 0)} shipped for real)</span></td></tr>
        <tr><td>Teardowns</td><td>${num(c.teardowns || 0)}</td></tr>
        <tr><td>Gut Check</td><td>${num(c.gut_correct || 0)}/${num(c.gut_played || 0)} · best streak ${num(c.gut_streak_best || 0)}</td></tr>
        <tr><td>Cards</td><td>${Object.keys(S.cards).length}/${m.cards.length}</td></tr>
        <tr><td>Trophies</td><td>${V.trophies.done}/${V.trophies.total}</td></tr>
        <tr><td>Best flow chain</td><td>×${num(c.flow_best || 0)}</td></tr>
        <tr><td>Sessions</td><td>${num(c.sessions || 0)} · longest ${num(c.longest_session_min || 0)} min</td></tr>
      </tbody></table></section>
  </div>
  <section class="panel" aria-label="Analytics"><h2>Analytics ${analytics ? '' : '🔒'}</h2>
    ${analytics ? craftAnalytics() : ''}
    ${analytics ? (done.length ? `<p class="help">Your craft grades next to what really happened. Patterns here are yours alone.</p><table class="board"><thead><tr><th>Piece</th><th>Platform</th><th>Hook</th><th>Craft</th><th>Real views</th><th>Real likes</th></tr></thead><tbody>${done.slice(0, 30).map((p) => { const s = p.stats[p.stats.length - 1] || {}; return `<tr><td>${esc(clip(p.topic, 44))}</td><td>${esc(plat(p.platform).short)}</td><td>${gradeBadge(p.hookScore?.grade)}</td><td>${gradeBadge(p.craft?.grade)}</td><td>${s.views != null ? compact(s.views) : p.status === 'shipped' ? 'log it' : 'not shipped'}</td><td>${s.likes != null ? compact(s.likes) : '—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="dim">Finish a piece to see it here.</div>') : '<div class="dim">Unlocks at level 7: your own patterns — which hook moves you land, where your drafts lose points — and your craft grades next to real results.</div>'}
  </section>
  <section class="panel" aria-label="Settings" data-form="profile"><h2>Settings</h2>
    <div class="row3"><label>Creator name<input name="name" value="${esc(S.profile.name)}" maxlength="40"></label>
    <label>Niche<select name="niche">${m.niches.map((n) => `<option value="${n.id}" ${S.profile.niche === n.id ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}</select></label>
    <label>Niche, in your words<input name="nicheLabel" value="${esc(S.profile.nicheLabel || '')}" maxlength="60"></label></div>
    <div class="row3"><label>Title shown next to your name<select name="title"><option value="">${esc(V.level.rank)} (your level rank)</option>${S.titles.map((t) => `<option ${S.title === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <label>Content language<select name="lang"><option value="en" ${S.profile.lang !== 'zh' ? 'selected' : ''}>English</option><option value="zh" ${S.profile.lang === 'zh' ? 'selected' : ''}>中文</option></select></label>
    <label class="check"><input type="checkbox" name="sound" ${S.settings.sound ? 'checked' : ''}> Sound effects</label>
    <label class="check"><input type="checkbox" name="quietMo" ${S.settings.quietMo ? 'checked' : ''}> Quiet Mo — milestones only, no running commentary</label>
    <label class="check"><input type="checkbox" name="focus" ${S.settings.focus ? 'checked' : ''}> Focus mode — no dialogs for levels or banked pieces, one quiet line per reward</label></div>
    <div class="bar">${btn('Save settings', 'saveProfile', '', 'primary small')}${btn('Export my save', 'exportSave', '', 'small')}${btn('Start over (new game)', 'newGame', '', 'ghost small')}</div>
  </section>`;
}

export const VIEWS = { home, studio, quests, channels, gut, sprint, series, cards, scout, teardown, shop, inbox, profile };
