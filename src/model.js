'use strict';

// Turns the raw website payloads (snapshot + early boards + catalog) into one
// compact model the app works from. Pure: no I/O, so it is easy to test.

const COMPONENT_NAMES = [
  'B.F. Sword',
  'Recurve Bow',
  'Needlessly Large Rod',
  'Tear of the Goddess',
  'Chain Vest',
  'Negatron Cloak',
  "Giant's Belt",
  'Sparring Gloves',
  'Spatula',
  'Frying Pan',
];

// Fallback shop odds (% for 1..5 cost) for levels the site does not publish.
const DEFAULT_ROLL_ODDS = {
  1: [100, 0, 0, 0, 0],
  2: [100, 0, 0, 0, 0],
  3: [75, 25, 0, 0, 0],
  4: [55, 30, 15, 0, 0],
  5: [45, 33, 20, 2, 0],
  6: [30, 40, 25, 5, 0],
  7: [19, 30, 40, 10, 1],
  8: [18, 25, 32, 22, 3],
  9: [15, 20, 25, 30, 10],
  10: [5, 10, 20, 40, 25],
};

const TIER_ORDER = { S: 0, A: 1, B: 2, C: 3, X: 4 };

function keyOf(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function safeUrl(u) {
  return typeof u === 'string' && /^https:\/\//i.test(u) ? u : null;
}

function str(v, max = 600) {
  return typeof v === 'string' ? v.slice(0, max) : null;
}

const COMPONENT_KEYS = COMPONENT_NAMES.map(keyOf);

function buildModel({ snapshot, early, catalog, previous } = {}) {
  if (!snapshot || !snapshot.winningBoards) throw new Error('snapshot missing winningBoards');
  const cat = catalog && catalog.items ? catalog : null;
  const prev = previous && previous.items ? previous : null;

  const items = {};
  const units = {};

  function touchItem(name, icon) {
    const key = keyOf(name);
    if (!key) return null;
    if (!items[key]) items[key] = { key, name: String(name), icon: null, components: null, isComponent: false };
    if (!items[key].icon) items[key].icon = safeUrl(icon);
    return key;
  }

  function touchUnit(name, cost, icon) {
    if (!name) return null;
    const n = String(name);
    if (!units[n]) units[n] = { name: n, cost: null, icon: null, traits: [] };
    if (units[n].cost == null && Number.isFinite(cost) && cost > 0) units[n].cost = cost;
    if (!units[n].icon) units[n].icon = safeUrl(icon);
    return n;
  }

  const topItems = (list, n = 8) =>
    (list || [])
      .slice(0, n)
      .map((i) => ({ key: touchItem(i.name, i.iconUrl), count: i.count || i.games || 0 }))
      .filter((i) => i.key);

  // ── comps ────────────────────────────────────────────────────────────────
  const archetypes = snapshot.winningBoards.archetypes || [];
  const comps = archetypes.map((a) => {
    const boardCount = a.boardCount || 0;
    const mapUnit = (u) => ({
      name: touchUnit(u.name, u.cost, u.iconUrl),
      cost: u.cost || null,
      pct: u.pct || 0,
      itemHolderPct: u.itemHolderPct || 0,
      threeStarPct: u.threeStarPct || 0,
      count: u.count || 0,
      topItems: topItems(u.topItems),
    });
    const core = (a.coreUnits || []).map(mapUnit).filter((u) => u.name);
    const flex = (a.flexUnits || []).map(mapUnit).filter((u) => u.name);
    const carries = (a.carries && a.carries.length ? a.carries : [a.carryName]).filter(Boolean);
    const tanks = (a.tanks && a.tanks.length ? a.tanks : [a.tankName]).filter(Boolean);

    const boardItems = {};
    for (const [unit, list] of Object.entries(a.boardItems || {})) {
      // Curated names can drop punctuation ("Kha Zix" vs "Kha'Zix").
      const name = Object.keys(units).find((n) => keyOf(n) === keyOf(unit)) || unit;
      boardItems[name] = (list || []).map((n) => touchItem(n)).filter(Boolean);
    }
    // Comps without curated boardItems: use each holder's 3 most common items.
    for (const u of core) {
      if (boardItems[u.name] || !(carries.includes(u.name) || tanks.includes(u.name))) continue;
      boardItems[u.name] = u.topItems.slice(0, 3).map((i) => i.key);
    }

    const board = Array.isArray(a.board)
      ? a.board.map((row) => (Array.isArray(row) ? row.map((c) => (typeof c === 'string' ? touchUnit(c) : null)) : []))
      : null;

    const op = a.opener || null;
    return {
      id: String(a.id || a.metaName),
      name: str(a.metaName, 120) || 'Unnamed comp',
      tier: str(a.tier, 2) || '?',
      category: str(a.category, 60),
      difficulty: str(a.difficulty, 20),
      boardCount,
      augmentReliant: !!a.augmentReliant,
      carries,
      tanks,
      units: core,
      flex,
      traits: (a.traits || []).map((t) => ({
        name: String(t.name),
        pct: boardCount ? Math.round((100 * (t.count || 0)) / boardCount) : 0,
      })),
      board,
      boardItems,
      levelCurve: Array.isArray(a.levelCurve) ? a.levelCurve.map(String) : [],
      levelingPath: str(a.levelingPath, 200),
      rollGuidance: str(a.rollGuidance),
      augmentsTip: str(a.augmentsTip),
      opener: op
        ? {
            label: str(op.label, 120),
            streak: str(op.streak, 20),
            playstyle: str(op.playstyle, 60),
            detail: str(op.detail),
            units: (op.units || []).map((u) => touchUnit(u.name, u.cost, u.iconUrl)).filter(Boolean),
          }
        : null,
      augments: (a.recommendedAugments || []).slice(0, 8).map((g) => ({
        name: str(g.name, 80),
        tier: str(g.tier, 4),
        icon: safeUrl(g.iconUrl),
        desc: str(g.desc, 300),
      })),
      carousel: topItems(a.carouselPriority, 10),
      teamCode: str(a.teamCode, 80),
    };
  });

  comps.sort((x, y) => (TIER_ORDER[x.tier] ?? 9) - (TIER_ORDER[y.tier] ?? 9) || y.boardCount - x.boardCount);

  // ── per-unit item builds ────────────────────────────────────────────────
  const unitBuilds = {};
  for (const u of (snapshot.itemBuilds && snapshot.itemBuilds.units) || []) {
    const name = touchUnit(u.unit, u.cost, u.iconUrl);
    if (!name) continue;
    unitBuilds[name] = {
      games: u.games || 0,
      avgPlacement: u.avgPlacement ?? null,
      builds: (u.builds || []).slice(0, 6).map((b) => ({
        items: (b.items || []).map((i) => touchItem(i.name, i.iconUrl)).filter(Boolean),
        games: b.games || 0,
        avgPlacement: b.avgPlacement ?? null,
      })),
    };
  }
  for (const u of snapshot.championExplorer || []) {
    const name = touchUnit(u.unitName, u.cost, u.unitIconUrl);
    if (name && !unitBuilds[name]) {
      unitBuilds[name] = { games: u.games || 0, avgPlacement: null, builds: [], topItems: topItems(u.topItems) };
    } else if (name) {
      unitBuilds[name].topItems = topItems(u.topItems);
    }
  }
  for (const i of (snapshot.globalSummary && snapshot.globalSummary.topItems) || []) touchItem(i.name, i.iconUrl);

  // ── recipes / icons / traits from the catalog (or the previous model) ────
  for (const n of COMPONENT_NAMES) touchItem(n);
  for (const k of COMPONENT_KEYS) items[k].isComponent = true;

  if (cat) {
    const entries = Object.entries(cat.items);
    // Canonical entries (catalog key === display name) win over alias rows.
    const ordered = entries
      .filter(([k, v]) => (v.displayName || k) === k)
      .concat(entries.filter(([k, v]) => (v.displayName || k) !== k));
    for (const [k, v] of ordered) {
      const key = keyOf(v.displayName || k);
      if (!items[key]) continue;
      if (!items[key].icon) items[key].icon = safeUrl(v.iconUrl);
      if (!items[key].desc && v.desc) items[key].desc = str(v.desc, 300);
      const comp = (v.composition || []).map((c) => keyOf(c.name));
      if (!items[key].components && comp.length === 2 && comp.every((c) => COMPONENT_KEYS.includes(c))) {
        items[key].components = comp;
      }
    }
    for (const [trait, list] of Object.entries(cat.traits || {})) {
      for (const u of list || []) if (units[u.name] && !units[u.name].traits.includes(trait)) units[u.name].traits.push(trait);
    }
    for (const [n, v] of Object.entries(cat.units || {})) {
      if (units[n] && units[n].cost == null && Number.isFinite(v.cost)) units[n].cost = v.cost;
    }
  } else if (prev) {
    for (const [k, v] of Object.entries(items)) {
      const p = prev.items[k];
      if (!p) continue;
      v.components = v.components || p.components || null;
      v.icon = v.icon || p.icon || null;
      v.desc = v.desc || p.desc;
    }
    for (const [n, u] of Object.entries(units)) if (prev.units && prev.units[n]) u.traits = prev.units[n].traits || [];
  }

  const traits = {};
  const tIcons = (cat && cat.traitIcons) || {};
  const tStyles = (cat && cat.traitStyles) || {};
  for (const c of comps) {
    for (const t of c.traits) {
      if (traits[t.name]) continue;
      traits[t.name] = {
        name: t.name,
        icon: safeUrl(tIcons[t.name]) || (prev && prev.traits && prev.traits[t.name] && prev.traits[t.name].icon) || null,
        breakpoints: (tStyles[t.name] || (prev && prev.traits && prev.traits[t.name] && prev.traits[t.name].breakpoints) || []).map(
          (b) => ({ minUnits: b.minUnits, style: b.style })
        ),
      };
    }
  }

  const rollOdds = { ...DEFAULT_ROLL_ODDS };
  for (const [lvl, odds] of Object.entries((early && early.rollOdds) || {})) {
    if (Array.isArray(odds) && odds.length === 5) rollOdds[lvl] = odds.map(Number);
  }

  return {
    version: 1,
    setNum: snapshot.setNum ?? (snapshot.availableSets && snapshot.availableSets.activeSet) ?? null,
    generatedAt: snapshot.generatedAt || null,
    region: snapshot.region || null,
    tier: snapshot.tier || null,
    totalBoards: snapshot.winningBoards.totalBoards || 0,
    patchWindowDays: snapshot.winningBoards.patchWindowDays || null,
    components: COMPONENT_KEYS,
    items,
    units,
    traits,
    comps,
    unitBuilds,
    rollOdds,
    rollOddsSource: early && early.rollOdds ? 'site' : 'default',
  };
}

module.exports = { buildModel, keyOf, COMPONENT_NAMES, COMPONENT_KEYS, DEFAULT_ROLL_ODDS, TIER_ORDER };
