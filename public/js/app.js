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

function handleEvents(events = []) {
  const xp = events.filter((e) => e.type === 'xp');
  if (xp.length) {
    const total = xp.reduce((a, e) => a + e.amount, 0);
    const reasons = xp.map((e) => `${esc(e.reason)} +${e.amount}${e.mult > 1 ? ` <span class="mult">×${e.mult}</span>` : ''}`).join('<br>');
    toast(`<b class="xpn">+${total} XP</b><div class="small">${reasons}</div>`, 'xp'); SFX.xp();
  }
  let moShown = 0;
  for (const e of events) {
    if (e.type === 'quest') { toast(`<b>${e.boss ? '☠ BOSS DOWN' : e.kind === 'story' ? '★ Story step complete' : e.kind === 'daily' ? '☀ Daily quest complete' : e.kind === 'weekly' ? '📅 Weekly quest complete' : '◆ Bounty complete'}</b><div>${esc(e.text)}</div><div class="small">${esc(rewardText(e.reward))}${e.heat > 1 ? ` · heat ×${e.heat}` : ''}</div>`, 'quest', 7000); SFX.quest(); }
    else if (e.type === 'achievement') toast(`<b>🏆 Trophy: ${esc(e.name)}</b><div class="small">${esc(e.blurb)} · +${e.coins}¢</div>`, 'trophy', 7000);
    else if (e.type === 'unlock') { toast(`<b>🔓 Unlocked: ${esc(e.name)}</b><div class="small">${esc(e.blurb)}</div>`, 'unlock', 8000); }
    else if (e.type === 'streak') toast(`<b>🔥 Streak: ${e.days} day${e.days > 1 ? 's' : ''}</b><div class="small">You showed up today.</div>`, 'streak');
    else if (e.type === 'skill') toast(`<b>▲ ${esc(e.name)} skill → Lv ${e.level}</b><div class="small">+2% XP on ${esc(e.name.toLowerCase())} work</div>`, 'skill');
    else if (e.type === 'card') toast(`<b>▚ Card drop: ${esc(e.name)}</b><div class="small">${esc(e.rarity)}${e.isNew ? ' · NEW' : ` · duplicate → +${e.dust}¢`}</div>`, `cardtoast rarity-${e.rarity}`, 7000);
    else if (e.type === 'loot' && (e.packs || e.rare || e.title) && e.reason) toast(`<b>Loot</b><div class="small">${esc(e.reason)}: ${esc(rewardText(e))}</div>`, 'loot');
    else if (e.type === 'toast') { toast(esc(e.text), e.tone || ''); if (e.tone === 'bad') SFX.bad(); }
    else if (e.type === 'milestone') { toast(`<b>👁 ${esc(e.text)}</b>`, 'quest', 8000); burst(); }
    else if (e.type === 'followers' && e.delta) toast(`<b>${e.delta > 0 ? '▲ +' : '▼ '}${num(e.delta)} on ${esc(e.name)}</b><div class="small">Now ${num(e.total)} — real people.</div>`, e.delta > 0 ? 'quest' : '');
    else if (e.type === 'bought') toast(`<b>Bought ${esc(e.name)}</b><div class="small">−${e.price}¢</div>`);
    else if (e.type === 'chapter') toast(`<b>📖 New chapter: ${esc(e.name)}</b><div class="small">${esc(e.intro)}</div>`, 'unlock', 9000);
    else if (e.type === 'chapterDone') { toast(`<b>🏁 Chapter complete: ${esc(e.name)}</b><div class="small">A chest is waiting in Quests.</div>`, 'quest', 9000); burst(); }
    else if (e.type === 'mo' && moShown++ < 2) toast(`<span class="mo-av">${e.from === 'algo' ? '◌' : 'Mo'}</span><div>${esc(e.text)}</div>`, `mo ${e.from}`, 9000);
    else if (e.type === 'levelup') {
      SFX.level(); burst();
      modal(`<div class="lvlup"><div class="eyebrow">Level up</div><div class="lvlup-n">Level ${e.level}</div><div class="lvlup-t">${esc(e.title)}</div>
        ${e.unlocks.length ? `<div class="lvlup-unlocks">${e.unlocks.map((u) => `<div class="lvlup-unlock" data-card><b>🔓 ${esc(u.name)}</b><div class="small">${esc(u.blurb || '')}</div></div>`).join('')}</div>` : ''}
        <div class="small">Reward: ${esc(rewardText(e.reward)) || '—'}</div>
        <button type="button" class="btn primary big" data-act="closeModal">Let's go</button></div>`, `Level ${e.level}`);
    } else if (e.type === 'pack') {
      SFX.pack();
      modal(`<div class="packopen"><div class="eyebrow">${e.rare ? 'Rare pack' : 'Card pack'} opened</div><div class="pack-cards">${e.cards.map((c, i) => `<div class="flip" style="animation-delay:${i * 0.25}s">${cardFace(card(c.id), true, 1)}<div class="small center">${c.isNew ? '<b>NEW</b>' : `duplicate → +${c.dust}¢`}</div></div>`).join('')}</div>
        <button type="button" class="btn primary big" data-act="closeModal">Add to binder</button></div>`, 'Pack opened');
    } else if (e.type === 'chest') { SFX.pack(); burst(); toast(`<b>🎁 ${esc(e.name)}</b><div class="small">${esc(rewardText(e.reward))}</div>`, 'quest', 8000); }
    else if (e.type === 'finished') {
      SFX.grade(); if (e.mode === 'shipped') burst();
      modal(`<div class="lvlup"><div class="eyebrow">${e.mode === 'shipped' ? 'Shipped — it is live on the real internet' : 'Banked in the Vault'}</div>${gradeBadge(e.craft.grade, 'xxl')}<div class="lvlup-t">Craft score ${e.craft.score}/100</div><div class="small">“${esc(clip(e.topic, 80))}”</div>
        ${e.mode === 'shipped' ? `<div class="small">${e.verified ? 'Verified live ✓ — real numbers will show up when you sync.' : 'Saved on your honor — log its numbers when you check in.'} Come back in 24h for the stats check-in.</div>` : '<div class="small">It counts as finished. Ship it from the Vault any time for the big loot.</div>'}
        <button type="button" class="btn primary big" data-act="closeModal">Next</button></div>`, e.mode === 'shipped' ? 'Shipped' : 'Banked');
    }
  }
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
function setState(d) { if (d.state) G.S = d.state; if (d.view) G.V = d.view; }
function nav(to, arg = null) {
  G.route = to; G.arg = arg; G.ui.studio.stage = null;
  const h = `#/${to}${arg ? '/' + arg : ''}`; if (location.hash !== h) history.pushState(null, '', h);
  render(); $('#main')?.scrollTo(0, 0); onEnter();
}
function fromHash() { const [, r, a] = location.hash.split('/'); G.route = r || 'home'; G.arg = a || null; }
window.addEventListener('popstate', () => { fromHash(); render(); onEnter(); });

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
  if (G.route === 'gut' && !G.ui.gut.pair && !G.ui.gut.loading) H.gutNext();
  if (G.route === 'scout' && !G.ui.scout.items && !G.ui.scout.loading) H.scoutLoad();
  if (G.route === 'teardown' && !G.ui.teardown.hits && !G.ui.teardown.loading) H.tdLoad();
  if (G.route === 'inbox' && G.V.badges.inbox) act({ type: 'inbox.read' });
  if (G.route === 'cards' && G.S.newCards.length) setTimeout(() => { if (G.route !== 'cards') act({ type: 'cards.seen' }); }, 60000);
}

