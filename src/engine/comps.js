'use strict';

const { planCrafts, recipeOf } = require('./items');
const { keyOf } = require('../model');

const WEIGHTS = { carry: 40, items: 30, components: 20, units: 15, meta: 10 };
const TIER_SCORE = { S: 1, A: 0.85, B: 0.65, C: 0.45, X: 0.55 };

function itemName(model, k) {
  return (model.items[k] && model.items[k].name) || k;
}

function holdersOf(comp) {
  const set = new Set([...comp.carries, ...comp.tanks]);
  for (const u of comp.units) if (u.itemHolderPct >= 40) set.add(u.name);
  return [...set];
}

function unitEntry(comp, name) {
  return comp.units.find((u) => u.name === name) || comp.flex.find((u) => u.name === name) || null;
}

function carryFit(comp, carry) {
  if (!carry) return null;
  if (comp.carries.includes(carry)) return { fit: 1, why: `${carry} is a main carry` };
  const core = comp.units.find((u) => u.name === carry);
  if (core && core.itemHolderPct >= 50) return { fit: 0.75, why: `${carry} holds items in ${core.itemHolderPct}% of boards` };
  if (core) return { fit: 0.4, why: `${carry} is a core unit (not the main carry)` };
  if (comp.flex.some((u) => u.name === carry)) return { fit: 0.25, why: `${carry} is a flex slot` };
  return { fit: 0, why: null };
}

// How well one completed item fits the comp: 1 if BIS on a holder, otherwise
// scaled by how often a holder builds it.
function itemFit(comp, itemKey) {
  let best = { fit: 0, holder: null, bis: false };
  for (const h of holdersOf(comp)) {
    if ((comp.boardItems[h] || []).includes(itemKey)) return { fit: 1, holder: h, bis: true };
    const u = unitEntry(comp, h);
    const t = u && u.topItems.find((i) => i.key === itemKey);
    if (t && u.count) {
      const fit = 0.8 * Math.min(1, t.count / u.count / 0.4);
      if (fit > best.fit) best = { fit, holder: h, bis: false };
    }
  }
  return best;
}

// Ordered wish list for the comp: carry BIS first, then tanks, then others.
function wishList(model, comp) {
  const out = [];
  const order = [...comp.carries, ...comp.tanks, ...Object.keys(comp.boardItems)];
  const seen = new Set();
  for (const h of order) {
    if (seen.has(h)) continue;
    seen.add(h);
    const weight = comp.carries.includes(h) ? 3 : comp.tanks.includes(h) ? 2 : 1;
    for (const item of comp.boardItems[h] || []) {
      if (!(model.items[item] && model.items[item].isComponent)) out.push({ item, holder: h, weight });
    }
  }
  return out;
}

function scoreComp(model, comp, input) {
  const reasons = [];
  const parts = {};
  let num = 0;
  let den = 0;
  const add = (name, fit) => {
    parts[name] = Math.round(fit * 100);
    num += WEIGHTS[name] * fit;
    den += WEIGHTS[name];
  };

  const c = carryFit(comp, input.carry);
  if (c) {
    add('carry', c.fit);
    if (c.why) reasons.push(c.why);
  }

  // Completed items: match against the wish list, best holder first.
  const wish = wishList(model, comp);
  const remaining = wish.slice();
  if (input.items.length) {
    let sum = 0;
    for (const k of input.items) {
      const f = itemFit(comp, k);
      sum += f.fit;
      if (f.holder) {
        reasons.push(`${itemName(model, k)} → ${f.holder}${f.bis ? ' (BIS)' : ''}`);
        const idx = remaining.findIndex((w) => w.item === k);
        if (idx >= 0) remaining.splice(idx, 1);
      }
    }
    add('items', sum / input.items.length);
  }

  const totalComponents = Object.values(input.components).reduce((s, n) => s + n, 0);
  let craft = null;
  if (totalComponents) {
    craft = planCrafts(model, input.components, remaining);
    add('components', craft.total ? craft.used / craft.total : 0);
    for (const cr of craft.crafts) {
      const [a, b] = cr.components.map((x) => itemName(model, x));
      reasons.push(`Craft ${itemName(model, cr.item)} (${a} + ${b}) for ${cr.holder}`);
    }
  }

  if (input.units.length) {
    const core = new Set([...comp.units, ...comp.flex].map((u) => u.name));
    const hit = input.units.filter((u) => core.has(u));
    add('units', hit.length / Math.min(input.units.length, Math.max(1, comp.units.length)));
    if (hit.length) reasons.push(`Uses ${hit.length} of your units: ${hit.slice(0, 4).join(', ')}`);
  }

  const pop = model.totalBoards ? Math.min(1, comp.boardCount / (model.totalBoards * 0.05)) : 0.5;
  add('meta', 0.7 * (TIER_SCORE[comp.tier] ?? 0.5) + 0.3 * pop);

  return { score: Math.round((100 * num) / den), parts, reasons, craft, wish };
}

