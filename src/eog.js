'use strict';

// Post-game review: TFT writes an end-of-game stats file after each match.
// We read it (never during play decisions) and compare it with the pinned plan.

const fs = require('fs');
const path = require('path');
const os = require('os');

function eogPath() {
  return process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Logs', 'TFT', 'TFTEoGStats.json')
    : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'TFT', 'Saved', 'Logs', 'TFTEoGStats.json');
}

// Schema is undocumented, so search it loosely for a placement and unit names.
function summarize(raw, model, plan) {
  let placement = null;
  const seen = new Set();
  const unitNames = new Map(Object.keys((model && model.units) || {}).map((n) => [n.toLowerCase().replace(/[^a-z0-9]/g, ''), n]));

  (function walk(x, depth) {
    if (depth > 12 || x == null) return;
    if (Array.isArray(x)) return x.forEach((v) => walk(v, depth + 1));
    if (typeof x === 'object') {
      for (const [k, v] of Object.entries(x)) {
        if (placement == null && /^(placement|place|rank)$/i.test(k) && Number.isInteger(v) && v >= 1 && v <= 8) placement = v;
        walk(v, depth + 1);
      }
      return;
    }
    if (typeof x === 'string') {
      const k = x.toLowerCase().replace(/^.*?(tft\d+_|da_\d+_)/, '').replace(/[^a-z0-9]/g, '');
      if (unitNames.has(k)) seen.add(unitNames.get(k));
    }
  })(raw, 0);

  const units = [...seen];
  let adherence = null;
  if (plan) {
    const want = plan.units.map((u) => u.name);
    const hit = want.filter((n) => seen.has(n));
    adherence = { compId: plan.id, compName: plan.name, matched: hit, missing: want.filter((n) => !seen.has(n)), pct: want.length ? Math.round((100 * hit.length) / want.length) : 0 };
  }
  return { placement, units, adherence };
}

class EogWatcher {
  constructor(onGame) {
    this.onGame = onGame;
    this.file = eogPath();
    this.lastMtime = 0;
    this.listener = null;
  }

  start() {
    try {
      this.lastMtime = fs.statSync(this.file).mtimeMs;
    } catch {
      this.lastMtime = 0;
    }
    this.listener = (curr) => {
      if (!curr.mtimeMs || curr.mtimeMs === this.lastMtime) return;
      this.lastMtime = curr.mtimeMs;
      this.read().then((r) => r && this.onGame(r));
    };
    fs.watchFile(this.file, { interval: 4000 }, this.listener);
  }

  stop() {
    if (this.listener) fs.unwatchFile(this.file, this.listener);
    this.listener = null;
  }

  async read() {
    try {
      const { mtimeMs } = await fs.promises.stat(this.file);
      const raw = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      return { modifiedAt: mtimeMs, raw };
    } catch {
      return null;
    }
  }
}

module.exports = { EogWatcher, summarize, eogPath };
