'use strict';

// TFT_COMPANION_API="" disables live fetching (bundled/cached data only).
const REMOTE_BASE = (process.env.TFT_COMPANION_API ?? 'https://zhu-tft.vercel.app').replace(/\/+$/, '');

module.exports = {
  REMOTE_BASE,
  PATHS: {
    snapshot: '/data/snapshot_na1_challenger.json',
    early: '/data/early_boards.json',
    catalog: '/api/tft-catalog',
  },
  REQUEST_TIMEOUT_MS: 30000,
  GAME_POLL_MS: 3000,
  DATA_REFRESH_MS: 6 * 60 * 60 * 1000,
  MAX_PINNED: 3,
};
