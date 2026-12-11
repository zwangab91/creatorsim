// Tiny JSON-file persistence. One file per player, atomic writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.playersDir = path.join(dir, 'players');
    fs.mkdirSync(this.playersDir, { recursive: true });
    this.cache = new Map();
  }
  newId() { return crypto.randomBytes(9).toString('base64url'); }
  file(id) { return path.join(this.playersDir, `${id}.json`); }
  valid(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(id); }
  load(id) {
    if (!this.valid(id)) return null;
    if (this.cache.has(id)) return this.cache.get(id);
    try {
      const s = JSON.parse(fs.readFileSync(this.file(id), 'utf8'));
      this.cache.set(id, s); return s;
    } catch { return null; }
  }
  save(state) {
    this.cache.set(state.id, state);
    const f = this.file(state.id); const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, f);
  }
  list() {
    try { return fs.readdirSync(this.playersDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch { return []; }
  }
  appendLog(name, obj) {
    try { fs.appendFileSync(path.join(this.dir, name), JSON.stringify(obj) + '\n'); } catch { /* non-fatal */ }
  }
}
