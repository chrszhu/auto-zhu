'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { buildModel, keyOf } = require('../src/model');
const { planCrafts, craftableNow } = require('../src/engine/items');
const { recommendComps } = require('../src/engine/comps');
const econ = require('../src/engine/econ');
const { summarize } = require('../src/eog');

const bundled = require(path.join(__dirname, '..', 'data', 'model.json'));

const fixture = {
  setNum: 99,
  generatedAt: 1,
  winningBoards: {
    totalBoards: 100,
    archetypes: [
      {
        id: 'ad',
        metaName: 'AD Comp',
        tier: 'A',
        category: 'Standard (Fast 8)',
        boardCount: 50,
        carries: ['Archer'],
        tanks: ['Tank'],
        coreUnits: [
          { name: 'Archer', cost: 4, pct: 100, count: 50, itemHolderPct: 95, topItems: [{ name: "Guinsoo's Rageblade", count: 40 }] },
          { name: 'Tank', cost: 2, pct: 100, count: 50, itemHolderPct: 80, topItems: [] },
        ],
        boardItems: { Archer: ['Infinity Edge', 'Giant Slayer'], Tank: ['Warmogs Armor'] },
        board: [[null, 'Tank'], ['Archer', null]],
        traits: [{ name: 'Sniper', count: 50 }],
      },
      {
        id: 'ap',
        metaName: 'AP Comp',
        tier: 'S',
        boardCount: 40,
        carries: ['Mage'],
        tanks: ['Tank'],
        coreUnits: [{ name: 'Mage', cost: 4, pct: 100, count: 40, itemHolderPct: 95, topItems: [] }],
        boardItems: { Mage: ['Jeweled Gauntlet'] },
      },
    ],
  },
};
const catalog = {
  items: {
    'Infinity Edge': { composition: [{ name: 'B.F. Sword' }, { name: 'Sparring Gloves' }] },
    'Giant Slayer': { composition: [{ name: 'B.F. Sword' }, { name: 'Recurve Bow' }] },
    "Warmog's Armor": { composition: [{ name: "Giant's Belt" }, { name: "Giant's Belt" }] },
    'Jeweled Gauntlet': { composition: [{ name: 'Needlessly Large Rod' }, { name: 'Sparring Gloves' }] },
    "Guinsoo's Rageblade": { composition: [{ name: 'Recurve Bow' }, { name: 'Needlessly Large Rod' }] },
  },
  traits: { Sniper: [{ name: 'Archer' }] },
};

test('buildModel normalizes names and attaches recipes', () => {
  const m = buildModel({ snapshot: fixture, catalog });
  assert.equal(m.setNum, 99);
  assert.deepEqual(m.items.warmogsarmor.components, ['giantsbelt', 'giantsbelt']);
  assert.equal(m.comps[0].id, 'ap', 'S tier sorts first');
  assert.deepEqual(m.units.Archer.traits, ['Sniper']);
  assert.equal(m.rollOdds[8].length, 5);
});

test('planCrafts maximizes weighted crafts and handles duplicate components', () => {
  const m = buildModel({ snapshot: fixture, catalog });
  const plan = planCrafts(m, { bfsword: 1, recurvebow: 1, sparringgloves: 1, giantsbelt: 2 }, [
    { item: 'infinityedge', holder: 'Archer', weight: 3 },
    { item: 'giantslayer', holder: 'Archer', weight: 3 },
    { item: 'warmogsarmor', holder: 'Tank', weight: 2 },
  ]);
  assert.equal(plan.crafts.length, 2);
  assert.ok(plan.crafts.some((c) => c.item === 'warmogsarmor'));
  assert.equal(plan.used, 4);
  assert.ok(craftableNow(m, { bfsword: 1, sparringgloves: 1 }).includes('infinityedge'));
});

test('recommendComps ranks by carry and items and explains why', () => {
  const m = buildModel({ snapshot: fixture, catalog });
  const r = recommendComps(m, { items: ['Infinity Edge'], components: { 'B.F. Sword': 1, 'Recurve Bow': 1 } });
  assert.equal(r.results[0].compId, 'ad');
  assert.ok(r.results[0].reasons.some((s) => /Infinity Edge → Archer \(BIS\)/.test(s)));
  const plan = r.results[0].itemPlan.find((h) => h.holder === 'Archer');
  assert.deepEqual(plan.items.map((i) => i.status), ['have', 'craft']);
  assert.ok(r.results.length >= 2, 'offers multiple options');
});

test('recommendComps works on the bundled site data', () => {
  const c = bundled.comps[0];
  const r = recommendComps(bundled, { carry: c.carries[0] });
  assert.ok(r.results.length > 0);
  assert.ok(r.results.some((x) => x.compId === c.id));
  for (const x of r.results) assert.ok(x.score >= 0 && x.score <= 100);
});

test('hitProbability is sane and monotonic in gold', () => {
  const base = { odds: [18, 25, 32, 22, 3], cost: 4, need: 2, poolSize: 10, unitsOfCost: 12 };
  const lo = econ.hitProbability({ ...base, gold: 20 }).pHit;
  const hi = econ.hitProbability({ ...base, gold: 80 }).pHit;
  assert.ok(lo > 0 && lo < hi && hi <= 1);
  assert.equal(econ.hitProbability({ ...base, gold: 80, takenByOthers: 10 }).pHit, 0);
  assert.equal(econ.hitProbability({ ...base, odds: [100, 0, 0, 0, 0], gold: 80 }).pHit, 0);
});

test('hitProbability matches a Monte Carlo simulation', () => {
  const p = { odds: [30, 40, 25, 5, 0], cost: 3, need: 3, gold: 40, poolSize: 18, unitsOfCost: 13, owned: 3 };
  const exact = econ.hitProbability(p).pHit;
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let wins = 0;
  const N = 20000;
  for (let t = 0; t < N; t++) {
    let gold = p.gold;
    let got = 0;
    while (gold >= 2 && got < p.need) {
      gold -= 2;
      for (let s = 0; s < 5 && got < p.need; s++) {
        if (rand() >= p.odds[p.cost - 1] / 100) continue;
        const K = p.poolSize - p.owned - got;
        const T = p.poolSize * p.unitsOfCost - p.owned - got;
        if (rand() < K / T && gold >= p.cost) {
          gold -= p.cost;
          got++;
        }
      }
    }
    if (got >= p.need) wins++;
  }
  assert.ok(Math.abs(wins / N - exact) < 0.02, `exact ${exact} vs sim ${wins / N}`);
});

test('econ helpers', () => {
  assert.equal(econ.interest(47), 4);
  assert.equal(econ.interest(90), 5);
  assert.deepEqual(econ.parseLevelCurve(['L4 @2-1', 'L8 @5+']), [
    { level: 4, stage: '2-1' },
    { level: 8, stage: '5+' },
  ]);
  assert.equal(econ.goldToLevel(7, 8), 48);
});

test('end-of-game summary finds placement and plan adherence', () => {
  const m = buildModel({ snapshot: fixture, catalog });
  const raw = { player: { placement: 3, units: [{ characterId: 'TFT99_Archer' }, { characterId: 'TFT99_Tank' }] } };
  const s = summarize(raw, m, m.comps.find((c) => c.id === 'ad'));
  assert.equal(s.placement, 3);
  assert.deepEqual(s.units.sort(), ['Archer', 'Tank']);
  assert.equal(s.adherence.pct, 100);
  assert.equal(keyOf("Warmog's Armor"), keyOf('Warmogs Armor'));
});
