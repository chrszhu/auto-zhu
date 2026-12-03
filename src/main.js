'use strict';

const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell } = require('electron');
const path = require('path');
const config = require('./config');
const dataClient = require('./dataClient');
const riotClient = require('./riotClient');
const { Settings } = require('./settings');
const { EogWatcher, summarize } = require('./eog');
const { recommendComps } = require('./engine/comps');
const macUpdate = require('./macUpdate');
const econ = require('./engine/econ');

const HOTKEYS = {
  toggleOverlay: 'CommandOrControl+Shift+O',
  toggleInteractive: 'CommandOrControl+Shift+E',
  nextPlan: 'CommandOrControl+Shift+N',
};

let win = null;
let overlay = null;
let settings = null;
let model = null;
let eog = null;

const state = {
  data: { source: 'none', live: false, setNum: null, generatedAt: null, refreshing: false, error: null },
  game: { client: false, match: false, standalone: false, source: null, phase: null },
  locked: false,
  pinned: [],
  activePinned: 0,
  checklist: {},
  overlay: { visible: false, interactive: false, opacity: 0.92 },
  autoShowOverlay: true,
  history: [],
  appUpdate: { status: 'idle', version: null, percent: 0 },
  appVersion: app.getVersion(),
  hotkeys: HOTKEYS,
};

function push() {
  for (const w of [win, overlay]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
}

function pushModel() {
  for (const w of [win, overlay]) if (w && !w.isDestroyed()) w.webContents.send('model', model);
}

function syncFromSettings() {
  const ids = new Set((model ? model.comps : []).map((c) => c.id));
  state.pinned = (settings.get('pinned') || []).filter((id) => !model || ids.has(id)).slice(0, config.MAX_PINNED);
  state.activePinned = Math.min(settings.get('activePinned') || 0, Math.max(0, state.pinned.length - 1));
  state.checklist = settings.get('checklist') || {};
  state.autoShowOverlay = settings.get('autoShowOverlay') !== false;
  state.overlay.opacity = settings.get('overlayOpacity') || 0.92;
  state.history = settings.get('history') || [];
}

function hardenWebContents(w) {
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}

const webPreferences = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
};

function createMainWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'ZhuTFT',
    backgroundColor: '#0e1116',
    webPreferences,
  });
  hardenWebContents(win);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => {
    win = null;
    if (overlay && !overlay.isDestroyed()) overlay.destroy();
  });
}

// ── overlay ─────────────────────────────────────────────────────────────────
function defaultOverlayBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 360;
  const height = Math.min(700, workArea.height - 80);
  return { width, height, x: workArea.x + workArea.width - width - 16, y: workArea.y + 60 };
}

function createOverlay() {
  const b = settings.get('overlayBounds') || defaultOverlayBounds();
  overlay = new BrowserWindow({
    ...b,
    minWidth: 280,
    minHeight: 240,
    frame: false,
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'ZhuTFT Overlay',
    webPreferences,
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  hardenWebContents(overlay);
  overlay.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
  const save = () => overlay && !overlay.isDestroyed() && settings.set('overlayBounds', overlay.getBounds());
  overlay.on('moved', save);
  overlay.on('resized', save);
  overlay.on('closed', () => (overlay = null));
  setInteractive(false);
}

function setInteractive(on) {
  if (!overlay || overlay.isDestroyed()) return;
  state.overlay.interactive = !!on;
  // Click-through by default so the overlay never eats clicks meant for the game.
  overlay.setIgnoreMouseEvents(!on, { forward: true });
  overlay.setFocusable(!!on);
  if (on) overlay.focus();
  push();
}

function setOverlayVisible(on) {
  if (!overlay || overlay.isDestroyed()) createOverlay();
  state.overlay.visible = !!on;
  if (on) overlay.showInactive();
  else {
    setInteractive(false);
    overlay.hide();
  }
  push();
}

function nextPlan(dir = 1) {
  if (!state.pinned.length) return;
  state.activePinned = (state.activePinned + dir + state.pinned.length) % state.pinned.length;
  settings.set('activePinned', state.activePinned);
  push();
}

// ── data ────────────────────────────────────────────────────────────────────
function setModel(m, source, live) {
  model = m;
  state.data = {
    ...state.data,
    source,
    live,
    setNum: m ? m.setNum : null,
    generatedAt: m ? m.generatedAt : null,
    error: null,
  };
  syncFromSettings();
  pushModel();
  push();
}

async function refreshData() {
  if (state.data.refreshing) return;
  state.data.refreshing = true;
  push();
  try {
    setModel(await dataClient.refresh(model), 'live', true);
  } catch (e) {
    state.data.error = e.message;
  } finally {
    state.data.refreshing = false;
    push();
  }
}

// ── game detection ─────────────────────────────────────────────────────────
async function pollGame() {
  let g;
  try {
    g = await riotClient.detect();
  } catch {
    g = { client: false, match: false, standalone: false, source: null, phase: null };
  }
  const wasMatch = state.game.match;
  state.game = g;
  state.locked = g.match;
  if (g.match && !wasMatch && state.autoShowOverlay && state.pinned.length) setOverlayVisible(true);
  if (!g.match && wasMatch) setOverlayVisible(false);
  push();
}

function onGameEnded(result) {
  const plan = model && model.comps.find((c) => c.id === state.pinned[state.activePinned]);
  const s = summarize(result.raw, model, plan);
  const entry = { at: result.modifiedAt, ...s };
  const history = [entry, ...(settings.get('history') || []).filter((h) => h.at !== entry.at)].slice(0, 20);
  settings.set('history', history);
  state.history = history;
  push();
}

// ── IPC ─────────────────────────────────────────────────────────────────────
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    const out = await fn(...args);
    return out === undefined ? state : out;
  });
}

