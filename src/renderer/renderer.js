'use strict';
/* global UI */

const { esc } = UI;
const api = window.tft;
const $ = (sel) => document.querySelector(sel);

let model = null;
let st = null;
const ui = {
  tab: 'comps',
  compId: null,
  filter: '',
  category: '',
  finder: { carry: '', items: [], components: {}, units: [] },
  finderResult: null,
  roll: { level: 8, cost: 4, need: 3, gold: 50, owned: 0, takenByOthers: 0, otherSameCostOut: 0 },
  rollResult: null,
};

const compById = (id) => model && model.comps.find((c) => c.id === id);

// ── header ─────────────────────────────────────────────────────────────────
function renderHeader() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  if (!st) return;
  const g = st.game;
  const gs = $('#gameStatus');
  gs.className = 'pill ' + (g.match ? 'live' : g.client ? 'ok' : '');
  gs.textContent = g.match ? 'In match · planning tools paused' : g.client ? `TFT client · ${g.phase || 'idle'}` : 'TFT not detected';
  const d = st.data;
  const ds = $('#dataStatus');
  ds.className = 'pill ' + (d.live ? 'ok' : 'stale');
  ds.textContent = d.refreshing
    ? 'Updating data…'
    : `${d.live ? 'Live' : d.source === 'none' ? 'No data' : 'Offline · ' + d.source} · Set ${d.setNum ?? '?'} · ${UI.ago(d.generatedAt)}`;
  ds.title = d.error ? `Last refresh failed: ${d.error}` : '';
  const ub = $('#updateBanner');
  const u = st.appUpdate;
  const v = u.version ? ` ${esc(u.version)}` : '';
  ub.classList.toggle('hidden', !['available', 'downloading', 'installing', 'error'].includes(u.status));
  ub.innerHTML =
    u.status === 'available'
      ? `A new version${v} is available. <button data-action="restart-update">Update now</button>`
      : u.status === 'downloading'
        ? `Downloading update${v}… ${u.percent || 0}%`
        : u.status === 'installing'
          ? `Installing${v} — the app will restart…`
          : u.status === 'error'
            ? `Update failed: ${esc(u.error || 'unknown error')} <button data-action="restart-update">Retry</button> <button data-action="release-page">Download page</button>`
            : '';
  $('#appVersion').textContent = st.appVersion ? `v${st.appVersion}` : '';
}

// ── comps tab ──────────────────────────────────────────────────────────────
function compRow(c) {
  const carry = c.carries[0];
  const pinned = st && st.pinned.includes(c.id);
  return `<button class="comprow ${ui.compId === c.id ? 'sel' : ''}" data-action="select-comp" data-id="${esc(c.id)}">
    ${UI.tierBadge(c.tier)}
    ${carry ? UI.unitIcon(model, carry) : ''}
    <span class="cname">${esc(c.name)}<small>${esc(c.category || '')}${c.difficulty ? ' · ' + esc(c.difficulty) : ''}</small></span>
    <span class="cmeta">${pinned ? '📌' : ''}${c.boardCount}</span>
  </button>`;
}

