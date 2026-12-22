'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '1.0.0';
const SERVER_NAME = 'dsh-bridge';
const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;

function getHome() {
  const v = process.env.DSH_BRIDGE_HOME;
  if (v && v.trim()) return path.resolve(v.trim());
  return path.join(os.homedir(), '.dsh-bridge');
}

function envInt(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function loadSettings(agent) {
  const home = getHome();
  return {
    version: VERSION,
    serverName: SERVER_NAME,
    agent,
    home,
    logFile: path.join(home, 'logs', 'bridge.log'),
    sessionsFile: path.join(home, 'sessions.json'),
    mailboxFile: path.join(home, 'mailbox.json'),
    lockDir: path.join(home, 'mailbox.lock'),
    idleShutdownMs: envInt('DSH_BRIDGE_IDLE_MS', 10 * 60 * 1000, 200, 24 * 3600 * 1000),
    maxConcurrentPrompts: envInt('DSH_BRIDGE_MAX_CONCURRENCY', 4, 1, 32),
    keepJobs: 100,
    debug: process.env.DSH_BRIDGE_DEBUG === '1',
  };
}

function resolveDshCommand() {
  const node = process.env.DSH_BRIDGE_NODE || process.execPath;
  const profile = process.env.DSH_BRIDGE_DSH_PROFILE || 'acp';
  let bin = process.env.DSH_BRIDGE_DSH_BIN || '';
  if (!bin) {
    const candidates = [];
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(local, 'nodejs', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
    const prefix = process.env.npm_config_prefix || process.env.NPM_CONFIG_PREFIX;
    if (prefix) candidates.push(path.join(prefix, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
    const nodeDir = path.dirname(process.execPath);
    candidates.push(path.join(nodeDir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
    candidates.push(path.join(nodeDir, '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
    candidates.push('/usr/local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js');
    candidates.push('/usr/lib/node_modules/@deepseek-ai/dsh/lib/bin.js');
    bin = candidates.find((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    }) || '';
  }
  if (!bin) {
    return { command: node, args: [], dshBin: null, profile, found: false };
  }
  return { command: node, args: [bin, '--profile', profile], dshBin: bin, profile, found: true };
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function atomicWriteJson(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  for (let i = 0; i < 6; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      if (i === 5) {
        try {
          fs.unlinkSync(tmp);
        } catch {}
        throw err;
      }
      sleepSync(15 * (i + 1));
    }
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  VERSION,
  SERVER_NAME,
  NAME_RE,
  getHome,
  loadSettings,
  resolveDshCommand,
  atomicWriteJson,
  clamp,
  delay,
  sleepSync,
};
