'use strict';

// End-to-end test against a real DeepSeek Harness ACP process (uses the locally configured DeepSeek account).
// Run with: node test/real-acp.js

const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { McpTestClient } = require('./mcp-client');

const SERVER = path.join(__dirname, '..', 'server.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-real-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-realwork-'));
  const client = new McpTestClient({
    serverPath: SERVER,
    args: ['--agent', 'qoder'],
    env: { DSH_BRIDGE_HOME: home, DSH_BRIDGE_DEBUG: process.env.DSH_BRIDGE_DEBUG || '' },
    cwd: work,
  });
  const started = Date.now();
  const step = (label) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${label}`);
  try {
    const init = await client.initialize({ name: 'qoder-cn', version: '0.6.2' });
    client.notify('notifications/initialized');
    step(`initialized (${init.serverInfo.name} ${init.serverInfo.version})`);

    // 1. Basic synchronous prompt
    const r1 = await client.callTool('ask_dsh', { prompt: 'Reply with exactly one word: PONG. Do not use any tools or read files.', cwd: work, timeout_seconds: 180 }, 200000);
    assert.ok(!r1.isError, r1.content[0].text);
    const s1 = r1.structuredContent;
    assert.equal(s1.status, 'completed');
    assert.equal(s1.stop_reason, 'end_turn');
    assert.match(s1.answer, /PONG/);
    assert.match(s1.cwd.toLowerCase(), new RegExp(path.basename(work).toLowerCase()));
    step(`ask_dsh basic OK: session=${s1.session_id} model=${s1.session_config.model} elapsed=${s1.elapsed_ms}ms answer=${JSON.stringify(s1.answer.trim().slice(0, 80))}`);
    console.log('--- text result ---\n' + r1.content[0].text + '\n-------------------');

    // 2. Session continuation
    const r2 = await client.callTool('ask_dsh', { prompt: 'Now reply with exactly: SECOND', session_id: s1.session_id, timeout_seconds: 180 }, 200000);
    assert.ok(!r2.isError, r2.content[0].text);
    assert.equal(r2.structuredContent.session_id, s1.session_id);
    assert.match(r2.structuredContent.answer, /SECOND/);
    step(`continuation OK: same session=${r2.structuredContent.session_id}`);

    // 3. reasoning_effort config option + new session
    const r3 = await client.callTool('ask_dsh', { prompt: 'Reply with exactly: THIRD', cwd: work, reasoning_effort: 'low', timeout_seconds: 180 }, 200000);
    assert.ok(!r3.isError, r3.content[0].text);
    assert.match(r3.structuredContent.answer, /THIRD/);
    assert.notEqual(r3.structuredContent.session_id, s1.session_id);
    assert.equal(String(r3.structuredContent.session_config.reasoning_effort).toLowerCase(), 'low');
    step(`new session with reasoning_effort=low OK: session=${r3.structuredContent.session_id}`);

    // 4. Async job + dsh_result
    const asyncRes = await client.callTool('ask_dsh', { prompt: 'Reply with exactly: ASYNC_OK', cwd: work, wait: false, timeout_seconds: 30 });
    assert.ok(!asyncRes.isError, asyncRes.content[0].text);
    const jobId = asyncRes.structuredContent.job_id;
    assert.equal(asyncRes.structuredContent.status, 'running');
    let done = null;
    for (let i = 0; i < 5; i++) {
      const res = await client.callTool('dsh_result', { job_id: jobId, wait_seconds: 30, include_thoughts: true }, 60000);
      assert.ok(!res.isError, res.content[0].text);
      if (res.structuredContent.status !== 'running') {
        done = res.structuredContent;
        break;
      }
    }
    assert.ok(done, 'async job should settle');
    assert.equal(done.status, 'completed');
    assert.match(done.answer, /ASYNC_OK/);
    step(`async job OK: job=${jobId} thoughts_chars=${(done.thoughts || '').length}`);

    // 5. list_dsh_sessions
    const list = await client.callTool('list_dsh_sessions', { cwd: work, limit: 20 });
    assert.ok(!list.isError, list.content[0].text);
    assert.ok(list.structuredContent.active_sessions.some((s) => s.session_id === s1.session_id));
    step(`list_dsh_sessions OK: active=${list.structuredContent.active_sessions.length} persisted=${list.structuredContent.sessions.length}`);

    // 6. Cancel a real in-flight prompt
    const slow = await client.callTool('ask_dsh', { prompt: 'Count slowly from 1 to 300, one number per line, with a short phrase after each number. Do not use any tools.', cwd: work, wait: false });
    assert.ok(!slow.isError, slow.content[0].text);
    const slowJob = slow.structuredContent.job_id;
    await sleep(4000);
    const mid = await client.callTool('dsh_result', { job_id: slowJob });
    step(`before cancel: status=${mid.structuredContent.status} partial_chars=${(mid.structuredContent.partial_answer || '').length}`);
    const cancel = await client.callTool('dsh_cancel', { job_id: slowJob }, 30000);
    assert.ok(!cancel.isError, cancel.content[0].text);
    console.log('cancel result:', JSON.stringify(cancel.structuredContent));
    let final = await client.callTool('dsh_result', { job_id: slowJob, wait_seconds: 15 }, 30000);
    assert.ok(['cancelled', 'completed'].includes(final.structuredContent.status), `unexpected final status ${final.structuredContent.status}`);
    step(`cancel OK: status=${final.structuredContent.status} stop_reason=${final.structuredContent.stop_reason} partial_chars=${(final.structuredContent.partial_answer || '').length}`);

    const status = await client.callTool('bridge_status', {});
    const sb = status.structuredContent;
    step(`bridge_status: worker_running=${sb.acp.worker_running} pid=${sb.acp.worker_pid} active_sessions=${sb.acp.active_sessions.length} agent_info=${JSON.stringify(sb.acp.agent_info)}`);
    console.log('REAL ACP TEST PASSED');
  } finally {
    await client.close();
    for (const dir of [home, work]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error('REAL ACP TEST FAILED');
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