function compDetail(c) {
  if (!c) return '<div class="empty">Pick a comp to see its board, items and game plan.</div>';
  const pinned = st && st.pinned.includes(c.id);
  const holders = Object.entries(c.boardItems)
    .map(
      ([u, items]) => `<div class="holder">${UI.unitIcon(model, u)}<div><b>${esc(u)}</b>${
        c.carries.includes(u) ? ' <span class="tag carry">carry</span>' : c.tanks.includes(u) ? ' <span class="tag tank">tank</span>' : ''
      }<div class="bis">${items
        .map((k) => `<span class="bisitem">${UI.itemIcon(model, k)}${UI.recipe(model, k)}</span>`)
        .join('')}</div></div></div>`
    )
    .join('');
  const units = c.units
    .map(
      (u) =>
        `<div class="ustat">${UI.unitIcon(model, u.name)}<span>${esc(u.name)}</span><small>${u.pct}% · ★★★ ${u.threeStarPct}%</small></div>`
    )
    .join('');
  const flex = c.flex.map((u) => UI.unitIcon(model, u.name)).join('');
  const traits = c.traits
    .map((t) => `<span class="chip trait">${UI.img(model.traits[t.name] && model.traits[t.name].icon, t.name, 'timg')}${esc(t.name)} <small>${t.pct}%</small></span>`)
    .join('');
  const augs = c.augments
    .map((a) => `<span class="chip aug" title="${esc(a.desc || '')}">${UI.img(a.icon, a.name, 'timg')}${esc(a.name)} ${a.tier ? `<small>${esc(a.tier)}</small>` : ''}</span>`)
    .join('');
  const carousel = c.carousel.map((i) => UI.itemIcon(model, i.key)).join('');
  const op = c.opener;
  return `
    <div class="detailhead">
      <h2>${UI.tierBadge(c.tier)} ${esc(c.name)}</h2>
      <div class="actions">
        <button data-action="${pinned ? 'unpin' : 'pin'}" data-id="${esc(c.id)}" class="${pinned ? '' : 'primary'}">${pinned ? 'Unpin' : '📌 Pin to game plan'}</button>
        <button data-action="finder-from-comp" data-id="${esc(c.id)}">Use carry in finder</button>
      </div>
    </div>
    <div class="sub">${esc(c.category || '')} · ${esc(c.difficulty || '')} · ${c.boardCount} top-4 boards${c.augmentReliant ? ' · augment reliant' : ''}${
      c.teamCode ? ` · <span class="mono" title="Team Planner code">${esc(c.teamCode)}</span>` : ''
    }</div>
    <div class="grid2">
      <section class="card">${UI.board(model, c)}<div class="traits">${traits}</div></section>
      <section class="card"><h3>Items</h3>${holders || '<div class="muted">No item data.</div>'}
        ${carousel ? `<h4>Component priority (carousel)</h4><div class="row">${carousel}</div>` : ''}</section>
    </div>
    <div class="grid2">
      <section class="card"><h3>Leveling &amp; rolling</h3><div class="row wrap">${UI.levelCurve(c)}</div>
        <p>${esc(c.rollGuidance || '')}</p>${c.augmentsTip ? `<p class="tip">💡 ${esc(c.augmentsTip)}</p>` : ''}</section>
      <section class="card"><h3>Opener</h3>${
        op
          ? `<b>${esc(op.label || '')}</b> <small class="muted">${esc(op.playstyle || '')}${op.streak ? ' · streak: ' + esc(op.streak) : ''}</small>
             <div class="row">${op.units.map((u) => UI.unitIcon(model, u)).join('')}</div><p>${esc(op.detail || '')}</p>`
          : '<div class="muted">No opener data.</div>'
      }</section>
    </div>
    <section class="card"><h3>Core units</h3><div class="ustats">${units}</div>${flex ? `<h4>Flex</h4><div class="row">${flex}</div>` : ''}</section>
    ${augs ? `<section class="card"><h3>Augments</h3><div class="row wrap">${augs}</div></section>` : ''}`;
}

function renderComps() {
  const cats = [...new Set(model.comps.map((c) => c.category).filter(Boolean))].sort();
  const q = ui.filter.toLowerCase();
  const list = model.comps.filter(
    (c) =>
      (!ui.category || c.category === ui.category) &&
      (!q || c.name.toLowerCase().includes(q) || c.units.some((u) => u.name.toLowerCase().includes(q)) || c.traits.some((t) => t.name.toLowerCase().includes(q)))
  );
  if (!ui.compId && list[0]) ui.compId = list[0].id;
  return `<div class="split">
    <aside class="list">
      <div class="filters">
        <input id="compFilter" placeholder="Search comp, unit or trait…" value="${esc(ui.filter)}">
        <select id="compCategory"><option value="">All styles</option>${cats
          .map((c) => `<option ${c === ui.category ? 'selected' : ''}>${esc(c)}</option>`)
          .join('')}</select>
      </div>
      <div class="rows">${list.map(compRow).join('') || '<div class="empty">No comps match.</div>'}</div>
    </aside>
    <section class="detail">${compDetail(compById(ui.compId))}</section>
  </div>`;
}

