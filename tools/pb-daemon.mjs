#!/usr/bin/env node
// pb-daemon — holds ONE headless Chromium page for a playtester and exposes a tiny
// localhost HTTP control API. Started/controlled through `tools/pb` (see `pb help`).
//
//   node tools/pb-daemon.mjs --name <id> [--idle-min 40]
//
// State file: <repo>/.pb/<name>.json  { name, pid, port, startedAt }
// API:  GET /status      → { ok, name, pid, url, title, uptimeSec }
//       POST /cmd        → body { cmd, args:[], flags:{} } → { ok, out, code }
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, '.pb');
const argv = process.argv.slice(2);
const argOf = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const NAME = argOf('--name', 'default');
const IDLE_MS = Number(argOf('--idle-min', '40')) * 60_000;
const STATE_FILE = path.join(DIR, `${NAME}.json`);
const STARTED = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class PbError extends Error {}

/* ───────────────────────── human-speed typing (optional) ─────────────────────────
   Set PB_WPM (e.g. 40) and text entry takes as long as it would take a person:
   only the words that are new compared with what the field already held are charged.
   PB_CJK_CPM sets the pace for Chinese/Japanese/Korean characters (default 50 a minute).
   A long entry is typed in slices so no single command blocks for more than ~90 s. */
const WPM = Number(process.env.PB_WPM || 0);
const CJK_CPM = Number(process.env.PB_CJK_CPM || 50);
const SLICE_MS = 90_000;
const TYPING_FILE = path.join(DIR, `${NAME}.typing.json`);
const typed = { fills: 0, chars: 0, ms: 0 };
let pending = null; // { loc, item, text, flags, totalMs, startedAt, chars }
const CJK_RX = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
const tokens = (t) => String(t || '').match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]+|\s+/g) || [];
// Characters a person would actually have to type to turn oldText into newText (token-level LCS).
function typingCost(oldText, newText) {
  const a = tokens(oldText); const b = tokens(newText);
  let fresh;
  if (a.length * b.length > 6_000_000) {
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    fresh = b.slice(i, b.length - j);
  } else {
    const n = a.length; const m = b.length; const w = m + 1; const dp = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    fresh = []; let i = 0; let j = 0;
    while (j < m) { if (i < n && a[i] === b[j]) { i++; j++; } else if (i < n && dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++; else fresh.push(b[j++]); }
  }
  let latin = 0; let cjk = 0;
  for (const t of fresh) { if (CJK_RX.test(t)) cjk += [...t].length; else if (/\S/.test(t)) latin += [...t].length + 1; }
  const ms = Math.round((latin * 60_000) / (WPM * 5) + (cjk * 60_000) / CJK_CPM);
  return { chars: latin + cjk, ms };
}
const fmtLeft = (ms) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s` : `${Math.ceil(ms / 1000)}s`);
function saveTyped() { try { fs.writeFileSync(TYPING_FILE, JSON.stringify({ name: NAME, wpm: WPM, cjkCpm: CJK_CPM, ...typed, minutes: Math.round(typed.ms / 6000) / 10 })); } catch { /* best effort */ } }

/* ───────────────────────── in-page scripts (self-contained) ───────────────────────── */

// Injected before any page script on every navigation: records transient UI
// (toasts / live regions) so a text-only player never misses a reward.
function pbInit() {
  if (window.__pb && window.__pb.obs) return;
  const pb = (window.__pb = { events: [], baseline: new Set(), recent: new Map(), last: new WeakMap(), lastMut: 0 });
  const SEL = '[data-toast],[role=status],[role=alert],[aria-live]:not([aria-live=off])';
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const textOf = (n) => norm(n.nodeType === 1 ? n.innerText || n.textContent : n.nodeValue).slice(0, 600);
  const cap = () => { if (pb.events.length > 60) pb.events.splice(0, pb.events.length - 60); };
  // toast mode: every appearance is an event (exact-text dedupe within 1s for re-render churn)
  const toast = (text) => {
    if (!text) return;
    const now = Date.now(), last = pb.recent.get(text);
    if (last && now - last < 250) return;
    pb.recent.set(text, now);
    if (pb.recent.size > 200) pb.recent.clear();
    pb.events.push({ text, toast: true });
    cap();
  };
  // region mode: a persistent live region changed its content. Unchanged re-renders are
  // suppressed (baseline = texts on screen at the last look); tickers keep only the latest.
  const shape = (t) => t.replace(/\d+/g, '#');
  const region = (el) => {
    const text = textOf(el);
    const prev = pb.last.get(el);
    if (prev && shape(prev) !== shape(text)) pb.baseline.delete(shape(prev));
    pb.last.set(el, text);
    if (!text || pb.baseline.has(shape(text))) return;
    const key = shape(text);
    const i = pb.events.findIndex((e) => !e.toast && e.key === key);
    if (i >= 0) pb.events.splice(i, 1);
    pb.events.push({ text, key });
    cap();
  };
  const hit = (el) => (el.matches('[data-toast]') ? toast(textOf(el)) : region(el));
  const added = (n) => {
    if (n.nodeType === 1) {
      if (n.matches(SEL)) return hit(n);
      const inner = n.querySelectorAll(SEL);
      if (inner.length) {
        for (const e of inner) { const up = e.parentElement && e.parentElement.closest(SEL); if (!up || !n.contains(up)) hit(e); }
        return;
      }
      const host = n.parentElement && n.parentElement.closest(SEL);
      if (host) (host.matches('[data-toast]') ? toast(textOf(host)) : toast(textOf(n)));
    } else if (n.nodeType === 3) {
      const host = n.parentElement && n.parentElement.closest(SEL);
      if (host) hit(host);
    }
  };
  pb.obs = new MutationObserver((muts) => {
    pb.lastMut = performance.now();
    for (const m of muts) {
      try {
        if (m.type === 'childList') {
          m.addedNodes.forEach(added);
          if (m.removedNodes.length && !m.addedNodes.length && m.target.nodeType === 1) {
            const host = m.target.closest(SEL);
            if (host && !host.matches('[data-toast]')) region(host);
          }
        } else if (m.type === 'characterData') {
          const host = m.target.parentElement && m.target.parentElement.closest(SEL);
          if (host) hit(host);
        } else if (m.type === 'attributes' && m.target.nodeType === 1 && m.target.matches(SEL)) hit(m.target);
      } catch (_) { /* never break the page */ }
    }
  });
  pb.obs.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-toast', 'role', 'aria-live'] });
  // called by the harness at each look: remember what is on screen now
  pb.mark = () => {
    const s = new Set();
    for (const e of document.querySelectorAll(SEL)) if (!e.matches('[data-toast]')) { const t = textOf(e); if (t) { s.add(shape(t)); pb.last.set(e, t); } }
    pb.baseline = s;
  };
}

// The text view. Walks the visible DOM and returns lines + interactive items.
// Refs are emitted as \u0001<tmp>\u0002 placeholders; the daemon maps them to stable numbers.
function pbSnapshot(opts) {
  const full = !!opts.full;
  const CLIP = full ? Infinity : 400;
  const VCLIP = full ? Infinity : 300;
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const MODAL_SEL = '[role=dialog],[role=alertdialog],dialog[open],.modal.open,[data-modal]';
  const NESTED_SEL = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[data-action],[onclick],[contenteditable=""],[contenteditable=true]';
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE', 'BASE', 'DATALIST', 'OPTION', 'OPTGROUP', 'SOURCE', 'TRACK', 'PARAM', 'COL', 'COLGROUP', 'WBR']);
  const norm = (s) => (s == null ? '' : String(s)).replace(/\s+/g, ' ').trim();
  const clipTo = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
  const q = (s) => '"' + s.replace(/"/g, "'") + '"';

  const pb = (window.__pb = window.__pb || { events: [] });
  for (const e of document.querySelectorAll('[data-pb-ref]')) e.removeAttribute('data-pb-ref');
  const tmpEls = (window.__pbTmp = []);
  const items = [];
  const sigCount = new Map();
  const done = new WeakSet(); // controls already emitted (via their label)
  const consumed = new WeakSet(); // labels whose text is carried by a control line

  const sx = window.scrollX, sy = window.scrollY;
  // o = where the current scroll origin sits in viewport coords (document, or the nearest inner
  // scroller). Anything entirely left of / above it can never be scrolled into view ("parked").
  const rectOk = (r, clip, o) => {
    if (!(r.width > 0.5 && r.height > 0.5)) return false;
    if (r.right <= o.x + 0.5 || r.bottom <= o.y + 0.5) return false;
    if (clip && (Math.min(r.right, clip.r) - Math.max(r.left, clip.l) <= 0.5 || Math.min(r.bottom, clip.b) - Math.max(r.top, clip.t) <= 0.5)) return false;
    return true;
  };
  const range = document.createRange();
  const textVisible = (node, ctx) => { range.selectNodeContents(node); return rectOk(range.getBoundingClientRect(), ctx.clip, ctx.o); };
  const shown = (el) => {
    if (!el.isConnected) return false;
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1.5 && r.height > 1.5;
  };

  const kindOf = (el, cs) => {
    const tag = el.tagName, role = el.getAttribute('role');
    if (tag === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'hidden') return null;
      if (t === 'checkbox') return role === 'switch' ? 'switch' : 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
      return 'input:' + t;
    }
    if (tag === 'TEXTAREA') return 'textarea';
    if (tag === 'SELECT') return 'select';
    if (role === 'tab' || role === 'menuitem' || role === 'option' || role === 'switch' || role === 'checkbox' || role === 'radio') return role;
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'A' && el.hasAttribute('href')) return 'link';
    if (role === 'button' || role === 'link' || role === 'tab' || role === 'menuitem' || role === 'option' || role === 'checkbox' || role === 'switch' || role === 'radio') return role;
    if (el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable)) return 'editable';
    if (tag === 'LABEL' || tag === 'BODY' || tag === 'HTML') return null;
    if (el.hasAttribute('data-action') || el.hasAttribute('onclick')) return 'button';
    if (cs && cs.cursor === 'pointer') { const p = el.parentElement; if (!p || getComputedStyle(p).cursor !== 'pointer') return 'button'; }
    return null;
  };

  const stateOf = (el) => {
    const s = [];
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || (el.closest && el.closest('fieldset[disabled]'))) s.push('disabled');
    if (el.readOnly && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) s.push('readonly');
    if (el.getAttribute('aria-pressed') === 'true') s.push('on');
    if (el.getAttribute('aria-selected') === 'true') s.push('selected');
    const ac = el.getAttribute('aria-current'); if (ac && ac !== 'false') s.push('current');
    const ae = el.getAttribute('aria-expanded'); if (ae === 'true') s.push('expanded'); else if (ae === 'false') s.push('collapsed');
    if (el.tagName === 'SUMMARY' && el.parentElement && el.parentElement.tagName === 'DETAILS') s.push(el.parentElement.open ? 'expanded' : 'collapsed');
    if (!s.some((x) => x === 'on' || x === 'selected' || x === 'current') && typeof el.className === 'string' && /(^|\s)(active|selected|current|is-active|is-selected)(\s|$)/.test(el.className)) s.push('active');
    return s;
  };
  const stStr = (st) => (st.length ? ' (' + st.join(', ') + ')' : '');

  const reg = (el, kind, label, alt, disabled) => {
    const tmp = tmpEls.length; tmpEls.push(el);
    let data = '';
    for (const a of el.attributes) if (a.name.startsWith('data-') && !a.name.startsWith('data-pb')) data += a.name.slice(5) + '=' + a.value + ';';
    if (el.id) data += '#' + el.id;
    let sig = kind + '|' + label.slice(0, 80).replace(/\d+/g, '#') + '|' + data.slice(0, 140);
    const n = (sigCount.get(sig) || 0) + 1; sigCount.set(sig, n);
    sig += '#' + n;
    items.push({ tmp, sig, kind, label: label.slice(0, 200), alt: (alt || '').slice(0, 200), disabled: !!disabled });
    return '\u0001' + tmp + '\u0002';
  };

  const labelText = (lab) => {
    const c = lab.cloneNode(true);
    for (const x of c.querySelectorAll('select,textarea,input,button,script,style')) x.remove();
    return norm(c.textContent);
  };
  const fieldLabel = (el, n) => {
    let s = norm(el.getAttribute('aria-label'));
    const lb = el.getAttribute('aria-labelledby');
    if (!s && lb) s = norm(lb.split(/\s+/).map((id) => { const x = document.getElementById(id); return x ? x.textContent : ''; }).join(' '));
    if (!s && el.labels && el.labels.length) s = labelText(el.labels[0]);
    if (!s) s = norm(el.getAttribute('placeholder')) || norm(el.getAttribute('title')) || el.getAttribute('name') || el.id || '';
    return clipTo(s, n || 100);
  };
  const btnLabel = (el) => {
    const inner = norm(el.tagName === 'INPUT' ? el.value : el.innerText);
    const aria = norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title'));
    let label = /[\p{L}\p{N}]{2}/u.test(inner) || !aria ? inner : aria + (inner ? ' ' + inner : '');
    if (!label) { const img = el.querySelector && el.querySelector('img[alt]'); label = (img && norm(img.alt)) || norm(el.getAttribute('alt')) || norm(el.getAttribute('data-action')) || norm(el.textContent) || ''; }
    return { label: clipTo(label, full ? 2000 : 160), aria };
  };
  const qv = (s) => '"' + s.replace(/"/g, '\\"') + '"';
  const val = (s) => { s = String(s == null ? '' : s).replace(/\r?\n/g, '⏎'); return s.length > VCLIP ? qv(s.slice(0, VCLIP)) + `…(+${s.length - VCLIP} more chars; --full shows all)` : qv(s); };

  const meterTok = (el) => {
    const tag = el.tagName;
    let label = norm(el.getAttribute('data-meter')); if (label === 'true') label = '';
    label = label || norm(el.getAttribute('aria-label')) || (el.labels && el.labels[0] ? labelText(el.labels[0]) : '') || norm(el.getAttribute('title'));
    let v = el.getAttribute('data-value'), m = el.getAttribute('data-max');
    if (v == null) v = el.getAttribute('aria-valuenow');
    if (m == null) m = el.getAttribute('aria-valuemax');
    if (tag === 'PROGRESS' || tag === 'METER') { if (v == null && el.hasAttribute('value')) v = el.value; if (m == null) m = el.max; }
    const fmt = (x) => { const n = Number(x); return Number.isFinite(n) && String(x).trim() !== '' ? String(Math.round(n * 100) / 100) : String(x); };
    const vt = norm(el.getAttribute('aria-valuetext'));
    let body;
    if (v != null && v !== '') body = m != null && m !== '' ? fmt(v) + '/' + fmt(m) : fmt(v);
    else body = vt || clipTo(norm(el.innerText), 60) || '?';
    if (vt && body !== vt) body += ' — ' + vt;
    return '[meter' + (label ? ' ' + q(clipTo(label, 50)) : '') + ' ' + body + ']';
  };

  const mk = () => ({ lines: [], buf: [] });
  const flushOut = (out, ind) => {
    if (!out.buf.length) return;
    let line = '', pend = false, run = '';
    const endRun = () => {
      if (!run) return;
      let t = run.replace(/\s+/g, ' ');
      const core = t.trim();
      if (core.length > CLIP) t = (t[0] === ' ' ? ' ' : '') + core.slice(0, CLIP) + '… ';
      line += t; run = '';
    };
    for (const p of out.buf) {
      if (p.tok) { endRun(); line = line.replace(/\s+$/, ''); if (line) line += ' · '; line += p.s; pend = true; }
      else if (pend && /\S/.test(p.s)) { line += ' · '; pend = false; run += p.s.replace(/^\s+/, ''); }
      else run += p.s;
    }
    endRun();
    out.buf.length = 0;
    line = line.replace(/\s+/g, ' ').trim();
    if (line) out.lines.push({ ind, s: line });
  };
  const flush = (ctx) => flushOut(ctx.out, ctx.ind);

  const emitCheck = (ctl, kind, ctx, target) => {
    const role = ctl.getAttribute('role');
    const native = ctl.tagName === 'INPUT';
    const on = native ? ctl.checked : ctl.getAttribute('aria-checked') === 'true';
    const mixed = native ? ctl.indeterminate : ctl.getAttribute('aria-checked') === 'mixed';
    let label = fieldLabel(ctl, 200) || (native ? '' : norm(ctl.innerText));
    if (target !== ctl && !label) label = norm(target.innerText);
    const st = stateOf(ctl).filter((x) => x !== 'on' && x !== 'active');
    const mark = kind === 'radio' ? (on ? '●' : '○') : kind === 'switch' || role === 'switch' ? (on ? 'on' : 'off') : mixed ? '◪' : on ? '✓' : '☐';
    ctx.out.buf.push({ tok: true, s: '[' + reg(target, kind, label, '', st.includes('disabled')) + ' ' + kind + ' ' + mark + '] ' + label + stStr(st) });
  };

  const sameRow = (el) => {
    let first = null, n = 0;
    for (const c of el.children) {
      const r = c.getBoundingClientRect();
      if (!(r.width > 0.5 && r.height > 0.5)) continue;
      n++;
      if (!first) { first = r; continue; }
      if (Math.min(first.bottom, r.bottom) - Math.max(first.top, r.top) < Math.min(first.height, r.height) * 0.4) return false;
    }
    return n >= 2;
  };

  const walkChildren = (el, ctx, cs) => {
    const kids = el.shadowRoot ? el.shadowRoot.childNodes : el.childNodes;
    const rowish = cs && /flex|grid/.test(cs.display) && el.children.length >= 2 && el.children.length <= 12 && sameRow(el);
    if (!rowish) { for (const c of kids) walk(c, ctx); return; }
    flush(ctx);
    const outs = [];
    for (const c of kids) {
      const sub = mk();
      walk(c, { ...ctx, out: sub, ind: 0 });
      flushOut(sub, 0);
      if (sub.lines.length) outs.push(sub.lines);
    }
    const one = outs.every((ls) => ls.length === 1);
    const joined = one ? outs.map((ls) => ls[0].s).join(' · ') : '';
    if (outs.length > 1 && one && joined.length <= 220) ctx.out.lines.push({ ind: ctx.ind, s: joined });
    else for (const ls of outs) for (const l of ls) ctx.out.lines.push({ ind: ctx.ind + l.ind, s: l.s });
  };

  const walk = (node, ctx) => {
    if (node.nodeType === 3) {
      const raw = node.nodeValue;
      if (!raw) return;
      if (!/\S/.test(raw)) { if (ctx.out.buf.length) ctx.out.buf.push({ s: ' ' }); return; }
      if (ctx.skipText || ctx.vis !== 'visible') return;
      if (!textVisible(node, ctx)) return;
      ctx.out.buf.push({ s: raw });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node, tag = el.tagName;
    if (el.namespaceURI !== XHTML || SKIP.has(tag)) return;
    if (el.getAttribute('aria-hidden') === 'true' || el.getAttribute('data-pb') === 'skip') return;
    if (consumed.has(el) || done.has(el)) return;
    const cs = getComputedStyle(el);
    const disp = cs.display;
    if (disp === 'none' || parseFloat(cs.opacity) < 0.02) return;
    const isContents = disp === 'contents';
    if (!isContents && el.checkVisibility && !el.checkVisibility()) return; // content-visibility:hidden, closed <details>…
    let clip = ctx.clip, rect = null, o = ctx.o;
    if (!isContents) {
      rect = el.getBoundingClientRect();
      if (cs.position === 'fixed') { clip = null; o = { x: 0, y: 0 }; }
      const ox = cs.overflowX, oy = cs.overflowY;
      const hx = ox === 'hidden' || ox === 'clip', hy = oy === 'hidden' || oy === 'clip';
      const scx = ox === 'auto' || ox === 'scroll', scy = oy === 'auto' || oy === 'scroll';
      if ((hx && rect.width <= 1.5) || (hy && rect.height <= 1.5)) return; // collapsed / sr-only
      if (rect.width > 0.5 && rect.height > 0.5 && !rectOk(rect, clip, o)) return; // fully clipped or parked off-document
      if (hx || hy || scx || scy) {
        const c = clip ? { ...clip } : { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
        if (hx) { c.l = Math.max(c.l, rect.left); c.r = Math.min(c.r, rect.right); } else if (scx) { c.l = -Infinity; c.r = Infinity; }
        if (hy) { c.t = Math.max(c.t, rect.top); c.b = Math.min(c.b, rect.bottom); } else if (scy) { c.t = -Infinity; c.b = Infinity; }
        clip = c;
        // content of an inner scroller is reachable anywhere inside its scrollable area
        if (scx || scy) o = { x: scx ? rect.left + el.clientLeft - el.scrollLeft : o.x, y: scy ? rect.top + el.clientTop - el.scrollTop : o.y };
      }
    }
    const vis = cs.visibility;
    const selfVis = vis === 'visible' && (isContents || (rect.width > 0.5 && rect.height > 0.5));
    const cctx = { ...ctx, clip, vis, o };
    const role = el.getAttribute('role');
    const block = !isContents && !/^inline/.test(disp) && disp !== 'table-cell' && disp !== 'ruby';
    const inlineBox = disp === 'inline-block' || disp === 'inline-flex' || disp === 'inline-grid' || disp === 'table-cell';

    // meters
    if (tag === 'PROGRESS' || tag === 'METER' || role === 'progressbar' || role === 'meter' || el.hasAttribute('data-meter')) {
      if (vis === 'visible') { if (block) flush(ctx); ctx.out.buf.push({ s: ' ' + meterTok(el) + ' ' }); if (block) flush(ctx); }
      return;
    }
    if (tag === 'BR' || tag === 'HR') { flush(ctx); return; }
    if (tag === 'IMG') { const alt = norm(el.getAttribute('alt')); if (alt && selfVis) ctx.out.buf.push({ s: ' [img: ' + clipTo(alt, 80) + '] ' }); return; }
    if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
      if (selfVis) { const l = norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title')) || norm(el.getAttribute('src')); ctx.out.buf.push({ s: ' [' + tag.toLowerCase() + (l ? ': ' + clipTo(l, 80) : '') + '] ' }); }
      return;
    }
    // headings
    const hm = /^H([1-6])$/.exec(tag);
    const level = hm ? +hm[1] : role === 'heading' ? +(el.getAttribute('aria-level') || 2) : 0;
    if (level) {
      flush(ctx);
      const sub = mk();
      for (const c of el.childNodes) walk(c, { ...cctx, out: sub, ind: 0 });
      flushOut(sub, 0);
      const text = sub.lines.map((l) => l.s).join(' ');
      if (text) ctx.out.lines.push({ ind: ctx.ind, s: '#'.repeat(Math.min(level, 4)) + ' ' + text });
      return;
    }
    // labels: a control line carries its label text
    if (tag === 'LABEL') {
      const ctl = el.control;
      if (ctl) {
        const k = kindOf(ctl, null);
        if (k === 'checkbox' || k === 'radio' || k === 'switch') {
          if (done.has(ctl)) return;
          if (selfVis || shown(ctl)) { done.add(ctl); emitCheck(ctl, k, ctx, shown(ctl) ? ctl : el); if (block) flush(ctx); }
          return;
        }
        if (k && shown(ctl)) cctx.skipText = true;
      }
    }
    // interactive elements
    const kind = kindOf(el, cs);
    if (kind) {
      if (!selfVis) return;
      if (kind === 'checkbox' || kind === 'radio' || kind === 'switch') {
        done.add(el);
        const lab = el.labels && el.labels[0];
        if (lab && !lab.contains(el)) consumed.add(lab);
        emitCheck(el, kind, ctx, el);
        return;
      }
      if (kind.startsWith('input:') || kind === 'textarea' || kind === 'select' || kind === 'editable') {
        flush(ctx);
        const label = fieldLabel(el);
        const st = stateOf(el).filter((x) => x !== 'active');
        const ref = reg(el, kind, label, '', st.includes('disabled'));
        let s;
        if (kind === 'select') {
          const opts = [...el.options];
          const sel = opts.filter((o) => o.selected).map((o) => norm(o.label || o.text)).join(', ');
          const names = opts.slice(0, full ? 500 : 15).map((o) => norm(o.label || o.text) + (o.disabled ? '(disabled)' : ''));
          s = `[${ref} select ${q(label)}] = ${sel || '(none)'} (options: ${names.join('|')}${opts.length > names.length ? '|…+' + (opts.length - names.length) : ''})`;
        } else if (kind === 'textarea') {
          const v = el.value, max = el.maxLength > 0 ? '/' + el.maxLength : ' chars';
          s = `[${ref} textarea ${q(label)} ${v.length}${max}] = ${val(v)}`;
        } else if (kind === 'editable') {
          s = `[${ref} editable ${q(label)}] = ${val(norm(el.innerText))}`;
        } else {
          const v = kind === 'input:password' ? '•'.repeat(el.value.length) : kind === 'input:file' ? [...(el.files || [])].map((f) => f.name).join(', ') : el.value;
          s = `[${ref} ${kind} ${q(label)}] = ${val(v)}`;
          const extra = [];
          if (el.min !== '' && el.min != null && /number|range|date|time/.test(kind)) extra.push('min ' + el.min);
          if (el.max !== '' && el.max != null && /number|range|date|time/.test(kind)) extra.push('max ' + el.max);
          if (el.maxLength > 0) extra.push(el.value.length + '/' + el.maxLength);
          if (extra.length) s += ' (' + extra.join(', ') + ')';
        }
        const ph = norm(el.getAttribute('placeholder'));
        if (ph && !el.value && ph !== label && kind !== 'select') s += ' (placeholder: ' + q(clipTo(ph, 80)) + ')';
        ctx.out.lines.push({ ind: ctx.ind, s: s + stStr(st) });
        return;
      }
      // button-like
      const st = stateOf(el);
      const nested = tag !== 'BUTTON' && el.querySelector(NESTED_SEL);
      if (nested) {
        // a clickable region that itself contains controls: header line + indented content
        flush(ctx);
        const head = el.querySelector('h1,h2,h3,h4,h5,h6,[role=heading]');
        const label = clipTo(norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title')) || (head ? norm(head.innerText) : ''), 120);
        const k2 = kind === 'button' ? 'clickable' : kind;
        ctx.out.lines.push({ ind: ctx.ind, s: '[' + reg(el, k2, label, '', st.includes('disabled')) + ' ' + k2 + '] ' + label + stStr(st) });
        walkChildren(el, { ...cctx, ind: ctx.ind + 1 }, cs);
        flushOut(ctx.out, ctx.ind + 1);
        return;
      }
      const { label, aria } = btnLabel(el);
      let s = '[' + reg(el, kind, label, aria, st.includes('disabled')) + ' ' + kind + '] ' + label;
      if (kind === 'link' && tag === 'A') { try { const u = new URL(el.href); if (u.origin !== location.origin && /^https?:$/.test(u.protocol)) s += ' ↗ ' + u.host; } catch (_) { /* ignore */ } }
      if (block) flush(ctx);
      ctx.out.buf.push({ tok: true, s: s + stStr(st) });
      if (block) flush(ctx);
      return;
    }
    // table rows → cells joined with |
    if (tag === 'TR') {
      flush(ctx);
      const cells = [];
      for (const c of el.children) {
        const sub = mk();
        walk(c, { ...cctx, out: sub, ind: 0 });
        flushOut(sub, 0);
        cells.push(sub.lines.map((l) => l.s).join(' / '));
      }
      if (cells.some((c) => c)) ctx.out.lines.push({ ind: ctx.ind, s: cells.join(' | ') });
      return;
    }
    // labelled / bulleted containers
    const cardAttr = el.getAttribute('data-card');
    const isLi = tag === 'LI' || role === 'listitem';
    let label = '';
    if (cardAttr != null && cardAttr !== '' && cardAttr !== 'true') label = norm(cardAttr);
    if (!label && (cardAttr != null || /^(SECTION|ARTICLE|NAV|ASIDE|FORM|MAIN|HEADER|FOOTER|UL|OL|FIELDSET|DETAILS|DIV)$/.test(tag) || role)) label = norm(el.getAttribute('aria-label'));
    if (!label && tag === 'FIELDSET') { const lg = el.querySelector(':scope > legend'); if (lg) { label = norm(lg.innerText); consumed.add(lg); } }
    const bullet = isLi || cardAttr != null || tag === 'ARTICLE';
    if (label || bullet) {
      flush(ctx);
      const sub = mk();
      walkChildren(el, { ...cctx, out: sub, ind: 0 }, cs);
      flushOut(sub, 0);
      if (label) {
        ctx.out.lines.push({ ind: ctx.ind, s: '—— ' + clipTo(label, 100) + ' ——' });
        if (sub.lines.length && sub.lines[0].s.replace(/^#+ /, '').toLowerCase() === label.toLowerCase()) sub.lines.shift();
        for (const l of sub.lines) ctx.out.lines.push({ ind: ctx.ind + 1 + l.ind, s: l.s });
      } else {
        let first = true;
        for (const l of sub.lines) {
          if (first && l.ind === 0) ctx.out.lines.push({ ind: ctx.ind, s: (isLi ? '- ' : '▪ ') + l.s });
          else ctx.out.lines.push({ ind: ctx.ind + 1 + l.ind, s: l.s });
          first = false;
        }
      }
      return;
    }
    if (block) flush(ctx);
    else if (inlineBox) ctx.out.buf.push({ s: ' ' });
    walkChildren(el, cctx, cs);
    if (block) flush(ctx);
    else if (inlineBox) ctx.out.buf.push({ s: ' ' });
  };

  // modal?
  let modal = null;
  for (const m of document.querySelectorAll(MODAL_SEL)) {
    if (m.getAttribute('aria-hidden') === 'true' || m.getAttribute('data-pb') === 'skip') continue;
    if (m.checkVisibility && !m.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const r = m.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    modal = m;
  }
  if (modal) {
    for (;;) {
      const up = modal.parentElement && modal.parentElement.closest(MODAL_SEL);
      if (!up) break;
      modal = up;
    }
  }
  const root = modal || document.body || document.documentElement;
  const out = mk();
  if (root) {
    if (modal) {
      const cs = getComputedStyle(modal);
      const mr = modal.getBoundingClientRect();
      const scr = /(auto|scroll)/.test(cs.overflowY + cs.overflowX);
      const o = cs.position === 'fixed' || scr ? { x: Math.min(0, mr.left - modal.scrollLeft), y: Math.min(0, mr.top - modal.scrollTop) } : { x: -sx, y: -sy };
      walkChildren(modal, { out, ind: 0, clip: null, vis: 'visible', o }, cs);
    } else walk(root, { out, ind: 0, clip: null, vis: 'visible', o: { x: -sx, y: -sy } });
    flushOut(out, 0);
  }
  const events = (pb.events || []).splice(0).map((e) => e.text);
  if (pb.mark) pb.mark();
  const se = document.scrollingElement || document.documentElement;
  return {
    title: document.title,
    url: location.href,
    modal: !!modal,
    modalLabel: modal ? norm(modal.getAttribute('aria-label')) || norm((modal.querySelector('h1,h2,h3,[role=heading]') || {}).innerText) : '',
    lines: out.lines,
    items,
    events,
    scroll: { y: Math.round(se.scrollTop), max: Math.max(0, se.scrollHeight - se.clientHeight) },
  };
}

/* ───────────────────────────────── daemon state ───────────────────────────────── */

let browser, context, page;
const sigToRef = new Map();
let nextRef = 1;
let lastItems = new Map(); // ref → item from the latest snapshot
let lastModal = false;
let lastBody = null; // lines of the previous look (for --diff / "unchanged" note)
const pendingEvents = [];
const errors = []; // ring buffer of { text }
let errSeq = 0, errSeen = 0;
const inflight = new Map(); // request → start ts
let lastNet = 0;
let lastCmdAt = Date.now();
const popups = new Set(); // in-flight popup bookkeeping jobs

const pushErr = (text) => {
  text = String(text).replace(/\s+/g, ' ').trim().slice(0, 500);
  const last = errors[errors.length - 1];
  if (last && last.text === text) { last.n++; last.seq = ++errSeq; return; }
  errors.push({ text, n: 1, seq: ++errSeq });
  if (errors.length > 100) errors.shift();
};
const pushEvent = (text) => { pendingEvents.push(String(text).replace(/\s+/g, ' ').trim().slice(0, 600)); if (pendingEvents.length > 80) pendingEvents.shift(); };
const short = (u) => { try { const x = new URL(u); const here = page && new URL(page.url()).origin === x.origin; return (here ? '' : x.origin) + x.pathname + x.search; } catch { return u; } };

function wirePage(p) {
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/^Failed to load resource/.test(t)) return; // reported via the response hook with method + URL
    const loc = m.location();
    pushErr('console.error: ' + t + (loc && loc.url ? ` (${short(loc.url)}:${loc.lineNumber})` : ''));
  });
  p.on('pageerror', (e) => pushErr('uncaught: ' + String(e.stack || e.message || e).split('\n').slice(0, 3).join(' ⏎ ')));
  p.on('response', (r) => {
    if (r.status() < 400) return;
    if (/\/favicon\.ico(\?|$)/.test(r.url())) return;
    pushErr(`HTTP ${r.status()} ${r.request().method()} ${short(r.url())}`);
  });
  p.on('request', (r) => {
    const t = r.resourceType();
    if (t === 'eventsource' || t === 'websocket' || t === 'media') return;
    inflight.set(r, Date.now()); lastNet = Date.now();
  });
  const fin = (r) => { if (inflight.delete(r)) lastNet = Date.now(); };
  p.on('requestfinished', fin);
  p.on('requestfailed', (r) => {
    fin(r);
    const f = (r.failure() && r.failure().errorText) || '';
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(f)) return;
    pushErr(`request failed: ${r.method()} ${short(r.url())} — ${f}`);
  });
  p.on('dialog', async (d) => {
    pushEvent(`DIALOG ${d.type()}: "${d.message()}" → auto-accepted`);
    try { await d.accept(d.defaultValue()); } catch { /* already handled */ }
  });
  p.on('crash', () => pushErr('PAGE CRASHED — run `pb reload`'));
}

async function boot() {
  fs.mkdirSync(DIR, { recursive: true });
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(pbInit);
  page = await context.newPage();
  wirePage(page);
  context.on('page', (p) => {
    if (p === page) return;
    // popups (target=_blank / window.open): note where they went, then close — the harness stays on the game
    const job = (async () => {
      let url = p.url();
      if (!url || url === 'about:blank') {
        url = await Promise.race([
          new Promise((r) => p.once('request', (q) => r(q.url()))),
          new Promise((r) => p.once('framenavigated', (f) => r(f.url()))),
          sleep(1500).then(() => p.url()),
        ]).catch(() => p.url());
      }
      pushEvent(`NEW TAB opened → ${url || 'about:blank'} (closed by the harness; you stay on this page)`);
      await p.close().catch(() => {});
    })();
    popups.add(job);
    job.finally(() => popups.delete(job));
  });
}

async function settle() {
  const t0 = Date.now();
  await sleep(120);
  if (popups.size) await Promise.race([Promise.all([...popups]), sleep(2000)]);
  while (Date.now() - t0 < 4000) {
    const now = Date.now();
    for (const [r, ts] of inflight) if (now - ts > 15_000) inflight.delete(r);
    if (inflight.size === 0 && now - lastNet >= 250) break;
    await sleep(40);
  }
  const t1 = Date.now();
  while (Date.now() - t0 < 4000 && Date.now() - t1 < 800) {
    const quiet = await page.evaluate(() => (window.__pb && window.__pb.lastMut ? performance.now() - window.__pb.lastMut : 1e9)).catch(() => 1e9);
    if (quiet >= 100) break;
    await sleep(50);
  }
  await Promise.race([
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {}),
    sleep(400),
  ]);
}

async function snapshot(full) {
  let raw;
  for (let attempt = 0; ; attempt++) {
    try { raw = await page.evaluate(pbSnapshot, { full: !!full }); break; }
    catch (e) {
      if (attempt >= 2) throw new PbError('could not read the page: ' + String(e.message).split('\n')[0]);
      await page.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => {});
      await sleep(150);
    }
  }
  if (sigToRef.size > 30_000) { sigToRef.clear(); }
  const tmpToRef = [];
  const pairs = [];
  lastItems = new Map();
  for (const it of raw.items) {
    let ref = sigToRef.get(it.sig);
    if (!ref) { ref = nextRef++; sigToRef.set(it.sig, ref); }
    it.ref = ref; tmpToRef[it.tmp] = ref; pairs.push([it.tmp, ref]); lastItems.set(ref, it);
  }
  await page.evaluate((ps) => { const els = window.__pbTmp || []; for (const [t, r] of ps) if (els[t]) els[t].setAttribute('data-pb-ref', String(r)); }, pairs).catch(() => {});
  for (const t of raw.events) pushEvent(t);
  lastModal = raw.modal;
  const lines = raw.lines.map((l) => '  '.repeat(Math.min(l.ind, 5)) + l.s.replace(/\u0001(\d+)\u0002/g, (_, t) => String(tmpToRef[+t])));
  return { ...raw, lines };
}

function drainEvents() {
  const out = [];
  for (const t of pendingEvents.splice(0)) {
    const last = out[out.length - 1];
    if (last && last.t === t) last.n++;
    else out.push({ t, n: 1 });
  }
  return out.map((e) => (e.n > 1 ? `${e.t}  ×${e.n}` : e.t));
}

// keep only the block under a "—— label ——" divider or a "# heading" whose text matches
function sliceSection(lines, want) {
  const w = fold(want);
  const indent = (l) => l.length - l.trimStart().length;
  const hLevel = (l) => { const m = /^(#+) /.exec(l.trimStart()); return m ? m[1].length : 0; };
  let best = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trimStart();
    if (!(t.startsWith('—— ') || hLevel(lines[i]))) continue;
    const f = fold(t);
    if (f === w) { best = i; break; }
    if (best < 0 && f.includes(w)) best = i;
  }
  if (best < 0) return null;
  const k = indent(lines[best]), lvl = hLevel(lines[best]);
  const out = [lines[best]];
  for (let i = best + 1; i < lines.length; i++) {
    const ind = indent(lines[i]);
    if (lvl) { if (ind < k || (ind === k && hLevel(lines[i]) && hLevel(lines[i]) <= lvl) || (ind === k && lines[i].trimStart().startsWith('—— '))) break; }
    else if (ind <= k) break;
    out.push(lines[i]);
  }
  return out;
}

async function look({ full = false, diff = false, head = '', mutating = false, within = '' } = {}) {
  const snap = await snapshot(full);
  const out = [];
  if (head) out.push(head);
  out.push(`== ${snap.title || '(untitled)'} · ${snap.url} ==`);
  const evs = drainEvents();
  if (evs.length) { out.push('EVENTS since last command:'); for (const e of evs) out.push('  • ' + e); }
  let body = snap.lines;
  if (within) {
    const part = sliceSection(body, within);
    if (snap.modal) out.push('MODAL: (a dialog is open — showing the matching part of it)');
    if (part) out.push(`(showing only "${within}" — plain \`pb look\` shows everything)`, ...part);
    else {
      const names = body.map((l) => l.trim()).filter((l) => l.startsWith('—— ') || /^#+ /.test(l)).slice(0, 40);
      out.push(`no section or heading matching "${within}". Sections on this page:`, ...names.map((n) => '  ' + n));
    }
    const fresh = errors.filter((e) => e.seq > errSeen);
    errSeen = errSeq;
    if (fresh.length) { out.push('CONSOLE ERRORS:'); for (const e of fresh) out.push('  • ' + e.text + (e.n > 1 ? `  ×${e.n}` : '')); }
    return out.join('\n');
  }
  const MAX = 500;
  const prev = lastBody;
  lastBody = body;
  const same = prev && prev.length === body.length && prev.every((l, i) => l === body[i]);
  if (snap.modal) out.push(`MODAL${snap.modalLabel ? ' "' + snap.modalLabel + '"' : ''}: (only this open dialog is shown — the rest of the page is hidden behind it)`);
  if (mutating && same && !evs.length) out.push('(nothing visibly changed on the page)');
  let printed = false;
  if (diff && prev && !same) {
    const counts = new Map();
    for (const l of prev) counts.set(l, (counts.get(l) || 0) + 1);
    const addedL = [];
    for (const l of body) { const c = counts.get(l) || 0; if (c > 0) counts.set(l, c - 1); else addedL.push(l); }
    const removed = [];
    for (const [l, c] of counts) for (let i = 0; i < c; i++) removed.push(l);
    if (addedL.length + removed.length <= Math.max(6, body.length * 0.6)) {
      out.push(`CHANGES (${body.length - addedL.length} of ${body.length} lines unchanged; \`pb look\` for the full page):`);
      for (const l of removed) out.push('- ' + l);
      for (const l of addedL) out.push('+ ' + l);
      printed = true;
    }
  } else if (diff && prev && same) { out.push('(no change since the last look)'); printed = true; }
  if (!printed) {
    if (!full && body.length > MAX) { out.push(...body.slice(0, MAX)); out.push(`… ${body.length - MAX} more lines — use \`pb look --full\``); }
    else out.push(...body);
    if (!body.length) out.push('(page has no visible content)');
  }
  const fresh = errors.filter((e) => e.seq > errSeen);
  errSeen = errSeq;
  if (fresh.length) { out.push('CONSOLE ERRORS:'); for (const e of fresh) out.push('  • ' + e.text + (e.n > 1 ? `  ×${e.n}` : '')); }
  return out.join('\n');
}

