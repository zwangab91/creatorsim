// Shared client state + helpers.
export const G = {
  pid: null, meta: null, S: null, V: null,
  route: 'home', arg: null,
  ui: { inputs: {}, gut: {}, sprint: {}, series: {}, scout: {}, teardown: {}, cards: { tab: 'hook' }, channels: {}, studio: {}, quests: {}, loggedOff: false },
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('en-US'));
export function compact(n) {
  if (n == null) return '—'; const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return num(n);
}
export function ago(ts) {
  if (!ts) return 'never'; const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return `${Math.floor(s / 86400)}d ago`;
}
export const clip = (s, n) => { const a = [...String(s || '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
export const plat = (id) => G.meta.platforms[id] || { id, name: id, glyph: '?', color: '#888', kinds: [], specs: {} };
export const card = (id) => G.cardIndex?.[id];
export const unlocked = (id) => { const a = [...G.V.apps, ...G.V.features].find((x) => x.id === id); return a ? a.unlocked : true; };

// input values that must survive re-renders
export const keep = (key, fallback = '') => (key in G.ui.inputs ? G.ui.inputs[key] : fallback);
export const setKeep = (key, v) => { G.ui.inputs[key] = v; };
export const dropKeep = (prefix) => { for (const k of Object.keys(G.ui.inputs)) if (k.startsWith(prefix)) delete G.ui.inputs[k]; };

export async function api(path, body) {
  const opt = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {};
  let res; try { res = await fetch(path, opt); } catch { throw new Error('Can\'t reach the CreatorSim server. Is it still running?'); }
  let data; try { data = await res.json(); } catch { throw new Error('The server sent something unreadable.'); }
  if (!data.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = res.status; throw e; }
  return data;
}

export function meter(label, value, max = 100, cls = '') {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0));
  return `<div class="meter ${cls}" data-meter="${esc(label)}" data-value="${Math.round(value)}" data-max="${max}" role="progressbar" aria-label="${esc(label)}" aria-valuenow="${Math.round(value)}" aria-valuemax="${max}"><span class="meter-label">${esc(label)}</span><span class="meter-track"><i style="width:${pct.toFixed(1)}%"></i></span><span class="meter-val">${num(Math.round(value))}${max !== 100 ? `/${num(max)}` : ''}</span></div>`;
}
export const gradeBadge = (g, size = '') => `<span class="grade grade-${g ? String(g)[0] : 'none'}${g && String(g).length > 1 ? ' grade-over' : ''} ${size}" aria-label="Grade ${g || 'none'}">${g || '–'}</span>`;
export const chip = (text, cls = '') => `<span class="chip ${cls}">${esc(text)}</span>`;
export function platChip(id, kind) {
  const p = plat(id); const k = kind ? G.meta.kinds[kind] : null;
  return `<span class="chip plat" style="--pc:${p.color}"><b>${esc(p.glyph)}</b> ${esc(p.name)}${k ? ` · ${esc(k.name)}` : ''}</span>`;
}
export function rewardText(r) {
  if (!r) return ''; const out = [];
  if (r.xp) out.push(`+${r.xp} XP`); if (r.coins) out.push(`+${r.coins}¢`);
  if (r.packs) out.push(`${r.packs} pack${r.packs > 1 ? 's' : ''}`); if (r.rare) out.push(`${r.rare} rare pack${r.rare > 1 ? 's' : ''}`);
  if (r.title) out.push(`title “${r.title}”`);
  return out.join(' · ');
}
