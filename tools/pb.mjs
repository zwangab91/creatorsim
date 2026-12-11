#!/usr/bin/env node
// pb — text-first remote control for a persistent headless browser page.
// Built for AI playtesters: see the whole page as compact text, act by ref or by visible text.
// Run `tools/pb help` for the cheat-sheet. The browser lives in tools/pb-daemon.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIR = path.join(ROOT, '.pb');
const DAEMON = path.join(HERE, 'pb-daemon.mjs');

const HELP = `pb — play a web page from the shell (persistent headless browser, 1360x900)

  pb start <url> [--name id]   launch (or reuse) your browser and open the page
  pb look [--full]             print the page as text (the WHOLE page, not just the viewport)
  pb look "Daily quests"       …only the section/card/heading matching that text (cheaper)
  pb click <ref | "text">      click by ref number, or by visible text of a button/link/tab
  pb fill <ref | "label"> <text…>    replace a field's content (fires input + change; keeps focus)
  pb fill <ref> --file draft.txt     …long text from a file     (or:  cat draft.txt | pb fill <ref> -)
  pb select <ref> <option>     choose a <select> option by value or label
  pb check <ref> [off]         tick / untick a checkbox, radio or switch
  pb press <Key>               Enter, Escape, Tab, ArrowDown, Control+A …  (pb press <ref> Enter focuses first)
  pb type <text…>              type into whatever is focused
  pb find [text]               list interactive elements (optionally matching text) with their refs
  pb scroll <up|down|top|bottom|ref>      pb goto <url>      pb back      pb reload
  pb shot [file.png] [--full]  screenshot (default .pb/<name>-<time>.png) — open it with your image reader
  pb eval "<js>"               evaluate JS in the page, print JSON (debugging only)
  pb wait <ms>      pb status      pb stop [--all]

Human-speed typing (optional): start the browser with PB_WPM=40 in the environment and
"pb fill" takes as long as a person would need to type the NEW words (PB_CJK_CPM sets the
pace for CJK characters, default 50/min). Long entries report progress; continue with
  pb typing            keep typing (waits up to 90s per call)     pb typing --cancel

Reading \`look\`:
  [12 button] Ship it              an element you can act on; 12 is its ref. A control keeps the same
  [14 input:text "Hook"] = "…"     ref all session, so you can reuse refs you have already seen.
  [15 textarea "Draft" 0/2200] = ""      [16 select "Platform"] = youtube (options: youtube|tiktok)
  [17 checkbox ✓] Captions on      [meter "XP" 140/220]      (disabled) (current) (selected) = state
  # / ## headings    —— label —— a named section or card (its content is indented)    - list item
  a · b · c                        things sitting side by side in one row
  EVENTS since last command:       toasts / rewards / alerts that flashed by (even if already gone)
  MODAL:                           a dialog is open — only its contents are shown and clickable
  CONSOLE ERRORS:                  JS errors and failed requests since the last look (report these!)

Every action prints the fresh page afterwards. Flags:
  --diff    print only the lines that changed (much shorter — good default once you know the page)
  --quiet   print just "OK …"            --full   no clipping of long text / long pages
  --name <id>   your own isolated browser (default "default"; or set PB_NAME)
  --text    treat a numeric target as visible text          --   ends flag parsing
Exit code: 0 ok · 1 the action failed (message says why) · 2 browser not running / timed out.`;

/* ── args ── */
const raw = process.argv.slice(2);
const flags = {};
const pos = [];
let name = process.env.PB_NAME || 'default';
let file = null;
for (let i = 0; i < raw.length; i++) {
  const a = raw[i];
  if (a === '--') { pos.push(...raw.slice(i + 1)); break; }
  if (a === '--name' || a === '-n') { name = raw[++i]; continue; }
  if (a.startsWith('--name=')) { name = a.slice(7); continue; }
  if (a === '--file' || a === '-f') { file = raw[++i]; continue; }
  if (a === '--quiet' || a === '-q') { flags.quiet = true; continue; }
  if (a === '--full') { flags.full = true; continue; }
  if (a === '--diff') { flags.diff = true; continue; }
  if (a === '--text') { flags.text = true; continue; }
  if (a === '--all') { flags.all = true; continue; }
  if (a === '--cancel') { flags.cancel = true; continue; }
  if (a === '--in') { flags.within = raw[++i]; continue; }
  if (a === '--idle-min') { flags.idleMin = raw[++i]; continue; }
  pos.push(a);
}
const cmd = pos.shift();
if (!name || !/^[\w.-]+$/.test(name)) die(`invalid --name "${name}" (letters, digits, . _ - only)`, 2);
const stateFile = (n) => path.join(DIR, `${n}.json`);

function die(msg, code = 1) { process.stderr.write(msg + '\n'); process.exit(code); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function readState(n) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(n), 'utf8'));
    if (s && s.pid && alive(s.pid)) return s;
    fs.rmSync(stateFile(n), { force: true }); // stale
  } catch { /* none */ }
  return null;
}

