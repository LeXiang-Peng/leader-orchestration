'use strict';

const fs = require('fs');
const path = require('path');

function safeJson(value) {
  try {
    const s = JSON.stringify(value);
    return s && s.length > 3000 ? `${s.slice(0, 3000)}...` : s;
  } catch {
    return String(value);
  }
}

function createLogger(settings) {
  const file = settings.logFile;
  let dirReady = false;

  function ensureDir() {
    if (dirReady) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      dirReady = true;
    } catch {}
  }

  function write(level, message, extra) {
    const line = `${new Date().toISOString()} [${settings.agent}] [${level}] ${message}${extra !== undefined ? ` ${safeJson(extra)}` : ''}\n`;
    if (settings.debug) {
      try {
        process.stderr.write(line);
      } catch {}
    }
    ensureDir();
    try {
      try {
        const st = fs.statSync(file);
        if (st.size > 2 * 1024 * 1024) fs.renameSync(file, `${file}.old`);
      } catch {}
      fs.appendFileSync(file, line);
    } catch {}
  }

  return {
    debug(message, extra) {
      if (settings.debug) write('debug', message, extra);
    },
    info(message, extra) {
      write('info', message, extra);
    },
    warn(message, extra) {
      write('warn', message, extra);
    },
    error(message, extra) {
      write('error', message, extra);
    },
  };
}

module.exports = { createLogger };
