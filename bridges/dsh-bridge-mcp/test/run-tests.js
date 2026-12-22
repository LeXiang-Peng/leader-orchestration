'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { McpTestClient } = require('./mcp-client');
const { Mailbox } = require('../lib/mailbox');
const { loadSettings } = require('../lib/config');

const SERVER = path.join(__dirname, '..', 'server.js');
const FAKE_ACP = path.join(__dirname, 'fake-acp.js');

function tempDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dsh-bridge-${tag}-`));
}

function runNode(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code, stderr }));
  });
}

function makeContext({ idleMs = 60000, extraEnv = {} } = {}) {
  const home = tempDir('home');
  const work = tempDir('work');
  const env = {
    DSH_BRIDGE_HOME: home,
    DSH_BRIDGE_DSH_BIN: FAKE_ACP,
    FAKE_ACP_STATE: path.join(home, 'fake-acp-state.json'),
    DSH_BRIDGE_IDLE_MS: String(idleMs),
    ...extraEnv,
  };
  const A = new McpTestClient({ serverPath: SERVER, args: ['--agent', 'qoder'], env, cwd: work });
  const B = new McpTestClient({ serverPath: SERVER, args: ['--agent', 'dsh'], env, cwd: work });
  return {
    home,
    work,
    env,
    A,
    B,
    async init() {
      await A.initialize({ name: 'qoder-cn', version: '0.6.2' });
      A.notify('notifications/initialized');
      await B.initialize({ name: 'dsh-mcp-client', version: '2.2.0' });
      B.notify('notifications/initialized');
      return this;
    },
    async close() {
      await Promise.allSettled([A.close(), B.close()]);
      for (const dir of [home, work]) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {}
      }
    },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('mailbox unit: send, inbox, reply, wait, errors', async () => {
  const home = tempDir('mb');
  const settings = { ...loadSettings('agent'), home, mailboxFile: path.join(home, 'mailbox.json'), lockDir: path.join(home, 'mailbox.lock') };
  const mb = new Mailbox(settings);
  try {
    mb.registerAgent({ name: 'qoder', client: 'test-q', instanceId: 'inst-q' });
    mb.registerAgent({ name: 'dsh', client: 'test-d', instanceId: 'inst-d' });
    const agents = mb.listAgents('qoder');
    assert.equal(agents.agents.length, 2);
    assert.ok(agents.agents.every((a) => a.online));
    assert.equal(agents.agents.find((a) => a.name === 'qoder').is_self, true);

    const sent = mb.send({ from: 'dsh', to: 'qoder', body: 'hello qoder', client: 'test-d', instanceId: 'inst-d' });
    assert.equal(sent.message.id, 1);
    assert.equal(sent.recipient_online, true);
    assert.equal(sent.recipient_registered, true);

    const peek = mb.inbox('qoder', { unreadOnly: true, markRead: false, limit: 10 });
    assert.equal(peek.messages.length, 1);
    assert.equal(peek.messages[0].body, 'hello qoder');
    assert.equal(peek.unread_remaining, 1);
    assert.equal(peek.messages[0].read_at, null);

    const waited = await mb.waitForMessages('qoder', { timeoutMs: 300, markRead: true, limit: 10 });
    assert.equal(waited.timed_out, false);
    assert.equal(waited.messages[0].body, 'hello qoder');
    assert.ok(waited.messages[0].read_at);

    const empty = mb.inbox('qoder', { unreadOnly: true, markRead: true });
    assert.equal(empty.messages.length, 0);
    assert.equal(empty.unread_remaining, 0);

    setTimeout(() => {
      mb.send({ from: 'dsh', to: 'qoder', body: 'reply body', replyTo: 1, client: 'test-d', instanceId: 'inst-d' });
    }, 250);
    const waited2 = await mb.waitForMessages('qoder', { timeoutMs: 4000, markRead: true, limit: 10 });
    assert.equal(waited2.timed_out, false);
    assert.equal(waited2.messages[0].body, 'reply body');
    assert.equal(waited2.messages[0].reply_to, 1);

    const replyPromise = mb.waitForReply({ agent: 'dsh', from: 'qoder', replyTo: 2, timeoutMs: 4000 });
    setTimeout(() => {
      mb.send({ from: 'qoder', to: 'dsh', body: 'thanks', replyTo: 2, client: 'test-q', instanceId: 'inst-q' });
    }, 250);
    const reply = await replyPromise;
    assert.equal(reply.body, 'thanks');
    assert.ok(reply.read_at);

    const none = await mb.waitForMessages('dsh', { timeoutMs: 250, markRead: true });
    assert.equal(none.timed_out, true);
    assert.equal(none.messages.length, 0);

    assert.throws(() => mb.send({ from: 'dsh', to: 'qoder', body: '   ', client: 'x', instanceId: 'inst-d' }), /non-empty/);
    assert.throws(() => mb.send({ from: 'dsh', to: 'bad name!', body: 'x', client: 'x', instanceId: 'inst-d' }), /Invalid recipient/);
    assert.throws(() => mb.send({ from: 'dsh', to: 'qoder', body: 'x'.repeat(32769), client: 'x', instanceId: 'inst-d' }), /too long/);
    assert.throws(() => mb.send({ from: 'dsh', to: 'qoder', body: 'x', replyTo: 'nope', client: 'x', instanceId: 'inst-d' }), /reply_to/);

    const unknown = mb.send({ from: 'dsh', to: 'nobody', body: 'queued', client: 'x', instanceId: 'inst-d' });
    assert.equal(unknown.recipient_registered, false);
    assert.equal(unknown.recipient_online, false);
    assert.ok(unknown.known_agents.includes('qoder'));

    const readAll = mb.inbox('qoder', { unreadOnly: false, markRead: false, limit: 10 });
    assert.equal(readAll.messages.length, 2);

    const limited = mb.inbox('nobody', { unreadOnly: true, markRead: false, limit: 1 });
    assert.equal(limited.messages.length, 1);

    mb.deregisterAgent({ name: 'dsh', instanceId: 'inst-d' });
    assert.ok(!mb.listAgents('qoder').agents.some((a) => a.name === 'dsh'));

    // A different instance must not deregister the live registration.
    mb.registerAgent({ name: 'qoder', client: 'second', instanceId: 'inst-q2' });
    mb.deregisterAgent({ name: 'qoder', instanceId: 'inst-q' });
    assert.ok(mb.listAgents('qoder').agents.some((a) => a.name === 'qoder'));

    // Corrupt state recovers.
    fs.writeFileSync(settings.mailboxFile, '{not json', 'utf8');
    const fresh = mb.listAgents('qoder');
    assert.equal(fresh.total_messages, 0);
    assert.ok(fs.readdirSync(home).some((f) => f.startsWith('mailbox.json.corrupt-')));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('mailbox unit: stale lock recovery and concurrent writers', async () => {
  const home = tempDir('hammer');
  try {
    const lockDir = path.join(home, 'mailbox.lock');
    fs.mkdirSync(lockDir);
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lockDir, old, old);
    const helper = path.join(__dirname, 'mailbox-hammer.js');
    const results = await Promise.all(Array.from({ length: 5 }, (_, w) => runNode(helper, [home, `w${w}`, '8'])));
    for (const r of results) assert.equal(r.code, 0, `hammer worker failed: ${r.stderr}`);
    assert.ok(!fs.existsSync(lockDir), 'lock should be released');
    const mb = new Mailbox({ home, mailboxFile: path.join(home, 'mailbox.json'), lockDir, agent: 'qoder' });
    const inbox = mb.inbox('qoder', { unreadOnly: true, markRead: true, limit: 100 });
    assert.equal(inbox.messages.length, 40);
    const ids = inbox.messages.map((m) => m.id).sort((a, b) => a - b);
    assert.deepEqual(ids, Array.from({ length: 40 }, (_, i) => i + 1));
    assert.equal(new Set(inbox.messages.map((m) => m.body)).size, 40);
    const raw = JSON.parse(fs.readFileSync(path.join(home, 'mailbox.json'), 'utf8'));
    assert.equal(raw.messages.length, 40);
    assert.equal(raw.nextMessageId, 41);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('mcp: initialize, tools/list, ping, protocol errors', async () => {
  const ctx = makeContext();
  try {
    const init = await ctx.A.initialize({ name: 'qoder-cn', version: '0.6.2' });
    assert.equal(init.protocolVersion, '2025-11-25');
    assert.equal(init.serverInfo.name, 'dsh-bridge');
    assert.equal(init.serverInfo.version, '1.0.0');
    assert.ok(init.capabilities.tools);
    assert.ok(init.instructions.includes('ask_dsh'));
    ctx.A.notify('notifications/initialized');
    assert.deepEqual(await ctx.A.request('ping'), {});

    await assert.rejects(ctx.A.request('server/discover', { _meta: {} }), (e) => e.code === -32601);
    assert.deepEqual(await ctx.A.request('ping'), {});
    await assert.rejects(ctx.A.request('totally/unknown'), (e) => e.code === -32601);

    const list = await ctx.A.request('tools/list');
    const names = list.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'ask_dsh',
      'bridge_status',
      'check_inbox',
      'dsh_cancel',
      'dsh_result',
      'list_agents',
      'list_dsh_sessions',
      'send_message',
      'wait_for_messages',
    ]);
    for (const tool of list.tools) {
      assert.equal(tool.inputSchema.type, 'object');
      assert.ok(typeof tool.description === 'string' && tool.description.length > 30);
    }

    await assert.rejects(ctx.A.request('tools/call', { name: 'nope', arguments: {} }), (e) => e.code === -32602);
    const bad = await ctx.A.callTool('ask_dsh', {});
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /prompt/);
    assert.deepEqual(await ctx.A.request('resources/list'), { resources: [] });
    assert.deepEqual(await ctx.A.request('prompts/list'), { prompts: [] });

    // Version negotiation: known legacy version echoed, other date versions echoed, garbage falls back.
    for (const [agent, requested, expected] of [
      ['v1', '2024-11-05', '2024-11-05'],
      ['v2', '2026-07-28', '2026-07-28'],
      ['v3', 'garbage', '2025-11-25'],
    ]) {
      const client = new McpTestClient({ serverPath: SERVER, args: ['--agent', agent], env: ctx.env, cwd: ctx.work });
      try {
        const res = await client.initialize({ name: 'version-test', version: '1' }, requested);
        assert.equal(res.protocolVersion, expected);
      } finally {
        await client.close();
      }
    }
  } finally {
    await ctx.close();
  }
});

test('mcp: ask_dsh wait=true, config options, session continuation', async () => {
  const ctx = makeContext();
  try {
    await ctx.init();
    const r1 = await ctx.A.callTool(
      'ask_dsh',
      { prompt: 'hello world', cwd: ctx.work, model: 'model-two', reasoning_effort: 'high' },
      60000,
    );
    assert.ok(!r1.isError, r1.content[0].text);
    const s1 = r1.structuredContent;
    assert.equal(s1.status, 'completed');
    assert.equal(s1.stop_reason, 'end_turn');
    assert.match(s1.answer, /^echo:hello world\|sid=fake-/);
    assert.match(s1.answer, /\|turn=1\|model=m2\|effort=high$/);
    assert.equal(s1.tools.length, 1);
    assert.equal(s1.tools[0].title, 'read_file');
    assert.equal(s1.tools[0].kind, 'read');
    assert.equal(s1.tools[0].status, 'completed');
    assert.equal(s1.usage.inputTokens, 11);
    assert.equal(s1.usage.outputTokens, 22);
    assert.equal(s1.session_config.model, 'model-two');
    assert.equal(s1.session_config.reasoning_effort, 'High');
    assert.match(r1.content[0].text, /echo:hello world/);
    assert.match(r1.content[0].text, /stop_reason=end_turn/);
    assert.match(r1.content[0].text, /Tools used: read_file \(completed\)/);

    const r2 = await ctx.A.callTool('ask_dsh', { prompt: 'second turn', session_id: s1.session_id }, 60000);
    assert.ok(!r2.isError, r2.content[0].text);
    const s2 = r2.structuredContent;
    assert.equal(s2.session_id, s1.session_id);
    assert.match(s2.answer, /\|turn=2\|model=m2\|effort=high$/);

    const r3 = await ctx.A.callTool('ask_dsh', { prompt: 'third', cwd: ctx.work, model: 'm1', reasoning_effort: 'Low' }, 60000);
    assert.ok(!r3.isError, r3.content[0].text);
    assert.match(r3.structuredContent.answer, /\|turn=1\|model=m1\|effort=low$/);
    assert.notEqual(r3.structuredContent.session_id, s1.session_id);

    const badModel = await ctx.A.callTool('ask_dsh', { prompt: 'x', cwd: ctx.work, model: 'nope' }, 60000);
    assert.equal(badModel.isError, true);
    assert.match(badModel.content[0].text, /Invalid value "nope" for config option "model"/);
    assert.match(badModel.content[0].text, /model-one/);

    const badSession = await ctx.A.callTool('ask_dsh', { prompt: 'x', session_id: 'does-not-exist' }, 60000);
    assert.equal(badSession.isError, true);
    assert.match(badSession.content[0].text, /Unknown session_id/);

    const res = await ctx.A.callTool('dsh_result', { job_id: s1.job_id, include_thoughts: true });
    assert.equal(res.structuredContent.thoughts, 'thinking about the reply');
    assert.equal(res.structuredContent.status, 'completed');
  } finally {
    await ctx.close();
  }
});

test('mcp: ask_dsh async job, polling, timeout, busy, cancel', async () => {
  const ctx = makeContext();
  try {
    await ctx.init();
    const asyncRes = await ctx.A.callTool('ask_dsh', { prompt: 'async hello', wait: false, cwd: ctx.work });
    assert.ok(!asyncRes.isError, asyncRes.content[0].text);
    const job = asyncRes.structuredContent;
    assert.equal(job.status, 'running');
    assert.match(job.job_id, /^job_/);
    assert.match(asyncRes.content[0].text, /still working/);
    assert.match(asyncRes.content[0].text, new RegExp(job.job_id));

    const done = await ctx.A.callTool('dsh_result', { job_id: job.job_id, wait_seconds: 5 }, 15000);
    assert.equal(done.structuredContent.status, 'completed');
    assert.match(done.structuredContent.answer, /^echo:async hello\|/);
    assert.match(done.content[0].text, /echo:async hello/);

    // Timeout with wait=true returns a running job with partial progress.
    const t0 = Date.now();
    const slow = await ctx.A.callTool('ask_dsh', { prompt: '[slow]', cwd: ctx.work, timeout_seconds: 1 }, 15000);
    const elapsed = Date.now() - t0;
    assert.ok(elapsed >= 900 && elapsed < 5000, `timeout returned after ${elapsed}ms`);
    const slowJob = slow.structuredContent;
    assert.equal(slowJob.status, 'running');
    assert.ok(slowJob.partial_answer.includes('tick'), `partial answer: ${slowJob.partial_answer}`);
    assert.ok(slowJob.tools.some((t) => t.title === 'slow_tool' && t.status === 'in_progress'));

    const busy = await ctx.A.callTool('ask_dsh', { prompt: 'blocked', session_id: slowJob.session_id }, 15000);
    assert.equal(busy.isError, true);
    assert.match(busy.content[0].text, /already running job/);

    const polled = await ctx.A.callTool('dsh_result', { job_id: slowJob.job_id, wait_seconds: 0.4 }, 10000);
    assert.equal(polled.structuredContent.status, 'running');
    assert.ok(polled.structuredContent.partial_answer.length > slowJob.partial_answer.length - 5);
    assert.match(polled.content[0].text, /still working/);

    const statusBusy = await ctx.A.callTool('bridge_status', {});
    assert.equal(statusBusy.structuredContent.acp.worker_running, true);
    assert.ok(statusBusy.structuredContent.acp.running_jobs.some((j) => j.job_id === slowJob.job_id));
    assert.equal(statusBusy.structuredContent.acp.active_sessions.find((s) => s.session_id === slowJob.session_id).busy, true);

    const cancelled = await ctx.A.callTool('dsh_cancel', { job_id: slowJob.job_id }, 15000);
    assert.ok(!cancelled.isError, cancelled.content[0].text);
    assert.equal(cancelled.structuredContent.cancelled, true);
    assert.equal(cancelled.structuredContent.status, 'cancelled');

    const afterCancel = await ctx.A.callTool('dsh_result', { job_id: slowJob.job_id });
    assert.equal(afterCancel.structuredContent.status, 'cancelled');
    assert.match(afterCancel.content[0].text, /cancelled/);

    const again = await ctx.A.callTool('dsh_cancel', { job_id: slowJob.job_id });
    assert.equal(again.structuredContent.already_finished, true);
    assert.equal(again.structuredContent.cancelled, false);

    const reuse = await ctx.A.callTool('ask_dsh', { prompt: 'after cancel', session_id: slowJob.session_id }, 15000);
    assert.ok(!reuse.isError, reuse.content[0].text);
    assert.match(reuse.structuredContent.answer, /\|turn=2\|/);

    // Cancel by session_id on an async slow prompt.
    const slow2 = await ctx.A.callTool('ask_dsh', { prompt: '[slow] two', wait: false, cwd: ctx.work });
    await sleep(300);
    const running = await ctx.A.callTool('dsh_result', { job_id: slow2.structuredContent.job_id, wait_seconds: 0.3 });
    assert.equal(running.structuredContent.status, 'running');
    const cancelBySession = await ctx.A.callTool('dsh_cancel', { session_id: slow2.structuredContent.session_id }, 15000);
    assert.equal(cancelBySession.structuredContent.status, 'cancelled');
    assert.equal(cancelBySession.structuredContent.job_id, slow2.structuredContent.job_id);

    const cancelIdle = await ctx.A.callTool('dsh_cancel', { session_id: slow2.structuredContent.session_id });
    assert.equal(cancelIdle.isError, true);
    assert.match(cancelIdle.content[0].text, /No running prompt/);

    const cancelUnknown = await ctx.A.callTool('dsh_cancel', { job_id: 'job_missing' });
    assert.equal(cancelUnknown.isError, true);
    assert.match(cancelUnknown.content[0].text, /Unknown or expired job_id/);

    const cancelNone = await ctx.A.callTool('dsh_cancel', {});
    assert.equal(cancelNone.isError, true);
    assert.match(cancelNone.content[0].text, /Provide job_id or session_id/);

    const resultUnknown = await ctx.A.callTool('dsh_result', { job_id: 'job_missing' });
    assert.equal(resultUnknown.isError, true);
    assert.match(resultUnknown.content[0].text, /Unknown or expired job_id/);
  } finally {
    await ctx.close();
  }
});

test('mcp: permission auto-approve and reject', async () => {
  const ctx = makeContext();
  try {
    await ctx.init();
    const approved = await ctx.A.callTool('ask_dsh', { prompt: '[perm] please do it', cwd: ctx.work }, 20000);
    assert.ok(!approved.isError, approved.content[0].text);
    assert.match(approved.structuredContent.answer, /\|perm=selected:opt-allow-once$/);
    assert.equal(approved.structuredContent.permissions.length, 1);
    assert.equal(approved.structuredContent.permissions[0].title, 'write_file');
    assert.equal(approved.structuredContent.permissions[0].decision, 'allow_once');
    assert.equal(approved.structuredContent.permissions[0].approved, true);
    assert.match(approved.content[0].text, /Permissions requested: write_file: allow_once/);

    const rejected = await ctx.A.callTool('ask_dsh', { prompt: '[perm] nope', cwd: ctx.work, approve_permissions: false }, 20000);
    assert.ok(!rejected.isError, rejected.content[0].text);
    assert.match(rejected.structuredContent.answer, /\|perm=selected:opt-reject-once$/);
    assert.equal(rejected.structuredContent.permissions[0].decision, 'reject_once');
    assert.equal(rejected.structuredContent.permissions[0].approved, false);
  } finally {
    await ctx.close();
  }
});

test('mcp: prompt failure and worker crash recovery', async () => {
  const ctx = makeContext();
  try {
    await ctx.init();
    const before = await ctx.A.callTool('ask_dsh', { prompt: 'pre crash', cwd: ctx.work }, 20000);
    assert.ok(!before.isError, before.content[0].text);
    const preSession = before.structuredContent.session_id;
    const status1 = await ctx.A.callTool('bridge_status', {});
    const pid1 = status1.structuredContent.acp.worker_pid;
    assert.ok(pid1 > 0);

    const failed = await ctx.A.callTool('ask_dsh', { prompt: '[fail] now', cwd: ctx.work }, 20000);
    assert.equal(failed.isError, true);
    assert.equal(failed.structuredContent.status, 'error');
    assert.match(failed.structuredContent.error, /fake failure requested/);
    assert.match(failed.content[0].text, /dsh prompt failed/);

    const okAfterFail = await ctx.A.callTool('ask_dsh', { prompt: 'after fail', cwd: ctx.work }, 20000);
    assert.ok(!okAfterFail.isError, okAfterFail.content[0].text);
    assert.match(okAfterFail.structuredContent.answer, /^echo:after fail\|/);

    const crashed = await ctx.A.callTool('ask_dsh', { prompt: '[crash]', cwd: ctx.work }, 20000);
    assert.equal(crashed.isError, true);
    assert.equal(crashed.structuredContent.status, 'error');
    assert.match(crashed.structuredContent.error, /ACP worker exited/);

    const status2 = await ctx.A.callTool('bridge_status', {});
    assert.equal(status2.structuredContent.acp.worker_running, false);
    assert.equal(status2.structuredContent.acp.worker_pid, null);
    assert.equal(status2.structuredContent.acp.running_jobs.length, 0);

    // A fresh worker is spawned on the next call and the pre-crash session can be resumed.
    const resumed = await ctx.A.callTool('ask_dsh', { prompt: 'resumed after crash', session_id: preSession }, 20000);
    assert.ok(!resumed.isError, resumed.content[0].text);
    assert.equal(resumed.structuredContent.session_id, preSession);
    assert.match(resumed.structuredContent.answer, /\|turn=2\|/);
    const status3 = await ctx.A.callTool('bridge_status', {});
    assert.equal(status3.structuredContent.acp.worker_running, true);
    assert.notEqual(status3.structuredContent.acp.worker_pid, pid1);
  } finally {
    await ctx.close();
  }
});

test('mcp: idle worker shutdown, list_dsh_sessions, resume after shutdown', async () => {
  const ctx = makeContext({ idleMs: 400 });
  try {
    await ctx.init();
    const r1 = await ctx.A.callTool('ask_dsh', { prompt: 'idle test prompt', cwd: ctx.work }, 20000);
    assert.ok(!r1.isError, r1.content[0].text);
    const sid = r1.structuredContent.session_id;

    const active = await ctx.A.callTool('list_dsh_sessions', { cwd: ctx.work });
    assert.ok(!active.isError, active.content[0].text);
    assert.ok(active.structuredContent.active_sessions.some((s) => s.session_id === sid));
    assert.ok(!active.structuredContent.sessions.some((s) => s.session_id === sid), 'active session must not be listed as persisted');

    let stopped = false;
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      const st = await ctx.A.callTool('bridge_status', {});
      if (!st.structuredContent.acp.worker_running) {
        stopped = true;
        break;
      }
    }
    assert.ok(stopped, 'idle worker should shut down');

    // list_dsh_sessions starts a fresh worker; the closed session is now persisted and resumable.
    const listed = await ctx.A.callTool('list_dsh_sessions', { cwd: ctx.work });
    assert.ok(!listed.isError, listed.content[0].text);
    const persisted = listed.structuredContent.sessions.find((s) => s.session_id === sid);
    assert.ok(persisted, `persisted session should be listed: ${JSON.stringify(listed.structuredContent)}`);
    assert.equal(persisted.title, 'idle test prompt');
    assert.equal(persisted.active, false);
    assert.match(listed.content[0].text, new RegExp(sid));

    const r2 = await ctx.A.callTool('ask_dsh', { prompt: 'resume after idle', session_id: sid }, 20000);
    assert.ok(!r2.isError, r2.content[0].text);
    assert.equal(r2.structuredContent.session_id, sid);
    assert.match(r2.structuredContent.answer, /\|turn=2\|/);

    const sessionsFile = path.join(ctx.home, 'sessions.json');
    const stored = JSON.parse(fs.readFileSync(sessionsFile, 'utf8'));
    assert.equal(stored.sessions[sid].cwd.toLowerCase(), path.resolve(ctx.work).toLowerCase());

    const emptyList = await ctx.A.callTool('list_dsh_sessions', { cwd: path.join(ctx.work, 'missing-dir') });
    assert.equal(emptyList.isError, true);
    assert.match(emptyList.content[0].text, /does not exist/);
  } finally {
    await ctx.close();
  }
});

test('mcp: mailbox messaging between qoder and dsh instances', async () => {
  const ctx = makeContext();
  try {
    await ctx.init();
    const agentsA = await ctx.A.callTool('list_agents', {});
    assert.ok(!agentsA.isError, agentsA.content[0].text);
    const qoder = agentsA.structuredContent.agents.find((a) => a.name === 'qoder');
    const dsh = agentsA.structuredContent.agents.find((a) => a.name === 'dsh');
    assert.equal(qoder.online, true);
    assert.equal(qoder.is_self, true);
    assert.equal(qoder.client, 'qoder-cn 0.6.2');
    assert.equal(dsh.online, true);
    assert.equal(dsh.is_self, false);
    assert.equal(dsh.client, 'dsh-mcp-client 2.2.0');

    const sent = await ctx.A.callTool('send_message', { to: 'dsh', message: 'hi from qoder' });
    assert.ok(!sent.isError, sent.content[0].text);
    assert.equal(sent.structuredContent.message_id, 1);
    assert.equal(sent.structuredContent.recipient_online, true);
    assert.equal(sent.structuredContent.recipient_registered, true);
    assert.match(sent.content[0].text, /Message #1 sent from qoder to dsh \(recipient is online\)/);

    const inboxB = await ctx.B.callTool('check_inbox', {});
    assert.ok(!inboxB.isError, inboxB.content[0].text);
    assert.equal(inboxB.structuredContent.messages.length, 1);
    assert.equal(inboxB.structuredContent.messages[0].from, 'qoder');
    assert.equal(inboxB.structuredContent.messages[0].body, 'hi from qoder');
    assert.equal(inboxB.structuredContent.unread_remaining, 0);
    assert.ok(inboxB.structuredContent.messages[0].read_at);
    assert.match(inboxB.content[0].text, /#1 · from qoder/);

    const inboxB2 = await ctx.B.callTool('check_inbox', {});
    assert.equal(inboxB2.structuredContent.messages.length, 0);
    assert.match(inboxB2.content[0].text, /no messages/);

    // Case-insensitive recipient resolution + reply threading.
    const reply = await ctx.B.callTool('send_message', { to: 'QODER', message: 'hi back', reply_to: 1 });
    assert.ok(!reply.isError, reply.content[0].text);
    assert.equal(reply.structuredContent.to, 'qoder');
    assert.equal(reply.structuredContent.reply_to, 1);
    assert.equal(reply.structuredContent.message_id, 2);

    const waitedA = await ctx.A.callTool('wait_for_messages', { timeout_seconds: 3 }, 10000);
    assert.equal(waitedA.structuredContent.timed_out, false);
    assert.equal(waitedA.structuredContent.messages.length, 1);
    assert.equal(waitedA.structuredContent.messages[0].body, 'hi back');
    assert.equal(waitedA.structuredContent.messages[0].reply_to, 1);
    assert.ok(waitedA.structuredContent.waited_seconds < 2.5);

    const t0 = Date.now();
    const waitedEmpty = await ctx.A.callTool('wait_for_messages', { timeout_seconds: 1 }, 10000);
    assert.equal(waitedEmpty.structuredContent.timed_out, true);
    assert.ok(Date.now() - t0 >= 900);
    assert.match(waitedEmpty.content[0].text, /No new messages for qoder within 1s/);

    const history = await ctx.A.callTool('check_inbox', { unread_only: false });
    assert.equal(history.structuredContent.messages.length, 1);
    assert.ok(history.structuredContent.messages[0].read_at);

    // send_message with wait_for_reply_seconds
    const pendingReply = ctx.A.callTool('send_message', { to: 'dsh', message: 'need a reply', wait_for_reply_seconds: 5 }, 15000);
    await sleep(500);
    const inboxB3 = await ctx.B.callTool('check_inbox', { from: 'qoder' });
    assert.equal(inboxB3.structuredContent.messages.length, 1);
    assert.equal(inboxB3.structuredContent.messages[0].body, 'need a reply');
    const needId = inboxB3.structuredContent.messages[0].id;
    const answer = await ctx.B.callTool('send_message', { to: 'qoder', message: 'answer!', reply_to: needId });
    assert.ok(!answer.isError, answer.content[0].text);
    const gotReply = await pendingReply;
    assert.ok(!gotReply.isError, gotReply.content[0].text);
    assert.equal(gotReply.structuredContent.reply.body, 'answer!');
    assert.equal(gotReply.structuredContent.reply.reply_to, needId);
    assert.match(gotReply.content[0].text, /Reply from dsh/);
    const inboxAfterReply = await ctx.A.callTool('check_inbox', {});
    assert.equal(inboxAfterReply.structuredContent.messages.length, 0);

    const noReply = await ctx.A.callTool('send_message', { to: 'dsh', message: 'no reply expected', wait_for_reply_seconds: 1 }, 10000);
    assert.equal(noReply.structuredContent.reply, null);
    assert.equal(noReply.structuredContent.reply_timed_out, true);
    assert.match(noReply.content[0].text, /No reply from dsh within 1s/);

    // Unknown recipient queues with a warning.
    const unknown = await ctx.A.callTool('send_message', { to: 'nobody', message: 'queued for later' });
    assert.equal(unknown.isError, undefined);
    assert.equal(unknown.structuredContent.recipient_registered, false);
    assert.equal(unknown.structuredContent.recipient_online, false);
    assert.match(unknown.content[0].text, /not registered yet/);
    assert.match(unknown.content[0].text, /Registered peer agents: dsh/);
    const nobodyInbox = await ctx.B.callTool('check_inbox', { agent: 'nobody' });
    assert.equal(nobodyInbox.structuredContent.messages.length, 1);
    assert.equal(nobodyInbox.structuredContent.messages[0].body, 'queued for later');

    const self = await ctx.A.callTool('send_message', { to: 'qoder', message: 'x' });
    assert.equal(self.isError, true);
    assert.match(self.content[0].text, /Cannot send a message to yourself/);

    const badAgent = await ctx.A.callTool('check_inbox', { agent: 'bad name!' });
    assert.equal(badAgent.isError, true);
    assert.match(badAgent.content[0].text, /Invalid agent name/);

    // B leaves: presence is removed on graceful shutdown.
    await ctx.B.close();
    await sleep(300);
    const agentsAfter = await ctx.A.callTool('list_agents', {});
    assert.deepEqual(agentsAfter.structuredContent.agents.map((a) => a.name), ['qoder']);

    const status = await ctx.A.callTool('bridge_status', {});
    assert.ok(!status.isError, status.content[0].text);
    const sb = status.structuredContent;
    assert.equal(sb.server, 'dsh-bridge');
    assert.equal(sb.agent, 'qoder');
    assert.equal(sb.mcp.protocol_version, '2025-11-25');
    assert.equal(sb.acp.worker_running, false);
    assert.equal(sb.acp.dsh_installed, true);
    assert.equal(sb.bridge_home, ctx.home);
    assert.ok(sb.mailbox.total_messages >= 5);
    assert.ok(sb.agents.some((a) => a.name === 'qoder' && a.online));
    assert.match(status.content[0].text, /dsh-bridge 1\.0\.0/);
  } finally {
    await ctx.close();
  }
});

async function main() {
  let failed = 0;
  for (const t of tests) {
    const started = Date.now();
    try {
      await t.fn();
      console.log(`PASS  ${t.name} (${Date.now() - started}ms)`);
    } catch (err) {
      failed++;
      console.error(`FAIL  ${t.name} (${Date.now() - started}ms)`);
      console.error(err && err.stack ? err.stack : err);
    }
  }
  if (process.argv.includes('--sdk')) {
    try {
      const sdkTest = require('./sdk-compat');
      const started = Date.now();
      await sdkTest();
      console.log(`PASS  sdk: official @modelcontextprotocol/client v2 auto-negotiation and tool calls (${Date.now() - started}ms)`);
    } catch (err) {
      failed++;
      console.error('FAIL  sdk: official @modelcontextprotocol/client compatibility');
      console.error(err && err.stack ? err.stack : err);
    }
  }
  console.log(failed ? `\n${failed} test(s) failed` : `\nAll ${tests.length} tests passed`);
  process.exit(failed ? 1 : 0);
}

main();
