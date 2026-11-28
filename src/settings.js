'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  pinned: [], // comp ids, max config.MAX_PINNED
  activePinned: 0,
  checklist: {}, // compId -> [unit names ticked]
  overlayBounds: null,
  overlayOpacity: 0.92,
  autoShowOverlay: true,
  history: [], // post-game reviews, newest first
};

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.data = { ...DEFAULTS };
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch {
      /* first run */
    }
  }

  get(k) {
    return this.data[k];
  }

  set(k, v) {
    this.data[k] = v;
    this.save();
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch {
      /* non-fatal */
    }
  }
}

module.exports = { Settings };
