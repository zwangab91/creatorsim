import { G, esc, num, clip, plat, card, api, keep, setKeep, dropKeep, unlocked, rewardText, gradeBadge } from './core.js';
import { VIEWS, shell, onboarding, loggedOff, cardFace, shipText } from './views.js';

const $ = (s, el = document) => el.querySelector(s);
const os = $('#os');
let busy = false;

// ---------------- sound (tiny synth, no assets) ----------------
let actx = null;
function beep(seq) {
  if (!G.S?.settings?.sound) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    let t = actx.currentTime;
    for (const [f, d, type = 'triangle', v = 0.05] of seq) {
      const o = actx.createOscillator(); const g = actx.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d); t += d * 0.8;
    }
  } catch { /* audio is optional */ }
}
const SFX = {
  xp: () => beep([[660, 0.07], [880, 0.09]]), grade: () => beep([[523, 0.08], [659, 0.08], [784, 0.12]]),
  level: () => beep([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]]), bad: () => beep([[220, 0.15, 'sawtooth', 0.03]]),
  pack: () => beep([[392, 0.08], [523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.2]]), quest: () => beep([[784, 0.08], [988, 0.14]]),
};

// ---------------- toasts & modals ----------------
function toast(html, cls = '', ms = 5200) {
  const el = document.createElement('div');
  el.className = `toast ${cls}`; el.setAttribute('data-toast', ''); el.setAttribute('role', 'status'); el.innerHTML = html;
  const host = $('#toasts'); host.appendChild(el);
  while (host.children.length > 5) host.firstElementChild.remove();   // never bury the screen
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, ms);
}
const modalQueue = [];
const heldLevelups = [];
function modal(html, label) { modalQueue.push({ html, label }); if (modalQueue.length === 1) showModal(); }
function showModal() {
  const m = modalQueue[0]; const root = $('#modal-root');
  if (!m) { root.innerHTML = ''; return; }
  root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(m.label)}">${m.html}</div></div>`;
  root.querySelector('button')?.focus();
}
function closeModal() { modalQueue.shift(); showModal(); }
function burst() {
  const fx = $('#fx'); const colors = ['#ffd23f', '#ff5d8f', '#4de2c5', '#7aa2ff', '#ffffff'];
  for (let i = 0; i < 46; i++) {
    const p = document.createElement('i'); p.className = 'confetti';
    p.style.cssText = `left:${50 + (Math.random() - 0.5) * 30}%;background:${colors[i % colors.length]};--dx:${(Math.random() - 0.5) * 70}vw;--dy:${-20 - Math.random() * 60}vh;--r:${Math.random() * 720}deg;animation-delay:${Math.random() * 0.15}s`;
    fx.appendChild(p); setTimeout(() => p.remove(), 1900);
  }
}