/* ───────────────────────────────── targeting ───────────────────────────────── */

const CLICK_KINDS = new Set(['button', 'link', 'tab', 'menuitem', 'option', 'clickable', 'checkbox', 'radio', 'switch']);
const isField = (k) => k.startsWith('input:') || k === 'textarea' || k === 'select' || k === 'editable';
const fold = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const desc = (it) => `[${it.ref} ${it.kind}] ${it.label}`.trim();

async function byRef(ref) {
  const loc = page.locator(`[data-pb-ref="${ref}"]`);
  if ((await loc.count()) === 0) await snapshot(false); // DOM was re-rendered since the last look: re-tag (refs are stable)
  if ((await loc.count()) === 0) {
    throw new PbError(`ref ${ref} is not on the current view.${lastModal ? ' A dialog is open — only its contents are reachable.' : ''} Run \`pb look\` to see current refs.`);
  }
  return { loc: loc.first(), item: lastItems.get(ref) || { ref, kind: '?', label: '' } };
}

async function resolve(arg, want, flags) {
  if (arg == null || arg === '') throw new PbError('missing target (a ref number or some visible text)');
  if (/^\d+$/.test(String(arg)) && !flags.text) return byRef(Number(arg));
  await snapshot(false);
  const qf = fold(arg), ql = String(arg).toLowerCase().trim();
  const pool = [...lastItems.values()].filter((it) => (want === 'field' ? isField(it.kind) : CLICK_KINDS.has(it.kind)));
  const hay = (it) => [fold(it.label), fold(it.alt)];
  let cands = pool.filter((it) => hay(it).some((h) => h && qf && h.includes(qf)) || it.label.toLowerCase().includes(ql));
  const exact = cands.filter((it) => hay(it).some((h) => h === qf));
  const noun = want === 'field' ? 'input' : 'clickable element';
  // the label typed exactly as shown (arrows, punctuation and all) beats a looser match
  const literal = cands.filter((it) => it.label.trim().toLowerCase() === ql);
  if (literal.length === 1) cands = literal;
  else if (exact.length === 1) cands = exact;
  else if (exact.length > 1) cands = exact;
  if (cands.length === 0) {
    const words = qf.split(' ').filter((w) => w.length > 2);
    const near = pool.filter((it) => words.some((w) => fold(it.label).includes(w))).slice(0, 8);
    throw new PbError(`no ${noun} matching "${arg}".` + (lastModal ? ' A dialog is open — only its contents are reachable.' : '') + (near.length ? '\nClosest:\n' + near.map((it) => '  ' + desc(it)).join('\n') : ` Run \`pb look\` to see what is on the page.`));
  }
  if (cands.length > 1) {
    const enabled = cands.filter((it) => !it.disabled);
    if (enabled.length === 1) cands = enabled;
    else throw new PbError(`"${arg}" is ambiguous — ${cands.length} matches. Use a ref:\n` + cands.slice(0, 15).map((it) => '  ' + desc(it) + (it.disabled ? ' (disabled)' : '')).join('\n'));
  }
  return byRef(cands[0].ref);
}

