'use strict';

// Item helpers: recipes, what can be crafted from loose components, and the
// best set of crafts toward a list of wanted items.

function recipeOf(model, itemKey) {
  const it = model.items[itemKey];
  return it && Array.isArray(it.components) && it.components.length === 2 ? it.components : null;
}

function cleanCounts(counts) {
  const out = {};
  for (const [k, v] of Object.entries(counts || {})) {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    if (n) out[k] = n;
  }
  return out;
}

function canTake(pool, [a, b]) {
  if (a === b) return (pool[a] || 0) >= 2;
  return (pool[a] || 0) >= 1 && (pool[b] || 0) >= 1;
}

function take(pool, [a, b], dir) {
  pool[a] -= dir;
  pool[b] -= dir;
}

// Every completed item (with a known recipe) the components could make now.
function craftableNow(model, componentCounts) {
  const pool = cleanCounts(componentCounts);
  return Object.values(model.items)
    .filter((it) => !it.isComponent && recipeOf(model, it.key) && canTake(pool, it.components))
    .map((it) => it.key);
}

// wanted: [{ item, holder, weight }] — pick the subset of crafts with the
// highest total weight the components allow (≤ ~12 wants, so exhaustive DFS).
function planCrafts(model, componentCounts, wanted) {
  const pool = cleanCounts(componentCounts);
  const list = (wanted || []).filter((w) => recipeOf(model, w.item)).slice(0, 14);
  let best = { weight: 0, picks: [] };
  const picks = [];

  (function dfs(i, weight) {
    if (weight > best.weight) best = { weight, picks: picks.slice() };
    if (i >= list.length) return;
    const w = list[i];
    const r = recipeOf(model, w.item);
    if (canTake(pool, r)) {
      take(pool, r, 1);
      picks.push(w);
      dfs(i + 1, weight + (w.weight || 1));
      picks.pop();
      take(pool, r, -1);
    }
    dfs(i + 1, weight);
  })(0, 0);

  const left = { ...pool };
  for (const p of best.picks) take(left, recipeOf(model, p.item), 1);
  const used = best.picks.length * 2;
  const total = Object.values(pool).reduce((s, n) => s + n, 0);
  return {
    crafts: best.picks.map((p) => ({ item: p.item, holder: p.holder || null, components: recipeOf(model, p.item) })),
    leftover: cleanCounts(left),
    used,
    total,
  };
}

// Component counts needed to build a list of completed items.
function componentDemand(model, itemKeys) {
  const out = {};
  for (const k of itemKeys || []) {
    const r = recipeOf(model, k);
    if (!r) continue;
    for (const c of r) out[c] = (out[c] || 0) + 1;
  }
  return out;
}

module.exports = { recipeOf, craftableNow, planCrafts, componentDemand, cleanCounts };