// ── finder tab ─────────────────────────────────────────────────────────────
function lockedBanner(what) {
  return `<div class="locked">🔒 ${esc(what)} is paused while you're in a match. Riot's TFT policy doesn't allow tools that make
    suggestions from your live game state. Use it between games to study and plan — your pinned game plan stays available in the overlay.</div>`;
}

function renderFinder() {
  const f = ui.finder;
  const unitNames = Object.keys(model.units).sort();
  const completed = Object.values(model.items)
    .filter((i) => i.components && !i.isComponent)
    .sort((a, b) => a.name.localeCompare(b.name));
  const comps = model.components
    .map((k) => {
      const n = f.components[k] || 0;
      return `<div class="comp-counter ${n ? 'on' : ''}">${UI.itemIcon(model, k)}
        <button data-action="comp-dec" data-key="${k}">−</button><b>${n}</b><button data-action="comp-inc" data-key="${k}">+</button></div>`;
    })
    .join('');
  const itemsPicked = f.items
    .map((k, i) => `<span class="picked" data-action="item-remove" data-idx="${i}" title="Remove">${UI.itemIcon(model, k)}</span>`)
    .join('');
  const unitsPicked = f.units.map((u, i) => `<span class="picked" data-action="unit-remove" data-idx="${i}">${UI.unitIcon(model, u)}</span>`).join('');

  return `<div class="split finder">
    <aside class="list pad">
      <p class="muted">Study tool: enter a carry and/or items to see which comps fit and how to build toward them. Several options are
        always shown — you choose.</p>
      <label>Carry unit</label>
      <input id="carryInput" list="unitList" placeholder="e.g. ${esc(model.comps[0] && model.comps[0].carries[0])}" value="${esc(f.carry)}">
      <datalist id="unitList">${unitNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Components</label><div class="comp-grid">${comps}</div>
      <label>Completed items <small class="muted">(click to add)</small></label>
      <div class="row wrap">${itemsPicked || '<span class="muted">none</span>'}</div>
      <details><summary>Add completed item</summary><div class="itempick">${completed
        .map((i) => `<span data-action="item-add" data-key="${i.key}">${UI.itemIcon(model, i.key)}</span>`)
        .join('')}</div></details>
      <label>Units you like / have <small class="muted">(optional)</small></label>
      <input id="unitAdd" list="unitList" placeholder="Add unit and press Enter">
      <div class="row wrap">${unitsPicked}</div>
      <div class="row"><button class="primary" data-action="run-finder">Find comps</button><button data-action="clear-finder">Clear</button></div>
    </aside>
    <section class="detail">${st && st.locked ? lockedBanner('Comp Finder') : renderFinderResults()}</section>
  </div>`;
}

function renderFinderResults() {
  const r = ui.finderResult;
  if (!r) return '<div class="empty">Results appear here.</div>';
  if (r.locked) return lockedBanner('Comp Finder');
  if (r.error) return `<div class="empty">${esc(r.error)}</div>`;
  const builds =
    r.carryBuilds && r.carryBuilds.builds && r.carryBuilds.builds.length
      ? `<section class="card"><h3>Most played builds on ${esc(r.input.carry)}</h3>${r.carryBuilds.builds
          .slice(0, 4)
          .map(
            (b) =>
              `<div class="buildrow">${b.items.map((k) => UI.itemIcon(model, k)).join('')}<small>${b.games} games · avg ${
                b.avgPlacement != null ? b.avgPlacement.toFixed(2) : '?'
              }</small></div>`
          )
          .join('')}</section>`
      : '';
  const cards = r.results
    .map((x) => {
      const c = compById(x.compId);
      const plan = x.itemPlan
        .filter((h) => h.role !== 'support')
        .map(
          (h) =>
            `<div class="holder">${UI.unitIcon(model, h.holder)}<div><b>${esc(h.holder)}</b> <span class="tag ${h.role}">${h.role}</span><div class="bis">${h.items
              .map((i) => `<span class="bisitem st-${i.status}" title="${i.status}">${UI.itemIcon(model, i.item)}${UI.recipe(model, i.item)}</span>`)
              .join('')}</div></div></div>`
        )
        .join('');
      return `<section class="card result">
        <div class="detailhead"><h3>${UI.tierBadge(x.tier)} ${esc(x.name)} <small class="muted">${esc(x.category || '')}</small></h3>
          <span class="score" title="${esc(JSON.stringify(x.parts))}">${x.score}% fit</span></div>
        <div class="grid2"><div>${c ? UI.board(model, c, { small: true }) : ''}</div>
        <div><ul class="reasons">${x.reasons.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>${plan}
          <div class="legend"><span class="st-have">have</span><span class="st-craft">craft now</span><span class="st-need">still need</span></div></div></div>
        <div class="row"><button data-action="select-comp" data-id="${esc(x.compId)}" data-goto="comps">Open comp</button>
          <button data-action="pin" data-id="${esc(x.compId)}">📌 Pin</button></div>
      </section>`;
    })
    .join('');
  return builds + (cards || '<div class="empty">No comps found for that input.</div>');
}

