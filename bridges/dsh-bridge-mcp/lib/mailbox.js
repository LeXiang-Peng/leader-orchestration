'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const MAX_BODY_CHARS = 32768;
const MAX_MESSAGES = 400;
const LOCK_STALE_MS = 15000;
const LOCK_WAIT_MS = 8000;
const AGENT_PRUNE_MS = 30 * 24 * 3600 * 1000;

function freshState() {
  return { version: 1, nextMessageId: 1, agents: {}, messages: [] };
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function publicMessage(m) {
  return {
    id: m.id,
    from: m.from,
    to: m.to,
    body: m.body,
    reply_to: m.replyTo === undefined ? null : m.replyTo,
    created_at: m.createdAt,
    read_at: m.readAt || null,
  };
}

function trimMessages(state) {
  while (state.messages.length > MAX_MESSAGES) {
    const idx = state.messages.findIndex((m) => m.readAt);
    state.messages.splice(idx >= 0 ? idx : 0, 1);
  }
}

function pruneAgents(state, nowMs) {
  for (const [name, agent] of Object.entries(state.agents)) {
    const seen = Date.parse(agent.lastSeenAt || '');
    if (Number.isFinite(seen) && nowMs - seen > AGENT_PRUNE_MS) delete state.agents[name];
  }
}

function touchAgentInState(state, name, client, instanceId, nowIso) {
  if (!config.NAME_RE.test(name)) return;
  const existing = state.agents[name];
  if (existing && existing.instanceId === instanceId) {
    existing.lastSeenAt = nowIso;
    existing.pid = process.pid;
    if (client) existing.client = client;
  } else {
    state.agents[name] = {
      name,
      client: client || null,
      pid: process.pid,
      instanceId,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
    };
  }
}

class Mailbox {
  constructor(settings, log) {
    this.settings = settings;
    this.home = settings.home;
    this.file = settings.mailboxFile;
    this.lockDir = settings.lockDir;
    this.log = log;
    this._lastTouch = { instanceId: null, at: 0 };
  }

  ensureHome() {
    fs.mkdirSync(this.home, { recursive: true });
  }

  _acquire() {
    this.ensureHome();
    const deadline = Date.now() + LOCK_WAIT_MS;
    for (;;) {
      try {
        fs.mkdirSync(this.lockDir);
        break;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        try {
          const st = fs.statSync(this.lockDir);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            fs.rmSync(this.lockDir, { recursive: true, force: true });
            continue;
          }
        } catch (e) {
          if (e.code === 'ENOENT') continue;
        }
        if (Date.now() >= deadline) {
          throw new Error(`Mailbox is busy: timed out waiting for lock ${this.lockDir}`);
        }
        config.sleepSync(10 + Math.floor(Math.random() * 25));
      }
    }
    try {
      fs.writeFileSync(
        path.join(this.lockDir, 'owner.json'),
        JSON.stringify({ pid: process.pid, agent: this.settings.agent, at: Date.now() }),
      );
    } catch {}
  }

  _release() {
    try {
      fs.rmSync(this.lockDir, { recursive: true, force: true });
    } catch {}
  }

  _readState() {
    let raw;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return freshState();
      throw err;
    }
    try {
      const state = JSON.parse(raw);
      if (!state || typeof state !== 'object' || !Array.isArray(state.messages) || !state.agents || typeof state.agents !== 'object') {
        throw new Error('unexpected mailbox shape');
      }
      if (!Number.isFinite(state.nextMessageId)) {
        state.nextMessageId = state.messages.reduce((max, m) => Math.max(max, (m && m.id) || 0), 0) + 1;
      }
      return state;
    } catch (err) {
      try {
        fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      } catch {}
      if (this.log) this.log.warn('mailbox.json was corrupt; started a fresh mailbox', { error: err.message });
      return freshState();
    }
  }

  _writeState(state) {
    this.ensureHome();
    config.atomicWriteJson(this.file, state);
  }

  _withState(fn) {
    this._acquire();
    try {
      const state = this._readState();
      const result = fn(state);
      this._writeState(state);
      return result;
    } finally {
      this._release();
    }
  }

  _readStateLocked() {
    this._acquire();
    try {
      return this._readState();
    } finally {
      this._release();
    }
  }

  registerAgent({ name, client, instanceId }) {
    const nowIso = new Date().toISOString();
    return this._withState((state) => {
      touchAgentInState(state, name, client, instanceId, nowIso);
      pruneAgents(state, Date.now());
      return state.agents[name];
    });
  }

  deregisterAgent({ name, instanceId }) {
    try {
      this._withState((state) => {
        const agent = state.agents[name];
        if (agent && agent.instanceId === instanceId) delete state.agents[name];
      });
    } catch {}
  }

  touchAgent({ name, client, instanceId, force = false }) {
    const now = Date.now();
    if (!force && this._lastTouch.instanceId === instanceId && now - this._lastTouch.at < 30000) return;
    try {
      this.registerAgent({ name, client, instanceId });
      this._lastTouch = { instanceId, at: now };
    } catch (err) {
      if (this.log) this.log.warn('failed to refresh agent presence', { error: err.message });
    }
  }

  send({ from, to, body, replyTo, client, instanceId }) {
    if (!config.NAME_RE.test(from || '')) throw new Error(`Invalid sender agent name "${from}"`);
    if (!config.NAME_RE.test(to || '')) {
      throw new Error(`Invalid recipient agent name "${to}". Agent names use letters, digits, "_" or "-" (max 32 chars).`);
    }
    if (typeof body !== 'string' || !body.trim()) throw new Error('message must be a non-empty string');
    if (body.length > MAX_BODY_CHARS) {
      throw new Error(`message is too long (${body.length} chars; max ${MAX_BODY_CHARS})`);
    }
    if (replyTo !== undefined && replyTo !== null && !Number.isInteger(replyTo)) {
      throw new Error('reply_to must be an integer message id');
    }
    const nowIso = new Date().toISOString();
    return this._withState((state) => {
      touchAgentInState(state, from, client, instanceId, nowIso);
      pruneAgents(state, Date.now());
      const agent = state.agents[to];
      const message = {
        id: state.nextMessageId++,
        from,
        to,
        body,
        replyTo: replyTo === undefined ? null : replyTo,
        createdAt: nowIso,
        readAt: null,
      };
      state.messages.push(message);
      trimMessages(state);
      const result = {
        message: publicMessage(message),
        recipient_registered: !!agent,
        recipient_online: !!(agent && pidAlive(agent.pid)),
        known_agents: Object.keys(state.agents).filter((n) => n !== from),
      };
      this._lastTouch = { instanceId, at: Date.now() };
      return result;
    });
  }

  inbox(agent, { unreadOnly = true, markRead = true, limit = 20, from = null } = {}) {
    if (!config.NAME_RE.test(agent || '')) throw new Error(`Invalid agent name "${agent}"`);
    const lim = config.clamp(Math.floor(Number(limit) || 20), 1, 100);
    return this._withState((state) => {
      const matching = state.messages.filter((m) => m.to === agent && (!from || m.from === from));
      const unreadBefore = matching.filter((m) => !m.readAt);
      const pool = unreadOnly ? unreadBefore : matching;
      const selected = pool.slice(0, lim);
      let newlyRead = 0;
      if (markRead) {
        const nowIso = new Date().toISOString();
        for (const m of selected) {
          if (!m.readAt) {
            m.readAt = nowIso;
            newlyRead++;
          }
        }
      }
      return {
        agent,
        messages: selected.map(publicMessage),
        unread_total: unreadBefore.length,
        returned: selected.length,
        unread_remaining: unreadBefore.length - newlyRead,
      };
    });
  }

  peekUnread(agent, from = null) {
    const state = this._readStateLocked();
    return state.messages.some((m) => m.to === agent && !m.readAt && (!from || m.from === from));
  }

  async waitForMessages(agent, { timeoutMs, markRead = true, limit = 20, from = null } = {}) {
    if (!config.NAME_RE.test(agent || '')) throw new Error(`Invalid agent name "${agent}"`);
    const deadline = Date.now() + Math.max(0, timeoutMs);
    for (;;) {
      if (this.peekUnread(agent, from)) {
        const result = this.inbox(agent, { unreadOnly: true, markRead, limit, from });
        return { ...result, timed_out: false };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return { agent, messages: [], unread_total: 0, returned: 0, unread_remaining: 0, timed_out: true };
      }
      await config.delay(Math.min(300, Math.max(20, remaining)));
    }
  }

  async waitForReply({ agent, from, replyTo, timeoutMs }) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    for (;;) {
      const found = this._withState((state) => {
        const msg = state.messages.find((m) => m.to === agent && m.from === from && m.replyTo === replyTo && !m.readAt);
        if (!msg) return null;
        msg.readAt = new Date().toISOString();
        return publicMessage(msg);
      });
      if (found) return found;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      await config.delay(Math.min(300, Math.max(20, remaining)));
    }
  }

  listAgents(selfName) {
    const state = this._readStateLocked();
    const unreadCounts = {};
    for (const m of state.messages) {
      if (!m.readAt) unreadCounts[m.to] = (unreadCounts[m.to] || 0) + 1;
    }
    const agents = Object.values(state.agents)
      .map((a) => ({
        name: a.name,
        online: pidAlive(a.pid),
        pid: a.pid,
        client: a.client || null,
        first_seen_at: a.firstSeenAt || null,
        last_seen_at: a.lastSeenAt || null,
        unread: unreadCounts[a.name] || 0,
        is_self: a.name === selfName,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      agents,
      unread_by_agent: unreadCounts,
      total_messages: state.messages.length,
      next_message_id: state.nextMessageId,
    };
  }

  stats() {
    const state = this._readStateLocked();
    let unread = 0;
    for (const m of state.messages) if (!m.readAt) unread++;
    let fileBytes = null;
    try {
      fileBytes = fs.statSync(this.file).size;
    } catch {}
    return {
      file: this.file,
      total_messages: state.messages.length,
      unread_messages: unread,
      max_message_id: state.nextMessageId - 1,
      registered_agents: Object.keys(state.agents),
      file_bytes: fileBytes,
      limits: { max_body_chars: MAX_BODY_CHARS, max_messages_kept: MAX_MESSAGES },
    };
  }
}

module.exports = { Mailbox, publicMessage, pidAlive, MAX_BODY_CHARS, MAX_MESSAGES, newInstanceId: () => crypto.randomUUID() };