// One action can complete a story step, two quests and a trophy at once. Rewards are
// stacked into a single toast so the screen stays readable; modals keep a fixed order.
function handleEvents(events = []) {
  // Focus mode: nothing covers the page and one line per action. XP, what the action did to the work, and a count of
  // everything else (trophies, quests, loot, skills), which is filed under Activity on Home instead of shown.
  const focus = !!G.S?.settings?.focus;
  const WORK = new Set(['unlock', 'claim', 'redpenFixed', 'redpenClean', 'redpenPass', 'dareDone', 'notesFixed', 'headliner', 'callshot', 'stake']);
  const xp = events.filter((e) => e.type === 'xp');
  if (xp.length && !focus) {
    const total = xp.reduce((a, e) => a + e.amount, 0);
    const reasons = xp.slice(0, 5).map((e) => `${esc(e.reason)} +${e.amount}${e.flow > 1 ? ` <span class="mult" title="Flow bonus">Flow ×${e.flow}</span>` : ''}${e.skillPct > 0 ? ` <span class="mult skillmult" title="${esc(e.skill || 'Skill')} skill bonus">+${e.skillPct}% skill</span>` : ''}`).join('<br>') + (xp.length > 5 ? `<br>+${xp.length - 5} more` : '');
    toast(`<b class="xpn">+${total} XP</b><div class="small">${reasons}</div>`, 'xp'); SFX.xp();
  }
  const lines = []; let sfx = null; let confetti = false; let cls = 'quest';
  const work = []; let cur = null;
  const line = (icon, head, sub) => { const h = `<div class="rl"><b>${icon} ${head}</b>${sub ? `<div class="small">${sub}</div>` : ''}</div>`; lines.push(h); if (cur && WORK.has(cur.type)) work.push(h); };
  for (const e of events) {
    cur = e;
    if (e.type === 'quest') { line(e.boss ? '☠' : e.kind === 'story' ? '★' : e.kind === 'daily' ? '☀' : e.kind === 'weekly' ? '📅' : e.kind === 'encore' ? '✦' : '◆', `${e.boss ? 'BOSS DOWN' : e.kind === 'story' ? 'Story step' : e.kind === 'daily' ? 'Daily quest' : e.kind === 'weekly' ? 'Weekly quest' : e.kind === 'encore' ? 'Encore quest' : 'Bounty'}: ${esc(e.text)}`, `${esc(rewardText(e.reward))}${e.heat > 1 ? ` · heat ×${e.heat}` : ''}`); sfx = 'quest'; }
    else if (e.type === 'achievement') { line('🏆', `Trophy: ${esc(e.name)}`, `${esc(e.blurb)} · +${e.coins}¢`); }
    else if (e.type === 'unlock') { line('🔓', `Unlocked: ${esc(e.name)}`, esc(e.blurb)); cls = 'unlock'; }
    else if (e.type === 'streak') line('🔥', `Streak: ${e.days} day${e.days > 1 ? 's' : ''}`, 'You showed up today.');
    else if (e.type === 'skill') line('▲', `${esc(e.name)} skill → Lv ${e.level}`, `+2% XP on ${esc(e.name.toLowerCase())} work`);
    else if (e.type === 'card') line('▚', `Card drop: ${esc(e.name)}`, `${esc(e.rarity)}${e.isNew ? ' · NEW' : ` · duplicate → +${e.dust}¢`}`);
    else if (e.type === 'loot' && e.reason && !events.some((x) => x.type === 'chest' && x.name === e.reason) && (e.packs || e.rare || e.title || /^(Gut streak|Gauntlet|Day \d+ streak)/.test(e.reason))) line('✚', `${esc(e.reason)}`, `${esc(rewardText(e))}${e.title ? ' — wear it from You → Settings' : ''}`);
    else if (e.type === 'episode') { line('▤', `${esc(e.series)} — episode ${e.n} done`, e.n % 3 === 0 ? 'Third-episode pack dropped.' : 'The run is alive.'); sfx = 'quest'; }
    else if (e.type === 'envelope') { line('✉', 'An envelope from Mo is in your Inbox', esc(e.text)); }
    else if (e.type === 'redpenFixed') { line('✎', `Red pen: ${e.n} note${e.n > 1 ? 's' : ''} fixed`, esc(e.notes.join(' · '))); sfx = 'quest'; }
    else if (e.type === 'redpenClean') { line('✎', 'Second pass done — clean copy', `${e.fixed} of ${e.total} fixed · +${e.coins}¢${e.more ? ' · another read is open if you want it' : ''}`); sfx = 'quest'; confetti = true; }
    else if (e.type === 'claim') { line('❝', e.status === 'sourced' ? 'Claim sourced' : e.status === 'own' ? 'Claim marked as your own data' : 'Claim on the read-before-posting list', `${e.sourced} sourced · ${e.todo} to read before posting`); }
    else if (e.type === 'redpenPass') { line('✎', `Red pen${e.lens ? ` — ${esc(e.lens)}` : ''}: ${e.n} note${e.n > 1 ? 's' : ''}`, 'Each one quotes your line and asks for one change.'); }
    else if (e.type === 'dareDone') { line('✎', `Editor's dare beaten${e.third ? ' — all three on this piece' : ''}`, `${esc(e.text)} · +${e.coins}¢`); sfx = 'quest'; }
    else if (e.type === 'notesFixed') line('✎', `${e.n} editor's note${e.n > 1 ? 's' : ''} cleared`, esc((e.notes || []).slice(0, 2).join(' · ')));
    else if (e.type === 'encore') { line('✦', e.n > 1 ? 'Double Encore board is up' : 'Encore board is up', 'A short set of three. Each one pays on its own, and the third opens a rare pack.'); }
    else if (e.type === 'headliner') { if (e.won) { line('🎤', `Headliner #${e.n} is yours`, `“${esc(e.line)}” goes on your Marquee · +${e.reward.coins}¢ · rare pack`); confetti = true; sfx = 'quest'; } else line('🎤', e.near ? 'One lock short' : 'The locks held', `${esc((e.broke || []).slice(0, 2).join(' · '))}${e.left > 0 ? (e.near ? ' · the next take is free' : ` · another take: ${e.retry}¢`) : ''}`); }
    else if (e.type === 'callshot') { line('🎯', e.won ? `Called ${esc(e.call)}, hit ${esc(e.rank)}: +${e.payout - e.stake}¢` : `Called ${esc(e.call)}, landed ${esc(e.rank)}: −${e.stake}¢`, e.won ? `${e.stake}¢ became ${e.payout}¢` : 'The call was the bet. Run it back.'); if (e.won) confetti = true; }
    else if (e.type === 'stake') line(e.won ? '¢' : '¢', e.won ? `High Stakes: +${e.amount}¢` : `High Stakes: −${e.amount}¢`, '');
    else if (e.type === 'chapter') { line('📖', `New chapter: ${esc(e.name)}`, esc(e.intro)); cls = 'unlock'; }
    else if (e.type === 'chapterDone') { line('🏁', `Chapter complete: ${esc(e.name)}`, 'A chest is waiting.'); confetti = true; }
    else if (e.type === 'chest') { line('🎁', esc(e.name), esc(rewardText(e.reward))); sfx = 'pack'; confetti = true; }
    else if (e.type === 'milestone') { line('👁', esc(e.text), ''); confetti = true; }
    else if (e.type === 'toast') { toast(esc(e.text), e.tone || ''); if (e.tone === 'bad') SFX.bad(); }
    else if (e.type === 'followers' && e.delta) toast(`<b>${e.delta > 0 ? '▲ +' : '▼ '}${num(e.delta)} on ${esc(e.name)}</b><div class="small">Now ${num(e.total)} — real people.</div>`, e.delta > 0 ? 'quest' : '');
    else if (e.type === 'bought') toast(`<b>Bought ${esc(e.name)}</b><div class="small">−${e.price}¢</div>`);
    else if (e.type === 'photo') { toast(`<b>📸 Photo finish</b><div class="small">${e.need} point${e.need === 1 ? '' : 's'} short of rank ${esc(e.rank || e.next)}. One free retake of round ${e.round}.</div>`, 'quest', 7000); sfx = 'quest'; }
    else if (e.type === 'photoDone') toast(e.gain > 0 ? `<b>📸 Retake +${e.gain}</b><div class="small">${e.up ? `That took rank ${esc(e.up)}.` : 'Closer, and nothing lost.'}</div>` : '<b>📸 The first take stood</b><div class="small">Nothing lost.</div>', e.up ? 'quest' : 'info', 5000);
    else if (e.type === 'fightDone') { G.ui.sprint.card = null; toast(`<b>🥊 ${e.won ? 'Won' : 'Lost'} ${e.w}–${e.l} against ${esc(e.name)}</b><div class="small">+${e.coins}¢${e.sweep && e.first ? ' and a card pack for the sweep' : ''}${e.won && e.first ? ' · their name is on your record' : ''}</div>`, 'quest', 8000); if (e.won) confetti = true; sfx = 'quest'; }
    else if (e.type === 'sprintDone') { toast(`<b>⏱ ${e.total} pts — rank ${esc(e.rank)}</b><div class="small">${e.pb && e.prevBest ? `New personal best (was ${e.prevBest}). ` : ''}+${e.coins}¢</div>`, 'quest', 8000); if (e.pb || ['A', 'S', 'S+', 'SS'].includes(e.rank)) confetti = true; sfx = 'quest'; }
  }
  if (focus) {
    const total = xp.reduce((a, e) => a + e.amount, 0); const rest = lines.length - work.length;
    if (total || work.length || rest) toast(`${total ? `<b class="xpn">+${total} XP</b>` : ''}${work.slice(0, 2).join('')}${rest ? `<div class="small dim">${rest} reward${rest > 1 ? 's' : ''} filed under Activity</div>` : ''}`, work.length ? `${cls} rewards` : 'xp', work.length ? 4200 : 2600);
  } else if (lines.length) {
    const shown = lines.slice(0, 4).join('') + (lines.length > 4 ? `<div class="small">+${lines.length - 4} more — all of it is in Activity on Home</div>` : '');
    toast(shown, `${cls} rewards`, 6500 + Math.min(4, lines.length) * 1200);
    if (sfx) SFX[sfx]();
  }
  if (confetti && !focus) burst();
  // Mo: one line per action, letters first
  const mos = events.filter((e) => e.type === 'mo'); const say = mos.find((e) => e.letter) || mos[0];
  if (say && !focus) toast(`<span class="mo-av">${say.from === 'algo' ? '◌' : 'Mo'}</span><div>${esc(say.text)}</div>`, `mo ${say.from}`, 9000);
  // modals, always in the same order: what you made → what you earned → what you pulled
  for (const e of events.filter((x) => x.type === 'finished')) {
    if (focus && e.mode !== 'shipped') { toast(`<b>Banked: ${esc(e.craft.grade)} ${e.craft.score}</b><div class="small">“${esc(clip(e.topic, 60))}” is in the Vault.</div>`, 'quest', 5000); continue; }
    SFX.grade(); if (e.mode === 'shipped') burst();
    modal(`<div class="lvlup"><div class="eyebrow">${e.mode === 'shipped' ? 'Shipped — it is live on the real internet' : 'Banked in the Vault'}</div>${gradeBadge(e.craft.grade, 'xxl')}<div class="lvlup-t">Craft score ${e.craft.score}/100</div><div class="small">“${esc(clip(e.topic, 80))}”</div>
      ${e.mode === 'shipped' ? `<div class="small">${e.verified ? 'Verified live ✓ — real numbers will show up when you sync.' : 'Saved on your honor — log its numbers when you check in.'} Come back in 24h for the stats check-in.</div>` : '<div class="small">It counts as finished. Polish it, work the production board, or ship it from the Vault any time for the big loot.</div>'}
      <button type="button" class="btn primary big" data-act="closeModal">Next</button></div>`, e.mode === 'shipped' ? 'Shipped' : 'Banked');
  }
  // A pack the player opened by hand shows its cards before anything the cards set off (a trophy level-up, say).
  const showPacks = () => {
    for (const e of events.filter((x) => x.type === 'pack')) {
      SFX.pack();
      modal(`<div class="packopen"><div class="eyebrow">${e.rare ? 'Rare pack' : 'Card pack'} opened — ${e.cards.length} cards</div><div class="pack-cards">${e.cards.map((c, i) => `<div class="flip" style="animation-delay:${i * 0.12}s">${cardFace(card(c.id), true, 1)}<div class="small center">${c.isNew ? '<b>NEW</b>' : `duplicate → +${c.dust}¢`}</div></div>`).join('')}</div>
        ${e.rare && G.V.loot?.rareOdds ? `<div class="dim small">Rare pack: the first card is rare or better (rare ${G.V.loot.rareOdds.rare}% · epic ${G.V.loot.rareOdds.epic}% · legendary ${G.V.loot.rareOdds.legendary}%), and none of the three is a duplicate while your binder has room. The other two cards use the normal odds below.</div>` : ''}
        ${G.V.loot?.odds ? `<div class="dim small">Per card: common ${G.V.loot.odds.common}% · rare ${G.V.loot.odds.rare}% · epic ${G.V.loot.odds.epic}% · legendary ${G.V.loot.odds.legendary}%. An epic is certain within ${G.V.loot.epicIn} more pack${G.V.loot.epicIn > 1 ? 's' : ''}, a legendary within ${G.V.loot.legendaryIn}.</div>` : ''}
        <button type="button" class="btn primary big" data-act="closeModal">Add to binder</button></div>`, 'Pack opened');
    }
  };
  const packsFirst = events.some((x) => x.type === 'pack') && !events.some((x) => x.type === 'finished');
  if (packsFirst) showPacks();
  // A level-up never covers a running clock: mid-Sprint it becomes a one-line toast and the dialog waits for the run to end.
  const racing = !!(G.S?.sprint?.run && !G.S.sprint.run.done);
  const lvls = events.filter((x) => x.type === 'levelup');
  if (racing && lvls.length) { heldLevelups.push(...lvls); toast(`<b>⬆ Level ${lvls[lvls.length - 1].level}</b><div class="small">Details when the run is over.</div>`, 'unlock', 4000); }
  const due = racing ? [] : [...heldLevelups.splice(0), ...lvls];
  // Two or three levels from one action arrive as one dialog, not a stack of them.
  if (due.length && focus) {
    const e = due[due.length - 1]; const unlocks = due.flatMap((x) => x.unlocks || []);
    toast(`<b>⬆ Level ${e.level} — ${esc(e.title)}</b><div class="small">${unlocks.length ? `Unlocked: ${esc(unlocks.map((u) => u.name).join(', '))}. ` : ''}${esc(due.map((x) => rewardText(x.reward)).filter(Boolean).join(' · '))}</div>`, 'unlock', 7000);
  } else if (due.length) {
    const e = due[due.length - 1]; const unlocks = due.flatMap((x) => x.unlocks || []); const rewards = due.map((x) => rewardText(x.reward)).filter(Boolean);
    SFX.level(); burst();
    modal(`<div class="lvlup"><div class="eyebrow">Level up${due.length > 1 ? ` — ${due.length} levels at once` : ''}</div><div class="lvlup-n">Level ${e.level}</div><div class="lvlup-t">${esc(e.title)}</div>
      ${unlocks.length ? `<div class="lvlup-unlocks">${unlocks.map((u) => `<div class="lvlup-unlock" data-card><b>🔓 ${esc(u.name)}</b><div class="small">${esc(u.blurb || '')}${u.where ? ` <i>${esc(u.where)}.</i>` : ''}</div></div>`).join('')}</div>` : ''}
      <div class="small">Reward: ${esc(rewards.join(' · ')) || '—'}</div>
      <button type="button" class="btn primary big" data-act="closeModal">Let's go</button>
      ${e.level <= 4 && !(G.S.counters?.focus_toggles > 0) ? '<div class="small dim focus-offer">Rather not be interrupted? <button type="button" class="linkbtn" data-act="focusOn">Switch to Focus mode</button>: levels, loot and banked pieces become one quiet line each. Change it any time in You → Settings.</div>' : ''}</div>`, `Level ${e.level}`);
  }
  if (!packsFirst) showPacks();
}

