'use strict';

// Detects whether TFT is running / in a match using only Riot's local APIs:
//  1. Live Client Data API (127.0.0.1:2999) — gameMode "TFT" while in a match.
//  2. League Client (LCU) gameflow — TFT queues launched from the LoL client.
//  3. Riot Client product sessions — standalone TFT client running.
// No game memory is read and nothing is injected.

const https = require('https');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Riot's local services use a self-signed cert; only ever used for 127.0.0.1.
const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

function localGet(port, apiPath, token, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Basic ' + Buffer.from(`riot:${token}`).toString('base64');
    const req = https.request({ host: '127.0.0.1', port, path: apiPath, method: 'GET', agent, headers, timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null);
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

function readLockfile(paths, expectName) {
  for (const p of paths) {
    try {
      const [name, , port, password, protocol] = fs.readFileSync(p, 'utf8').trim().split(':');
      if ((!expectName || name === expectName) && protocol === 'https' && password) return { port: Number(port), token: password };
    } catch {
      /* not running */
    }
  }
  return null;
}

function leagueLockfiles() {
  if (process.platform === 'win32') {
    return [
      'C:\\Riot Games\\League of Legends\\lockfile',
      path.join(os.homedir(), 'AppData', 'Local', 'Riot Games', 'League of Legends', 'lockfile'),
    ];
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/League of Legends.app/Contents/LoL/lockfile',
      path.join(os.homedir(), 'Applications', 'League of Legends.app', 'Contents', 'LoL', 'lockfile'),
    ];
  }
  return [];
}

function riotClientLockfiles() {
  if (process.platform === 'win32') {
    return [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Riot Games', 'Riot Client', 'Config', 'lockfile')];
  }
  if (process.platform === 'darwin') {
    return [path.join(os.homedir(), 'Library', 'Application Support', 'Riot Games', 'Riot Client', 'Config', 'lockfile')];
  }
  return [];
}

function runCmd(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 1024 * 1024, timeout: 5000 }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
  });
}

// LCU credentials from the client's command line (lockfile is the fallback).
let lcuArgsCache = { at: 0, conn: null };
async function leagueConnection() {
  const fromFile = readLockfile(leagueLockfiles(), 'LeagueClient');
  if (fromFile) return fromFile;
  if (Date.now() - lcuArgsCache.at < 15000) return lcuArgsCache.conn;
  const out =
    process.platform === 'win32'
      ? await runCmd('powershell', [
          '-NoProfile',
          '-Command',
          "Get-CimInstance Win32_Process -Filter \"name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
        ])
      : await runCmd('/bin/sh', ['-c', 'ps -A -o args | grep -i LeagueClientUx | grep -v grep']);
  const port = /--app-port=["']?(\d+)/.exec(out);
  const token = /--remoting-auth-token=["']?([\w-]+)/.exec(out);
  lcuArgsCache = { at: Date.now(), conn: port && token ? { port: Number(port[1]), token: token[1] } : null };
  return lcuArgsCache.conn;
}

const isTftMode = (m) => typeof m === 'string' && /tft/i.test(m);

async function detect() {
  const result = { client: false, match: false, standalone: false, source: null, phase: null };

  const stats = await localGet(2999, '/liveclientdata/gamestats', null, 800);
  if (stats && isTftMode(stats.gameMode)) {
    return { ...result, client: true, match: true, source: 'live-client', phase: 'InProgress' };
  }

  const lcu = await leagueConnection();
  if (lcu) {
    const session = await localGet(lcu.port, '/lol-gameflow/v1/session', lcu.token);
    if (session) {
      const queue = session.gameData && session.gameData.queue;
      const tft = queue && (isTftMode(queue.gameMode) || isTftMode(queue.type));
      if (tft) {
        result.client = true;
        result.phase = session.phase || null;
        result.source = 'league-client';
        if (session.phase === 'InProgress') result.match = true;
        return result;
      }
    }
  }

  const rc = readLockfile(riotClientLockfiles(), 'Riot Client');
  if (rc) {
    const sessions = await localGet(rc.port, '/product-session/v1/external-sessions', rc.token);
    const running = Object.values(sessions || {}).filter(
      (s) => s && s.productId === 'teamfighttactics' && (s.exitReason == null || s.exitReason === 'StillRunning')
    );
    if (running.length) {
      // The standalone client hosts lobby and match in one process, so treat it as in-game.
      return { ...result, client: true, match: true, standalone: true, source: 'riot-client', phase: 'Running' };
    }
  }
  return result;
}

module.exports = { detect };
