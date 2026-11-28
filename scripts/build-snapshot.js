'use strict';

// Builds data/model.json (the offline snapshot bundled into the installer).
// Usage: npm run snapshot   (TFT_COMPANION_API=<url> to override the site)

const fs = require('fs');
const path = require('path');
const { fetchRemoteModel, BUNDLED } = require('../src/dataClient');

(async () => {
  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(BUNDLED, 'utf8'));
  } catch {
    /* first build */
  }
  const model = await fetchRemoteModel(previous);
  fs.mkdirSync(path.dirname(BUNDLED), { recursive: true });
  fs.writeFileSync(BUNDLED, JSON.stringify(model));
  const recipes = Object.values(model.items).filter((i) => i.components).length;
  console.log(
    `Wrote ${BUNDLED}: set ${model.setNum}, ${model.comps.length} comps, ${Object.keys(model.units).length} units, ` +
      `${Object.keys(model.items).length} items (${recipes} recipes), ${(fs.statSync(BUNDLED).size / 1024).toFixed(0)} KB`
  );
})().catch((e) => {
  console.error('Snapshot failed:', e.message);
  process.exit(1);
});
