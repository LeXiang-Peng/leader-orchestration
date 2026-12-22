'use strict';

const { spawn } = require('child_process');

class McpTestClient {
  constructor({ serverPath, args = [], env = {}, cwd }) {
    this.child = spawn(process.execPath, [serverPath, ...args], {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buf = '';
    this.stderr = '';
    this.notifications = [];
    this.exited = null;
    this.exitWaiters = [];
    this.onNotification = null;

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      this.buf += chunk;
      let idx;
      while ((idx = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, idx).trim();
        this.buf = this.buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          this.stderr += `\n[non-JSON stdout] ${line.slice(0, 300)}`;
          continue;
        }
        if (msg.id !== undefined && msg.method === undefined) {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) {
              entry.reject(Object.assign(new Error(msg.error.message), { code: msg.error.code, data: msg.error.data, rpc: msg.error }));
            } else {
              entry.resolve(msg.result);
            }
          }
        } else {
          this.notifications.push(msg);
          if (this.onNotification) this.onNotification(msg);
        }
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
    this.child.on('exit', (code, signal) => {
      this.exited = { code, signal };
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`server exited (code=${code}, signal=${signal}) before responding to ${entry.method}; stderr tail: ${this.stderr.slice(-800)}`));
      }
      this.pending.clear();
      for (const waiter of this.exitWaiters.splice(0)) waiter(this.exited);
    });
  }

  request(method, params, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, method, timer: null };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (this.pending.get(id) === entry) {
            this.pending.delete(id);
            reject(new Error(`client timeout waiting for ${method} after ${timeoutMs}ms`));
          }
        }, timeoutMs);
      }
      this.pending.set(id, entry);
      try {
        this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) })}\n`);
      } catch (err) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) })}\n`);
  }

  initialize(clientInfo = { name: 'test-client', version: '0.0.1' }, protocolVersion = '2025-11-25') {
    return this.request('initialize', { protocolVersion, capabilities: {}, clientInfo });
  }

  async callTool(name, args = {}, timeoutMs = 30000) {
    return this.request('tools/call', { name, arguments: args }, timeoutMs);
  }

  waitExit(timeoutMs = 8000) {
    if (this.exited) return Promise.resolve(this.exited);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for server exit after ${timeoutMs}ms; stderr tail: ${this.stderr.slice(-500)}`)), timeoutMs);
      this.exitWaiters.push((exited) => {
        clearTimeout(timer);
        resolve(exited);
      });
    });
  }

  async close() {
    try {
      this.child.stdin.end();
    } catch {}
    try {
      await this.waitExit(8000);
    } catch {
      try {
        this.child.kill();
      } catch {}
    }
  }
}

module.exports = { McpTestClient };
