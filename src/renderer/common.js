'use strict';

// Shared rendering helpers for the main window and the overlay.
/* exported UI */

const UI = (() => {
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const url = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? esc(u) : '');
  const keyOf = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  function img(src, alt, cls) {
    const u = url(src);
    return u
      ? `<img class="${cls}" src="${u}" alt="${esc(alt)}" title="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="${cls} noimg" title="${esc(alt)}">${esc(String(alt || '?').slice(0, 2))}</span>`;
  }

  function unitIcon(model, name, extra = '') {
    const u = model.units[name] || {};
    return `<span class="unit cost${u.cost || 0} ${extra}" data-unit="${esc(name)}">${img(u.icon, name, 'uimg')}</span>`;
  }

  function itemIcon(model, key, extra = '') {
    const it = model.items[key] || { name: key };
    const tip = it.desc ? `${it.name} — ${it.desc}` : it.name;
    return `<span class="item ${extra}" title="${esc(tip)}">${img(it.icon, it.name, 'iimg')}</span>`;
  }

  function recipe(model, key) {
    const it = model.items[key];
    if (!it || !it.components) return '';
    return `<span class="recipe">${it.components.map((c) => itemIcon(model, c, 'tiny')).join('<i>+</i>')}</span>`;
  }

  // 4×7 hex board; odd rows are offset like the in-game board.
  function board(model, comp, opts = {}) {
    if (!comp.board || !comp.board.length) return '';
    const carries = new Set(comp.carries);
    const ticked = new Set(opts.ticked || []);
    const rows = comp.board
      .map(
        (row, r) =>
          `<div class="hexrow ${r % 2 ? 'odd' : ''}">${row
            .map((name) => {
              if (!name) return '<span class="hex empty"></span>';
              const cls = [carries.has(name) ? 'carry' : '', ticked.has(name) ? 'ticked' : ''].join(' ');
              const items = (comp.boardItems[name] || []).map((k) => itemIcon(model, k, 'tiny')).join('');
              return `<span class="hex ${cls}" data-unit="${esc(name)}">${unitIcon(model, name)}<span class="hexitems">${items}</span></span>`;
            })
            .join('')}</div>`
      )
      .join('');
    return `<div class="board ${opts.small ? 'small' : ''}">${rows}</div>`;
  }

  function tierBadge(t) {
    return `<span class="tier tier-${esc(t)}">${esc(t)}</span>`;
  }

  function oddsTable(model, highlightLevel) {
    const levels = Object.keys(model.rollOdds).map(Number).sort((a, b) => a - b).filter((l) => l >= 3);
    const head = '<tr><th>Lvl</th>' + [1, 2, 3, 4, 5].map((c) => `<th class="c${c}">${c}g</th>`).join('') + '</tr>';
    const body = levels
      .map(
        (l) =>
          `<tr class="${l === highlightLevel ? 'hl' : ''}"><td>${l}</td>${model.rollOdds[l]
            .map((p, i) => `<td class="c${i + 1} ${p ? '' : 'zero'}">${p}%</td>`)
            .join('')}</tr>`
      )
      .join('');
    return `<table class="odds">${head}${body}</table>`;
  }

  function levelCurve(comp) {
    return (comp.levelCurve || []).map((s) => `<span class="chip lvl">${esc(s)}</span>`).join('');
  }

  function ago(ts) {
    if (!ts) return '?';
    const ms = Date.now() - (ts > 1e12 ? ts : ts * 1000);
    const h = Math.round(ms / 3600000);
    return h < 1 ? 'just now' : h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
  }

  return { esc, url, keyOf, img, unitIcon, itemIcon, recipe, board, tierBadge, oddsTable, levelCurve, ago };
})();