async function explainClickFailure(loc, item, err) {
  const msg = String((err && err.message) || err);
  let info = null;
  try {
    info = await loc.evaluate((el) => {
      const d = (x) => {
        if (!x) return 'nothing';
        let s = '<' + x.tagName.toLowerCase() + (x.id ? '#' + x.id : '') + (typeof x.className === 'string' && x.className.trim() ? '.' + x.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + '>';
        const t = (x.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        return t ? s + ' "' + t + '"' : s;
      };
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const top = document.elementFromPoint(cx, cy);
      return {
        disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        zero: !(r.width > 0 && r.height > 0),
        hidden: cs.visibility !== 'visible' || cs.display === 'none',
        noPointer: cs.pointerEvents === 'none',
        inView: cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight,
        blocker: top && top !== el && !el.contains(top) && !top.contains(el) ? d(top) : top && top !== el && top.contains(el) && !el.contains(top) ? null : null,
        covered: top && top !== el && !el.contains(top) ? d(top) : null,
      };
    }, undefined, { timeout: 1000 });
  } catch { /* detached */ }
  const what = desc(item);
  if (!info) return `click failed on ${what}: the element disappeared from the page. Run \`pb look\`.`;
  if (info.disabled) return `${what} is disabled — nothing happened.`;
  if (info.zero || info.hidden) return `click failed on ${what}: it is not visible right now. Run \`pb look\`.`;
  if (info.noPointer) return `click failed on ${what}: it has pointer-events:none (not clickable right now).`;
  const m = /<[^>]+>[^\n]*intercepts pointer events/.exec(msg);
  if (info.blocker || info.covered) return `click failed on ${what}: it is covered by ${info.blocker || info.covered} (that element intercepts the click — dismiss/close it first).`;
  if (m) return `click failed on ${what}: ${m[0]}.`;
  return `click failed on ${what}: ${msg.split('\n')[0]}`;
}

// Scrolls the page's main scroll pane (the document if it scrolls, otherwise the largest
// scrollable element) and reports where it is. how: up|down|top|bottom|null (just report).
function pbScroll(how) {
  const doc = document.scrollingElement || document.documentElement;
  let t = doc;
  if (!(doc.scrollHeight > doc.clientHeight + 2)) {
    let best = null, area = 0;
    for (const el of document.querySelectorAll('*')) {
      if (el.scrollHeight <= el.clientHeight + 2 || el.clientHeight < 40) continue;
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
      if (el.checkVisibility && !el.checkVisibility()) continue;
      const a = el.clientWidth * el.clientHeight;
      if (a > area) { area = a; best = el; }
    }
    if (best) t = best;
  }
  const step = Math.round(t.clientHeight * 0.8) || 700;
  if (how === 'top') t.scrollTop = 0;
  else if (how === 'bottom') t.scrollTop = t.scrollHeight;
  else if (how === 'down') t.scrollTop += step;
  else if (how === 'up') t.scrollTop -= step;
  return { y: Math.round(t.scrollTop), max: Math.max(0, t.scrollHeight - t.clientHeight) };
}

/* ───────────────────────────────── commands ───────────────────────────────── */

// Wait out (a slice of) the typing time, then put the text in the field. While a field is being
// extended (the usual case) the characters appear as they are "typed", so a page that reads the field
// on a timer — a buzzer, an autosave — sees what a person would have typed by then.
async function typePartial(p) {
  if (!p.progressive || !Number.isFinite(p.refNum)) return 'skip';
  const frac = Math.max(0, Math.min(1, (Date.now() - p.startedAt) / p.totalMs));
  const part = p.T.slice(0, p.O.length + Math.round(frac * (p.T.length - p.O.length))).join('');
  const put = () => page.evaluate(({ ref, part, last }) => {
    const el = document.querySelector(`[data-pb-ref="${ref}"]`);
    if (!el || !('value' in el)) return 'gone';
    if (last != null && String(el.value) !== last) return 'changed';
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value');
    if (set && set.set) set.set.call(el, part); else el.value = part;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return String(el.value);
  }, { ref: p.refNum, part, last: p.last }).catch(() => 'gone');
  let r = await put();
  if (r === 'gone') { await snapshot(false).catch(() => {}); r = await put(); } // re-rendered: re-tag and retry once
  if (r === 'gone' || r === 'changed') return r;
  p.last = r; return 'ok';
}
async function keepTyping() {
  const p = pending; const left = () => p.totalMs - (Date.now() - p.startedAt);
  const until = Date.now() + SLICE_MS;
  while (left() > 0 && Date.now() < until) {
    await sleep(Math.min(3000, left(), until - Date.now()));
    // a person typing touches the keyboard: keep the page's idle timers honest
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }))).catch(() => {});
    const st = left() > 0 ? await typePartial(p) : 'skip';
    if (st === 'gone' || st === 'changed') {
      const spent = Math.min(p.totalMs, Date.now() - p.startedAt); const pct = Math.round((spent / p.totalMs) * 100);
      pending = null; typed.fills++; typed.chars += Math.round(p.chars * (spent / p.totalMs)); typed.ms += spent; saveTyped();
      const why = st === 'gone' ? 'the field is no longer on the page' : 'the page changed what was in the field';
      return look({ head: `STOPPED TYPING at ${pct}%: ${why} (the page moved on while you were typing into ${p.label}). Here is the page now:`, mutating: true });
    }
  }
  if (left() > 0) {
    const pct = Math.round(((Date.now() - p.startedAt) / p.totalMs) * 100);
    return `TYPING… ${pct}% of ${p.chars} new characters into ${p.label} (about ${fmtLeft(left())} left at ${WPM} wpm).\nNothing else can happen while you type. Keep going with:  pb typing      (or give up on this text:  pb typing --cancel)`;
  }
  pending = null; typed.fills++; typed.chars += p.chars; typed.ms += p.totalMs; saveTyped();
  const out = await run('fill', [p.ref], p.flags);
  return String(out).replace(/^OK filled/, `OK typed for ${fmtLeft(p.totalMs)} and filled`);
}


