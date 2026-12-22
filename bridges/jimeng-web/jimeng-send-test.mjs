#!/usr/bin/env node
// Send a probe prompt in Jimeng's web Agent mode and poll the page for a reply.
// WARNING: real send; may consume account credits. Use a test conversation only.
// Requires Node.js >= 22.4 (global fetch + WebSocket).
const port = Number(process.env.JIMENG_CDP_PORT || 9225);
const prompt = process.argv[2] || '请只回复：即梦 Agent 探针通过。不要生成图片或视频。';
const expected = process.env.JIMENG_EXPECT || '探针通过';
const waitMs = Number(process.env.JIMENG_WAIT_MS || 60000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === 'page' && /jimeng/.test(t.url || ''));
if (!page) throw new Error(`Jimeng page not found on port ${port}; start the dedicated Edge window first.`);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (!m.id || !pending.has(m.id)) return;
  const { resolve, reject } = pending.get(m.id);
  pending.delete(m.id);
  if (m.error) reject(new Error(JSON.stringify(m.error)));
  else resolve(m.result);
};
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error(`timeout ${method}`));
    }, 20000);
  });
}
async function evalValue(expression) {
  try {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return { exception: r.exceptionDetails.text || 'exception' };
    return r.result?.value;
  } catch (e) {
    return { error: String(e.message || e).slice(0, 300) };
  }
}

const focused = await evalValue(`(() => {
  const fields = [...document.querySelectorAll('[contenteditable="true"][role="textbox"]')].filter((e) =>
    e.offsetWidth > 0 && e.offsetHeight > 0 && e.getAttribute('aria-label') === '提示词');
  if (!fields.length) return { focused: false, reason: 'no 提示词 field' };
  const e = fields[0];
  e.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(e);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  return { focused: document.activeElement === e };
})()`);
console.log('focus:', JSON.stringify(focused));
if (!focused || focused.focused !== true) {
  console.error('Prompt field not ready; run jimeng-enter-agent.mjs first.');
  ws.close();
  process.exit(1);
}

await send('Input.insertText', { text: prompt });
await sleep(700);
const clicked = await evalValue(`(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) =>
    b.offsetWidth > 0 && b.offsetHeight > 0 && b.getAttribute('aria-label') === '生成' && !b.disabled);
  if (!buttons.length) return { clicked: false, reason: 'no enabled aria-label=生成 button' };
  buttons[0].click();
  return { clicked: true };
})()`);
console.log('submit:', JSON.stringify(clicked));
if (!clicked || clicked.clicked !== true) {
  ws.close();
  process.exit(1);
}

const started = Date.now();
let last = null;
while (Date.now() - started < waitMs) {
  await sleep(2000);
  const state = await evalValue(`(() => {
    const text = (document.body.innerText || '').replace(/\\s+/g, ' ');
    return { url: location.href, title: document.title, text: text.slice(-1200) };
  })()`);
  last = state;
  const text = state?.text || '';
  if (text.includes(expected) || text.includes('生成失败') || text.includes('积分不足')) break;
}

const text = last?.text || '';
console.log(JSON.stringify({
  elapsedMs: Date.now() - started,
  url: last?.url || null,
  title: last?.title || null,
  expectedMatched: text.includes(expected),
  generationFailed: text.includes('生成失败'),
  insufficientCredits: text.includes('积分不足'),
  tail: text.slice(-600),
}, null, 2));
ws.close();