// ---------------- live counters ----------------
const CJK = /[㐀-鿿豈-﫿぀-ヿ가-힯]/g;
function measure(text, unit) {
  const t = text.trim(); const cjk = (t.match(CJK) || []).length;
  if (unit === 'c') return [[...t].length + cjk, 'chars'];
  if (unit === 'posts') return [t ? t.split(/\n\s*\n/).filter((x) => x.trim()).length : 0, 'posts'];
  if (unit === 'lines') return [t ? t.split('\n').filter((x) => x.trim()).length : 0, 'lines'];
  return [(t.replace(CJK, ' ').match(/[A-Za-z0-9$%][A-Za-z0-9'’$%.\-]*/g) || []).length + Math.round(cjk / 1.7), 'words'];
}
function updateCount(el) {
  const out = document.querySelector(`[data-count-for="${CSS.escape(el.dataset.keep)}"]`); if (!out) return;
  const [n, u] = measure(el.value, el.dataset.count); out.textContent = `${n} ${u}`;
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
  go: (el) => { const to = el.dataset.to; if (to === 'studio' && el.dataset.piece) nav('studio', el.dataset.piece); else if (to === 'studio' && !G.S.pieces.some((p) => p.status === 'wip')) { G.ui.studio.newOpen = true; nav('studio'); } else nav(unlocked(to) ? to : 'home'); },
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
  insertSkeleton: (el) => { const p = piece(el.dataset.id); const f = card(p.formatId); if (!f) return; const k = `body:${p.id}`; const cur = keep(k, p.body || ''); setKeep(k, `${cur ? cur.trimEnd() + '\n\n' : ''}${f.structure.map((s, i) => `[${i + 1}. ${s}]\n`).join('\n')}`); render(); },
  scoreDraft: async (el) => { const f = form(el, 'draft'); const d = await act({ type: 'piece.draft', id: el.dataset.id, body: f.body }, { noRender: true }); if (d) { SFX.grade(); G.ui.studio.stage = 'draft'; } render(); },
  scorePackage: async (el) => { const f = form(el, 'package'); const d = await act({ type: 'piece.package', id: el.dataset.id, pkg: f }, { noRender: true }); if (d) { SFX.grade(); G.ui.studio.stage = 'package'; } render(); },
  preflight: async (el) => { const f = form(el, 'preflight'); const n = Number(el.dataset.n); const checks = Array.from({ length: n }, (_, i) => !!f[`pf${i}`]); const d = await act({ type: 'piece.preflight', id: el.dataset.id, checks }, { noRender: true }); if (d) G.ui.studio.stage = null; render(); },
  copy: async (el) => { const p = piece(el.dataset.id); try { await navigator.clipboard.writeText(shipText(p)); toast('Copied. Go paste it where it belongs.', 'info'); } catch { toast('Couldn\'t reach the clipboard — open the preview below and copy from there.', 'bad'); } },
  bank: async (el) => { const d = await act({ type: 'piece.bank', id: el.dataset.id }); if (d) { G.ui.studio.stage = null; nav('studio'); } },
  ship: async (el) => { const f = form(el, 'ship'); toast('Checking the real platform…', 'info', 2500); const d = await act({ type: 'piece.ship', id: el.dataset.id, url: f.url }); if (d) { dropKeep(`ship:${el.dataset.id}`); if (d.note) toast(esc(d.note), 'info', 9000); } },
  logStats: async (el) => { const f = form(el, 'stats'); const stats = {}; for (const k of ['views', 'likes', 'comments', 'shares']) if (f[k] !== '') stats[k] = Number(f[k]); const d = await act({ type: 'piece.stats', id: el.dataset.id, stats }); if (d) dropKeep(`st:${el.dataset.id}`), render(); },
  remix: async (el) => { const f = form(el, 'remix'); const [platform, kind] = String(f.target || '').split(':'); const d = await act({ type: 'piece.remix', id: el.dataset.id, platform, kind }, { noRender: true }); if (d?.result?.pieceId) nav('studio', d.result.pieceId); else render(); },
  openChest: (el) => act({ type: 'chest.open', id: el.dataset.id }),
  openPack: (el) => act({ type: 'pack.open', rare: !!el.dataset.rare }),
  cardsTab: (el) => { G.ui.cards.tab = el.dataset.tab; render(); },
  buy: (el) => act({ type: 'shop.buy', item: el.dataset.item }),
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
  addRival: async (el) => { const f = form(el, 'rival'); const ui = G.ui.channels; ui.addingRival = true; render(); const d = await act({ type: 'rival.add', platform: f.platform, handle: f.handle, confirmManual: true }, { force: true, noRender: true }); ui.addingRival = false; if (d) { dropKeep('rv:handle'); if (d.note) toast(esc(d.note), 'info', 8000); } render(); },
  delRival: (el) => act({ type: 'rival.del', id: el.dataset.id }),
  engage: async (el) => { const f = form(el, 'engage'); const d = await act({ type: 'engage.log', url: f.url, note: f.note }); if (d) dropKeep('eg:'), render(); },
  revenue: async (el) => { const f = form(el, 'revenue'); const d = await act({ type: 'revenue.add', amount: Number(f.amount), currency: f.currency, source: f.source }); if (d) dropKeep('rev:amount'), render(); },
  // gut check
  gutNext: async () => {
    const ui = G.ui.gut; ui.loading = true; ui.error = null; ui.reveal = null; ui.why = null; ui.choice = null; render();
    try { const d = await api('/api/gut/next', { pid: G.pid }); ui.pair = d.pair; } catch (e) { ui.error = e.message; ui.pair = null; }
    ui.loading = false; render();
  },
  gutPick: async (el) => {
    const ui = G.ui.gut; if (busy || !ui.pair || ui.reveal) return; busy = true;
    try {
      const d = await api('/api/gut/answer', { pid: G.pid, pairId: ui.pair.id, choice: el.dataset.choice });
      ui.choice = el.dataset.choice; ui.reveal = d.reveal; setState(d); if (d.reveal.correct) SFX.grade(); else SFX.bad(); handleEvents(d.events);
    } catch (e) { ui.error = e.message; }
    busy = false; render();
  },
  gutWhy: async (el) => { G.ui.gut.why = el.dataset.tag; await act({ type: 'gut.why', tag: el.dataset.tag }); },
  teardownGut: () => { const r = G.ui.gut.reveal; if (!r) return; const w = r[r.winner]; G.ui.teardown.item = { title: w.text, url: w.url, author: w.author, sourceLabel: G.ui.gut.pair.sourceLabel, metricValue: w.value, metricLabel: r.metricLabel, labRead: r.winner === 'a' ? r.typeA : r.typeB }; G.ui.teardown.hookType = null; dropKeep('td:why'); dropKeep('td:remix'); nav('teardown'); },
  // scout
  scoutLoad: async () => { const ui = G.ui.scout; ui.loading = true; ui.error = null; render(); try { const d = await api(`/api/world/trends?pid=${G.pid}`); ui.items = d.items; ui.at = Date.now(); } catch (e) { ui.error = e.message; } ui.loading = false; render(); },
  scoutMore: () => { G.ui.scout.more = true; render(); },
  angle: (el) => { const ui = G.ui.scout; ui.angleFor = ui.angleFor === el.dataset.id ? null : el.dataset.id; ui.angleSeed = Math.floor(Math.random() * 1000); render(); },
  angleUse: (el) => { setKeep(`angle:${G.ui.scout.angleFor}`, el.dataset.text); render(); },
  angleSave: async (el) => { const t = G.ui.scout.items.find((x) => x.id === el.dataset.id); const f = form(el, 'angle'); const d = await act({ type: 'idea.add', text: f.text, source: 'trend', ref: { title: t.title, url: t.url, source: t.sourceLabel } }); if (d) { dropKeep(`angle:${t.id}`); G.ui.scout.angleFor = null; render(); } },
  anglePiece: async (el) => { const t = G.ui.scout.items.find((x) => x.id === el.dataset.id); const f = form(el, 'angle'); const d = await act({ type: 'idea.add', text: f.text, source: 'trend', ref: { title: t.title, url: t.url, source: t.sourceLabel } }, { noRender: true }); if (d?.result?.ideaId) { dropKeep(`angle:${t.id}`); G.ui.scout.angleFor = null; setKeep('np:topic', f.text); G.ui.studio.fromIdea = { ideaId: d.result.ideaId }; G.ui.studio.newOpen = true; nav('studio'); } else render(); },
  suggest: async (el) => { const f = form(el, 'suggest'); const ui = G.ui.scout; ui.suggesting = true; render(); try { const d = await api(`/api/world/suggest?pid=${G.pid}&q=${encodeURIComponent(f.q)}&platform=${f.platform}`); ui.suggestions = d.suggestions; setState(d); handleEvents(d.events); } catch (e) { toast(esc(e.message), 'bad'); } ui.suggesting = false; render(); },
  suggSave: (el) => act({ type: 'idea.add', text: el.dataset.text, source: 'search' }),
  // teardown
  tdLoad: async () => { const ui = G.ui.teardown; ui.loading = true; ui.error = null; render(); try { const d = await api(`/api/world/hits?pid=${G.pid}`); ui.hits = d.items; } catch (e) { ui.error = e.message; } ui.loading = false; render(); },
  tdMore: () => { G.ui.teardown.more = true; render(); },
  tdOpen: (el) => { const ui = G.ui.teardown; ui.item = ui.hits[Number(el.dataset.i)]; ui.hookType = null; dropKeep('td:why'); dropKeep('td:remix'); render(); $('#main').scrollTo(0, 0); },
  tdClose: () => { G.ui.teardown.item = null; render(); },
  tdType: (el) => { G.ui.teardown.hookType = el.dataset.type; render(); },
  tdFetch: async (el) => { const f = form(el, 'tdUrl'); const ui = G.ui.teardown; ui.fetching = true; ui.fetchError = null; render(); try { const d = await api(`/api/world/post?pid=${G.pid}&url=${encodeURIComponent(f.url)}`); ui.item = d.item; ui.hookType = null; dropKeep('td:'); } catch (e) { ui.fetchError = e.message; } ui.fetching = false; render(); },
  tdManual: (el) => { const f = form(el, 'tdUrl'); if ((f.title || '').trim().length < 6) return toast('Type the hook or title you saw first.', 'bad'); G.ui.teardown.item = { title: f.title.trim(), source: 'seen in the wild', sourceLabel: 'Seen in the wild', labRead: null }; G.ui.teardown.hookType = null; dropKeep('td:'); render(); },
  teardownRival: (el) => { G.ui.teardown.item = { title: el.dataset.title, url: el.dataset.url, sourceLabel: el.dataset.source, metricValue: el.dataset.metric === '' ? null : Number(el.dataset.metric), metricLabel: el.dataset.label }; G.ui.teardown.hookType = null; nav('teardown'); },
  tdSubmit: async (el) => {
    const ui = G.ui.teardown; const f = form(el, 'teardown');
    const d = await act({ type: 'teardown.submit', item: ui.item, hookType: ui.hookType, why: f.why, remix: f.remix }, { noRender: true });
    if (d) { const r = d.result?.remixScore; toast(`<b>Your remix graded ${r?.grade || ''}</b><div class="small">Saved to your Idea Bank as a ready-made hook.</div>`, 'info', 7000); if (ui.hits) ui.hits = ui.hits.filter((h) => h.url !== ui.item.url); ui.item = null; dropKeep('td:'); }
    render();
  },
  // profile & session
  saveProfile: async (el) => { const f = form(el, 'profile'); await act({ type: 'profile.update', name: f.name, niche: f.niche, nicheLabel: f.nicheLabel, title: f.title || null, lang: f.lang, sound: f.sound }); toast('Saved.', 'info'); },
  exportSave: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(G.S, null, 1)], { type: 'application/json' })); a.download = `creatorsim-${G.S.profile.name || 'save'}.json`; a.click(); },
  newGame: async () => { if (!confirm('Start a brand-new game? Your current save stays on disk but this browser will forget it.')) return; localStorage.removeItem('creatorsim.pid'); location.hash = ''; location.reload(); },
  logoffAsk: () => {
    const s = G.V.session || {}; const mins = Math.round((Date.now() - (s.start || Date.now())) / 60000);
    modal(`<div class="logoff" data-form="logoff"><div class="eyebrow">Log off</div><h2>${mins} minutes · +${num(s.xp || 0)} XP this session</h2>
      <div class="small">Still on the table: ${G.V.daily.quests.filter((q) => !q.done).length} daily quest(s), ${G.V.bounties.length} bounties${G.S.packs + G.S.rarePacks ? `, ${G.S.packs + G.S.rarePacks} unopened pack(s)` : ''}${G.V.nextUnlock ? `, ${esc(G.V.nextUnlock.name)} in ${num(G.V.nextUnlock.xpLeft)} XP` : ''}.</div>
      <label>Before you go — what made you stop? (optional, helps the game get better)<textarea name="reason" rows="3" maxlength="600" placeholder="e.g. out of time / ran out of things I wanted to do / something annoyed me…"></textarea></label>
      <div class="bar"><button type="button" class="btn primary" data-act="logoff">Log off</button><button type="button" class="btn" data-act="closeModal">Keep playing</button></div></div>`, 'Log off');
  },
  logoff: async (el) => { const f = form(el, 'logoff'); closeModal(); const d = await act({ type: 'session.end', reason: f.reason }, { noRender: true, force: true }); if (d) G.ui.loggedOff = true; render(); },
  resume: async () => { G.ui.loggedOff = false; await act({ type: 'session.start', tz: new Date().getTimezoneOffset() }, { force: true }); nav('home'); },
};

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
['click', 'keydown'].forEach((t) => document.addEventListener(t, () => { lastInput = Date.now(); nudged = false; }, true));
setInterval(() => {
  const bar = document.getElementById('flowbar');
  if (bar && Number(bar.dataset.left) > 0) { const left = Math.max(0, Number(bar.dataset.left) - 1000); bar.dataset.left = left; bar.style.width = `${(left / Number(bar.dataset.window)) * 100}%`; if (left === 0) bar.closest('.flow')?.classList.remove('on'); }
}, 1000);
setInterval(() => {
  if (!G.S?.profile.onboarded || G.ui.loggedOff || document.hidden) return;
  api('/api/act', { pid: G.pid, action: { type: 'session.beat' } }).catch(() => {});
  if (!nudged && Date.now() - lastInput > 150000 && !modalQueue.length) { nudged = true; act({ type: 'mo.nudge' }, { noRender: true }); }
}, 30000);

// ---------------- boot ----------------
async function boot() {
  try {
    const meta = await api('/api/meta'); G.meta = meta.meta; G.cardIndex = Object.fromEntries(G.meta.cards.map((c) => [c.id, c]));
    const qp = new URLSearchParams(location.search).get('pid');
    G.pid = qp || localStorage.getItem('creatorsim.pid');
    let d = null;
    if (G.pid) { try { d = await api(`/api/state?pid=${encodeURIComponent(G.pid)}`); } catch { G.pid = null; } }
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
