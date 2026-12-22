'use strict';

// Compatibility test against the official @modelcontextprotocol/client (v2, auto-negotiating)
// that dsh-mcp-client uses. The client first probes server/discover on a disposable sibling
// process, then falls back to the legacy initialize handshake with our server.

const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../lib/config');

function loadSdk() {
  const cmd = config.resolveDshCommand();
  const dir = process.env.MCP_SDK_DIR || (cmd.dshBin ? path.join(path.dirname(cmd.dshBin), '..', 'node_modules', '@modelcontextprotocol', 'client', 'dist') : '');
  let Client;
  let StdioClientTransport;
  try {
    ({ Client } = require(path.join(dir, 'index.cjs')));
    ({ StdioClientTransport } = require(path.join(dir, 'stdio.cjs')));
  } catch (err) {
    throw new Error(`Cannot load @modelcontextprotocol/client from "${dir}": ${err.message}`);
  }
  return { Client, StdioClientTransport };
}

module.exports = async function sdkCompatTest() {
  const { Client, StdioClientTransport } = loadSdk();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-sdk-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-bridge-sdkwork-'));
  const serverPath = path.join(__dirname, '..', 'server.js');
  const env = {
    ...process.env,
    DSH_BRIDGE_HOME: home,
    DSH_BRIDGE_DSH_BIN: path.join(__dirname, 'fake-acp.js'),
    FAKE_ACP_STATE: path.join(home, 'fake-acp.json'),
    DSH_BRIDGE_IDLE_MS: '60000',
  };
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, '--agent', 'dsh'],
    env,
    cwd: work,
    stderr: 'pipe',
  });
  let stderr = '';
  if (transport.stderr) {
    transport.stderr.on('data', (d) => {
      stderr += d;
    });
  }
  const logPath = path.join(home, 'logs', 'bridge.log');
  const client = new Client({ name: 'sdk-compat-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    const era = client.getProtocolEra();
    assert.equal(era, 'legacy', `expected legacy era, got ${era}`);
    assert.ok(client.getInstructions().includes('ask_dsh'));
    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name).sort();
    assert.equal(names.length, 9);
    assert.ok(names.includes('ask_dsh'));

    const status = await client.callTool({ name: 'bridge_status', arguments: {} }, { timeout: 15000 });
    assert.ok(!status.isError, JSON.stringify(status).slice(0, 400));
    assert.equal(status.structuredContent.agent, 'dsh');
    assert.equal(status.structuredContent.mcp.initialized, true);

    const ask = await client.callTool({ name: 'ask_dsh', arguments: { prompt: 'hello via sdk', cwd: work } }, { timeout: 30000 });
    assert.ok(!ask.isError, ask.content && ask.content[0] && ask.content[0].text);
    assert.equal(ask.structuredContent.status, 'completed');
    assert.match(ask.structuredContent.answer, /^echo:hello via sdk\|/);

    const sent = await client.callTool({ name: 'send_message', arguments: { to: 'qoder', message: 'from sdk test' } }, { timeout: 15000 });
    assert.ok(!sent.isError, sent.content && sent.content[0] && sent.content[0].text);
    assert.equal(sent.structuredContent.recipient_registered, false);
    assert.equal(sent.structuredContent.message_id, 1);
  } catch (err) {
    let log = '';
    try {
      log = fs.readFileSync(logPath, 'utf8').slice(-1500);
    } catch {}
    err.message += `\nSDK transport stderr:\n${stderr.slice(-800)}\nbridge log tail:\n${log}`;
    throw err;
  } finally {
    try {
      await client.close();
    } catch {}
    for (const dir of [home, work]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
};

if (require.main === module) {
  module.exports()
    .then(() => console.log('sdk-compat: PASS'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