// ---------------- render ----------------
function render() {
  if (!G.S) return;
  const ae = document.activeElement; const focusKey = ae?.dataset?.keep; const sel = focusKey && ae.selectionStart != null ? [ae.selectionStart, ae.selectionEnd] : null;
  const scroll = $('#main')?.scrollTop;
  document.body.dataset.theme = G.S.shop?.theme || 'neon';
  if (G.ui.loggedOff) os.innerHTML = loggedOff();
  else if (!G.S.profile.onboarded) os.innerHTML = onboarding();
  else {
    if (!VIEWS[G.route] || !unlocked(G.route)) G.route = 'home';
    os.innerHTML = shell(VIEWS[G.route]());
    if (scroll && G._lastRoute === `${G.route}/${G.arg || ''}`) $('#main').scrollTop = scroll;
    G._lastRoute = `${G.route}/${G.arg || ''}`;
  }
  document.title = `CreatorSim — ${G.ui.loggedOff ? 'Logged off' : !G.S.profile.onboarded ? 'Create your creator' : (G.V.apps.find((a) => a.id === G.route)?.name || 'Home')}`;
  if (focusKey) { const el = document.querySelector(`[data-keep="${CSS.escape(focusKey)}"]`); if (el && el.type !== 'checkbox' && el.type !== 'radio') { el.focus(); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ } } }
  document.querySelectorAll('[data-count]').forEach(updateCount);
}
// The browser keeps a copy of the save. A hosted copy of the game can lose its disk (a free host put to sleep); when
// that happens the next visit hands the copy back instead of starting over.
const BACKUP = 'creatorsim.backup';
function setState(d) {
  if (d.state) { G.S = d.state; try { localStorage.setItem(BACKUP, JSON.stringify({ pid: d.state.id, at: Date.now(), state: d.state })); } catch { /* storage full or blocked: the server copy is still the record */ } }
  if (d.view) G.V = d.view;
}
async function restoreFromBrowser(pid) {
  try {
    const b = JSON.parse(localStorage.getItem(BACKUP) || 'null'); if (!b || b.pid !== pid || !b.state) return null;
    await api('/api/restore', { pid, state: b.state });
    return await api(`/api/state?pid=${encodeURIComponent(pid)}`);
  } catch { return null; }
}
function nav(to, arg = null) {
  G.route = to; G.arg = arg; G.ui.studio.stage = null;
  if (to === 'gut' && G.ui.gut.reveal) { G.ui.gut.reveal = null; G.ui.gut.pair = null; }   // an answered round is history: never replay its verdict on the way back in
  const h = `#/${to}${arg ? '/' + arg : ''}`; if (location.hash !== h) history.pushState(null, '', h);
  render(); $('#main')?.scrollTo(0, 0); onEnter();
}
function fromHash() { const [, r, a] = location.hash.split('/'); G.route = r || 'home'; G.arg = a || null; }
window.addEventListener('popstate', () => { fromHash(); if (G.route === 'gut' && G.ui.gut.reveal) { G.ui.gut.reveal = null; G.ui.gut.pair = null; } render(); onEnter(); });

async function act(action, opts = {}) {
  if (busy && !opts.force) return null;
  busy = true; document.body.classList.add('busy');
  try {
    const d = await api('/api/act', { pid: G.pid, action });
    setState(d); handleEvents(d.events); return d;
  } catch (e) { toast(esc(e.message), 'bad', 7000); SFX.bad(); return null; } finally { busy = false; document.body.classList.remove('busy'); if (!opts.noRender) render(); }
}

function onEnter() {
  if (!G.S?.profile.onboarded || G.ui.loggedOff) return;
  if (G.route === 'gut' && !G.ui.gut.loading && (!G.ui.gut.pair || G.ui.gut.reveal)) H.gutNext();
  if (G.route === 'scout' && !G.ui.scout.items && !G.ui.scout.loading) H.scoutLoad();
  if (G.route === 'teardown' && !G.ui.teardown.hits && !G.ui.teardown.loading) H.tdLoad();
  if (G.route === 'sprint' && unlocked('fight') && !G.ui.sprint.card && !G.ui.sprint.cardLoading && !G.ui.sprint.cardError && !(G.S.sprint?.run && !G.S.sprint.run.done)) H.fightCard();
  if (G.route === 'inbox' && G.V.badges.inbox) act({ type: 'inbox.read' });
  if (G.route === 'cards' && G.S.newCards.length) setTimeout(() => { if (G.route !== 'cards') act({ type: 'cards.seen' }); }, 60000);
}