async function run(cmd, args, flags) {
  if (pending && !flags._paid && cmd !== 'typing' && cmd !== 'status') {
    const left = pending.totalMs - (Date.now() - pending.startedAt);
    throw new PbError(`You are mid-sentence: still typing into ${pending.label} (about ${fmtLeft(Math.max(0, left))} left). Run \`pb typing\` to keep typing, or \`pb typing --cancel\` to abandon that text.`);
  }
  const lk = (head, extra = {}) => (flags.quiet ? head : look({ full: flags.full, diff: flags.diff, within: flags.within || '', head, mutating: true, ...extra }));
  switch (cmd) {
    case 'look':
      return look({ full: flags.full, diff: flags.diff, within: flags.within || args.join(' ') });
    case 'goto': {
      const url = args[0];
      if (!url) throw new PbError('usage: pb goto <url>');
      try { await page.goto(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'http://' + url, { waitUntil: 'domcontentloaded', timeout: 10_000 }); }
      catch (e) { throw new PbError(`could not load ${url}: ${String(e.message).split('\n')[0]}`); }
      await settle();
      lastBody = null;
      return lk(`OK loaded ${page.url()}`, { mutating: false });
    }
    case 'back': {
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => {});
      await settle();
      return lk('OK went back', { mutating: false });
    }
    case 'reload': {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch((e) => { throw new PbError('reload failed: ' + String(e.message).split('\n')[0]); });
      await settle();
      return lk('OK reloaded', { mutating: false });
    }
    case 'click': {
      const { loc, item } = await resolve(args.join(' '), 'click', flags);
      if (await loc.isDisabled({ timeout: 500 }).catch(() => false)) throw new PbError(`${desc(item)} is disabled — nothing happened.`);
      try { await loc.click({ timeout: 3000 }); }
      catch (e) { throw new PbError(await explainClickFailure(loc, item, e)); }
      await settle();
      return lk(`OK clicked ${desc(item)}`);
    }
    case 'hover': {
      const { loc, item } = await resolve(args.join(' '), 'click', flags);
      await loc.hover({ timeout: 3000 }).catch((e) => { throw new PbError(`hover failed on ${desc(item)}: ${String(e.message).split('\n')[0]}`); });
      await settle();
      return lk(`OK hovering ${desc(item)}`);
    }
    case 'fill': {
      if (args.length < 1) throw new PbError('usage: pb fill <ref|"label"> <text…>   (or --file <path>, or - to read stdin)');
      const text = flags.fillText != null ? flags.fillText : args.slice(1).join(' ');
      const { loc, item } = await resolve(args[0], 'field', flags);
      const info = await loc.evaluate((el) => ({ tag: el.tagName, type: (el.getAttribute('type') || '').toLowerCase(), dis: !!el.disabled, ro: !!el.readOnly }));
      if (info.dis) throw new PbError(`${desc(item)} is disabled — cannot type into it.`);
      if (info.ro) throw new PbError(`${desc(item)} is read-only.`);
      if (info.tag === 'SELECT') return run('select', [String(item.ref), text], flags);
      if (info.type === 'checkbox' || info.type === 'radio') throw new PbError(`${desc(item)} is a ${info.type} — use \`pb check ${item.ref}\` / \`pb click ${item.ref}\`.`);
      if (WPM > 0 && !flags._paid) {
        const old = await loc.evaluate((el) => ('value' in el ? String(el.value) : '')).catch(() => '');
        const cost = typingCost(old, text);
        if (cost.ms >= 1500) {
          const T = [...text], O = [...old];
          pending = { ref: args[0], refNum: Number(item.ref), text, T, O, progressive: text.startsWith(old), last: old, flags: { ...flags, fillText: text, _paid: true }, totalMs: cost.ms, startedAt: Date.now(), chars: cost.chars, label: desc(item) };
          return keepTyping();
        }
      }
      try { await loc.fill(text, { timeout: 3000 }); }
      catch (e) {
        // range/colour/odd inputs: set through the native setter and fire the events ourselves
        const ok = await loc.evaluate((el, v) => {
          if (!('value' in el)) return false;
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const set = Object.getOwnPropertyDescriptor(proto, 'value');
          const put = (x) => (set && set.set ? set.set.call(el, x) : (el.value = x));
          const old = el.value;
          el.focus();
          put(v);
          if (String(el.value) !== String(v)) { put(old); return false; } // rejected by the input type: keep what was there
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }, text).catch(() => false);
        if (!ok) throw new PbError(`fill failed on ${desc(item)} — this field does not accept that value (${String(e.message).split('\n')[0].replace(/^locator\.fill: (Error: )?/, '')}). It was left unchanged.`);
      }
      await loc.dispatchEvent('change').catch(() => {});
      await settle();
      return lk(`OK filled ${desc(item)} (${[...text].length} chars)`);
    }
    case 'typing': {
      if (!pending) return 'Nothing is being typed right now.';
      if (flags.cancel) { const p = pending; pending = null; return `Stopped typing into ${p.label}. The field keeps whatever was typed so far.`; }
      return keepTyping();
    }
    case 'type': {
      const text = flags.fillText != null ? flags.fillText : args.join(' ');
      if (WPM > 0) { const cost = typingCost('', text); if (cost.ms >= 1500) { await sleep(Math.min(cost.ms, 60_000)); typed.fills++; typed.chars += cost.chars; typed.ms += Math.min(cost.ms, 60_000); saveTyped(); } }
      await page.keyboard.type(text, { delay: 0 });
      await settle();
      return lk(`OK typed ${[...text].length} chars into the focused element`);
    }
    case 'press': {
      let key = args[0];
      if (args.length >= 2) { const { loc } = await resolve(args[0], /^\d+$/.test(args[0]) ? 'any' : 'field', flags); await loc.focus({ timeout: 2000 }).catch(() => {}); key = args[1]; }
      if (!key) throw new PbError('usage: pb press <Key>   e.g. Enter, Escape, Tab, ArrowDown, Control+A');
      try { await page.keyboard.press(key); } catch (e) { throw new PbError(`press failed: ${String(e.message).split('\n')[0]}`); }
      await settle();
      return lk(`OK pressed ${key}`);
    }
    case 'select': {
      if (args.length < 2) throw new PbError('usage: pb select <ref|"label"> <option value or label>');
      const { loc, item } = await resolve(args[0], 'field', flags);
      const want = args.slice(1).join(' ');
      const chosen = await loc.evaluate((el, w) => {
        if (el.tagName !== 'SELECT') return { err: 'not a <select>' };
        const n = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
        const opts = [...el.options];
        const o = opts.find((x) => x.value === w) || opts.find((x) => n(x.label || x.text) === n(w)) || opts.find((x) => n(x.value) === n(w)) || opts.find((x) => n(x.label || x.text).includes(n(w)));
        if (!o) return { err: 'no option "' + w + '". Options: ' + opts.map((x) => (x.label || x.text).trim()).join(' | ') };
        if (o.disabled) return { err: 'option "' + w + '" is disabled' };
        return { value: o.value, label: (o.label || o.text).trim() };
      }, want);
      if (chosen.err) throw new PbError(`select failed on ${desc(item)}: ${chosen.err}`);
      await loc.selectOption({ value: chosen.value }, { timeout: 3000 }).catch((e) => { throw new PbError(`select failed on ${desc(item)}: ${String(e.message).split('\n')[0]}`); });
      await settle();
      return lk(`OK selected "${chosen.label}" in ${desc(item)}`);
    }
    case 'check':
    case 'uncheck': {
      const target = args[0];
      const wantOn = cmd === 'check' ? !/^(off|false|0)$/i.test(args[1] || '') : false;
      const { loc, item } = await resolve(target, 'click', flags);
      const read = () => loc.evaluate((el) => {
        const c = el.matches('input') ? el : el.control || el.querySelector('input[type=checkbox],input[type=radio]');
        if (c) return !!c.checked;
        const a = el.getAttribute('aria-checked') ?? el.getAttribute('aria-pressed');
        return a == null ? null : a === 'true';
      }, undefined, { timeout: 1500 });
      const before = await read();
      if (before === null) throw new PbError(`${desc(item)} is not a checkbox/radio/switch — use \`pb click\`.`);
      if (before !== wantOn) {
        try { await loc.click({ timeout: 3000 }); } catch (e) { throw new PbError(await explainClickFailure(loc, item, e)); }
        await settle();
        await snapshot(false).catch(() => {}); // the app may have re-rendered the control: re-tag so the same ref points at the new one
      }
      const after = await read().catch(() => null);
      return lk(`OK ${desc(item)} is now ${after === null ? '(gone after re-render)' : after ? 'checked' : 'unchecked'}`);
    }
    case 'scroll': {
      const how = (args[0] || 'down').toLowerCase();
      if (/^\d+$/.test(how)) {
        const { loc, item } = await byRef(Number(how));
        await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await settle();
        return lk(`OK scrolled to ${desc(item)}`, { mutating: false });
      }
      if (!['up', 'down', 'top', 'bottom'].includes(how)) throw new PbError('usage: pb scroll <up|down|top|bottom|ref>');
      await page.evaluate(pbScroll, how);
      await settle();
      const s = await page.evaluate(pbScroll, null).catch(() => ({ y: 0, max: 0 }));
      return lk(`OK scrolled ${how} (now at y=${s.y} of ${s.max}; \`look\` always lists the whole page, scrolling only matters for screenshots)`, { mutating: false });
    }
    case 'shot': {
      const p = path.resolve(ROOT, args[0] || path.join('.pb', `${NAME}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      await page.screenshot({ path: p, fullPage: !!flags.full, timeout: 8000 });
      return `screenshot saved: ${p}`;
    }
    case 'eval': {
      const expr = flags.fillText != null ? flags.fillText : args.join(' ');
      if (!expr) throw new PbError('usage: pb eval "<js expression>"');
      let res;
      try { res = await page.evaluate(expr); } catch (e) { throw new PbError('eval error: ' + String(e.message).split('\n')[0]); }
      let s = res === undefined ? 'undefined' : JSON.stringify(res, null, 1);
      if (s && s.length > 20_000) s = s.slice(0, 20_000) + `\n…(${s.length - 20_000} more chars)`;
      return s;
    }
    case 'wait': {
      const ms = Math.max(0, Math.min(15_000, Number(args[0]) || 1000));
      await sleep(ms);
      await settle();
      return lk(`OK waited ${ms}ms`, { mutating: false });
    }
    case 'find': {
      const qy = args.join(' ');
      await snapshot(false);
      const qf = fold(qy);
      const hits = [...lastItems.values()].filter((it) => !qf || fold(it.label).includes(qf) || fold(it.alt).includes(qf));
      if (!hits.length) return `no interactive element matching "${qy}"`;
      return hits.slice(0, 60).map((it) => desc(it) + (it.disabled ? ' (disabled)' : '')).join('\n') + (hits.length > 60 ? `\n…+${hits.length - 60} more` : '');
    }
    case 'status': {
      const title = await page.title().catch(() => '');
      return `pb "${NAME}" running · pid ${process.pid} · up ${Math.round((Date.now() - STARTED) / 1000)}s · ${page.url()} · "${title}"` + (WPM > 0 ? ` · typing pace ${WPM} wpm (${typed.fills} entries, ${Math.round(typed.ms / 1000)}s typed)` : '') + (pending ? ' · TYPING in progress' : '');
    }
    default:
      throw new PbError(`unknown command "${cmd}" — run \`pb help\``);
  }
}

/* ───────────────────────────────── server ───────────────────────────────── */

let chain = Promise.resolve();
let shuttingDown = false;

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  try { fs.unlinkSync(STATE_FILE); } catch { /* gone */ }
  try { await Promise.race([browser && browser.close(), sleep(4000)]); } catch { /* ignore */ }
  process.exit(code);
}