function registerIpc() {
  handle('get-state', () => state);
  handle('get-model', () => model);
  handle('refresh-data', () => refreshData());

  handle('pin', (id) => {
    if (!model || !model.comps.some((c) => c.id === id)) return;
    const list = settings.get('pinned').filter((x) => x !== id);
    list.push(id);
    settings.set('pinned', list.slice(-config.MAX_PINNED));
    syncFromSettings();
    state.activePinned = state.pinned.indexOf(id);
    settings.set('activePinned', state.activePinned);
    push();
  });
  handle('unpin', (id) => {
    settings.set('pinned', settings.get('pinned').filter((x) => x !== id));
    syncFromSettings();
    push();
  });
  handle('set-active-pinned', (i) => {
    if (Number.isInteger(i) && i >= 0 && i < state.pinned.length) {
      state.activePinned = i;
      settings.set('activePinned', i);
      push();
    }
  });
  handle('next-plan', (dir) => nextPlan(dir === -1 ? -1 : 1));
  handle('toggle-check', (compId, unit) => {
    if (typeof compId !== 'string' || typeof unit !== 'string') return;
    const cl = { ...(settings.get('checklist') || {}) };
    const set = new Set(cl[compId] || []);
    set.has(unit) ? set.delete(unit) : set.add(unit);
    cl[compId] = [...set];
    settings.set('checklist', cl);
    state.checklist = cl;
    push();
  });
  handle('reset-checklist', () => {
    settings.set('checklist', {});
    state.checklist = {};
    push();
  });

  // Planning tools react to inputs, so they are off while a match is running.
  handle('recommend', (input) => {
    if (state.locked) return { locked: true };
    if (!model) return { error: 'No data loaded yet' };
    return recommendComps(model, input || {});
  });
  handle('roll-calc', (p) => {
    if (state.locked) return { locked: true };
    if (!model || !p) return { error: 'No data loaded yet' };
    const level = Math.min(10, Math.max(1, Math.floor(p.level) || 1));
    const cost = Math.min(5, Math.max(1, Math.floor(p.cost) || 1));
    const upc = econ.unitsPerCost(model);
    const num = (v, d, max) => Math.min(max, Math.max(0, Math.floor(Number(v)) || d));
    return econ.hitProbability({
      odds: model.rollOdds[level],
      cost,
      need: num(p.need, 1, 9),
      gold: num(p.gold, 0, 300),
      poolSize: num(p.poolSize, econ.POOL_SIZE[cost], 60),
      unitsOfCost: num(p.unitsOfCost, upc[cost] || 10, 30) || 1,
      owned: num(p.owned, 0, 9),
      takenByOthers: num(p.takenByOthers, 0, 30),
      otherSameCostOut: num(p.otherSameCostOut, 0, 200),
    });
  });

  handle('overlay-toggle', () => setOverlayVisible(!state.overlay.visible));
  handle('overlay-hide', () => setOverlayVisible(false));
  // Lets the header buttons work while the rest of the overlay stays click-through.
  handle('overlay-hover', (on) => {
    if (overlay && !overlay.isDestroyed() && !state.overlay.interactive) overlay.setIgnoreMouseEvents(!on, { forward: true });
    return true;
  });
  handle('quit', () => app.quit());
  handle('overlay-interactive', (on) => setInteractive(typeof on === 'boolean' ? on : !state.overlay.interactive));
  handle('overlay-opacity', (v) => {
    const o = Math.min(1, Math.max(0.3, Number(v) || 0.92));
    settings.set('overlayOpacity', o);
    state.overlay.opacity = o;
    push();
  });
  handle('set-auto-show', (on) => {
    settings.set('autoShowOverlay', !!on);
    state.autoShowOverlay = !!on;
    push();
  });
  handle('clear-history', () => {
    settings.set('history', []);
    state.history = [];
    push();
  });
  handle('restart-to-update', async () => {
    try {
      await installAppUpdate();
    } catch (e) {
      setUpdate({ status: 'error', error: String((e && e.message) || e) });
    }
  });
  handle('open-release-page', () => shell.openExternal(macUpdate.RELEASES_PAGE));
}