// Per-holder BIS checklist given what the player has and the craft plan.
function itemPlan(model, comp, input, craft) {
  const have = input.items.slice();
  const crafted = (craft ? craft.crafts : []).slice();
  return Object.entries(comp.boardItems)
    .sort(([a], [b]) => (comp.carries.includes(b) ? 1 : 0) - (comp.carries.includes(a) ? 1 : 0))
    .map(([holder, list]) => ({
      holder,
      role: comp.carries.includes(holder) ? 'carry' : comp.tanks.includes(holder) ? 'tank' : 'support',
      items: list.map((k) => {
        const hi = have.indexOf(k);
        if (hi >= 0) {
          have.splice(hi, 1);
          return { item: k, status: 'have', components: recipeOf(model, k) };
        }
        const ci = crafted.findIndex((c) => c.item === k && c.holder === holder);
        if (ci >= 0) {
          crafted.splice(ci, 1);
          return { item: k, status: 'craft', components: recipeOf(model, k) };
        }
        return { item: k, status: 'need', components: recipeOf(model, k) };
      }),
    }));
}

function normalizeInput(model, input = {}) {
  const findUnit = (n) => (n && model.units[n] ? n : Object.keys(model.units).find((u) => keyOf(u) === keyOf(n)) || null);
  const comps = {};
  for (const [k, v] of Object.entries(input.components || {})) {
    const key = keyOf(k);
    if (model.components.includes(key) && v > 0) comps[key] = Math.min(20, Math.floor(v));
  }
  return {
    carry: findUnit(input.carry),
    items: (input.items || []).map(keyOf).filter((k) => model.items[k] && !model.items[k].isComponent).slice(0, 12),
    components: comps,
    units: [...new Set((input.units || []).map(findUnit).filter(Boolean))].slice(0, 12),
  };
}

// Ranked comps for a set of inputs. Always returns several options so the
// player picks, rather than one prescribed answer.
function recommendComps(model, rawInput, { limit = 6 } = {}) {
  const input = normalizeInput(model, rawInput);
  let pool = model.comps;
  if (input.carry) {
    const withCarry = pool.filter((c) => carryFit(c, input.carry).fit > 0);
    if (withCarry.length) pool = withCarry;
  }
  const ranked = pool
    .map((comp) => {
      const s = scoreComp(model, comp, input);
      return {
        compId: comp.id,
        name: comp.name,
        tier: comp.tier,
        category: comp.category,
        score: s.score,
        parts: s.parts,
        reasons: s.reasons.slice(0, 6),
        itemPlan: itemPlan(model, comp, input, s.craft),
        leftover: s.craft ? s.craft.leftover : {},
      };
    })
    .sort((a, b) => b.score - a.score);

  const carryBuilds = input.carry && model.unitBuilds[input.carry] ? model.unitBuilds[input.carry] : null;
  return { input, results: ranked.slice(0, limit), carryBuilds };
}

module.exports = { recommendComps, scoreComp, itemFit, carryFit, wishList, normalizeInput };