// ---------------- live counters ----------------
const CJK = /[㐀-鿿豈-﫿぀-ヿ가-힯]/g;
function measure(text, unit) {
  const t = text.trim(); const cjk = (t.match(CJK) || []).length; const chars = [...t].length;
  const zh = chars > 0 && cjk / chars > 0.3;   // same rule as the scorer: Chinese text is counted in 字
  if (unit === 'c') return zh ? [chars, '字'] : [chars + cjk, 'chars'];
  if (unit === 'posts') return [t ? t.split(/\n\s*\n/).filter((x) => x.trim()).length : 0, 'posts'];
  if (unit === 'lines') return [t ? t.split('\n').filter((x) => x.trim()).length : 0, 'lines'];
  const latin = (t.replace(CJK, ' ').match(/[A-Za-z0-9$%][A-Za-z0-9'’$%.\-]*/g) || []).length;
  return zh ? [cjk + latin, '字'] : [latin + Math.round(cjk / 1.7), 'words'];
}
function updateCount(el) {
  const out = document.querySelector(`[data-count-for="${CSS.escape(el.dataset.keep)}"]`); if (!out) return;
  const [n, u] = measure(el.value, el.dataset.count); let text = `${n} ${u}`;
  if (el.dataset.count === 'posts' && el.dataset.perPost) {   // a thread writer needs each post's count while typing, not after scoring
    const cap = Number(el.dataset.perPost); const posts = el.value.trim().split(/\n\s*\n/).filter((x) => x.trim());
    const lens = posts.map((x) => measure(x, 'c')); const zh = lens.some((l) => l[1] === '字'); const lim = zh ? Math.floor(cap / 2) : cap;
    const over = lens.map((l, i) => (l[0] > lim ? `post ${i + 1} is ${l[0]}/${lim}` : null)).filter(Boolean);
    const cur = posts.length ? lens[lens.length - 1][0] : 0;
    text += posts.length ? ` · this post ${cur}/${lim}${over.length ? ` · over: ${over.join(', ')}` : ' · all within the limit'}` : '';
  }
  out.textContent = text;
}

// ---------------- handlers ----------------
function form(el, name) {
  const root = el.closest(`[data-form="${name}"]`) || document.querySelector(`[data-form="${name}"]`); const out = {};
  if (!root) return out;
  root.querySelectorAll('[name]').forEach((i) => {
    if (i.type === 'checkbox') { if (i.name === 'platforms') { (out.platforms ||= []); if (i.checked) out.platforms.push(i.value); } else out[i.name] = i.checked; }
    else if (i.type === 'radio') { if (i.checked) out[i.name] = i.value; }
    else out[i.name] = i.value;
  });
  return out;
}
const piece = (id) => G.S.pieces.find((p) => p.id === id);

const H = {
  closeModal: () => closeModal(),
  nav: (el) => nav(el.dataset.to),
  go: (el) => { const to = el.dataset.to; if (to === 'vault') { const done = G.S.pieces.find((p) => p.finishedAt); G.ui.studio.newOpen = false; if (done) nav('studio', done.id); else nav('studio'); } else if (to === 'studio' && el.dataset.piece) nav('studio', el.dataset.piece); else if (to === 'studio' && !G.S.pieces.some((p) => p.status === 'wip')) { G.ui.studio.newOpen = true; nav('studio'); } else nav(unlocked(to) ? to : 'home'); },
  lockedApp: (el) => { const a = G.V.apps.find((x) => x.id === el.dataset.id); toast(`<b>🔒 ${esc(a.name)}</b><div class="small">Unlocks at level ${a.level}. ${esc(a.blurb || '')}</div>`, 'unlock'); },
  obPlat: () => { setKeep('ob:platforms', [...document.querySelectorAll('input[name=platforms]:checked')].map((i) => i.value).join(',')); },
  onboard: async (el) => {
    const f = form(el, 'onboard');
    const d = await act({ type: 'onboard', ...f, tz: new Date().getTimezoneOffset() });
    if (d) { dropKeep('ob:'); nav('home'); }
  },
  toggleNew: () => { G.ui.studio.newOpen = !G.ui.studio.newOpen; render(); },
  drawPrompt: async () => { const d = await act({ type: 'prompt.draw' }, { noRender: true }); if (d?.result?.prompt) G.ui.studio.prompt = d.result.prompt; render(); },
  usePrompt: () => { setKeep('np:topic', G.ui.studio.prompt.text); if (G.ui.studio.prompt.formatHint && G.S.cards[G.ui.studio.prompt.formatHint]) setKeep('np:format', G.ui.studio.prompt.formatHint); render(); },
  newPiece: async (el) => {
    const f = form(el, 'newPiece'); const extra = G.ui.studio.fromIdea || {};
    const d = await act({ type: 'piece.new', ...f, ...extra }, { noRender: true });
    if (d?.result?.pieceId) { dropKeep('np:topic'); dropKeep('np:promise'); G.ui.studio.fromIdea = null; G.ui.studio.prompt = null; G.ui.studio.newOpen = false; nav('studio', d.result.pieceId); } else render();
  },
  addIdea: async (el) => { const f = form(el, 'idea'); const d = await act({ type: 'idea.add', text: f.text }); if (d) { dropKeep('idea:'); render(); } },
  delIdea: (el) => act({ type: 'idea.del', id: el.dataset.id }),
  ideaToPiece: (el) => { const i = G.S.ideas.find((x) => x.id === el.dataset.id); if (!i) return; setKeep('np:topic', i.ref?.title && i.source === 'trend' ? i.text : i.text); G.ui.studio.fromIdea = { ideaId: i.id, seedHook: i.hook || undefined }; G.ui.studio.newOpen = true; nav('studio'); toast('Idea loaded into a new piece — pick a platform and start.', 'info'); },
  openPiece: (el) => nav('studio', el.dataset.id),
  delPiece: async (el) => { if (confirm('Delete this unfinished piece?')) await act({ type: 'piece.del', id: el.dataset.id }); },
  stage: (el) => { G.ui.studio.stage = el.dataset.stage; render(); $('#main').scrollTo(0, 0); },
  scoreHook: async (el) => {
    const f = form(el, 'hook'); const id = el.dataset.id;
    const d = await act({ type: 'piece.hook', id, text: f.text, formulaId: f.formulaId || undefined }, { noRender: true });
    if (d) { SFX.grade(); G.ui.studio.stage = 'hook'; }
    render();
  },
  pickHook: (el) => act({ type: 'piece.pickHook', id: el.dataset.id, idx: Number(el.dataset.idx) }),
  prod: (el) => act({ type: 'piece.prod', id: el.dataset.id, i: Number(el.dataset.i) }),
  // series
  seriesToggle: () => { const ui = (G.ui.series ||= {}); ui.newOpen = !ui.newOpen; render(); },
  seriesCancel: () => { const ui = (G.ui.series ||= {}); ui.fromPiece = null; ui.newOpen = false; render(); },
  seriesFrom: (el) => { const p = piece(el.dataset.id); const ui = (G.ui.series ||= {}); ui.fromPiece = p.id; setKeep('sr:name', ''); setKeep('sr:premise', p.promise || ''); nav('series'); },
  seriesNew: async (el) => { const f = form(el, 'series'); const ui = (G.ui.series ||= {}); const d = await act({ type: 'series.new', name: f.name, premise: f.premise, platform: f.platform, kind: f.kind, fromPiece: ui.fromPiece || undefined }); if (d) { dropKeep('sr:'); ui.fromPiece = null; ui.newOpen = false; render(); } },
  seriesPlan: async (el) => { const id = el.dataset.id; const text = document.querySelector(`[data-keep="plan:${CSS.escape(id)}"]`)?.value ?? keep(`plan:${id}`, ''); const d = await act({ type: 'series.plan', id, text }); if (d) { dropKeep(`plan:${id}`); render(); } },
  seriesUnplan: (el) => act({ type: 'series.unplan', id: el.dataset.id, planId: el.dataset.plan }),
  seriesDel: async (el) => { if (confirm('End this series? Its episodes stay in your Vault.')) await act({ type: 'series.del', id: el.dataset.id }); },
  seriesStart: (el) => {
    const sr = (G.S.series || []).find((x) => x.id === el.dataset.id); if (!sr) return; const plan = sr.plans.find((x) => x.id === el.dataset.plan);
    setKeep('np:platform', sr.platform); setKeep('np:kind', sr.kind); setKeep('np:topic', plan ? plan.text : ''); setKeep('np:promise', '');
    G.ui.studio.fromIdea = { seriesId: sr.id, planId: plan?.id }; G.ui.studio.newOpen = true; nav('studio');
  },
  outlineSave: async (el) => { const o = outlineOf(el.dataset.id); const d = await act({ type: 'piece.outline', id: el.dataset.id, outline: o }); if (d) toast('Outline saved.', 'info'); },
  outlineInsert: async (el) => {
    const p = piece(el.dataset.id); const o = outlineOf(p.id); const d = await act({ type: 'piece.outline', id: p.id, outline: o }, { noRender: true }); if (!d) return render();
    const k = `body:${p.id}`; const cur = keep(k, p.body || ''); const pts = o.points.filter(Boolean);
    const stub = p.kind === 'article'
      ? [o.claim, ...pts.map((x) => `## ${x}`), o.objection ? `## The strongest objection\n${o.objection}` : '', o.payoff ? `## What to do with this\n${o.payoff}` : '', o.sources ? `Sources: ${o.sources}` : ''].filter(Boolean).join('\n\n')
      : p.kind === 'video'
        ? [`[HOOK] ${p.hook}`, o.claim ? `[SETUP] ${o.claim}` : '', ...pts.map((x, i) => `[${i + 1}] ${x}`), o.objection ? `[TURN] ${o.objection}` : '', o.payoff ? `[CTA] ${o.payoff}` : ''].filter(Boolean).join('\n\n')
        : [p.hook, o.claim, ...pts, o.objection, o.payoff].filter(Boolean).join('\n\n');
    const has = cur.trim() && cur.trim() !== String(p.hook || '').trim() && cur.trim() !== `[HOOK] ${p.hook}`.trim();
    setKeep(k, has ? `${cur.trimEnd()}\n\n${stub}` : stub); setKeep(`ol:${p.id}:open`, '0'); render();
    toast('<b>Stubs are in the draft.</b><div class="small">Write under each one, then delete any you do not need.</div>', 'quest', 5000);
  },
  insertSkeleton: (el) => { const p = piece(el.dataset.id); const f = card(p.formatId); if (!f) return; const k = `body:${p.id}`; const cur = keep(k, p.body || ''); setKeep(k, `${cur ? cur.trimEnd() + '\n\n' : ''}${f.structure.map((s, i) => `[${i + 1}. ${s}]\n`).join('\n')}`); render(); },
  scoreDraft: async (el) => { const f = form(el, 'draft'); const d = await act({ type: 'piece.draft', id: el.dataset.id, body: f.body }, { noRender: true }); if (d) { SFX.grade(); G.ui.studio.stage = 'draft'; } render(); },
  scorePackage: async (el) => { const f = form(el, 'package'); const d = await act({ type: 'piece.package', id: el.dataset.id, pkg: f }, { noRender: true }); if (d) { SFX.grade(); G.ui.studio.stage = 'package'; } render(); },
  preflight: async (el) => { const f = form(el, 'preflight'); const n = Number(el.dataset.n); const checks = Array.from({ length: n }, (_, i) => !!f[`pf${i}`]); const d = await act({ type: 'piece.preflight', id: el.dataset.id, checks }, { noRender: true }); if (d) G.ui.studio.stage = null; render(); },
  downloadPiece: (el) => { const p = piece(el.dataset.id); const a = document.createElement('a'); const making = ['video', 'short', 'carousel'].includes(p.kind); a.href = URL.createObjectURL(new Blob([making ? `${shipText(p)}\n\n--- ${p.kind === 'carousel' ? 'SLIDES' : 'SCRIPT'} ---\n\n${p.body || ''}` : shipText(p)], { type: 'text/plain;charset=utf-8' })); a.download = `${(p.topic || 'piece').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 50)}.txt`; a.click(); toast('Saved as a text file.', 'info'); },
  prompterOpen: (el) => prompterOpen(piece(el.dataset.id)),
  tpToggle: () => tpPlay(!TP.playing),
  tpSpeed: (el) => { TP.wpm = Math.max(80, Math.min(260, TP.wpm + Number(el.dataset.d))); setKeep('tp:wpm', TP.wpm); tpPaint(); },
  tpSize: (el) => { TP.size = Math.max(24, Math.min(96, TP.size + Number(el.dataset.d))); setKeep('tp:size', TP.size); tpPaint(); },
  tpMirror: () => { TP.mirror = !TP.mirror; tpPaint(); },
  tpRestart: () => { tpPlay(false); const sc = document.getElementById('tp-scroll'); if (sc) { sc.scrollTop = 0; TP.y = 0; } },
  tpClose: () => prompterClose(),
  copy: async (el) => { const p = piece(el.dataset.id); try { await navigator.clipboard.writeText(shipText(p)); toast('Copied. Go paste it where it belongs.', 'info'); } catch { toast('Couldn\'t reach the clipboard — open the preview below and copy from there.', 'bad'); } },
  bank: async (el) => { const d = await act({ type: 'piece.bank', id: el.dataset.id }); if (d) { G.ui.studio.stage = null; nav('studio'); } },
  ship: async (el) => { const f = form(el, 'ship'); toast('Checking the real platform…', 'info', 2500); const d = await act({ type: 'piece.ship', id: el.dataset.id, url: f.url }); if (d) { dropKeep(`ship:${el.dataset.id}`); if (d.note) toast(esc(d.note), 'info', 9000); } },
  logStats: async (el) => { const f = form(el, 'stats'); const stats = {}; for (const k of ['views', 'likes', 'comments', 'shares']) if (f[k] !== '') stats[k] = Number(f[k]); const d = await act({ type: 'piece.stats', id: el.dataset.id, stats }); if (d) dropKeep(`st:${el.dataset.id}`), render(); },
  remix: async (el) => { const f = form(el, 'remix'); const [platform, kind] = String(f.target || '').split(':'); const d = await act({ type: 'piece.remix', id: el.dataset.id, platform, kind }, { noRender: true }); if (d?.result?.pieceId) nav('studio', d.result.pieceId); else render(); },
  openChest: (el) => act({ type: 'chest.open', id: el.dataset.id }),
  openPack: (el) => act({ type: 'pack.open', rare: !!el.dataset.rare }),
  cardsTab: (el) => { G.ui.cards.tab = el.dataset.tab; render(); },
  buy: (el) => act({ type: 'shop.buy', item: el.dataset.item }),
  marketBuy: (el) => act({ type: 'market.buy', id: el.dataset.id }),
  theme: (el) => act({ type: 'theme.set', id: el.dataset.id }),
  // channels
  link: async (el) => {
    const f = form(el, 'link'); const ui = G.ui.channels; ui.linking = true; ui.linkNote = null; render();
    const d = await act({ type: 'platform.link', platform: f.platform, handle: f.handle, followers: f.followers, confirmManual: ui.needManual }, { force: true, noRender: true });
    ui.linking = false;
    if (d?.needManual) { ui.needManual = true; ui.linkNote = `${d.note} Type your current number and press Link again.`; }
    else if (d) { ui.needManual = false; ui.linkNote = d.note || null; dropKeep('link:handle'); dropKeep('link:followers'); }
    render();
  },
  unlink: async (el) => { if (confirm('Unlink this account? Its history stays in your save file until you do.')) await act({ type: 'platform.unlink', platform: el.dataset.platform }); },
  manualFollowers: async (el) => { const f = form(el, 'manual'); if (f.followers === '') return toast('Type the number first.', 'bad'); const d = await act({ type: 'platform.update', platform: el.dataset.platform, followers: Number(f.followers), source: 'manual' }); if (d) dropKeep(`mf:${el.dataset.platform}`), render(); },
  sync: async () => { const ui = G.ui.channels; ui.syncing = true; render(); const d = await act({ type: 'sync' }, { force: true, noRender: true }); ui.syncing = false; if (d) { ui.syncReport = d.report; if (!d.events.some((e) => e.type === 'followers' && e.delta)) toast('Synced. No change since last check — the next post is the lever.', 'info'); } render(); },
  addRival: async (el) => { const f = form(el, 'rival'); const ui = G.ui.channels; ui.addingRival = true; render(); const d = await act({ type: 'rival.add', platform: f.platform, handle: f.handle, followers: f.followers, confirmManual: true }, { force: true, noRender: true }); ui.addingRival = false; if (d) { dropKeep('rv:handle'); dropKeep('rv:followers'); if (d.note) toast(esc(d.note), 'info', 8000); } render(); },
  delRival: (el) => act({ type: 'rival.del', id: el.dataset.id }),
  engage: async (el) => { const f = form(el, 'engage'); const d = await act({ type: 'engage.log', url: f.url, note: f.note }); if (d) dropKeep('eg:'), render(); },
  revenue: async (el) => { const f = form(el, 'revenue'); const d = await act({ type: 'revenue.add', amount: Number(f.amount), currency: f.currency, source: f.source }); if (d) dropKeep('rev:amount'), render(); },
  // gut check
  gutNext: async () => {
    const ui = G.ui.gut; ui.loading = true; ui.error = null; ui.reveal = null; ui.why = null; ui.choice = null; ui.saved = false; ui.hint = null; render();
    try { const d = await api('/api/gut/next', { pid: G.pid }); ui.pair = d.pair; } catch (e) { ui.error = e.message; ui.pair = null; }
    ui.loading = false; render();
  },
  gutPick: async (el) => {
    const ui = G.ui.gut; if (busy || !ui.pair || ui.reveal) return; busy = true;
    try {
      const d = await api('/api/gut/answer', { pid: G.pid, pairId: ui.pair.id, choice: el.dataset.choice, stake: Number(keep('gut:stake', 0)) || 0 });
      ui.choice = el.dataset.choice; ui.reveal = d.reveal; setState(d); if (d.reveal.correct) SFX.grade(); else SFX.bad(); handleEvents(d.events);
    } catch (e) { ui.error = e.message; }
    busy = false; render();
  },
  gutHint: async () => {
    const ui = G.ui.gut; if (busy || !ui.pair || ui.reveal || ui.hint) return; busy = true;
    try { const d = await api('/api/gut/hint', { pid: G.pid }); setState(d); ui.hint = d.hint; handleEvents(d.events); } catch (e) { toast(esc(e.message), 'bad'); }
    busy = false; render();
  },
  gutSkip: async () => {
    const ui = G.ui.gut; if (busy || !ui.pair || ui.reveal) return; busy = true;
    try { const d = await api('/api/gut/skip', { pid: G.pid }); setState(d); ui.pair = d.pair; ui.free = d.free; ui.hint = null; handleEvents(d.events); } catch (e) { toast(esc(e.message), 'bad'); }
    busy = false; render();
  },
  gutSave: async () => { const d = await act({ type: 'gut.save' }, { noRender: true }); if (d) G.ui.gut.saved = true; render(); },
  gutWhy: async (el) => { G.ui.gut.why = el.dataset.tag; await act({ type: 'gut.why', tag: el.dataset.tag }); },
  teardownGut: () => { const r = G.ui.gut.reveal; if (!r) return; const w = r[r.winner]; G.ui.teardown.item = { title: w.text, url: w.url, author: w.author, sourceLabel: G.ui.gut.pair.sourceLabel, metricValue: w.value, metricLabel: r.metricLabel, labRead: r.winner === 'a' ? r.typeA : r.typeB }; G.ui.teardown.hookType = null; dropKeep('td:why'); dropKeep('td:remix'); nav('teardown'); },
  // sprint
  sprintStart: async (el) => {
    const ui = G.ui.sprint; if (ui.loading) return; ui.loading = true; ui.error = null; render();
    const stake = unlocked('callshot') && el.dataset.timed !== '0' ? Number(keep('call:stake', 0)) || 0 : 0;
    const d = await act({ type: 'sprint.start', timed: el.dataset.timed !== '0', mode: el.dataset.mode || 'sprint', opp: el.dataset.opp || undefined, call: stake && el.dataset.mode !== 'fight' ? { rank: keep('call:rank', 'A'), stake } : null }, { force: true, noRender: true });
    ui.loading = false; if (d) { ui.t0 = Date.now(); ui.key = `${G.S.sprint.run.id}:0`; ui.fired = null; ui.dismissed = null; } else ui.error = 'Could not start a run. Try again.';
    render(); document.querySelector('[data-form="sprint"] textarea')?.focus();
  },
  sprintSubmit: async () => {
    const run = G.S.sprint?.run; if (!run || run.done || run.rounds[run.idx].pts != null) return;
    const k = `sprint:${run.id}:${run.idx}`; const text = document.querySelector('[data-form="sprint"] textarea')?.value ?? keep(k, '');
    G.ui.sprint.fired = `${run.id}:${run.idx}${run.photo?.live ? ':photo' : ''}`;
    const d = await act({ type: 'sprint.submit', text }, { force: true, noRender: true });
    if (d) { dropKeep(k); SFX.grade(); } else G.ui.sprint.fired = null;   // a line sent back (off the subject in a fight) leaves the buzzer armed
    render();
    if (d && G.S.sprint?.run?.photo?.live) document.querySelector('[data-form="sprint"] textarea')?.focus();
  },
  fightCard: async (el) => {
    const ui = G.ui.sprint; if (ui.cardLoading) return; ui.cardLoading = true; ui.cardError = null; render();
    try { const d = await api(`/api/fight/card?pid=${G.pid}${el?.dataset?.fresh ? '&fresh=1' : ''}`); ui.card = d.card; } catch (e) { ui.cardError = e.message; }
    ui.cardLoading = false; render();
  },
  sprintPhotoSkip: async () => { await act({ type: 'sprint.photoSkip' }, { force: true }); },
  sprintNext: async () => { const d = await act({ type: 'sprint.next' }, { noRender: true }); if (d) { const run = G.S.sprint.run; G.ui.sprint.t0 = Date.now(); G.ui.sprint.key = `${run.id}:${run.idx}`; } render(); document.querySelector('[data-form="sprint"] textarea')?.focus(); },
  sprintKeep: (el) => act({ type: 'sprint.keep', i: Number(el.dataset.i) }),
  quietMo: async (el) => { await act({ type: 'profile.update', quietMo: el.dataset.on === '1' }); },
  focusOn: async () => { closeModal(); await act({ type: 'profile.update', focus: true }); toast('<b>Focus mode is on.</b><div class="small">No more dialogs for levels or banked pieces. Turn it off in You → Settings.</div>', 'quest', 6000); },
  planDay: async (el) => { const d = await act({ type: 'piece.plan', id: el.dataset.id, day: el.dataset.day || null }); if (d) toast(el.dataset.day ? `<b>Posting day set: ${esc(el.dataset.day)}</b><div class="small">It is on your Home calendar.</div>` : 'Posting day cleared.', 'quest'); },
  planPick: async (el) => { if (!el.value) return; const d = await act({ type: 'piece.plan', id: el.dataset.id, day: el.value }); if (d) toast(`<b>Posting day set: ${esc(el.value)}</b><div class="small">It is on your Home calendar.</div>`, 'quest'); },
  focusToggle: async (el) => { await act({ type: 'profile.update', focus: el.dataset.on === '1' }); },
  dareTake: async (el) => { await act({ type: 'piece.dare', id: el.dataset.id }); },
  claimEnvelope: async (el) => { await act({ type: 'inbox.claim', id: el.dataset.id }); },
  redpenAsk: async (el) => { await act({ type: 'piece.redpen', id: el.dataset.id }); },
  redpenStet: async (el) => { await act({ type: 'piece.redpen', id: el.dataset.id, stet: el.dataset.note }); },
  dareDrop: async (el) => { await act({ type: 'piece.dare', id: el.dataset.id, drop: true }); },
  sprintQuit: async () => { if (confirm('Quit this run? It won\'t count.')) await act({ type: 'sprint.quit' }); },
  sprintDismiss: () => { G.ui.sprint.dismissed = G.S.sprint?.run?.id; render(); if (unlocked('fight') && !G.ui.sprint.card && !G.ui.sprint.cardLoading) H.fightCard(); },
  // scout
  scoutLoad: async (el) => {
    const ui = G.ui.scout; if (el) ui.tries = 0; ui.loading = true; ui.error = null; render();
    try { const d = await api(`/api/world/trends?pid=${G.pid}`); ui.items = d.items; ui.at = Date.now(); ui.partial = !!d.loading; } catch (e) { ui.error = e.message; ui.partial = false; }
    ui.loading = false; render();
    // A cold catalog answers with a partial list; fetch the rest quietly while the player reads.
    if (ui.partial && (ui.tries = (ui.tries || 0) + 1) <= 3) setTimeout(() => { if (G.route === 'scout' && !ui.loading && ui.angleFor == null && ui.replyFor == null) H.scoutLoad(); }, 4500);
  },
  scoutMore: () => { G.ui.scout.more = true; render(); },
  bench: async (el) => {
    const ui = G.ui.studio; const id = el.dataset.id; ui.bench = { pid: id, loading: true }; render();
    try { const d = await api(`/api/world/bench?pid=${G.pid}&id=${encodeURIComponent(id)}`); if (d.ok === false) ui.bench = { pid: id, error: d.error || 'Could not reach the real web just now.' }; else { ui.bench = { pid: id, items: d.items || [], words: d.words || [], hook: d.hook }; setState(d); if (d.events) handleEvents(d.events); } }
    catch (e) { ui.bench = { pid: id, error: e.message }; }
    render();
  },
  waiveNote: async (el) => { await act({ type: 'piece.waive', id: el.dataset.id, key: el.dataset.key }); },
  deskOpen: async (el) => {
    const ui = G.ui.studio; const id = el.dataset.id; ui.desk = { pid: id, loading: true }; render();
    try { const d = await api(`/api/sources/claims?pid=${G.pid}&id=${encodeURIComponent(id)}`); ui.desk = { pid: id, claims: d.claims || [], settled: d.settled || {}, finds: {} }; } catch (e) { ui.desk = { pid: id, error: e.message }; }
    render();
  },
  deskFind: async (el) => {
    const dk = G.ui.studio.desk; if (!dk || !dk.claims) return; const c = el.dataset.claim; (dk.finds ||= {})[c] = { loading: true }; render();
    try { const d = await api(`/api/sources/find?pid=${G.pid}&id=${encodeURIComponent(dk.pid)}&claim=${encodeURIComponent(c)}`); dk.finds[c] = d.ok === false ? { error: d.error || 'The public indexes did not answer just now.' } : { items: d.items || [], searched: d.searched, errors: d.errors || [] }; }
    catch (e) { dk.finds[c] = { error: e.message }; }
    render();
  },
  deskMark: async (el) => {
    const dk = G.ui.studio.desk; if (!dk || busy) return; busy = true;
    try { const d = await api('/api/sources/mark', { pid: G.pid, id: dk.pid, claim: el.dataset.claim, status: el.dataset.status, url: el.dataset.url || undefined }); setState(d); dk.settled = d.settled || {}; handleEvents(d.events); }
    catch (e) { toast(esc(e.message), 'bad'); }
    busy = false; render();
  },
  sprintAppeal: async (el) => { const d = await act({ type: 'sprint.appeal', dim: el.dataset.dim }); if (d) render(); },
  replyOpen: (el) => { const ui = G.ui.scout; ui.replyFor = ui.replyFor === el.dataset.id ? null : el.dataset.id; ui.angleFor = null; render(); },
  replyScore: async (el) => { const ui = G.ui.scout; const t = ui.items.find((x) => x.id === el.dataset.id); const f = form(el, 'reply'); const d = await act({ type: 'reply.submit', post: { title: t.title, url: t.url, source: t.sourceLabel, author: t.author, blurb: t.blurb }, text: f.text }, { noRender: true }); if (d?.result?.reply) (ui.replyRes ||= {})[t.id] = { ...d.result.reply, id: d.result.id }; render(); },
  replyPosted: async (el) => { const d = await act({ type: 'reply.posted', id: el.dataset.rid }); if (d) render(); },
  angle: (el) => { const ui = G.ui.scout; ui.replyFor = null; ui.angleFor = ui.angleFor === el.dataset.id ? null : el.dataset.id; ui.angleSeed = Math.floor(Math.random() * 1000); render(); },
  angleUse: (el) => { setKeep(`angle:${G.ui.scout.angleFor}`, el.dataset.text); render(); },
  angleSave: async (el) => { const t = G.ui.scout.items.find((x) => x.id === el.dataset.id); const f = form(el, 'angle'); const d = await act({ type: 'idea.add', text: f.text, source: 'trend', ref: { title: t.title, url: t.url, source: t.sourceLabel } }); if (d) { dropKeep(`angle:${t.id}`); G.ui.scout.angleFor = null; render(); } },
  anglePiece: async (el) => { const t = G.ui.scout.items.find((x) => x.id === el.dataset.id); const f = form(el, 'angle'); const d = await act({ type: 'idea.add', text: f.text, source: 'trend', ref: { title: t.title, url: t.url, source: t.sourceLabel } }, { noRender: true }); if (d?.result?.ideaId) { dropKeep(`angle:${t.id}`); G.ui.scout.angleFor = null; setKeep('np:topic', f.text); G.ui.studio.fromIdea = { ideaId: d.result.ideaId }; G.ui.studio.newOpen = true; nav('studio'); } else render(); },
  suggest: async (el) => { const f = form(el, 'suggest'); const ui = G.ui.scout; ui.suggesting = true; render(); try { const d = await api(`/api/world/suggest?pid=${G.pid}&q=${encodeURIComponent(f.q)}&platform=${f.platform}`); ui.suggestions = d.suggestions; setState(d); handleEvents(d.events); } catch (e) { toast(esc(e.message), 'bad'); } ui.suggesting = false; render(); },
  suggSave: (el) => act({ type: 'idea.add', text: el.dataset.text, source: 'search', ref: { title: `Real search: ${el.dataset.text}`, url: '', source: 'search' } }),
  // teardown
  tdLoad: async (el) => {
    const ui = G.ui.teardown; if (el) ui.tries = 0; ui.loading = true; ui.error = null; render();
    try { const d = await api(`/api/world/hits?pid=${G.pid}`); ui.hits = d.items; ui.partial = !!d.loading; } catch (e) { ui.error = e.message; ui.partial = false; }
    ui.loading = false; render();
    if (ui.partial && (ui.tries = (ui.tries || 0) + 1) <= 3) setTimeout(() => { if (G.route === 'teardown' && !ui.loading && !ui.item) H.tdLoad(); }, 4500);
  },
  tdMore: () => { G.ui.teardown.more = true; render(); },
  tdDismiss: () => { G.ui.teardown.last = null; render(); },
  tdOpen: (el) => { const ui = G.ui.teardown; ui.last = null; ui.item = ui.hits[Number(el.dataset.i)]; ui.hookType = null; ui.xray = null; dropKeep('td:why'); dropKeep('td:remix'); render(); $('#main').scrollTo(0, 0); },
  tdClose: () => { G.ui.teardown.item = null; G.ui.teardown.xray = null; render(); },
  tdXray: async (el) => {
    const ui = G.ui.teardown; if (!ui.item || ui.xray?.loading) return; const guess = el.dataset.guess;
    ui.xray = { loading: true }; render();
    try { const d = await api('/api/world/xray', { pid: G.pid, url: ui.item.url, guess }); ui.xray = { sk: d.skeleton, verdict: d.verdict, guess }; setState(d); if (d.verdict?.right) SFX.grade(); handleEvents(d.events); }
    catch (e) { ui.xray = { error: e.message }; }
    render();
  },
  tdType: (el) => { G.ui.teardown.hookType = el.dataset.type; render(); },
  tdFetch: async (el) => { const f = form(el, 'tdUrl'); const ui = G.ui.teardown; ui.fetching = true; ui.fetchError = null; render(); try { const d = await api(`/api/world/post?pid=${G.pid}&url=${encodeURIComponent(f.url)}`); ui.item = d.item; ui.hookType = null; ui.xray = null; dropKeep('td:'); } catch (e) { ui.fetchError = e.message; } ui.fetching = false; render(); },
  tdManual: (el) => { const f = form(el, 'tdUrl'); if ((f.title || '').trim().length < 6) return toast('Type the hook or title you saw first.', 'bad'); G.ui.teardown.item = { title: f.title.trim(), source: 'seen in the wild', sourceLabel: 'Seen in the wild', labRead: null }; G.ui.teardown.hookType = null; dropKeep('td:'); render(); },
  teardownRival: (el) => { G.ui.teardown.item = { title: el.dataset.title, url: el.dataset.url, sourceLabel: el.dataset.source, metricValue: el.dataset.metric === '' ? null : Number(el.dataset.metric), metricLabel: el.dataset.label }; G.ui.teardown.hookType = null; nav('teardown'); },
  tdSubmit: async (el) => {
    const ui = G.ui.teardown; const f = form(el, 'teardown');
    const d = await act({ type: 'teardown.submit', item: ui.item, hookType: ui.hookType, why: f.why, remix: f.remix }, { noRender: true });
    if (d) { ui.last = { ...(d.result || {}), title: ui.item.title, remix: f.remix }; if (ui.hits) ui.hits = ui.hits.filter((h) => h.url !== ui.item.url); ui.item = null; dropKeep('td:'); $('#main')?.scrollTo(0, 0); }
    render();
  },
  // profile & session
  saveProfile: async (el) => { const f = form(el, 'profile'); await act({ type: 'profile.update', name: f.name, niche: f.niche, nicheLabel: f.nicheLabel, title: f.title || null, lang: f.lang, sound: f.sound, quietMo: f.quietMo, focus: f.focus }); toast('Saved.', 'info'); },
  exportSave: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(G.S, null, 1)], { type: 'application/json' })); a.download = `creatorsim-${G.S.profile.name || 'save'}.json`; a.click(); },
  newGame: async () => { if (!confirm('Start a brand-new game? Your current save stays on disk but this browser will forget it.')) return; localStorage.removeItem('creatorsim.pid'); location.hash = ''; location.reload(); },
  logoffAsk: () => {
    const s = G.V.session || {}; const mins = Math.floor((Date.now() - (s.start || Date.now())) / 60000); G.ui.logoffAt = Date.now();
    modal(`<div class="logoff" data-form="logoff"><div class="eyebrow">Log off</div><h2>${mins} minutes · +${num(s.xp || 0)} XP this session</h2>
      <div class="small">Still on the table: ${G.V.daily.quests.filter((q) => !q.done).length} daily quest(s), ${G.V.bounties.length} bounties${G.S.packs + G.S.rarePacks ? `, ${G.S.packs + G.S.rarePacks} unopened pack(s)` : ''}${G.V.nextUnlock ? `, ${esc(G.V.nextUnlock.name)} in ${num(G.V.nextUnlock.xpLeft)} XP` : ''}.</div>
      <label>Before you go — what made you stop? (optional, helps the game get better)<textarea name="reason" rows="3" maxlength="600" placeholder="e.g. out of time / ran out of things I wanted to do / something annoyed me…"></textarea></label>
      <div class="bar"><button type="button" class="btn primary" data-act="logoff">Log off</button><button type="button" class="btn" data-act="closeModal">Keep playing</button></div></div>`, 'Log off');
  },
  logoff: async (el) => { const f = form(el, 'logoff'); closeModal(); const d = await act({ type: 'session.end', reason: f.reason, waitedMs: G.ui.logoffAt ? Date.now() - G.ui.logoffAt : 0 }, { noRender: true, force: true }); if (d) G.ui.loggedOff = true; render(); },
  resume: async () => { G.ui.loggedOff = false; await act({ type: 'session.start', tz: new Date().getTimezoneOffset() }, { force: true }); nav('home'); },
};

