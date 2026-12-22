'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const config = require('./config');

const MAX_PROMPT_CHARS = 400000;
const MAX_ANSWER_CHARS = 400000;
const MAX_THOUGHTS_CHARS = 200000;
const MAX_ERROR_CHARS = 4000;

class UserError extends Error {}

class RpcError extends Error {
  constructor(method, error) {
    const detail = error && typeof error === 'object' ? error.message || JSON.stringify(error) : String(error);
    super(`${method} failed: ${detail}`);
    this.name = 'RpcError';
    this.method = method;
    this.code = error && error.code;
    this.data = error && error.data;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function previewTitle(text, max = 90) {
  const first = String(text || '').trim().split(/\r?\n/).find((l) => l.trim()) || '';
  const clean = first.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function cleanError(err) {
  const raw = err && err.message ? err.message : String(err);
  return raw.length > MAX_ERROR_CHARS ? `${raw.slice(0, MAX_ERROR_CHARS)}…` : raw;
}

function flattenOptionValues(option) {
  const out = [];
  for (const item of option.options || []) {
    if (item && Array.isArray(item.options)) {
      for (const v of item.options) out.push({ ...v, group: item.group || item.name || null });
    } else if (item) {
      out.push(item);
    }
  }
  return out;
}

function resolveOptionValue(option, input) {
  const values = flattenOptionValues(option);
  const exact = values.find((v) => v.value === input);
  if (exact) return exact.value;
  const lower = String(input).toLowerCase();
  const byName = values.find((v) => typeof v.name === 'string' && v.name.toLowerCase() === lower);
  if (byName) return byName.value;
  const byGroupName = values.find((v) => v.group && typeof v.name === 'string' && `${v.group}/${v.name}`.toLowerCase() === lower);
  if (byGroupName) return byGroupName.value;
  const byTupleTail = values.find((v) => {
    try {
      const arr = JSON.parse(v.value);
      return Array.isArray(arr) && typeof arr[arr.length - 1] === 'string' && arr[arr.length - 1].toLowerCase() === lower;
    } catch {
      return false;
    }
  });
  if (byTupleTail) return byTupleTail.value;
  const available = values.map((v) => `${v.name}${v.group ? ` [${v.group}]` : ''}`).join(', ');
  throw new UserError(`Invalid value "${input}" for config option "${option.id}". Available: ${available}`);
}

function summarizeConfigOptions(configOptions) {
  if (!Array.isArray(configOptions)) return [];
  return configOptions.map((opt) => {
    if (!opt || typeof opt !== 'object') return opt;
    const values = flattenOptionValues(opt);
    const current = values.find((v) => v.value === opt.currentValue);
    return {
      id: opt.id,
      name: opt.name,
      current_value: opt.currentValue,
      current_name: current ? current.name : null,
      values: values.map((v) => ({ name: v.name, value: v.value, ...(v.group ? { group: v.group } : {}) })),
    };
  });
}

function readSessionsFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed.sessions === 'object' && parsed.sessions !== null) {
      const out = {};
      for (const [id, rec] of Object.entries(parsed.sessions)) {
        if (rec && typeof rec === 'object' && rec.cwd) out[id] = rec;
      }
      return out;
    }
  } catch {}
  return {};
}

class AcpClient {
  constructor({ command, args, log, onUpdate, onPermission, onExit }) {
    this.command = command;
    this.args = args;
    this.log = log;
    this.onUpdate = onUpdate;
    this.onPermission = onPermission;
    this.onExit = onExit;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stderrTail = [];
    this.exited = false;
    this._buf = '';
  }

  get alive() {
    return !!this.child && !this.exited;
  }

  get pid() {
    return this.child ? this.child.pid : null;
  }