// ── roll & level tab ───────────────────────────────────────────────────────
const XP_TO_NEXT = { 2: 2, 3: 6, 4: 10, 5: 20, 6: 36, 7: 48, 8: 76, 9: 84 };

function renderRoll() {
  const r = ui.roll;
  const styles = {};
  for (const c of model.comps) {
    if (!c.category || styles[c.category]) continue;
    styles[c.category] = c;
  }
  const res = ui.rollResult;
  const calc =
    st && st.locked
      ? lockedBanner('The roll calculator')
      : `<div class="form">
        ${[
          ['level', 'Your level', 1, 10],
          ['cost', 'Unit cost', 1, 5],
          ['need', 'Copies you want', 1, 9],
          ['gold', 'Gold to spend', 0, 300],
          ['owned', 'Copies you hold', 0, 9],
          ['takenByOthers', 'Copies others hold', 0, 30],
          ['otherSameCostOut', 'Other same-cost units out', 0, 200],
        ]
          .map(([k, label, min, max]) => `<label>${label}<input type="number" data-roll="${k}" min="${min}" max="${max}" value="${r[k]}"></label>`)
          .join('')}
        <button class="primary" data-action="run-roll">Calculate</button></div>
        ${
          res && !res.locked && !res.error
            ? `<div class="rollres"><div class="big">${(res.pHit * 100).toFixed(1)}%</div><div>chance to hit ${r.need} more cop${
                r.need > 1 ? 'ies' : 'y'
              } with ${r.gold}g at level ${r.level}</div>
              <small class="muted">${(res.perRoll * 100).toFixed(1)}% to see at least one per shop · ~${res.rollsIfNoBuys} rolls if you buy nothing · expected ${res.expectedCopies.toFixed(
                2
              )} copies</small></div>`
            : ''
        }`;
  return `<div class="grid2 pad">
    <section class="card"><h3>Shop odds by level</h3>${UI.oddsTable(model, r.level)}
      <small class="muted">${model.rollOddsSource === 'site' ? 'Levels 4–7 from the site; others are reference values.' : 'Reference values.'}</small>
      <h3>XP to next level</h3><table class="odds"><tr><th>Level</th>${Object.keys(XP_TO_NEXT)
        .map((l) => `<th>${l}→${+l + 1}</th>`)
        .join('')}</tr><tr><td>XP</td>${Object.values(XP_TO_NEXT)
        .map((x) => `<td>${x}</td>`)
        .join('')}</tr><tr><td>Gold</td>${Object.values(XP_TO_NEXT)
        .map((x) => `<td>${Math.ceil(x / 4) * 4}</td>`)
        .join('')}</tr></table>
      <p class="muted">Interest: +1g per 10g banked (max +5 at 50g). Buying XP: 4g for 4 XP.</p></section>
    <section class="card"><h3>Roll-down calculator</h3><p class="muted">Practice tool for learning roll math between games.</p>${calc}</section>
  </div>
  <section class="card pad"><h3>Leveling patterns by playstyle</h3>${Object.entries(styles)
    .map(
      ([cat, c]) => `<div class="style"><b>${esc(cat)}</b><div class="row wrap">${UI.levelCurve(c)}</div><p>${esc(c.rollGuidance || '')}</p></div>`
    )
    .join('')}</section>`;
}