// ---------- teleprompter: the script, big, scrolling at speaking pace ----------
const outlineOf = (id) => { const g = (f) => String(keep(`ol:${id}:${f}`, '') || '').trim(); const p = piece(id); const o = p?.outline || {}; const val = (f, d) => (`ol:${id}:${f}` in G.ui.inputs ? g(f) : d || ''); return { claim: val('claim', o.claim), points: [0, 1, 2].map((i) => val(`p${i}`, (o.points || [])[i])), objection: val('objection', o.objection), payoff: val('payoff', o.payoff), sources: val('sources', o.sources) }; };
const TP = { open: false, playing: false, wpm: 150, size: 44, mirror: false, raf: 0, last: 0, y: 0, words: 0 };
const tpWords = (t) => (String(t).match(/[\u3400-\u9fff]/g) || []).length / 2 + (String(t).replace(/[\u3400-\u9fff]/g, ' ').match(/[\p{L}\p{N}'’]+/gu) || []).length;
function prompterOpen(p) {
  if (!p || !String(p.body || '').trim()) return toast('There is no script to read yet.', 'bad');
  prompterClose();
  const lines = String(p.body).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^[\[【]([^\]】]{1,40})[\]】]\s*(.*)$/.exec(l); return m ? { beat: m[1], text: m[2] } : { text: l }; });
  TP.words = lines.reduce((a, l) => a + tpWords(l.text), 0); TP.wpm = Number(keep('tp:wpm', 150)); TP.size = Number(keep('tp:size', 44)); TP.mirror = false; TP.y = 0; TP.open = true; TP.pid = p.id; TP.played = 0; TP.credited = !p.preflight;
  const root = document.createElement('div'); root.id = 'prompter'; root.className = 'prompter'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Teleprompter');
  root.innerHTML = `<div class="tp-bar"><button type="button" class="btn primary small" data-act="tpToggle" id="tp-play">▶ Start (Space)</button>
    <span class="tp-group">Pace <button type="button" class="btn small" data-act="tpSpeed" data-d="-10" aria-label="Slower">−</button> <b id="tp-wpm"></b> <button type="button" class="btn small" data-act="tpSpeed" data-d="10" aria-label="Faster">+</button></span>
    <span class="tp-group">Size <button type="button" class="btn small" data-act="tpSize" data-d="-4" aria-label="Smaller text">A−</button> <button type="button" class="btn small" data-act="tpSize" data-d="4" aria-label="Larger text">A+</button></span>
    <button type="button" class="btn small" data-act="tpMirror" id="tp-mirror">Mirror</button><button type="button" class="btn small" data-act="tpRestart">↺ Top</button>
    <span class="dim small" id="tp-time"></span><button type="button" class="btn small ghost" data-act="tpClose">✕ Close (Esc)</button></div>
    <div class="tp-scroll" id="tp-scroll"><div class="tp-text" id="tp-text">${lines.map((l) => `${l.beat ? `<div class="tp-beat">${esc(l.beat)}</div>` : ''}${l.text ? `<p>${esc(l.text)}</p>` : ''}`).join('')}<div class="tp-end">— end —</div></div></div><div class="tp-eye" aria-hidden="true"></div>`;
  document.body.appendChild(root); tpPaint(); root.querySelector('#tp-play').focus();
}
function tpPaint() {
  const root = document.getElementById('prompter'); if (!root) return;
  const text = root.querySelector('#tp-text'); text.style.fontSize = `${TP.size}px`; text.style.transform = TP.mirror ? 'scaleX(-1)' : '';
  const secs = Math.round((TP.words / TP.wpm) * 60);
  root.querySelector('#tp-wpm').textContent = `${TP.wpm} wpm`; root.querySelector('#tp-mirror').classList.toggle('on', TP.mirror);
  root.querySelector('#tp-time').textContent = `${Math.round(TP.words)} words · about ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} at this pace`;
  root.querySelector('#tp-play').textContent = TP.playing ? '⏸ Pause (Space)' : '▶ Start (Space)';
}
function tpPlay(on) {
  const sc = document.getElementById('tp-scroll'); if (!sc) return;
  TP.playing = on; cancelAnimationFrame(TP.raf); tpPaint(); if (!on) return;
  TP.last = performance.now(); TP.y = sc.scrollTop;
  const step = (now) => {
    if (!TP.playing) return;
    const text = document.getElementById('tp-text'); const dur = Math.max(1, (TP.words / TP.wpm) * 60);
    TP.played += (now - TP.last) / 1000;
    TP.y += ((now - TP.last) / 1000) * (text.scrollHeight / dur); TP.last = now; sc.scrollTop = TP.y;
    const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
    // Thirty seconds on the prompter, or the whole script if it is shorter, is a rehearsal.
    if (!TP.credited && (TP.played >= 30 || (atEnd && TP.played >= 5))) { TP.credited = true; act({ type: 'piece.rehearse', id: TP.pid }, { noRender: true, force: true }).then((d) => { if (d && !d.result?.again) toast('<b>Read-through counted.</b><div class="small">That is production work: it keeps today\'s streak alive.</div>', 'quest', 4500); }); }
    if (atEnd) return tpPlay(false);
    TP.raf = requestAnimationFrame(step);
  };
  TP.raf = requestAnimationFrame(step);
}
function prompterClose() { TP.playing = false; TP.open = false; cancelAnimationFrame(TP.raf); document.getElementById('prompter')?.remove(); }

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = H[el.dataset.act]; if (!fn) return;
  if (el.tagName !== 'A') ev.preventDefault();
  fn(el, ev);
});
document.addEventListener('input', (ev) => {
  const el = ev.target; if (!el.dataset?.keep) return;
  if (el.type === 'checkbox') setKeep(el.dataset.keep, el.checked); else if (el.type !== 'radio') setKeep(el.dataset.keep, el.value);
  if (el.dataset.count) updateCount(el);
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  // selection tiles update in place (no re-render, so the control you just clicked stays the same element)
  if (el.closest?.('.pick')) { if (el.type === 'radio') document.querySelectorAll(`input[name="${el.name}"]`).forEach((i) => i.closest('.pick')?.classList.toggle('on', i.checked)); else el.closest('.pick').classList.toggle('on', el.checked); }
  if (el.dataset?.actChange && H[el.dataset.actChange]) return H[el.dataset.actChange](el);
  if (el.dataset?.keep) { if (el.type === 'checkbox') setKeep(el.dataset.keep, el.checked); else if (el.type === 'radio') { if (el.checked) setKeep(el.dataset.keep, el.value); } else setKeep(el.dataset.keep, el.value); }
  if (el.dataset && 'rerender' in el.dataset) { if (el.dataset.keep === 'np:platform') dropKeep('np:kind'); if (el.dataset.keep === 'link:platform') { G.ui.channels.needManual = false; G.ui.channels.linkNote = null; } render(); }
});
document.addEventListener('keydown', (ev) => {
  if (TP.open) { if (ev.key === 'Escape') return prompterClose(); if (ev.key === ' ') { ev.preventDefault(); return tpPlay(!TP.playing); } if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); return H.tpSpeed({ dataset: { d: ev.key === 'ArrowUp' ? 10 : -10 } }); } return; }
  if (ev.key === 'Escape' && modalQueue.length) return closeModal();
  if (ev.key === 'Enter' && modalQueue.length && ev.target.tagName !== 'TEXTAREA') { ev.preventDefault(); return $('#modal-root .btn.primary')?.click(); }
  if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { const b = ev.target.closest('[data-form]')?.querySelector('.btn.primary'); if (b) { ev.preventDefault(); b.click(); } return; }
  if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { const b = ev.target.closest('.inline, [data-form]')?.querySelector('.btn.primary, .btn'); if (b) { ev.preventDefault(); b.click(); } return; }
  if (G.route === 'gut' && !modalQueue.length && !['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) {
    if (!G.ui.gut.reveal && (ev.key === '1' || ev.key.toLowerCase() === 'a')) document.querySelector('[data-choice="a"]')?.click();
    else if (!G.ui.gut.reveal && (ev.key === '2' || ev.key.toLowerCase() === 'b')) document.querySelector('[data-choice="b"]')?.click();
    else if (G.ui.gut.reveal && (ev.key === 'Enter' || ev.key === ' ' || ev.key.toLowerCase() === 'n')) { ev.preventDefault(); H.gutNext(); }
  }
});

