'use strict';

// Live-first data: site → local cache → bundled snapshot (same pattern as ZhuLoL).

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { buildModel } = require('./model');

let userDir = null;
const BUNDLED = path.join(__dirname, '..', 'data', 'model.json');

function configure({ cacheDir }) {
  userDir = cacheDir;
}

async function fetchJson(urlPath, timeoutMs = config.REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(config.REMOTE_BASE + urlPath, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${urlPath} -> HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function cacheFile() {
  return userDir ? path.join(userDir, 'model.json') : null;
}

// Fast, offline: cached model if present, else the bundled one.
function loadLocal() {
  const cached = cacheFile() && readJson(cacheFile());
  if (cached && cached.version === 1) return { model: cached, source: 'cache' };
  const bundled = readJson(BUNDLED);
  if (bundled && bundled.version === 1) return { model: bundled, source: 'bundled' };
  return { model: null, source: 'none' };
}

async function fetchRemoteModel(previous) {
  if (!config.REMOTE_BASE) throw new Error('Live data disabled');
  const [snapshot, early, catalog] = await Promise.all([
    fetchJson(config.PATHS.snapshot),
    fetchJson(config.PATHS.early).catch(() => null),
    fetchJson(config.PATHS.catalog).catch(() => null),
  ]);
  return buildModel({ snapshot, early, catalog, previous });
}

async function refresh(previous) {
  const model = await fetchRemoteModel(previous);
  if (cacheFile()) {
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(cacheFile(), JSON.stringify(model));
  }
  return model;
}

module.exports = { configure, loadLocal, refresh, fetchRemoteModel, BUNDLED };