// ── plan tab ───────────────────────────────────────────────────────────────
function renderPlan() {
  const pinned = st.pinned.map(compById).filter(Boolean);
  const active = pinned[st.activePinned];
  const hk = st.hotkeys;
  const fmt = (s) => esc(s.replace('CommandOrControl', navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'));
  return `<div class="grid2 pad">
    <section class="card"><h3>Pinned comps (up to 3)</h3>
      <p class="muted">Pick your plan before the game. The overlay shows these static guides in-game; you flip between them.</p>
      ${
        pinned.length
          ? pinned
              .map(
                (c, i) => `<div class="pinrow ${i === st.activePinned ? 'sel' : ''}">${UI.tierBadge(c.tier)} ${UI.unitIcon(model, c.carries[0])}
                <span class="cname">${esc(c.name)}<small>${esc(c.category || '')}</small></span>
                <button data-action="set-active" data-idx="${i}">${i === st.activePinned ? 'Active' : 'Make active'}</button>
                <button data-action="unpin" data-id="${esc(c.id)}">✕</button></div>`
              )
              .join('')
          : '<div class="empty">Nothing pinned yet — pin comps from the Comps tab or Comp Finder.</div>'
      }</section>
    <section class="card"><h3>Overlay</h3>
      <div class="row"><button class="primary" data-action="overlay-toggle">${st.overlay.visible ? 'Hide overlay' : 'Show overlay'}</button>
        <button data-action="overlay-interactive">${st.overlay.interactive ? 'Lock (click-through)' : 'Unlock to move / click'}</button></div>
      <label>Opacity <input type="range" id="opacity" min="0.3" max="1" step="0.05" value="${st.overlay.opacity}"></label>
      <label class="check"><input type="checkbox" id="autoShow" ${st.autoShowOverlay ? 'checked' : ''}> Show automatically when a TFT match starts</label>
      <h4>Hotkeys</h4>
      <ul class="hotkeys"><li><kbd>${fmt(hk.toggleOverlay)}</kbd> show / hide overlay</li>
        <li><kbd>${fmt(hk.toggleInteractive)}</kbd> unlock overlay (move, resize, tick units)</li>
        <li><kbd>${fmt(hk.nextPlan)}</kbd> next pinned comp</li></ul>
      <p class="muted">Run TFT in Borderless or Windowed mode — overlays can't draw over exclusive fullscreen.</p>
      <button data-action="reset-checklist">Reset unit checklists</button></section>
  </div>
  ${active ? `<section class="card pad"><h3>Active plan preview: ${esc(active.name)}</h3>${UI.board(model, active, { ticked: st.checklist[active.id] })}</section>` : ''}`;
}

// ── review tab ─────────────────────────────────────────────────────────────
function renderReview() {
  const h = st.history || [];
  const rows = h
    .map(
      (g) => `<section class="card"><div class="detailhead"><h3>${g.placement ? `#${g.placement}` : 'Game'} <small class="muted">${new Date(
        g.at
      ).toLocaleString()}</small></h3></div>
      ${
        g.adherence
          ? `<p>Plan: <b>${esc(g.adherence.compName)}</b> — ${g.adherence.pct}% of core units fielded.</p>
             ${g.adherence.missing.length ? `<p class="muted">Missing: ${g.adherence.missing.map((n) => UI.unitIcon(model, n)).join('')}</p>` : ''}`
          : '<p class="muted">No pinned plan at game end.</p>'
      }
      ${g.units.length ? `<div class="row wrap">${g.units.map((n) => UI.unitIcon(model, n)).join('')}</div>` : ''}</section>`
    )
    .join('');
  return `<div class="pad"><p class="muted">After each match ZhuTFT reads TFT's end-of-game stats file and compares your final board with your
    pinned plan, so you can review between games.</p>${rows || '<div class="empty">No games recorded yet.</div>'}
    ${h.length ? '<button data-action="clear-history">Clear history</button>' : ''}</div>`;
}

// ── render / events ────────────────────────────────────────────────────────
function render() {
  renderHeader();
  const view = $('#view');
  if (!model) {
    view.innerHTML = '<div class="empty">Loading data…</div>';
    return;
  }
  if (!st) return;
  const focused = document.activeElement && document.activeElement.id;
  const caret = focused && document.activeElement.selectionStart;
  view.innerHTML = { comps: renderComps, finder: renderFinder, roll: renderRoll, plan: renderPlan, review: renderReview }[ui.tab]();
  if (focused && document.getElementById(focused)) {
    const el = document.getElementById(focused);
    el.focus();
    if (caret != null && el.setSelectionRange) el.setSelectionRange(caret, caret);
  }
}

async function runFinder() {
  ui.finderResult = await api.recommend(ui.finder);
  render();
}

document.addEventListener('click', async (e) => {
  const tab = e.target.closest('#tabs button');
  if (tab) {
    ui.tab = tab.dataset.tab;
    return render();
  }
  if (e.target.closest('#refreshBtn')) return api.refreshData();
  if (e.target.closest('#quitBtn')) return api.quit();
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id, key, idx } = el.dataset;
  const f = ui.finder;
  switch (action) {
    case 'select-comp':
      ui.compId = id;
      if (el.dataset.goto) ui.tab = el.dataset.goto;
      return render();
    case 'pin':
      return api.pin(id);
    case 'unpin':
      return api.unpin(id);
    case 'set-active':
      return api.setActivePinned(Number(idx));
    case 'finder-from-comp': {
      const c = compById(id);
      ui.finder = { carry: (c && c.carries[0]) || '', items: [], components: {}, units: [] };
      ui.tab = 'finder';
      return runFinder();
    }
    case 'comp-inc':
      f.components[key] = Math.min(20, (f.components[key] || 0) + 1);
      return render();
    case 'comp-dec':
      f.components[key] = Math.max(0, (f.components[key] || 0) - 1);
      return render();
    case 'item-add':
      if (f.items.length < 12) f.items.push(key);
      return render();
    case 'item-remove':
      f.items.splice(Number(idx), 1);
      return render();
    case 'unit-remove':
      f.units.splice(Number(idx), 1);
      return render();
    case 'run-finder':
      return runFinder();
    case 'clear-finder':
      ui.finder = { carry: '', items: [], components: {}, units: [] };
      ui.finderResult = null;
      return render();
    case 'run-roll':
      ui.rollResult = await api.rollCalc(ui.roll);
      return render();
    case 'overlay-toggle':
      return api.overlayToggle();
    case 'overlay-interactive':
      return api.overlayInteractive();
    case 'reset-checklist':
      return api.resetChecklist();
    case 'clear-history':
      return api.clearHistory();
    case 'restart-update':
      return api.restartToUpdate();
    case 'release-page':
      return api.openReleasePage();
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'compFilter') {
    ui.filter = t.value;
    render();
  } else if (t.id === 'carryInput') ui.finder.carry = t.value;
  else if (t.dataset.roll) ui.roll[t.dataset.roll] = Number(t.value);
  else if (t.id === 'opacity') api.overlayOpacity(Number(t.value));
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'compCategory') {
    ui.category = t.value;
    render();
  } else if (t.id === 'autoShow') api.setAutoShow(t.checked);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (t.id === 'unitAdd' && model.units[t.value] && !ui.finder.units.includes(t.value)) {
    ui.finder.units.push(t.value);
    render();
  } else if (t.id === 'carryInput') runFinder();
});

api.onState((s) => {
  const lockChanged = !st || st.locked !== s.locked;
  st = s;
  // Avoid re-rendering under the user's cursor for frequent status-only pushes.
  if (lockChanged || ['plan', 'review'].includes(ui.tab) || (ui.tab === 'comps' && !document.activeElement.matches('input'))) render();
  else renderHeader();
});
api.onModel((m) => {
  model = m;
  render();
});

(async () => {
  st = await api.getState();
  model = await api.getModel();
  render();
})();
