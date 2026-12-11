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
    <div class="stat" title="Creation streak" aria-label="Streak ${S.streak.current} days">🔥 <b>${S.streak.current}</b></div>
    <div class="stat coins" title="Coins" aria-label="${S.coins} coins">¢ <b>${num(S.coins)}</b></div>
    <div class="stat flow ${f.chain > 1 ? 'on' : ''}" title="Flow: keep creating within 4 minutes to grow the XP multiplier" aria-label="Flow multiplier ${f.mult}">Flow <b>×${f.mult.toFixed(2).replace(/0$/, '')}</b><span class="flowbar" data-pb="skip"><i id="flowbar" data-left="${f.msLeft}" data-window="${f.window}" style="width:${f.window ? (f.msLeft / f.window) * 100 : 0}%"></i></span></div>
    ${btn('Log off', 'logoffAsk', '', 'ghost small')}
  </header>
  <nav class="dock" aria-label="Apps">${apps}</nav>
  <main id="main" aria-label="${esc(V.apps.find((a) => a.id === cur)?.name || 'App')}">${inner}</main>
  ${rail()}`;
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
    ${V.nextUnlock ? `<section class="unlock" aria-label="Next unlock"><div class="eyebrow">Next unlock · Lv ${V.nextUnlock.level}</div><b>${esc(V.nextUnlock.name)}</b> in ${num(V.nextUnlock.xpLeft)} XP<div class="dim">${esc(V.nextUnlock.blurb || '')}</div></section>` : ''}
    <section aria-label="Daily quests"><div class="eyebrow">Today ${V.daily?.chest === 'ready' ? '· chest ready!' : V.daily?.chest === 'opened' ? '· chest opened ✓' : ''}</div>${dailies}</section>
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

export function loggedOff() {
  const { S, V } = G; const s = S.sessions[S.sessions.length - 1] || {};
  const mins = Math.round(((s.end || s.last || Date.now()) - (s.start || Date.now())) / 60000);
  return `<main class="onboard" aria-label="Logged off"><div class="ob-card center">
    <div class="ob-logo">▶ Creator<span>OS</span></div>
    <h1>Session saved.</h1>
    <p class="lede">${mins} min · +${num((s.xpEnd ?? S.xp) - (s.xpStart || 0))} XP · Level ${V.level.level} ${esc(V.level.rank)} · 🔥 ${S.streak.current}-day streak</p>
    <div class="tomorrow"><div class="eyebrow">Waiting for you next time</div>
      <ul><li>3 fresh daily quests + a chest</li><li>Your streak: come back tomorrow to make it ${S.streak.current + 1}</li>${Object.keys(S.platforms).length ? '<li>Real numbers to collect from your linked accounts</li>' : '<li>Link a real account and your next post counts for real</li>'}${V.nextUnlock ? `<li>${esc(V.nextUnlock.name)} unlocks in ${num(V.nextUnlock.xpLeft)} XP</li>` : ''}</ul></div>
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
  </section>
  <div class="grid4">
    <section class="tile" aria-label="Level"><div class="eyebrow">Level ${V.level.level}</div><div class="big">${esc(V.level.rank)}</div>${meter('XP to next level', V.level.into, V.level.need, 'xp')}${V.nextUnlock ? `<div class="dim small">Next unlock: <b>${esc(V.nextUnlock.name)}</b> at Lv ${V.nextUnlock.level}</div>` : ''}</section>
    <section class="tile" aria-label="Streak"><div class="eyebrow">Creation streak</div><div class="big">🔥 ${S.streak.current} <small>day${S.streak.current === 1 ? '' : 's'}</small></div><div class="dim small">Best ${S.streak.best} · ${S.streak.lastDay === V.today ? 'today is safe ✓' : 'write one hook today to keep it'}${S.streak.freezes ? ` · ❄ ${S.streak.freezes}` : ''}</div></section>
    <section class="tile" aria-label="Real fame"><div class="eyebrow">Real followers</div>${linked.length ? `<div class="big">${compact(V.fame.total)}</div><div class="dim small">${esc(V.fame.tier)} · +${num(V.fame.gain)} since you joined</div>` : `<div class="big">—</div><div class="dim small">Not linked yet. ${btn('Link a real account', 'nav', 'data-to="channels"', 'link')}</div>`}</section>
    <section class="tile" aria-label="Session"><div class="eyebrow">This session</div><div class="big">+${num(V.session?.xp || 0)} <small>XP</small></div><div class="dim small">${num(S.counters.words || 0)} words written all-time · ${num(S.counters.pieces_done || 0)} pieces finished</div></section>
  </div>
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
    <div>${platChip(x.platform, x.kind)} <b>${esc(clip(x.topic, 70))}</b>${x.remixOf ? ' ' + chip('remix') : ''}</div>
    <div class="dim small">${x.hook ? `“${esc(clip(x.hook, 90))}”` : 'No hook yet'}${x.craft ? ` · craft ${x.craft.grade}` : ''}${x.status === 'shipped' ? ` · ${x.verified ? 'verified live ✓' : 'on your honor'}${lastStats(x)}` : ''}</div>
    <div class="piece-actions">${btn(x.status === 'wip' ? `Continue → ${esc(STAGES.find((s) => s[0] === stageOf(x))?.[1] || '')}` : x.status === 'banked' ? 'Open / Ship' : 'Open / log numbers', 'openPiece', `data-id="${x.id}"`, x.status === 'wip' ? 'primary small' : 'small')}${x.status === 'wip' ? btn('Delete', 'delPiece', `data-id="${x.id}"`, 'ghost small') : ''}</div></div>`;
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
  return `<section class="panel newpiece" aria-label="New piece" data-form="newPiece"><h2>New piece</h2>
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
function resultPanel(r, title) {
  if (!r) return '';
  const dims = r.dims ? Object.entries(r.dims).map(([k, v]) => meter(k, v, 100, 'dim-' + (v >= 80 ? 'hi' : v >= 60 ? 'mid' : 'lo'))).join('') : (r.checks || []).map((c) => meter(clip(c.label.split('(')[0].split('—')[0], 28), c.score, 100, 'dim-' + (c.score >= 80 ? 'hi' : c.score >= 60 ? 'mid' : 'lo'))).join('');
  return `<div class="result" aria-label="${esc(title)}" data-card>
    <div class="result-head">${gradeBadge(r.grade, 'xl')}<div><div class="eyebrow">${esc(title)}</div><div class="score">${r.score}<small>/100</small></div></div></div>
    <div class="dims">${dims}</div>
    <ul class="tips">${(r.tips || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <div class="dim small">Craft checks, not a view prediction. Only the real platform knows how it lands.</div></div>`;
}