// flow bar countdown + idle nudge + heartbeat
let lastInput = Date.now(); let nudged = false;
['click', 'keydown', 'input', 'compositionupdate'].forEach((t) => document.addEventListener(t, () => { lastInput = Date.now(); nudged = false; }, true));
setInterval(() => {
  const bar = document.getElementById('flowbar');
  if (bar && Number(bar.dataset.left) > 0) { const left = Math.max(0, Number(bar.dataset.left) - 1000); bar.dataset.left = left; bar.style.width = `${(left / Number(bar.dataset.window)) * 100}%`; if (left === 0) bar.closest('.flow')?.classList.remove('on'); }
}, 1000);
setInterval(() => { const el = document.getElementById('sessclock'); if (el) { const m = Math.max(0, Math.floor((Date.now() - Number(el.dataset.start)) / 60000)); el.textContent = `${m}m`; el.parentElement?.setAttribute('aria-label', `Session time ${m} minutes`); } }, 15000);
// Sprint clock: counts down from when this client saw the round start; fires the buzzer once.
setInterval(() => {
  const run = G.S?.sprint?.run; if (!run || run.done || !run.timed || G.route !== 'sprint') return;
  const r = run.rounds[run.idx]; if (!r || r.pts != null) return;
  const ui = G.ui.sprint; const key = `${run.id}:${run.idx}${run.photo?.live ? ':photo' : ''}`; const lim = run.limitMs || G.meta.sprint.limitMs;
  if (ui.key !== key) { ui.key = key; ui.t0 = Date.now() - Math.max(0, Math.min(lim, Date.now() - run.roundAt)); }
  const left = Math.max(0, lim - (Date.now() - ui.t0));
  const clock = document.getElementById('sprintclock'); const bar = document.getElementById('sprintbar');
  if (clock) clock.textContent = `${Math.ceil(left / 1000)}s`; if (bar) { bar.style.width = `${(left / lim) * 100}%`; bar.classList.toggle('hot', left < 15000); }
  if (left <= 0 && ui.fired !== key && !busy) { ui.fired = key; toast('<b>Buzzer.</b> Submitting what you have.', 'info', 2500); H.sprintSubmit(); }
}, 250);
setInterval(() => {
  if (!G.S?.profile.onboarded || G.ui.loggedOff || document.hidden) return;
  api('/api/act', { pid: G.pid, action: { type: 'session.beat', active: Date.now() - lastInput < 30000 } }).catch(() => {});
  // someone sitting in a text field is writing or thinking: Mo does not interrupt that
  const writing = /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '') || !!document.querySelector('textarea:not(:placeholder-shown)');
  if (!nudged && !writing && Date.now() - lastInput > 150000 && !modalQueue.length) { nudged = true; act({ type: 'mo.nudge' }, { noRender: true }); }
}, 30000);

