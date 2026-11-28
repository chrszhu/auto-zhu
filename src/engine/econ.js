'use strict';

// Static economy references and a roll-odds calculator for practice/planning.
// Values are reference numbers for recent sets and may shift by patch.

const XP_TO_NEXT = { 2: 2, 3: 6, 4: 10, 5: 20, 6: 36, 7: 48, 8: 76, 9: 84 };
const POOL_SIZE = { 1: 30, 2: 25, 3: 18, 4: 10, 5: 9 };
const ROLL_COST = 2;
const XP_PER_BUY = 4;
const XP_BUY_COST = 4;

function goldToLevel(fromLevel, toLevel, currentXp = 0) {
  let xp = -currentXp;
  for (let l = fromLevel; l < toLevel; l++) xp += XP_TO_NEXT[l] || 0;
  xp = Math.max(0, xp);
  return Math.ceil(xp / XP_PER_BUY) * XP_BUY_COST;
}

function interest(gold) {
  return Math.min(5, Math.floor(Math.max(0, gold) / 10));
}

function parseLevelCurve(list) {
  return (list || [])
    .map((s) => /L(\d+)\s*@\s*([\d+-]+)/.exec(String(s)))
    .filter(Boolean)
    .map((m) => ({ level: Number(m[1]), stage: m[2] }));
}

function unitsPerCost(model) {
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const u of Object.values(model.units || {})) if (out[u.cost] != null) out[u.cost]++;
  return out;
}

// Probability of buying `need` more copies of one unit before gold runs out.
// Exact DP over (copies bought) per roll; each roll shows 5 slots, each slot
// rolls the cost tier from shop odds then a unit weighted by copies left.
function hitProbability({
  odds, // [p1..p5] in percent for the current level
  cost,
  need,
  gold,
  poolSize,
  unitsOfCost,
  owned = 0, // copies you already hold (out of the pool)
  takenByOthers = 0, // copies of this unit others hold
  otherSameCostOut = 0, // other same-cost units out of the pool
}) {
  const tierPct = ((odds && odds[cost - 1]) || 0) / 100;
  const K0 = poolSize - owned - takenByOthers;
  const T0 = poolSize * unitsOfCost - owned - takenByOthers - otherSameCostOut;
  if (need <= 0) return { pHit: 1, expectedCopies: 0, perRoll: 0, rollsIfNoBuys: Math.floor(gold / ROLL_COST) };
  if (tierPct <= 0 || K0 <= 0 || T0 <= 0) return { pHit: 0, expectedCopies: 0, perRoll: 0, rollsIfNoBuys: Math.floor(gold / ROLL_COST) };

  const pSlot = (c) => (K0 - c > 0 && T0 - c > 0 ? (tierPct * (K0 - c)) / (T0 - c) : 0);
  const goldAt = (r, c) => gold - ROLL_COST * r - cost * c;

  let active = new Map([[0, 1]]);
  let success = 0;
  let expected = 0;
  for (let r = 1; active.size; r++) {
    const next = new Map();
    for (const [c0, p0] of active) {
      if (goldAt(r, c0) < 0) {
        expected += p0 * c0;
        continue;
      }
      // Walk the 5 slots of this roll.
      let slot = new Map([[c0, p0]]);
      for (let s = 0; s < 5; s++) {
        const after = new Map();
        for (const [c, p] of slot) {
          if (c >= need) {
            after.set(c, (after.get(c) || 0) + p);
            continue;
          }
          const hit = goldAt(r, c) >= cost ? pSlot(c) : 0;
          if (hit) after.set(c + 1, (after.get(c + 1) || 0) + p * hit);
          after.set(c, (after.get(c) || 0) + p * (1 - hit));
        }
        slot = after;
      }
      for (const [c, p] of slot) {
        if (c >= need) {
          success += p;
          expected += p * c;
        } else next.set(c, (next.get(c) || 0) + p);
      }
    }
    active = next;
    if (r > 500) break;
  }
  const p1 = pSlot(0);
  return {
    pHit: Math.min(1, success),
    expectedCopies: expected,
    perRoll: 1 - Math.pow(1 - p1, 5),
    rollsIfNoBuys: Math.floor(gold / ROLL_COST),
  };
}

module.exports = {
  XP_TO_NEXT,
  POOL_SIZE,
  ROLL_COST,
  goldToLevel,
  interest,
  parseLevelCurve,
  unitsPerCost,
  hitProbability,
};