function pieceEditor(p) {
  const cur = stageOf(p);
  let active = G.ui.studio.stage && p.status === 'wip' ? G.ui.studio.stage : cur;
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
  <div class="piece-meta">${platChip(p.platform, p.kind)}${p.promise ? ` <span class="dim">Promise: ${esc(p.promise)}</span>` : ''}${p.formatId && card(p.formatId) ? ' ' + chip(card(p.formatId).name, 'fmt') : ''}</div>
  ${p.status === 'shipped' ? '' : stepper(p, active === 'shipped' ? 'ship' : active)}
  ${body}`;
}

function hookPanel(p, spec) {
  const { S } = G;
  const owned = Object.keys(S.cards).map(card).filter((c) => c && c.deck === 'hook');
  const fid = keep(`formula:${p.id}`, ''); const f = fid ? card(fid) : null;
  const last = p.hooks[p.hooks.length - 1];
  const text = keep(`hook:${p.id}`, p.hooks.length ? '' : (p.seedHook || ''));
  return `<section class="panel stagepanel" aria-label="Hook Lab" data-form="hook">
    <h2>Hook Lab</h2>
    <p class="help"><b>${esc(spec.hookLabel || 'Hook')}</b> — ${esc(spec.hookHelp || '')} Aim for ${spec.hookIdeal?.[0]}–${spec.hookIdeal?.[1]} characters.</p>
    ${p.seedHook && !p.hooks.length ? `<p class="dim small">Starting point from your idea — rewrite it for this platform.</p>` : ''}
    <label>Formula card (optional — +20% hook XP)<select name="formulaId" data-keep="formula:${p.id}" data-rerender><option value="">No formula — freestyle</option>${owned.map((c) => `<option value="${c.id}" ${fid === c.id ? 'selected' : ''}>${esc(c.name)} · ${esc(G.meta.hookTypes[c.type] || c.type)}</option>`).join('')}</select></label>
    ${f ? `<div class="formula" data-card><div><span class="eyebrow">Template</span> ${esc(f.template)}</div><div><span class="eyebrow">Example</span> ${esc(f.example)}</div><div class="dim small">${esc(f.why)}</div></div>` : ''}
    <label>Your hook<textarea name="text" rows="3" data-keep="hook:${p.id}" data-count="c" maxlength="320" placeholder="Write the line that stops the scroll…">${esc(text)}</textarea></label>
    <div class="bar"><span class="count" data-count-for="hook:${p.id}" data-pb="skip"></span>${btn('Score hook', 'scoreHook', `data-id="${p.id}"`, 'primary')}${p.hooks.length ? btn('Lock it in → Draft', 'stage', 'data-stage="draft"', '') : ''}</div>
    ${last ? resultPanel(last, `Latest hook · ${G.meta.hookTypes[last.type] || last.type}`) : ''}
    ${p.hooks.length ? `<div class="variants" aria-label="Your scored hooks"><div class="eyebrow">Your attempts (${p.hooks.length}) — best one is used unless you pick another</div>${p.hooks.map((h, i) => `<div class="variant ${p.hook === h.text ? 'on' : ''}" data-card>${gradeBadge(h.grade)}<span class="variant-text">${esc(h.text)}</span><span class="dim small">${h.score}</span>${p.hook === h.text ? chip('in use', 'ok') : btn('Use this one', 'pickHook', `data-id="${p.id}" data-idx="${i}"`, 'small')}</div>`).reverse().join('')}</div>` : ''}
  </section>`;
}

function intelFor(p, n = 2) {
  const mine = Object.keys(G.S.cards).map(card).filter((c) => c && c.deck === 'intel' && (c.platform === p.platform || c.platform === 'general'));
  if (!mine.length) return '';
  const pickd = mine.sort((a, b) => (a.platform === p.platform ? -1 : 1) - (b.platform === p.platform ? -1 : 1)).slice(0, n);
  return `<div class="intel" aria-label="Intel from your cards"><div class="eyebrow">Intel from your cards</div>${pickd.map((c) => `<div class="intel-line"><b>${esc(c.name)}:</b> ${esc(c.action)}</div>`).join('')}</div>`;
}

function draftPanel(p, spec) {
  const starters = { post: `${p.hook}\n\n`, thread: `${p.hook}\n\n`, short: `${p.hook}\n`, article: '', video: `[HOOK] ${p.hook}\n\n`, carousel: `${p.hook}\n` };
  const text = keep(`body:${p.id}`, p.body || starters[p.kind] || '');
  const fmt = p.formatId ? card(p.formatId) : null;
  const unit = { c: 'characters', w: 'words', posts: 'posts', lines: 'lines' }[spec.bodyUnit] || 'words';
  return `<section class="panel stagepanel" aria-label="Draft" data-form="draft">
    <h2>Draft</h2>
    <div class="hookline">${gradeBadge(p.hookScore?.grade)} <span>“${esc(p.hook)}”</span> ${btn('change', 'stage', 'data-stage="hook"', 'link')}</div>
    <p class="help"><b>${esc(spec.bodyLabel || 'Draft')}</b> — aim for ${spec.bodyIdeal?.[0]}–${spec.bodyIdeal?.[1]} ${unit} (minimum ${spec.bodyMin}${spec.bodyMax ? `, max ${spec.bodyMax}` : ''}).${p.kind === 'thread' ? ' Separate posts with a blank line.' : ''}${p.kind === 'carousel' ? ' One slide per line, then a blank line and “Caption: …”.' : ''}${p.kind === 'video' || p.kind === 'short' ? ' Mark beats like [HOOK], [1], [CTA].' : ''}</p>
    ${fmt ? `<div class="formula" data-card><span class="eyebrow">${esc(fmt.name)} structure</span><ol>${fmt.structure.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>${btn('Insert as skeleton', 'insertSkeleton', `data-id="${p.id}"`, 'small')}</div>` : ''}
    ${intelFor(p)}
    <label>${esc(spec.bodyLabel || 'Draft')}<textarea name="body" rows="${p.kind === 'article' || p.kind === 'video' ? 18 : 10}" data-keep="body:${p.id}" data-count="${spec.bodyUnit || 'w'}" placeholder="Ugly first drafts welcome.">${esc(text)}</textarea></label>
    <div class="bar"><span class="count" data-count-for="body:${p.id}" data-pb="skip"></span>${btn('Save & score draft', 'scoreDraft', `data-id="${p.id}"`, 'primary')}${p.draftDone ? btn('Continue → Package', 'stage', 'data-stage="package"', '') : ''}</div>
    ${p.draftScore ? resultPanel(p.draftScore, `Draft · ${p.draftScore.measure?.n} ${p.draftScore.measure?.unit}${p.draftDone ? ' · complete ✓' : ' · not complete yet'}`) : ''}
  </section>`;
}

function packagePanel(p) {
  const fields = G.meta.packageFields[p.kind] || [];
  const val = (f) => keep(`pkg:${p.id}:${f.id}`, p.pkg?.[f.id] ?? (f.from === 'hook' ? p.hook : (f.options ? '' : '')));
  return `<section class="panel stagepanel" aria-label="Package" data-form="package">
    <h2>Package</h2>
    <p class="help">The wrapping decides whether the work gets opened. Fields marked * are required.</p>
    ${fields.map((f) => {
      const k = `pkg:${p.id}:${f.id}`; const v = val(f); const label = `${esc(f.label)}${f.required ? ' *' : ''}`;
      if (f.options) return `<label>${label}<select name="${f.id}" data-keep="${k}"><option value="">Choose…</option>${f.options.map((o) => `<option value="${o}" ${v === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
      if (f.id === 'caption' || f.id === 'description' || f.id === 'reply') return `<label>${label}<textarea name="${f.id}" rows="3" data-keep="${k}">${esc(v)}</textarea></label>`;
      return `<label>${label}<input name="${f.id}" data-keep="${k}" value="${esc(v)}"${f.tags ? ' placeholder="#one #two"' : ''}></label>`;
    }).join('')}
    ${intelFor(p, 1)}
    <div class="bar">${btn('Save & score package', 'scorePackage', `data-id="${p.id}"`, 'primary')}${p.packageDone ? btn('Continue → Pre-flight', 'stage', 'data-stage="preflight"', '') : ''}</div>
    ${p.packageScore ? resultPanel(p.packageScore, `Package${p.packageDone ? ' · complete ✓' : ''}`) : ''}
  </section>`;
}

function preflightPanel(p) {
  const checks = G.meta.preflight[p.kind] || [];
  const proj = Math.round((p.hookScore?.score || 0) * 0.4 + (p.draftScore?.score || 0) * 0.4 + (p.packageScore?.score || 0) * 0.2);
  return `<section class="panel stagepanel" aria-label="Pre-flight" data-form="preflight">
    <h2>Pre-flight</h2>
    <div class="scoreline"><div>${gradeBadge(p.hookScore?.grade)} Hook ${p.hookScore?.score ?? '–'}</div><div>${gradeBadge(p.draftScore?.grade)} Draft ${p.draftScore?.score ?? '–'}</div><div>${gradeBadge(p.packageScore?.grade)} Package ${p.packageScore?.score ?? '–'}</div><div class="proj">Craft score <b>${proj}</b></div></div>
    <p class="help">Last look before it meets the world. Tick each one honestly.</p>
    ${checks.map((c, i) => `<label class="check"><input type="checkbox" name="pf${i}" data-keep="pf:${p.id}:${i}" ${keep(`pf:${p.id}:${i}`, false) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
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

function shipPanel(p) {
  const P = plat(p.platform); const caps = G.meta.caps[p.platform] || {};
  const text = shipText(p);
  const compose = (G.meta.composeText[p.platform] || '').replace('__TEXT__', encodeURIComponent(p.kind === 'post' ? text : ''));
  const linked = G.S.platforms[p.platform];
  return `<section class="panel stagepanel shipit" aria-label="Ship" data-form="ship">
    <h2>${p.status === 'banked' ? 'In the Vault — ship it when you\'re ready' : 'Ship it'}</h2>
    <div class="scoreline">${gradeBadge(p.craft?.grade, 'xl')}<div><div class="eyebrow">Craft score</div><div class="score">${p.craft?.score ?? '–'}<small>/100</small></div></div></div>
    <ol class="shipsteps">
      <li><b>Copy your work.</b> ${btn('Copy text', 'copy', `data-id="${p.id}"`, 'small')}</li>
      <li><b>Publish it on ${esc(P.name)} — for real.</b> <a class="btn small" href="${esc(compose)}" target="_blank" rel="noopener">Open ${esc(P.name)} ↗</a></li>
      <li><b>Paste the live link here.</b>
        <div class="inline"><input name="url" data-keep="ship:${p.id}" value="${esc(keep(`ship:${p.id}`))}" placeholder="https://…" aria-label="Live post URL">${btn('Verify & ship', 'ship', `data-id="${p.id}"`, 'primary')}</div>
        <div class="dim small">${caps.verifyPost ? `CreatorSim checks the post is really live${caps.postStats ? ' and pulls its real numbers' : ''}.` : `${esc(P.name)} can't be read from outside, so this one is on your honor.`}${linked ? ` Linked as ${esc(linked.handle)}.` : ' Your account gets linked automatically on first ship.'}</div></li>
    </ol>
    <details class="preview"><summary>Preview what you're shipping</summary><pre>${esc(text)}</pre></details>
    ${p.status === 'wip' ? `<div class="or">not posting right now?</div>
    <div class="bar">${btn('Bank it in the Vault', 'bank', `data-id="${p.id}"`, '')}<span class="dim small">Counts as finished for quests and streaks. Ship loot waits until it's live.</span></div>` : `<div class="bar">${remixBar(p)}</div>`}
  </section>`;
}

function remixBar(p) {
  if (!unlocked('remix')) return `<span class="dim small">🔒 Remix (re-cut this for another platform) unlocks at Lv 5.</span>`;
  const opts = []; for (const P of Object.values(G.meta.platforms)) for (const k of P.kinds) if (!(P.id === p.platform && k === p.kind)) opts.push([`${P.id}:${k}`, `${P.name} · ${G.meta.kinds[k].name}`]);
  return `<span class="inline" data-form="remix"><select name="target" data-keep="remix:${p.id}" aria-label="Remix target">${opts.map(([v, l]) => `<option value="${v}" ${keep(`remix:${p.id}`) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${btn('⟳ Remix for this', 'remix', `data-id="${p.id}"`, 'small')}</span>`;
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
    <div class="bar">${remixBar(p)}</div>
  </section>`;
}

// ---------------- quests ----------------
export function quests() {
  const { S, V } = G;
  const groups = {}; for (const a of V.achievements) (groups[a.group] ||= []).push(a);
  const trophies = Object.values(groups).map((list) => {
    const next = list.find((a) => !a.done) || list[list.length - 1]; const doneN = list.filter((a) => a.done).length;
    return `<div class="trophy ${doneN ? 'has' : ''} ${doneN === list.length ? 'max' : ''}" data-card><div class="trophy-name">${doneN ? '🏆' : '○'} ${esc(next.name)}</div><div class="dim small">${esc(next.blurb)}</div>${next.done ? '<div class="dim small">Complete</div>' : meter('progress', next.progress, next.goal, 'slim')}<div class="dim small">${doneN}/${list.length} tiers · +${next.coins}¢</div></div>`;
  }).join('');
  return `
  <h1>Quests</h1>
  ${S.chests.length ? `<section class="panel chests" aria-label="Chests"><h2>Loot waiting</h2>${S.chests.map((c) => `<div class="chest" data-card><b>🎁 ${esc(c.name)}</b> <span class="dim">${esc(rewardText(c.reward))}</span> ${btn('Open', 'openChest', `data-id="${c.id}"`, 'primary small')}</div>`).join('')}</section>` : ''}
  <div class="grid2">
    <section class="panel" aria-label="Story"><h2>Story</h2>${storyBlock(false)}</section>
    <div>
      <section class="panel" aria-label="Daily quests"><h2>Daily quests</h2>${V.daily.quests.map((q) => quest(q)).join('')}<div class="dim small">Finish all three for the daily chest (${esc(rewardText({ xp: 100, coins: 50, packs: 1 }))}). ${V.daily.chest === 'opened' ? 'Opened today ✓ — new dailies tomorrow.' : ''}</div></section>
      <section class="panel" aria-label="Bounty board"><h2>Bounty board</h2>${V.bounties.map((q) => quest(q, 'bounty')).join('')}<div class="dim small">Endless contracts. Each one you finish today heats the board (+10% reward, now ×${V.bountyHeat}); every 5th drops a card pack. Done today: ${S.bountyHeat?.n || 0}.</div></section>
      <section class="panel" aria-label="Weekly quests"><h2>This week</h2>${V.weekly.map((q) => quest(q)).join('')}</section>
    </div>
  </div>
  <section class="panel" aria-label="Trophies"><h2>Trophies ${V.trophies.done}/${V.trophies.total}</h2><div class="trophy-grid">${trophies}</div></section>`;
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
      ${L.catalog?.length ? `<details><summary>Your ${L.catalog.length} most recent real posts</summary>${L.catalog.slice(0, 15).map((c) => `<div class="cat"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(clip(c.title || c.url, 80))}</a> <span class="dim small">${Object.entries(c.stats || {}).map(([k, v]) => `${compact(v)} ${k}`).join(' · ')}</span></div>`).join('')}</details>` : ''}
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
    <p class="help">Pick real creators a step or two ahead of you. Their real numbers sit next to yours.</p>
    ${board.length ? `<table class="board"><thead><tr><th>#</th><th>Creator</th><th>Platform</th><th>Followers</th><th></th></tr></thead><tbody>${board.map((r, i) => `<tr class="${r.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(plat(r.platform).name)}</td><td>${r.followers != null ? num(r.followers) : '—'}</td><td>${r.you ? '' : btn('Drop', 'delRival', `data-id="${r.id}"`, 'ghost small')}</td></tr>`).join('')}</tbody></table>` : ''}
    ${S.rivals.filter((r) => r.recent?.length).map((r) => `<details><summary>${esc(r.name)} — latest real posts</summary>${r.recent.map((c) => `<div class="cat"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(clip(c.title || c.url, 80))}</a> <span class="dim small">${Object.entries(c.stats || {}).map(([k, v]) => `${compact(v)} ${k}`).join(' · ')}</span> ${unlocked('teardown') ? btn('Tear down', 'teardownRival', `data-title="${esc(c.title)}" data-url="${esc(c.url)}" data-source="${esc(plat(r.platform).name)}" data-metric="${c.stats?.views ?? c.stats?.likes ?? ''}" data-label="${c.stats?.views != null ? 'views' : 'likes'}"`, 'small') : ''}</div>`).join('')}</details>`).join('')}
    <div class="inline" data-form="rival"><select name="platform" data-keep="rv:platform" aria-label="Rival platform">${Object.values(m.platforms).map((p) => `<option value="${p.id}" ${keep('rv:platform', 'youtube') === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input name="handle" data-keep="rv:handle" value="${esc(keep('rv:handle'))}" placeholder="their handle or profile URL" aria-label="Rival handle">${btn(ui.addingRival ? 'Looking them up…' : 'Add rival', 'addRival', ui.addingRival ? 'disabled' : '', 'small primary')}</div>` : '<div class="dim">Unlocks at level 6 — or when the Go Live chapter asks for it.</div>'}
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
      <div class="row3"><label>Amount<input name="amount" type="number" min="0" step="0.01" data-keep="rev:amount" value="${esc(keep('rev:amount'))}"></label><label>Currency<input name="currency" data-keep="rev:cur" value="${esc(keep('rev:cur', 'USD'))}" maxlength="6"></label><label>Source<select name="source" data-keep="rev:src">${['ads', 'sponsor', 'subscriptions', 'affiliate', 'product', 'tips', 'other'].map((o) => `<option ${keep('rev:src') === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label></div>
      <div class="bar">${btn('Log revenue', 'revenue', '', 'primary small')}</div>
      ${S.revenue.slice(0, 5).map((r) => `<div class="cat dim small">${ago(r.ts)} — ${num(r.amount)} ${esc(r.currency)} · ${esc(r.source)}</div>`).join('')}
    </section>
  </div>`;
}

// ---------------- gut check ----------------
export function gut() {
  const { S } = G; const ui = G.ui.gut; const m = G.meta;
  const played = S.counters.gut_played || 0; const acc = played ? Math.round(((S.counters.gut_correct || 0) / played) * 100) : 0;
  let body;
  if (ui.error) body = `<div class="note bad">${esc(ui.error)}</div><div class="bar">${btn('Try again', 'gutNext', '', 'primary')}</div>`;
  else if (ui.loading || !ui.pair) body = `<div class="loading">Pulling two real posts off the live internet…</div>`;
  else if (ui.reveal) {
    const r = ui.reveal; const side = (k) => { const x = r[k]; const win = r.winner === k; const mine = ui.choice === k;
      return `<div class="gut-card revealed ${win ? 'win' : 'lose'} ${mine ? 'mine' : ''}" data-card aria-label="Option ${k.toUpperCase()}${win ? ' — winner' : ''}"><div class="gut-tag">${k.toUpperCase()}${mine ? ' · your pick' : ''}${win ? ' · WINNER' : ''}</div><div class="gut-text">${esc(x.text)}</div><div class="gut-num">${num(x.value)} <small>${esc(r.metricLabel)}</small></div><div class="dim small">${esc(m.hookTypes[k === 'a' ? r.typeA : r.typeB] || '')}${x.author ? ` · ${esc(x.author)}` : ''} ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}</div></div>`; };
    body = `<div class="gut-verdict ${r.correct ? 'ok' : 'bad'}" role="status">${r.correct ? `✓ Correct — streak ${r.streak}` : '✗ Missed it — streak reset'} · the winner did ${r.ratio}× better</div>
      <div class="gut-pair">${side('a')}${side('b')}</div>
      <div class="why" aria-label="Why did the winner win?"><div class="eyebrow">Why do you think the winner won? (logs a theory, +2 XP)</div>${m.whyTags.map((t) => `<button type="button" class="chipbtn ${ui.why === t ? 'on' : ''}" data-act="gutWhy" data-tag="${esc(t)}" ${ui.why ? 'disabled' : ''}>${esc(t)}</button>`).join('')}</div>
      <div class="bar">${btn('Next round →', 'gutNext', '', 'primary big')}${unlocked('teardown') ? btn('Tear down the winner', 'teardownGut', '', 'small') : ''}</div>`;
  } else {
    const p = ui.pair; const side = (k) => `<button type="button" class="gut-card pick" data-act="gutPick" data-choice="${k}" aria-label="Pick ${k.toUpperCase()}: ${esc(p[k].text)}"><div class="gut-tag">${k.toUpperCase()}</div><div class="gut-text">${esc(p[k].text)}</div>${p[k].author && !p.context ? `<div class="dim small">${esc(p[k].author)}</div>` : ''}</button>`;
    body = `<div class="gut-q">Two real posts from <b>${esc(p.sourceLabel)}</b>${p.context ? ` — ${esc(p.context)}` : ''}. Which one got more <b>${esc(p.metricLabel)}</b>?</div><div class="gut-pair">${side('a')}${side('b')}</div><div class="dim small">Real data, pulled live. Your pick is locked the moment you click.</div>`;
  }
  return `<h1>Gut Check</h1>
  <div class="grid4"><section class="tile"><div class="eyebrow">Streak</div><div class="big">⚡ ${S.gut.streak}</div></section><section class="tile"><div class="eyebrow">Best streak</div><div class="big">${S.counters.gut_streak_best || 0}</div></section><section class="tile"><div class="eyebrow">Accuracy</div><div class="big">${played ? acc + '%' : '—'}</div><div class="dim small">${num(S.counters.gut_correct || 0)}/${num(played)} calls</div></section><section class="tile"><div class="eyebrow">Streak loot</div><div class="dim small">Every 5 in a row: coins. Every 10: a card pack. XP grows with the streak.</div></section></div>
  <section class="panel gut" aria-label="Round">${body}</section>
  ${Object.keys(S.gut.tags || {}).length ? `<section class="panel" aria-label="Your theories"><h2>Your theory log</h2><div class="dim small">What you think makes winners win — ${Object.entries(S.gut.tags).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)} ×${n}`).join(' · ')}</div></section>` : ''}`;
}

// ---------------- scout ----------------
export function scout() {
  const { S } = G; const ui = G.ui.scout; const m = G.meta;
  const nicheName = (m.niches.find((n) => n.id === S.profile.niche)?.name || 'your niche').split('&')[0].trim().toLowerCase();
  const head = String(S.profile.nicheLabel || '').split(/\s+(?:for|to|that|who|with|in|on|and|without|when|from)\s+|[,;:—–(]/i)[0].trim();
  const niche = head && head.split(/\s+/).length <= 3 ? head : nicheName;
  const item = (t) => {
    const open = ui.angleFor === t.id;
    const angles = open ? m.angles.slice(ui.angleSeed % Math.max(1, m.angles.length - 4), (ui.angleSeed % Math.max(1, m.angles.length - 4)) + 5).map((a) => a.replaceAll('{trend}', `“${clip(t.title, 70)}”`).replaceAll('{niche}', niche)) : [];
    return `<div class="trend ${open ? 'open' : ''}" data-card>
      <div class="trend-head">${chip(t.sourceLabel, 'src')} <b>${esc(clip(t.title, 120))}</b>${t.metricValue != null ? ` <span class="dim small">${compact(t.metricValue)} ${esc(t.metricLabel || '')}</span>` : ''}</div>
      ${t.blurb ? `<div class="dim small">${esc(clip(t.blurb, 160))}</div>` : ''}
      <div class="piece-actions">${t.url ? `<a class="btn ghost small" href="${esc(t.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}${btn(open ? 'Close' : 'Angle it', 'angle', `data-id="${t.id}"`, 'small' + (open ? '' : ' primary'))}</div>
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
    ${ui.suggestions ? `<div class="suggestions" aria-label="Real searches">${ui.suggestions.length ? ui.suggestions.map((s) => `<div class="sugg"><span>${esc(s)}</span>${btn('Save as idea', 'suggSave', `data-text="${esc(s)}"`, 'small')}</div>`).join('') : '<div class="dim">No suggestions came back for that. Try a broader word.</div>'}</div>` : ''}
  </section>
  <section class="panel" aria-label="Trend radar"><h2>Trend radar</h2>
    <div class="bar">${btn(ui.loading ? 'Scanning…' : '⟳ Rescan', 'scoutLoad', ui.loading ? 'disabled' : '', 'small')}<span class="dim small">${ui.at ? `Scanned ${ago(ui.at)} · live from Google Trends, Wikipedia, Hacker News, Bluesky, Mastodon and more` : ''}</span></div>
    ${ui.error ? `<div class="note bad">${esc(ui.error)}</div>` : ''}
    ${ui.loading && !ui.items ? '<div class="loading">Scanning the live internet…</div>' : ''}
    ${(ui.items || []).slice(0, ui.more ? 40 : 14).map(item).join('')}
    ${ui.items && ui.items.length > 14 && !ui.more ? `<div class="bar">${btn(`Show ${ui.items.length - 14} more`, 'scoutMore', '', 'small')}</div>` : ''}
  </section>`;
}

// ---------------- teardown ----------------
export function teardown() {
  const { S } = G; const ui = G.ui.teardown; const m = G.meta;
  if (ui.item) {
    const t = ui.item;
    return `<div class="crumbs">${btn('← All hits', 'tdClose', '', 'link')}</div><h1>Teardown</h1>
    <section class="panel td" aria-label="The hit" data-form="teardown">
      <div class="td-hit" data-card>${chip(t.sourceLabel || t.source || 'web', 'src')} ${t.metricValue != null && t.metricValue !== '' ? `<span class="td-metric">${compact(Number(t.metricValue))} ${esc(t.metricLabel || '')}</span>` : ''}<div class="td-title">“${esc(t.title)}”</div>${t.author ? `<div class="dim small">by ${esc(t.author)}</div>` : ''}${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">Open the original ↗</a>` : ''}</div>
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
  return `<h1>Teardown Lab</h1>
  <p class="help">Real hits, pulled live. Pick one, work out why it worked, then steal the structure — never the sentence.</p>
  <section class="panel" aria-label="Bring your own" data-form="tdUrl"><h2>Bring your own</h2>
    <div class="inline"><input name="url" data-keep="td:url" value="${esc(keep('td:url'))}" placeholder="Paste a link to a post that stopped your scroll (YouTube, Bluesky, Bilibili, X, TikTok, Substack, Medium)" aria-label="Post URL">${btn(ui.fetching ? 'Fetching…' : 'Fetch', 'tdFetch', ui.fetching ? 'disabled' : '', 'small primary')}</div>
    <div class="inline"><input name="title" data-keep="td:manual" value="${esc(keep('td:manual'))}" placeholder="…or type the hook / title you saw" aria-label="Hook text" maxlength="300">${btn('Tear this down', 'tdManual', '', 'small')}</div>
    ${ui.fetchError ? `<div class="note bad">${esc(ui.fetchError)}</div>` : ''}
  </section>
  <section class="panel" aria-label="Live hits"><h2>Live hits</h2>
    <div class="bar">${btn(ui.loading ? 'Loading…' : '⟳ Refresh', 'tdLoad', ui.loading ? 'disabled' : '', 'small')}</div>
    ${ui.error ? `<div class="note bad">${esc(ui.error)}</div>` : ''}${ui.loading && !ui.hits ? '<div class="loading">Fetching real hits…</div>' : ''}
    ${(ui.hits || []).slice(0, ui.more ? 30 : 12).map((t, i) => `<div class="trend" data-card><div class="trend-head">${chip(t.sourceLabel, 'src')} <b>${esc(clip(t.title, 130))}</b> <span class="dim small">${compact(t.metricValue)} ${esc(t.metricLabel || '')}${t.author ? ` · ${esc(t.author)}` : ''}</span></div><div class="piece-actions">${t.url ? `<a class="btn ghost small" href="${esc(t.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}${btn('Tear down', 'tdOpen', `data-i="${i}"`, 'primary small')}</div></div>`).join('')}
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
  return `<h1>Cards</h1>
  <p class="help">Collectibles that are actually useful: equip hook formulas in the Hook Lab, structure cards when you start a piece, and intel shows up in your pre-flight.</p>
  <section class="panel packs" aria-label="Packs">
    <div class="packline"><div><b>${S.packs}</b> pack${S.packs === 1 ? '' : 's'} · <b>${S.rarePacks}</b> rare pack${S.rarePacks === 1 ? '' : 's'}</div>
    ${S.packs > 0 ? btn('Open a pack', 'openPack', '', 'primary big') : ''}${S.rarePacks > 0 ? btn('Open a RARE pack', 'openPack', 'data-rare="1"', 'primary big rare') : ''}
    ${S.packs + S.rarePacks === 0 ? `<span class="dim">No packs right now. They drop from quests, level-ups, chests, Gut Check streaks and real ships${unlocked('shop') ? ' — or buy one in the Shop' : ''}.</span>` : ''}</div>
    ${meter('Collection', totalOwned, m.cards.length, 'xp')}
  </section>
  <nav class="tabs" aria-label="Decks">${Object.entries(decks).map(([id, name]) => `<button type="button" class="tab ${tab === id ? 'active' : ''}" data-act="cardsTab" data-tab="${id}"${tab === id ? ' aria-current="true"' : ''}>${name} ${ownedN(id)}/${m.cards.filter((c) => c.deck === id).length}</button>`).join('')}</nav>
  <section class="card-grid" aria-label="${decks[tab]}">${sorted.map((c) => cardFace(c, !!S.cards[c.id], S.cards[c.id])).join('')}</section>`;
}

// ---------------- shop ----------------
export function shop() {
  const { S } = G; const m = G.meta;
  return `<h1>Shop</h1>
  <p class="help">You have <b>¢ ${num(S.coins)}</b>. Coins come from quests, bounties, trophies and duplicate cards — never from real money.</p>
  <section class="panel" aria-label="Items"><h2>Supplies</h2><div class="shop-grid">${m.shop.map((i) => `<div class="shop-item" data-card><b>${esc(i.name)}</b><div class="dim small">${esc(i.blurb)}${i.id === 'freeze' ? ` You hold ${S.streak.freezes}.` : ''}</div>${btn(`Buy · ¢ ${i.price}`, 'buy', `data-item="${i.id}" ${S.coins < i.price ? 'disabled' : ''}`, 'primary small')}</div>`).join('')}</div></section>
  <section class="panel" aria-label="Themes"><h2>CreatorOS themes</h2><div class="shop-grid">${m.themes.map((t) => { const own = S.shop.themes.includes(t.id); const on = S.shop.theme === t.id;
    return `<div class="shop-item theme-swatch" data-card data-theme-preview="${t.id}"><b>${esc(t.name)}</b><div class="dim small">${esc(t.blurb)}</div>${on ? chip('in use', 'ok') : own ? btn('Use', 'theme', `data-id="${t.id}"`, 'small') : btn(`Buy · ¢ ${t.price}`, 'buy', `data-item="${t.id}" ${S.coins < t.price ? 'disabled' : ''}`, 'primary small')}</div>`; }).join('')}</div></section>`;
}

// ---------------- inbox ----------------
export function inbox() {
  const { S } = G;
  return `<h1>Inbox</h1><section class="panel chat" aria-label="Messages">${[...S.inbox].reverse().slice(0, 60).map((m) => `<div class="msg ${m.from}" data-card><div class="msg-from">${m.from === 'algo' ? 'the algorithm' : 'Mo'} <span class="dim">${ago(m.ts)}</span></div><div class="bubble">${esc(m.text)}</div></div>`).join('') || '<div class="dim">Quiet in here.</div>'}</section>`;
}

// ---------------- profile ----------------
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
        <tr><td>Hooks written</td><td>${num(c.hooks || 0)} <span class="dim small">(${num(c.hooks_s || 0)} S · ${num(c.hooks_a || 0)} A+)</span></td></tr>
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
    ${analytics ? (done.length ? `<p class="help">Your craft grades next to what really happened. Patterns here are yours alone.</p><table class="board"><thead><tr><th>Piece</th><th>Platform</th><th>Hook</th><th>Craft</th><th>Real views</th><th>Real likes</th></tr></thead><tbody>${done.slice(0, 30).map((p) => { const s = p.stats[p.stats.length - 1] || {}; return `<tr><td>${esc(clip(p.topic, 44))}</td><td>${esc(plat(p.platform).short)}</td><td>${gradeBadge(p.hookScore?.grade)}</td><td>${gradeBadge(p.craft?.grade)}</td><td>${s.views != null ? compact(s.views) : p.status === 'shipped' ? 'log it' : 'not shipped'}</td><td>${s.likes != null ? compact(s.likes) : '—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="dim">Finish a piece to see it here.</div>') : '<div class="dim">Unlocks at level 6: your craft grades side by side with your real results.</div>'}
  </section>
  <section class="panel" aria-label="Settings" data-form="profile"><h2>Settings</h2>
    <div class="row3"><label>Creator name<input name="name" value="${esc(S.profile.name)}" maxlength="40"></label>
    <label>Niche<select name="niche">${m.niches.map((n) => `<option value="${n.id}" ${S.profile.niche === n.id ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}</select></label>
    <label>Niche, in your words<input name="nicheLabel" value="${esc(S.profile.nicheLabel || '')}" maxlength="60"></label></div>
    <div class="row3"><label>Title<select name="title"><option value="">${esc(V.level.rank)} (level rank)</option>${S.titles.map((t) => `<option ${S.title === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <label>Content language<select name="lang"><option value="en" ${S.profile.lang !== 'zh' ? 'selected' : ''}>English</option><option value="zh" ${S.profile.lang === 'zh' ? 'selected' : ''}>中文</option></select></label>
    <label class="check"><input type="checkbox" name="sound" ${S.settings.sound ? 'checked' : ''}> Sound effects</label></div>
    <div class="bar">${btn('Save settings', 'saveProfile', '', 'primary small')}${btn('Export my save', 'exportSave', '', 'small')}${btn('Start over (new game)', 'newGame', '', 'ghost small')}</div>
  </section>`;
}

export const VIEWS = { home, studio, quests, channels, gut, cards, scout, teardown, shop, inbox, profile };