  start() {
    const child = spawn(this.command, this.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this._onStdout(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      const text = String(chunk);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) this.stderrTail.push(line.slice(0, 500));
      }
      while (this.stderrTail.length > 80) this.stderrTail.shift();
      this.log.debug('acp stderr', { text: text.trim().slice(0, 400) });
    });
    child.stdin.on('error', (err) => this.log.debug('acp stdin error', { error: err.message }));
    child.on('error', (err) => this._handleExit(null, null, err));
    child.on('exit', (code, signal) => this._handleExit(code, signal, null));
  }

  _onStdout(chunk) {
    this._buf += chunk;
    if (this._buf.length > 64 * 1024 * 1024) {
      this.log.warn('acp stdout buffer overflow; dropping buffered output');
      this._buf = '';
      return;
    }
    let idx;
    while ((idx = this._buf.indexOf('\n')) >= 0) {
      const line = this._buf.slice(0, idx).replace(/\r$/, '').trim();
      this._buf = this._buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        this.log.warn('acp stdout produced a non-JSON line', { line: line.slice(0, 300) });
        continue;
      }
      this._handleMessage(msg);
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const hasId = msg.id !== undefined && msg.id !== null;
    const hasMethod = typeof msg.method === 'string';
    if (hasId && !hasMethod) {
      const entry = this.pending.get(msg.id);
      if (!entry) {
        this.log.debug('acp unmatched response', { id: msg.id });
        return;
      }
      this.pending.delete(msg.id);
      if (entry.timer) clearTimeout(entry.timer);
      if (msg.error) entry.reject(new RpcError(entry.method, msg.error));
      else entry.resolve(msg.result);
      return;
    }
    if (hasId && hasMethod) {
      this._handleServerRequest(msg).then(
        (result) => this._safeWrite({ jsonrpc: '2.0', id: msg.id, result }),
        (err) => this._safeWrite({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: Number.isInteger(err && err.code) ? err.code : -32603, message: (err && err.message) || 'Internal error' },
        }),
      );
      return;
    }
    if (hasMethod) this._handleNotification(msg);
  }

  async _handleServerRequest(msg) {
    if (msg.method === 'session/request_permission') {
      const outcome = await this.onPermission(msg.params || {});
      return { outcome };
    }
    const err = new Error(`Method not supported by dsh-bridge ACP client: ${msg.method}`);
    err.code = -32601;
    throw err;
  }

  _handleNotification(msg) {
    if (msg.method === 'session/update') {
      try {
        this.onUpdate(msg.params || {});
      } catch (err) {
        this.log.warn('onUpdate handler failed', { error: cleanError(err) });
      }
      return;
    }
    this.log.debug('acp notification ignored', { method: msg.method });
  }

  _safeWrite(obj) {
    try {
      this._write(obj);
    } catch (err) {
      this.log.debug('acp write failed', { error: err.message });
    }
  }

  _write(obj) {
    const child = this.child;
    if (!child || this.exited || !child.stdin || child.stdin.destroyed) {
      throw new Error('ACP worker is not running');
    }
    child.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  request(method, params, timeoutMs = 0) {
    if (!this.alive) return Promise.reject(new Error('ACP worker is not running'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, method, timer: null };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (this.pending.get(id) === entry) {
            this.pending.delete(id);
            reject(new Error(`ACP request "${method}" timed out after ${Math.round(timeoutMs / 1000)}s`));
          }
        }, timeoutMs);
      }
      this.pending.set(id, entry);
      try {
        this._write({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        if (entry.timer) clearTimeout(entry.timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    this._write({ jsonrpc: '2.0', method, params });
  }

  _handleExit(code, signal, spawnError) {
    if (this.exited) return;
    this.exited = true;
    const tail = this.stderrTail.slice(-15).join('\n');
    let message;
    if (spawnError) {
      message = `Failed to start ACP worker "${this.command}": ${spawnError.message}`;
    } else {
      message = `ACP worker exited (code=${code}, signal=${signal})${tail ? `\nRecent stderr:\n${tail}` : ''}`;
    }
    const err = new Error(message);
    err.code = 'ACP_EXITED';
    err.stderrTail = tail;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const entry of pending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(err);
    }
    try {
      if (this.onExit) this.onExit(err);
    } catch (e) {
      this.log.warn('onExit handler failed', { error: cleanError(e) });
    }
  }

  async stop(timeoutMs = 4000) {
    const child = this.child;
    if (!child || this.exited) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        finish();
      }, timeoutMs);
      child.once('exit', finish);
      try {
        child.stdin.end();
      } catch {
        try {
          child.kill();
        } catch {}
        finish();
      }
    });
  }
}

class DshService {
  constructor({ settings, log }) {
    this.settings = settings;
    this.log = log;
    this.client = null;
    this.readyPromise = null;
    this.initialized = false;
    this.initResult = null;
    this.sessions = new Map();
    this.activeSessionIds = new Set();
    this.jobs = new Map();
    this.jobSeq = 0;
    this.activeOps = 0;
    this.lastActivityAt = Date.now();
    this.idleTimer = null;
    this.shuttingDown = false;
    this.storedSessions = readSessionsFile(settings.sessionsFile);
  }

  get isRunning() {
    return !!this.client && this.client.alive && this.initialized;
  }

