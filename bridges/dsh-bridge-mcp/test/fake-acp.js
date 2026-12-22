#!/usr/bin/env node
'use strict';

// Minimal ACP stdio server used by the test-suite to exercise dsh-bridge without a real model.

const fs = require('fs');

const stateFile = process.env.FAKE_ACP_STATE || '';
let store = { seq: 0, sessions: {} };
if (stateFile) {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.sessions) store = parsed;
  } catch {}
}

const active = new Map();
let nextServerReq = 0;
const serverPending = new Map();
let buf = '';

process.stderr.write(`fake-acp started pid=${process.pid}\n`);

function save() {
  if (!stateFile) return;
  try {
    fs.writeFileSync(stateFile, JSON.stringify(store, null, 2));
  } catch {}
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function respond(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function respondError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function notify(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function requestClient(method, params) {
  const id = `srv-${++nextServerReq}`;
  return new Promise((resolve) => {
    serverPending.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
    setTimeout(() => {
      if (serverPending.has(id)) {
        serverPending.delete(id);
        resolve(null);
      }
    }, 5000);
  });
}

function defaultConfigOptions() {
  return [
    {
      id: 'model',
      name: 'Model',
      type: 'select',
      currentValue: 'm1',
      options: [
        { value: 'm1', name: 'model-one' },
        { value: 'm2', name: 'model-two' },
      ],
    },
    {
      id: 'reasoning_effort',
      name: 'Reasoning effort',
      type: 'select',
      currentValue: 'low',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
  ];
}

function configValue(session, id) {
  const opt = (session.configOptions || []).find((o) => o.id === id);
  return opt ? opt.currentValue : null;
}

function updateConfig(session, configId, value) {
  const opt = (session.configOptions || []).find((o) => o.id === configId);
  if (!opt) return { error: `unknown config option ${configId}` };
  const values = [];
  for (const item of opt.options || []) {
    if (item && Array.isArray(item.options)) values.push(...item.options);
    else if (item) values.push(item);
  }
  if (!values.some((v) => v.value === value)) return { error: `invalid value ${value} for ${configId}` };
  opt.currentValue = value;
  return { ok: true };
}

function streamUpdate(sessionId, update) {
  notify('session/update', { sessionId, update });
}

function startSlow(sessionId, session, text, promptId) {
  const job = { cancelled: false, timer: null };
  let count = 0;
  streamUpdate(sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'slow-tool',
    title: 'slow_tool',
    kind: 'other',
    status: 'in_progress',
  });
  job.timer = setInterval(() => {
    count++;
    streamUpdate(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `tick ${count}\n` } });
    if (count >= 80) {
      clearInterval(job.timer);
      active.delete(sessionId);
      session.turns = (session.turns || 0) + 1;
      save();
      respond(promptId, { stopReason: 'end_turn' });
    }
  }, 100);
  return job;
}

async function handlePrompt(id, params) {
  const sessionId = params.sessionId;
  const session = store.sessions[sessionId];
  const live = active.get(sessionId);
  if (!session || !live) return respondError(id, -32000, `unknown or inactive session ${sessionId}`);
  if (live.job) return respondError(id, -32000, 'session busy');
  const text = (params.prompt || []).map((p) => p.text || '').join('');
  if (text.includes('[fail]')) return respondError(id, -32000, 'fake failure requested');
  if (text.includes('[crash]')) {
    setTimeout(() => process.exit(1), 30);
    return undefined;
  }
  session.turns = (session.turns || 0) + 1;
  save();

  if (text.includes('[slow]')) {
    live.job = startSlow(sessionId, session, text, id);
    live.job.promptId = id;
    return undefined;
  }

  let permPart = '';
  if (text.includes('[perm]')) {
    const reply = await requestClient('session/request_permission', {
      sessionId,
      toolCall: { toolCallId: 'perm-tc', title: 'write_file', kind: 'edit', status: 'pending' },
      options: [
        { optionId: 'opt-allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'opt-allow-always', name: 'Allow always', kind: 'allow_always' },
        { optionId: 'opt-reject-once', name: 'Reject', kind: 'reject_once' },
      ],
    });
    const outcome = reply && reply.outcome;
    permPart = `|perm=${outcome ? outcome.outcome : 'none'}:${outcome && outcome.optionId ? outcome.optionId : ''}`;
  }

  streamUpdate(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking about the reply' } });
  streamUpdate(sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'tc-1',
    title: 'read_file',
    kind: 'read',
    status: 'in_progress',
  });
  streamUpdate(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed' });
  const answer = `echo:${text}|sid=${sessionId}|turn=${session.turns}|model=${configValue(session, 'model')}|effort=${configValue(session, 'reasoning_effort')}${permPart}`;
  streamUpdate(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer.slice(0, 10) } });
  streamUpdate(sessionId, { sessionUpdate: 'usage_update', used: 5, size: 100 });
  streamUpdate(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer.slice(10) } });
  live.job = null;
  save();
  return respond(id, { stopReason: 'end_turn', usage: { inputTokens: 11, outputTokens: 22 } });
}

