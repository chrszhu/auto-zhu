'use strict';
/* global UI */

// In-game overlay: shows the player's pinned, pre-chosen game plan only. It
// never reads or reacts to live game state (Riot TFT third-party policy).

const { esc } = UI;
const api = window.tft;
let model = null;
let st = null;

function holderBlock(c, h) {
  const items = c.boardItems[h] || [];
  return `<div class="oh">${UI.unitIcon(model, h)}<div class="ohitems">${items
    .map((k) => `<span class="ohitem">${UI.itemIcon(model, k)}${UI.recipe(model, k)}</span>`)
    .join('')}</div></div>`;
}

function render() {
  const panel = document.getElementById('panel');
  if (!st || !model) {
    panel.innerHTML = '<div class="ohead">ZhuTFT</div><div class="obody muted">Loading…</div>';
    return;
  }
  panel.style.setProperty('--panel-alpha', st.overlay.opacity);
  document.body.classList.toggle('interactive', st.overlay.interactive);
  const comps = st.pinned.map((id) => model.comps.find((c) => c.id === id)).filter(Boolean);
  const c = comps[st.activePinned];
  if (!c) {
    panel.innerHTML = `<div class="ohead drag"><span class="otitle">ZhuTFT</span>
      <button class="nodrag" data-action="hide" title="Hide overlay">✕</button></div><div class="obody muted">No comp pinned. Pin up to 3 comps in the
      Game Plan tab before your game.</div>`;
    return;
  }
  const ticked = new Set(st.checklist[c.id] || []);
  const core = c.units.map((u) => u.name);
  const have = core.filter((n) => ticked.has(n)).length;
  const holders = [...new Set([...c.carries, ...c.tanks])].filter((h) => c.boardItems[h]);

  panel.innerHTML = `
    <div class="ohead drag">
      ${comps.length > 1 ? '<button class="nodrag" data-action="prev">◀</button>' : ''}
      <span class="otitle">${UI.tierBadge(c.tier)} ${esc(c.name)}</span>
      <span class="muted">${st.activePinned + 1}/${comps.length}</span>
      ${comps.length > 1 ? '<button class="nodrag" data-action="next">▶</button>' : ''}
      <button class="nodrag" data-action="hide" title="Hide overlay">✕</button>
    </div>
    <div class="obody">
      <div class="osub">${esc(c.category || '')}${c.difficulty ? ' · ' + esc(c.difficulty) : ''} · units ${have}/${core.length}</div>
      ${UI.board(model, c, { small: true, ticked: [...ticked] })}
      <div class="osec">Items</div>${holders.map((h) => holderBlock(c, h)).join('')}
      ${c.carousel.length ? `<div class="osec">Component priority</div><div class="row">${c.carousel.slice(0, 6).map((i) => UI.itemIcon(model, i.key)).join('')}</div>` : ''}
      <div class="osec">Leveling</div><div class="row wrap">${UI.levelCurve(c)}</div>
      <p class="oguide">${esc(c.rollGuidance || '')}</p>
      ${c.augmentsTip ? `<p class="oguide tip">${esc(c.augmentsTip)}</p>` : ''}
      <details><summary>Shop odds</summary>${UI.oddsTable(model)}</details>
    </div>
    <div class="ofoot">${st.overlay.interactive ? 'Unlocked: drag the header, click units to tick them' : 'Click-through'} · ${esc(
      st.hotkeys.toggleInteractive.replace('CommandOrControl', 'Ctrl/⌘')
    )}</div>`;
}

let overHeader = false;
document.addEventListener('mousemove', (e) => {
  const on = !!e.target.closest('.ohead');
  if (on !== overHeader) api.overlayHover((overHeader = on));
});
document.addEventListener('mouseleave', () => overHeader && api.overlayHover((overHeader = false)));

document.addEventListener('click', (e) => {
  if (!st) return;
  const a = e.target.closest('[data-action]');
  if (a && a.dataset.action === 'hide') return api.overlayHide();
  if (a) return api.nextPlan(a.dataset.action === 'prev' ? -1 : 1);
  if (!st.overlay.interactive) return;
  const hex = e.target.closest('.hex[data-unit]');
  const id = st.pinned[st.activePinned];
  if (hex && id) api.toggleCheck(id, hex.dataset.unit);
});

api.onState((s) => {
  st = s;
  render();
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