async function call(st, body, ms = 19_500) {
  const res = await fetch(`http://127.0.0.1:${st.port}/cmd`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  return res.json();
}

async function ping(st) {
  try { const r = await fetch(`http://127.0.0.1:${st.port}/status`, { signal: AbortSignal.timeout(1500) }); return (await r.json()).ok === true; }
  catch { return false; }
}

async function ensureStarted() {
  let st = readState(name);
  if (st && (await ping(st))) return { st, fresh: false };
  if (st && alive(st.pid)) { // our own daemon, but hung: replace it rather than leak a browser
    try { process.kill(st.pid, 'SIGTERM'); } catch { /* gone */ }
    await sleep(700);
    if (alive(st.pid)) { try { process.kill(st.pid, 'SIGKILL'); } catch { /* gone */ } }
  }
  fs.mkdirSync(DIR, { recursive: true });
  fs.rmSync(stateFile(name), { force: true });
  const logPath = path.join(DIR, `${name}.log`);
  const log = fs.openSync(logPath, 'a');
  const args = [DAEMON, '--name', name];
  if (flags.idleMin) args.push('--idle-min', String(flags.idleMin));
  const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log], cwd: ROOT });
  let exited = null;
  child.on('exit', (c) => { exited = c; });
  child.unref();
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    if (exited !== null) break;
    st = readState(name);
    if (st && (await ping(st))) return { st, fresh: true };
    await sleep(100);
  }
  let tail = '';
  try { tail = fs.readFileSync(logPath, 'utf8').split('\n').slice(-12).join('\n'); } catch { /* none */ }
  die(`pb: browser daemon failed to start (see ${logPath})\n${tail}`, 2);
}

async function stopOne(n) {
  const st = readState(n);
  if (!st) return `pb "${n}" is not running`;
  try { await call(st, { cmd: 'stop' }, 3000); } catch { /* fall through to signals */ }
  const t0 = Date.now();
  while (alive(st.pid) && Date.now() - t0 < 6000) await sleep(100);
  if (alive(st.pid)) { try { process.kill(st.pid, 'SIGTERM'); } catch { /* gone */ } await sleep(800); }
  if (alive(st.pid)) { try { process.kill(st.pid, 'SIGKILL'); } catch { /* gone */ } }
  fs.rmSync(stateFile(n), { force: true });
  return `pb "${n}" stopped`;
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

/* ── main ── */
const PACED = Number(process.env.PB_WPM || 0) > 0 && ['fill', 'type', 'typing'].includes(cmd);
const hardStop = setTimeout(() => die('pb: timed out (browser busy or stuck — try `pb status`, `pb reload`, or `pb stop` then `pb start <url>`)', 2), PACED ? 119_000 : 20_000);

async function main() {
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return 0; }

  if (cmd === 'stop') {
    if (flags.all) {
      let names = [];
      try { names = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch { /* none */ }
      if (!names.length) { console.log('no pb browsers running'); return 0; }
      for (const n of names) console.log(await stopOne(n));
      return 0;
    }
    console.log(await stopOne(name));
    return 0;
  }

  if (cmd === 'status') {
    const st = readState(name);
    if (!st || !(await ping(st))) { console.log(`pb "${name}" is not running — start it with: pb start <url>${name === 'default' ? '' : ' --name ' + name}`); return 2; }
    const r = await call(st, { cmd: 'status' });
    console.log(r.out);
    return 0;
  }

  if (cmd === 'start') {
    const { st, fresh } = await ensureStarted();
    const url = pos[0];
    const head = fresh ? `pb "${name}" started (pid ${st.pid})` : `pb "${name}" already running — reusing it`;
    if (!url) { console.log(head + ' — no URL given; use: pb goto <url>'); return 0; }
    const r = await call(st, { cmd: 'goto', args: [url], flags });
    console.log(head + '\n' + r.out);
    return r.code || 0;
  }

  const st = readState(name);
  if (!st || !(await ping(st))) {
    die(`pb: no browser running for --name "${name}". Start one first:\n  pb start <url>${name === 'default' ? '' : ' --name ' + name}`, 2);
  }

  // text payloads (fill / type / eval): --file, or "-" = stdin
  if (cmd === 'fill' || cmd === 'type' || cmd === 'eval') {
    const textArgs = cmd === 'fill' ? pos.slice(1) : pos;
    if (file != null) {
      try { flags.fillText = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'); }
      catch (e) { die(`pb: cannot read --file ${file}: ${e.message}`, 1); }
    } else if (textArgs.length === 1 && textArgs[0] === '-') {
      flags.fillText = await readStdin();
    }
    if (flags.fillText != null && cmd === 'fill') flags.fillText = flags.fillText.replace(/\r\n/g, '\n').replace(/\n$/, '');
  }

  const slow = Number(process.env.PB_WPM || 0) > 0 && ['fill', 'type', 'typing'].includes(cmd);
  const r = await call(st, { cmd, args: pos, flags }, slow ? 118_000 : undefined);
  (r.ok ? process.stdout : process.stderr).write(String(r.out) + '\n');
  return r.code || 0;
}

main().then(
  (code) => { clearTimeout(hardStop); process.exitCode = code; },
  (e) => {
    clearTimeout(hardStop);
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) die('pb: timed out waiting for the browser (it may be stuck — try `pb reload`, or `pb stop` and `pb start <url>` again)', 2);
    die('pb: ' + ((e && e.message) || e), 2);
  },
);