  _beginOp() {
    this.activeOps++;
    this.lastActivityAt = Date.now();
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  _endOp() {
    this.activeOps = Math.max(0, this.activeOps - 1);
    this.lastActivityAt = Date.now();
    if (this.activeOps === 0) this._armIdleTimer();
  }

  _armIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (!this.isRunning || this.activeOps > 0 || this._runningJobCount() > 0 || this.shuttingDown) return;
    const delay = Math.max(50, this.settings.idleShutdownMs - (Date.now() - this.lastActivityAt));
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this._idleCheck().catch((err) => this.log.warn('idle check failed', { error: cleanError(err) }));
    }, delay);
    if (this.idleTimer.unref) this.idleTimer.unref();
  }

  async _idleCheck() {
    if (!this.isRunning || this.activeOps > 0 || this._runningJobCount() > 0 || this.shuttingDown) return;
    const idleFor = Date.now() - this.lastActivityAt;
    if (idleFor < this.settings.idleShutdownMs) {
      this._armIdleTimer();
      return;
    }
    this.log.info('shutting down idle dsh ACP worker', { idle_ms: idleFor });
    await this._stopWorker('idle');
  }

  async ensureClient() {
    if (this.shuttingDown) throw new Error('dsh-bridge is shutting down');
    if (this.isRunning) return this.client;
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this._startClient().finally(() => {
      this.readyPromise = null;
    });
    return this.readyPromise;
  }

  async _startClient() {
    const cmd = config.resolveDshCommand();
    if (!cmd.found) {
      throw new Error(
        'Cannot locate the DeepSeek Harness entry (lib/bin.js). Install @deepseek-ai/dsh globally, or set DSH_BRIDGE_DSH_BIN to the absolute path of @deepseek-ai/dsh/lib/bin.js.',
      );
    }
    this.log.info('starting dsh ACP worker', { command: cmd.command, args: cmd.args });
    let client;
    client = new AcpClient({
      command: cmd.command,
      args: cmd.args,
      log: this.log,
      onUpdate: (params) => this._onUpdate(params),
      onPermission: (params) => this._onPermission(params),
      onExit: (err) => this._onClientExit(client, err),
    });
    client.start();
    this.client = client;
    try {
      const init = await client.request(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
          clientInfo: { name: config.SERVER_NAME, version: config.VERSION },
        },
        60000,
      );
      if (this.client !== client) throw new Error('ACP worker exited during initialize');
      this.initialized = true;
      this.initResult = init || null;
      this.log.info('dsh ACP worker initialized', {
        agent_info: init && init.agentInfo,
        protocol_version: init && init.protocolVersion,
        pid: client.pid,
      });
    } catch (err) {
      if (this.client === client) {
        this.client = null;
        this.initialized = false;
        this.initResult = null;
      }
      try {
        await client.stop(1500);
      } catch {}
      throw new Error(`Failed to initialize dsh ACP worker: ${cleanError(err)}`);
    }
    return client;
  }

  _onClientExit(client, err) {
    if (this.client !== client) return;
    this.client = null;
    this.initialized = false;
    this.initResult = null;
    this.activeSessionIds.clear();
    const shuttingDown = this.shuttingDown;
    this.log.warn('dsh ACP worker exited', { shutting_down: shuttingDown, error: cleanError(err) });
    for (const job of this.jobs.values()) {
      if (job.status !== 'running') continue;
      if (job.cancelled) {
        this._settleJob(job, { status: 'cancelled', stopReason: 'cancelled' });
      } else {
        this._settleJob(job, {
          status: 'error',
          error: shuttingDown ? 'Dsh ACP worker shut down before the prompt finished' : cleanError(err),
        });
      }
    }
    this._armIdleTimer();
  }

  _findRunningJob(sessionId) {
    for (const job of this.jobs.values()) {
      if (job.status === 'running' && job.sessionId === sessionId) return job;
    }
    return null;
  }

  _runningJobCount() {
    let n = 0;
    for (const job of this.jobs.values()) if (job.status === 'running') n++;
    return n;
  }

  _onUpdate(params) {
    const sessionId = params.sessionId;
    const update = params.update;
    if (!sessionId || !update || typeof update !== 'object') return;
    const session = this.sessions.get(sessionId);
    const job = this._findRunningJob(sessionId);
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const text = update.content && typeof update.content.text === 'string' ? update.content.text : '';
        if (text && job && job.status === 'running' && job.answer.length < MAX_ANSWER_CHARS) {
          job.answer += text;
        }
        break;
      }
      case 'agent_thought_chunk': {
        const text = update.content && typeof update.content.text === 'string' ? update.content.text : '';
        if (text && job && job.status === 'running') {
          if (job.thoughts.length < MAX_THOUGHTS_CHARS) job.thoughts += text;
          else job.thoughtsTruncated = true;
        }
        break;
      }
      case 'tool_call': {
        if (job && job.status === 'running') this._upsertTool(job, update);
        break;
      }
      case 'tool_call_update': {
        if (job && job.status === 'running') this._upsertTool(job, update);
        break;
      }
      case 'plan': {
        if (job && job.status === 'running') {
          job.plan = (Array.isArray(update.entries) ? update.entries : []).map((e) => ({
            content: e && e.content,
            status: e && e.status,
            priority: e && e.priority,
          }));
        }
        break;
      }
      case 'usage_update': {
        if (job && job.status === 'running') {
          const usage = {};
          if (typeof update.used === 'number') usage.used = update.used;
          if (typeof update.size === 'number') usage.size = update.size;
          if (update.cost && typeof update.cost === 'object') usage.cost = update.cost;
          job.liveUsage = usage;
        }
        break;
      }
      case 'config_option_update': {
        const options = update.configOptions || update.options;
        if (session && Array.isArray(options)) session.configOptions = options;
        break;
      }
      case 'current_mode_update': {
        if (session && update.currentModeId) session.currentMode = update.currentModeId;
        break;
      }
      case 'user_message_chunk':
      case 'available_commands_update':
        break;
      default:
        this.log.debug('unhandled session update type', { type: update.sessionUpdate });
    }
  }

  _upsertTool(job, update) {
    const toolCallId = update.toolCallId;
    if (!toolCallId) return;
    let entry = job.tools.find((t) => t.toolCallId === toolCallId);
    if (!entry) {
      entry = { toolCallId, title: null, kind: null, status: null };
      job.tools.push(entry);
    }
    if (update.title !== undefined) entry.title = update.title;
    if (update.kind !== undefined) entry.kind = update.kind;
    if (update.status !== undefined) entry.status = update.status;
  }

  _onPermission(params) {
    const sessionId = params.sessionId;
    const toolCall = params.toolCall || {};
    const options = Array.isArray(params.options) ? params.options : [];
    const job = this._findRunningJob(sessionId);
    const policy = job ? job.permissionPolicy : 'allow_once';
    let chosen = null;
    if (policy === 'reject') {
      chosen = options.find((o) => o.kind === 'reject_once') || options.find((o) => String(o.kind).startsWith('reject'));
    } else if (policy === 'allow_always') {
      chosen = options.find((o) => o.kind === 'allow_always') || options.find((o) => o.kind === 'allow_once') || options.find((o) => String(o.kind).startsWith('allow'));
    } else {
      chosen = options.find((o) => o.kind === 'allow_once') || options.find((o) => o.kind === 'allow_always') || options.find((o) => String(o.kind).startsWith('allow'));
    }
    const record = {
      tool_call_id: toolCall.toolCallId || null,
      title: toolCall.title || null,
      kind: toolCall.kind || null,
      available: options.map((o) => o.kind),
      decision: chosen ? chosen.kind : 'cancelled',
      approved: !!chosen && String(chosen.kind).startsWith('allow'),
    };
    if (job) job.permissions.push(record);
    this.log.info('permission request handled', { session_id: sessionId, decision: record.decision, title: record.title });
    return chosen ? { outcome: 'selected', optionId: chosen.optionId } : { outcome: 'cancelled' };
  }

  _validateCwd(cwd) {
    if (typeof cwd !== 'string' || !cwd.trim()) throw new UserError('cwd must be a non-empty absolute path');
    if (!path.isAbsolute(cwd)) throw new UserError(`cwd must be an absolute path (got "${cwd}")`);
    const resolved = path.resolve(cwd);
    let st;
    try {
      st = fs.statSync(resolved);
    } catch {
      throw new UserError(`cwd does not exist: ${resolved}`);
    }
    if (!st.isDirectory()) throw new UserError(`cwd is not a directory: ${resolved}`);
    return resolved;
  }

  _persistSession(session) {
    const now = nowIso();
    const record = {
      sessionId: session.sessionId,
      cwd: session.cwd,
      title: session.title || null,
      createdAt: session.createdAt || now,
      lastUsedAt: now,
    };
    this.storedSessions[session.sessionId] = record;
    try {
      const onDisk = readSessionsFile(this.settings.sessionsFile);
      const merged = { ...onDisk, ...this.storedSessions };
      this.storedSessions = merged;
      config.atomicWriteJson(this.settings.sessionsFile, { version: 1, sessions: merged });
    } catch (err) {
      this.log.warn('failed to persist session registry', { error: cleanError(err) });
    }
  }

  _storedSession(sessionId) {
    if (this.storedSessions[sessionId]) return this.storedSessions[sessionId];
    const onDisk = readSessionsFile(this.settings.sessionsFile);
    if (onDisk[sessionId]) {
      this.storedSessions[sessionId] = onDisk[sessionId];
      return onDisk[sessionId];
    }
    return null;
  }

  _toSessionRecord(session) {
    const stored = this._storedSession(session.sessionId);
    return {
      session_id: session.sessionId,
      cwd: session.cwd,
      title: session.title || (stored && stored.title) || null,
      created_at: session.createdAt || (stored && stored.createdAt) || null,
      last_used_at: session.lastUsedAt || null,
      busy: !!session.busyJobId,
      busy_job_id: session.busyJobId || null,
    };
  }

  async _listAllSessions(cwd, maxItems) {
    const client = await this.ensureClient();
    const collected = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const params = {};
      if (cwd) params.cwd = cwd;
      if (cursor) params.cursor = cursor;
      const res = await client.request('session/list', params, 30000);
      const sessions = res && Array.isArray(res.sessions) ? res.sessions : [];
      collected.push(...sessions);
      cursor = res && res.nextCursor;
      if (!cursor || collected.length >= maxItems) break;
    }
    return collected;
  }

  async listSessions({ cwd, limit = 20 } = {}) {
    this._beginOp();
    try {
      let cwdFilter = null;
      if (cwd !== undefined && cwd !== null && cwd !== '') cwdFilter = this._validateCwd(cwd);
      const lim = config.clamp(Math.floor(Number(limit) || 20), 1, 100);
      const listed = await this._listAllSessions(cwdFilter, lim);
      const sessions = listed.slice(0, lim).map((s) => {
        const local = this.sessions.get(s.sessionId) || this._storedSession(s.sessionId);
        return {
          session_id: s.sessionId,
          cwd: s.cwd,
          title: s.title || (local && local.title) || null,
          updated_at: s.updatedAt || (local && local.lastUsedAt) || null,
          active: this.activeSessionIds.has(s.sessionId),
        };
      });
      const activeSessions = [...this.activeSessionIds]
        .map((id) => this.sessions.get(id))
        .filter((s) => s && (!cwdFilter || s.cwd === cwdFilter))
        .map((s) => this._toSessionRecord(s));
      return { sessions, active_sessions: activeSessions, cwd_filter: cwdFilter, limit: lim };
    } finally {
      this._endOp();
    }
  }

  async _applyConfigOptions(client, session, wanted) {
    for (const { id, value } of wanted) {
      if (value === undefined || value === null || value === '') continue;
      const options = Array.isArray(session.configOptions) ? session.configOptions : [];
      const option = options.find((o) => o && o.id === id);
      let resolved;
      if (option) {
        resolved = resolveOptionValue(option, String(value));
        if (resolved === option.currentValue) continue;
      } else if (options.length === 0) {
        resolved = String(value);
      } else {
        throw new UserError(
          `Session ${session.sessionId} does not expose config option "${id}". Available options: ${options.map((o) => o.id).join(', ') || 'none'}`,
        );
      }
      const res = await client.request('session/set_config_option', { sessionId: session.sessionId, configId: id, value: resolved }, 30000);
      if (res && Array.isArray(res.configOptions)) session.configOptions = res.configOptions;
      else if (option) option.currentValue = resolved;
      this.log.info('session config option set', { session_id: session.sessionId, config_id: id, value: resolved });
    }
  }

  async _createSession({ cwd, title }) {
    const client = await this.ensureClient();
    const res = await client.request('session/new', { cwd, mcpServers: [] }, 60000);
    if (!res || !res.sessionId) throw new Error('dsh returned no sessionId from session/new');
    const now = nowIso();
    const session = {
      sessionId: res.sessionId,
      cwd,
      title: title || null,
      configOptions: Array.isArray(res.configOptions) ? res.configOptions : [],
      createdAt: now,
      lastUsedAt: now,
      busyJobId: null,
    };
    this.sessions.set(session.sessionId, session);
    this.activeSessionIds.add(session.sessionId);
    this._persistSession(session);
    this.log.info('dsh session created', { session_id: session.sessionId, cwd });
    return session;
  }

  async _resumeSession(sessionId, cwdHint) {
    const client = await this.ensureClient();
    if (this.activeSessionIds.has(sessionId)) {
      const active = this.sessions.get(sessionId);
      if (active) return active;
    }
    const stored = this.sessions.get(sessionId) || this._storedSession(sessionId);
    let cwd = stored && stored.cwd;
    if (!cwd) {
      try {
        const filter = cwdHint && path.isAbsolute(cwdHint) ? path.resolve(cwdHint) : undefined;
        const listed = await this._listAllSessions(filter, 500);
        const found = listed.find((s) => s.sessionId === sessionId) || (await this._listAllSessions(undefined, 500)).find((s) => s.sessionId === sessionId);
        if (found && found.cwd) cwd = found.cwd;
      } catch (err) {
        this.log.debug('session lookup via session/list failed', { error: cleanError(err) });
      }
    }
    if (!cwd) cwd = cwdHint;
    if (!cwd) {
      throw new UserError(
        `Unknown session_id "${sessionId}": it is not in the local session registry and was not found by list_dsh_sessions. Pass cwd together with session_id to resume it, or omit session_id to start a new session.`,
      );
    }
    const resolvedCwd = this._validateCwd(cwd);
    const res = await client.request('session/resume', { sessionId, cwd: resolvedCwd, mcpServers: [] }, 60000);
    const now = nowIso();
    const session = this.sessions.get(sessionId) || {
      sessionId,
      cwd: resolvedCwd,
      title: (stored && stored.title) || null,
      createdAt: (stored && stored.createdAt) || now,
      lastUsedAt: now,
      busyJobId: null,
    };
    session.cwd = resolvedCwd;
    session.configOptions = res && Array.isArray(res.configOptions) ? res.configOptions : session.configOptions || [];
    session.lastUsedAt = now;
    this.sessions.set(sessionId, session);
    this.activeSessionIds.add(sessionId);
    this._persistSession(session);
    this.log.info('dsh session resumed', { session_id: sessionId, cwd: resolvedCwd });
    return session;
  }

  async askDsh({ prompt, cwd, session_id, model, reasoning_effort, wait = true, timeout_seconds = 600, approve_permissions = true }) {
    this._beginOp();
    try {
      if (this.shuttingDown) throw new UserError('dsh-bridge is shutting down');
      if (typeof prompt !== 'string' || !prompt.trim()) throw new UserError('prompt must be a non-empty string');
      if (prompt.length > MAX_PROMPT_CHARS) throw new UserError(`prompt is too long (${prompt.length} chars; max ${MAX_PROMPT_CHARS})`);
      if (session_id !== undefined && session_id !== null && typeof session_id !== 'string') throw new UserError('session_id must be a string');
      const running = this._runningJobCount();
      if (running >= this.settings.maxConcurrentPrompts) {
        throw new UserError(
          `Too many concurrent dsh prompts (${running}/${this.settings.maxConcurrentPrompts}). Wait with dsh_result or stop one with dsh_cancel first.`,
        );
      }
      const client = await this.ensureClient();
      let session;
      if (session_id) {
        session = this.activeSessionIds.has(session_id) && this.sessions.get(session_id)
          ? this.sessions.get(session_id)
          : await this._resumeSession(session_id, cwd);
      } else {
        const dir = this._validateCwd(cwd || process.cwd());
        session = await this._createSession({ cwd: dir, title: previewTitle(prompt) });
      }
      this._assertSessionIdle(session);
      await this._applyConfigOptions(client, session, [
        { id: 'model', value: model },
        { id: 'reasoning_effort', value: reasoning_effort },
      ]);
      this._assertSessionIdle(session);
      if (this.client !== client) throw new Error('ACP worker exited before the prompt could start');
      const job = this._createJob({ session, prompt, approvePermissions: approve_permissions !== false });
      if (wait === false) return { job };
      const waitMs = config.clamp(Math.round(Number(timeout_seconds === undefined || timeout_seconds === null ? 600 : timeout_seconds) * 1000) || 600000, 1000, 3600 * 1000);
      await this._waitJob(job, waitMs);
      return { job };
    } finally {
      this._endOp();
    }
  }

  _assertSessionIdle(session) {
    if (!session.busyJobId) return;
    const busyJob = this.jobs.get(session.busyJobId);
    const elapsed = busyJob ? Math.round((Date.now() - busyJob.startedAt) / 1000) : null;
    throw new UserError(
      `Session ${session.sessionId} is already running job ${session.busyJobId}${elapsed !== null ? ` (${elapsed}s elapsed)` : ''}. ` +
        `Wait for it with dsh_result(job_id="${session.busyJobId}"), stop it with dsh_cancel(job_id="${session.busyJobId}"), or omit session_id to start a separate session.`,
    );
  }

  _createJob({ session, prompt, approvePermissions }) {
    const job = {
      id: `job_${Date.now().toString(36)}_${(++this.jobSeq).toString(36)}${crypto.randomBytes(2).toString('hex')}`,
      sessionId: session.sessionId,
      cwd: session.cwd,
      promptPreview: previewTitle(prompt, 120),
      status: 'running',
      createdAt: nowIso(),
      startedAt: Date.now(),
      finishedAt: null,
      answer: '',
      thoughts: '',
      thoughtsTruncated: false,
      tools: [],
      permissions: [],
      plan: null,
      usage: null,
      liveUsage: null,
      stopReason: null,
      error: null,
      permissionPolicy: approvePermissions ? 'allow_once' : 'reject',
      waiters: [],
      cancelled: false,
    };
    this.jobs.set(job.id, job);
    session.busyJobId = job.id;
    session.lastUsedAt = nowIso();
    this._pruneJobs();
    const client = this.client;
    this.log.info('dsh prompt started', { job_id: job.id, session_id: session.sessionId, cwd: session.cwd, prompt_chars: prompt.length });
    client
      .request('session/prompt', { sessionId: session.sessionId, prompt: [{ type: 'text', text: prompt }] }, 0)
      .then((res) => {
        const stopReason = (res && res.stopReason) || 'end_turn';
        if (stopReason === 'cancelled' || job.cancelled) {
          this._settleJob(job, { status: 'cancelled', stopReason: 'cancelled', usage: res && res.usage });
        } else {
          this._settleJob(job, { status: 'completed', stopReason, usage: res && res.usage });
        }
      })
      .catch((err) => {
        if (job.cancelled && job.status === 'running') {
          this._settleJob(job, { status: 'cancelled', stopReason: 'cancelled' });
        } else {
          this._settleJob(job, { status: 'error', error: cleanError(err) });
        }
      });
    return job;
  }

  _settleJob(job, { status, stopReason = null, error = null, usage = null }) {
    if (job.status !== 'running') return;
    job.status = status;
    job.stopReason = stopReason;
    job.error = error || null;
    job.finishedAt = Date.now();
    if (usage) job.usage = usage;
    else if (job.liveUsage) job.usage = job.liveUsage;
    const session = this.sessions.get(job.sessionId);
    if (session && session.busyJobId === job.id) session.busyJobId = null;
    if (session) {
      session.lastUsedAt = nowIso();
      this._persistSession(session);
    }
    const waiters = job.waiters.splice(0);
    for (const resolve of waiters) {
      try {
        resolve();
      } catch {}
    }
    this.log.info('dsh prompt settled', {
      job_id: job.id,
      session_id: job.sessionId,
      status: job.status,
      stop_reason: job.stopReason,
      elapsed_ms: job.finishedAt - job.startedAt,
      tools: job.tools.length,
      answer_chars: job.answer.length,
      error: job.error ? job.error.slice(0, 300) : undefined,
    });
    this._armIdleTimer();
  }

  _pruneJobs() {
    const finished = [...this.jobs.values()].filter((j) => j.status !== 'running');
    if (finished.length <= this.settings.keepJobs) return;
    finished.sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0));
    for (const job of finished.slice(0, finished.length - this.settings.keepJobs)) this.jobs.delete(job.id);
  }

  _waitJob(job, ms) {
    if (job.status !== 'running' || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const idx = job.waiters.indexOf(done);
        if (idx >= 0) job.waiters.splice(idx, 1);
        resolve();
      };
      const timer = setTimeout(done, ms);
      job.waiters.push(done);
    });
  }

  _sessionConfig(sessionId) {
    const session = this.sessions.get(sessionId);
    return session ? summarizeConfigOptions(session.configOptions) : [];
  }

  jobResult(job, { includeThoughts = false } = {}) {
    const configSummary = {};
    for (const opt of this._sessionConfig(job.sessionId)) {
      if (opt && opt.id) configSummary[opt.id] = opt.current_name ? `${opt.current_name}` : opt.current_value;
    }
    const result = {
      job_id: job.id,
      status: job.status,
      session_id: job.sessionId,
      cwd: job.cwd,
      stop_reason: job.stopReason,
      answer: job.answer,
      elapsed_ms: (job.finishedAt || Date.now()) - job.startedAt,
      tools: job.tools.map((t) => ({
        tool_call_id: t.toolCallId,
        title: t.title,
        kind: t.kind,
        status: t.status,
      })),
      permissions: job.permissions,
      usage: job.usage || null,
      plan: job.plan || undefined,
      session_config: configSummary,
      config_options: this._sessionConfig(job.sessionId),
      error: job.error || null,
    };
    if (job.status === 'running') {
      result.elapsed_ms = Date.now() - job.startedAt;
      result.partial_answer = job.answer;
      result.started_at = job.createdAt;
    }
    if (includeThoughts) {
      result.thoughts = job.thoughts;
      result.thoughts_truncated = job.thoughtsTruncated;
    }
    return result;
  }

  async getJobResult(job_id, { wait_seconds = 0, include_thoughts = false } = {}) {
    this._beginOp();
    try {
      if (typeof job_id !== 'string' || !job_id.trim()) throw new UserError('job_id must be a non-empty string');
      const job = this.jobs.get(job_id);
      if (!job) {
        throw new UserError(`Unknown or expired job_id "${job_id}". This id may belong to another dsh-bridge instance, or the job has been pruned from memory.`);
      }
      const waitMs = config.clamp(Math.round((Number(wait_seconds) || 0) * 1000), 0, 300000);
      if (job.status === 'running' && waitMs > 0) await this._waitJob(job, waitMs);
      return { job, result: this.jobResult(job, { includeThoughts: include_thoughts === true }) };
    } finally {
      this._endOp();
    }
  }

  async cancel({ job_id, session_id } = {}) {
    this._beginOp();
    try {
      let job = null;
      if (job_id !== undefined && job_id !== null && job_id !== '') {
        if (typeof job_id !== 'string') throw new UserError('job_id must be a string');
        job = this.jobs.get(job_id) || null;
        if (!job) throw new UserError(`Unknown or expired job_id "${job_id}".`);
      } else if (session_id !== undefined && session_id !== null && session_id !== '') {
        if (typeof session_id !== 'string') throw new UserError('session_id must be a string');
        job = this._findRunningJob(session_id);
        if (!job) throw new UserError(`No running prompt for session "${session_id}".`);
      } else {
        throw new UserError('Provide job_id or session_id.');
      }
      if (job.status !== 'running') {
        return { job_id: job.id, session_id: job.sessionId, cancelled: false, already_finished: true, status: job.status, stop_reason: job.stopReason };
      }
      if (!this.isRunning || !this.client) {
        this._settleJob(job, { status: 'error', error: 'ACP worker is not running' });
        return { job_id: job.id, session_id: job.sessionId, cancelled: false, status: job.status, stop_reason: null, error: job.error };
      }
      job.cancelled = true;
      try {
        this.client.notify('session/cancel', { sessionId: job.sessionId });
      } catch (err) {
        throw new Error(`Failed to send session/cancel: ${cleanError(err)}`);
      }
      this.log.info('dsh cancel requested', { job_id: job.id, session_id: job.sessionId });
      await this._waitJob(job, 5000);
      return {
        job_id: job.id,
        session_id: job.sessionId,
        cancelled: job.status === 'cancelled' || job.cancelled,
        status: job.status,
        stop_reason: job.stopReason,
        still_running: job.status === 'running',
        elapsed_ms: (job.finishedAt || Date.now()) - job.startedAt,
      };
    } finally {
      this._endOp();
    }
  }

  async _stopWorker(reason) {
    const client = this.client;
    if (!client) return;
    this.log.info('stopping dsh ACP worker', { reason, active_sessions: this.activeSessionIds.size });
    if (client.alive && this.activeSessionIds.size > 0) {
      const ids = [...this.activeSessionIds];
      await Promise.all(
        ids.map((id) =>
          client.request('session/close', { sessionId: id }, 5000).catch((err) => {
            this.log.warn('session/close failed', { session_id: id, error: cleanError(err) });
          }),
        ),
      );
    }
    this.activeSessionIds.clear();
    for (const session of this.sessions.values()) session.busyJobId = null;
    this.client = null;
    this.initialized = false;
    this.initResult = null;
    await client.stop(4000);
  }

  async shutdown() {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    for (const job of this.jobs.values()) {
      if (job.status === 'running') this._settleJob(job, { status: 'error', error: 'dsh-bridge is shutting down' });
    }
    try {
      await this._stopWorker('shutdown');
    } catch (err) {
      this.log.warn('error while stopping ACP worker', { error: cleanError(err) });
    }
  }

  status() {
    const cmd = config.resolveDshCommand();
    const runningJobs = [...this.jobs.values()].filter((j) => j.status === 'running');
    return {
      dsh_installed: cmd.found,
      dsh_profile: cmd.profile,
      worker_running: this.isRunning,
      worker_pid: this.client ? this.client.pid : null,
      agent_info: this.initResult ? this.initResult.agentInfo || null : null,
      acp_protocol_version: this.initResult ? this.initResult.protocolVersion : null,
      active_sessions: [...this.activeSessionIds]
        .map((id) => this.sessions.get(id))
        .filter(Boolean)
        .map((s) => this._toSessionRecord(s)),
      known_sessions: Object.keys(this.storedSessions).length,
      running_jobs: runningJobs.map((j) => ({
        job_id: j.id,
        session_id: j.sessionId,
        elapsed_ms: Date.now() - j.startedAt,
        prompt_preview: j.promptPreview,
      })),
      idle_shutdown_seconds: Math.round(this.settings.idleShutdownMs / 1000),
      max_concurrent_prompts: this.settings.maxConcurrentPrompts,
      last_activity_at: new Date(this.lastActivityAt).toISOString(),
    };
  }
}

module.exports = { DshService, AcpClient, UserError, RpcError, resolveOptionValue, flattenOptionValues, summarizeConfigOptions, previewTitle };