// ---------------- boot ----------------
async function boot() {
  try {
    const meta = await api('/api/meta'); G.meta = meta.meta; G.cardIndex = Object.fromEntries(G.meta.cards.map((c) => [c.id, c]));
    const qp = new URLSearchParams(location.search).get('pid');
    G.pid = qp || localStorage.getItem('creatorsim.pid');
    let d = null;
    if (G.pid) { try { d = await api(`/api/state?pid=${encodeURIComponent(G.pid)}`); } catch { d = await restoreFromBrowser(G.pid); if (!d) G.pid = null; } }
    if (!G.pid) { const n = await api('/api/new', {}); G.pid = n.pid; d = await api(`/api/state?pid=${G.pid}`); }
    localStorage.setItem('creatorsim.pid', G.pid);
    setState(d); fromHash();
    const s = await api('/api/act', { pid: G.pid, action: { type: 'session.start', tz: new Date().getTimezoneOffset() } });
    setState(s); render(); handleEvents(s.events); onEnter();
    if (G.S.profile.onboarded && Object.values(G.S.platforms).some((p) => p.auto) && Date.now() - (G.S.lastSync || 0) > 30 * 60000) { toast('Collecting real numbers from your linked accounts…', 'info', 3000); H.sync(); }
  } catch (e) {
    os.innerHTML = `<div class="boot"><div class="boot-logo">▶ CreatorOS</div><div class="boot-sub">${esc(e.message)}</div><button class="btn primary" onclick="location.reload()">Retry</button></div>`;
  }
}
boot();