function handleMessage(msg) {
  if (msg.id !== undefined && msg.method === undefined) {
    const resolver = serverPending.get(msg.id);
    if (resolver) {
      serverPending.delete(msg.id);
      resolver(msg.result || null);
    }
    return;
  }
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize':
      return respond(id, {
        protocolVersion: 1,
        agentInfo: { name: 'fake-dsh', version: '0.0.1-test' },
        agentCapabilities: { sessionCapabilities: { close: {}, list: {}, resume: {} } },
        authMethods: [],
      });
    case 'session/new': {
      const sessionId = `fake-${process.pid}-${++store.seq}`;
      const session = { sessionId, cwd: params.cwd, configOptions: defaultConfigOptions(), turns: 0 };
      store.sessions[sessionId] = session;
      active.set(sessionId, { job: null });
      save();
      return respond(id, { sessionId, configOptions: session.configOptions });
    }
    case 'session/resume': {
      const session = store.sessions[params.sessionId];
      if (!session) return respondError(id, -32000, `unknown session ${params.sessionId}`);
      active.set(params.sessionId, { job: null });
      return respond(id, { configOptions: session.configOptions });
    }
    case 'session/list': {
      const sessions = Object.values(store.sessions)
        .filter((s) => !active.has(s.sessionId))
        .filter((s) => !params.cwd || s.cwd === params.cwd)
        .map((s) => ({ sessionId: s.sessionId, cwd: s.cwd }));
      return respond(id, { sessions });
    }
    case 'session/close': {
      const live = active.get(params.sessionId);
      if (!live) return respondError(id, -32000, `unknown or inactive session ${params.sessionId}`);
      if (live.job) {
        live.job.cancelled = true;
        clearInterval(live.job.timer);
        active.delete(params.sessionId);
        respond(live.job.promptId, { stopReason: 'cancelled' });
        live.job = null;
      }
      active.delete(params.sessionId);
      return respond(id, {});
    }
    case 'session/set_config_option': {
      const session = store.sessions[params.sessionId];
      if (!session || !active.has(params.sessionId)) return respondError(id, -32000, `unknown or inactive session ${params.sessionId}`);
      const res = updateConfig(session, params.configId, params.value);
      if (res.error) return respondError(id, -32602, res.error);
      save();
      return respond(id, { configOptions: session.configOptions });
    }
    case 'session/prompt':
      handlePrompt(id, params).catch((err) => respondError(id, -32603, err.message));
      return undefined;
    default:
      if (id !== undefined) respondError(id, -32601, `Method not found: ${method}`);
  }
}

function handleNotification(msg) {
  if (msg.method === 'session/cancel') {
    const sessionId = msg.params && msg.params.sessionId;
    const live = active.get(sessionId);
    if (live && live.job) {
      clearInterval(live.job.timer);
      const job = live.job;
      live.job = null;
      if (!job.cancelled) {
        job.cancelled = true;
        respond(job.promptId, { stopReason: 'cancelled' });
      }
    }
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.method && msg.id === undefined) handleNotification(msg);
    else handleMessage(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
process.stdin.on('close', () => process.exit(0));