// ---- App update (GitHub Releases): detect automatically, install only when the user clicks ----
let macRelease = null;

function setUpdate(patch) {
  state.appUpdate = { ...state.appUpdate, ...patch };
  push();
}

async function checkForAppUpdate() {
  if (['downloading', 'installing'].includes(state.appUpdate.status)) return;
  if (process.platform === 'darwin') {
    try {
      macRelease = await macUpdate.latest(app.getVersion());
      setUpdate(macRelease ? { status: 'available', version: macRelease.version, error: null } : { status: 'idle' });
    } catch {
      /* offline — try again next round */
    }
    return;
  }
  require('electron-updater').autoUpdater.checkForUpdates().catch(() => {});
}

function setupAutoUpdate() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => setUpdate({ status: 'available', version: i && i.version, error: null }));
  autoUpdater.on('download-progress', (p) => setUpdate({ status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', () => {
    setUpdate({ status: 'installing', percent: 100 });
    autoUpdater.quitAndInstall(true, true); // user asked for it: silent install, relaunch
  });
  autoUpdater.on('error', (err) => {
    if (state.appUpdate.status === 'downloading') setUpdate({ status: 'error', error: String((err && err.message) || err) });
  });
  checkForAppUpdate();
  setInterval(checkForAppUpdate, 60 * 60 * 1000);
}

async function installAppUpdate() {
  if (process.platform !== 'darwin') {
    setUpdate({ status: 'downloading', percent: 0 });
    await require('electron-updater').autoUpdater.downloadUpdate();
    return;
  }
  const appPath = macUpdate.installableAppPath();
  if (!macRelease || !appPath) {
    // e.g. running from the DMG or a quarantined copy — hand off to the release page.
    shell.openExternal(macUpdate.RELEASES_PAGE);
    return;
  }
  setUpdate({ status: 'downloading', percent: 0 });
  const dmg = await macUpdate.download(macRelease, (percent) => setUpdate({ percent }));
  setUpdate({ status: 'installing', percent: 100 });
  macUpdate.install(dmg, appPath);
  app.quit();
}

app.whenReady().then(() => {
  settings = new Settings(app.getPath('userData'));
  dataClient.configure({ cacheDir: path.join(app.getPath('userData'), 'data') });
  const local = dataClient.loadLocal();
  if (local.model) setModel(local.model, local.source, false);
  else syncFromSettings();

  registerIpc();
  createMainWindow();
  createOverlay();

  globalShortcut.register(HOTKEYS.toggleOverlay, () => setOverlayVisible(!state.overlay.visible));
  globalShortcut.register(HOTKEYS.toggleInteractive, () => {
    if (!state.overlay.visible) setOverlayVisible(true);
    setInteractive(!state.overlay.interactive);
  });
  globalShortcut.register(HOTKEYS.nextPlan, () => nextPlan(1));

  refreshData();
  setInterval(refreshData, config.DATA_REFRESH_MS);
  pollGame();
  setInterval(pollGame, config.GAME_POLL_MS);

  eog = new EogWatcher(onGameEnded);
  eog.start();
  setupAutoUpdate();

  app.on('activate', () => {
    if (!win) createMainWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (eog) eog.stop();
});

app.on('window-all-closed', () => app.quit());