const server = http.createServer((req, res) => {
  const send = (obj) => { const b = JSON.stringify(obj); res.writeHead(200, { 'content-type': 'application/json' }); res.end(b); };
  if (req.method === 'GET' && req.url === '/status') {
    return send({ ok: true, name: NAME, pid: process.pid, url: page ? page.url() : '', uptimeSec: Math.round((Date.now() - STARTED) / 1000) });
  }
  if (req.method !== 'POST' || req.url !== '/cmd') { res.writeHead(404); return res.end('not found'); }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 8e6) req.destroy(); });
  req.on('end', () => {
    let msg;
    try { msg = JSON.parse(body || '{}'); } catch { return send({ ok: false, out: 'bad JSON', code: 1 }); }
    const { cmd, args = [], flags = {} } = msg;
    lastCmdAt = Date.now();
    if (cmd === 'stop') { send({ ok: true, out: `pb "${NAME}" stopped`, code: 0 }); setTimeout(() => shutdown(0), 30); return; }
    chain = chain.then(async () => {
      let timer;
      try {
        const out = await Promise.race([
          run(cmd, args.map(String), flags),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new PbError(`"${cmd}" took longer than 18s — the page may be stuck. Try \`pb look\` or \`pb reload\`.`)), WPM > 0 && ['fill', 'type', 'typing'].includes(cmd) ? SLICE_MS + 25_000 : 18_000); }),
        ]);
        send({ ok: true, out, code: 0 });
      } catch (e) {
        const known = e instanceof PbError;
        send({ ok: false, out: 'ERROR: ' + (known ? e.message : String((e && e.message) || e).split('\n')[0]), code: 1 });
        if (!known) console.error(new Date().toISOString(), cmd, e);
      } finally { clearTimeout(timer); }
    });
  });
});

process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
process.on('uncaughtException', (e) => { console.error('uncaughtException', e); });
process.on('unhandledRejection', (e) => { console.error('unhandledRejection', e); });

try {
  await boot();
} catch (e) {
  console.error('failed to launch browser:', e);
  process.exit(1);
}
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  fs.writeFileSync(STATE_FILE, JSON.stringify({ name: NAME, pid: process.pid, port, startedAt: new Date(STARTED).toISOString() }));
  console.log(new Date().toISOString(), `pb-daemon "${NAME}" ready on 127.0.0.1:${port} (pid ${process.pid})`);
});
setInterval(() => { if (Date.now() - lastCmdAt > IDLE_MS) { console.log('idle timeout — shutting down'); shutdown(0); } }, 30_000).unref();
