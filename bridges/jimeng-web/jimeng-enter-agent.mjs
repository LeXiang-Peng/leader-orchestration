#!/usr/bin/env node
// Open the Jimeng home page, wait for the visible "Agent 模式" entry and click it.
// Requires Node.js >= 22.4 (global fetch + WebSocket).
const port = Number(process.env.JIMENG_CDP_PORT || 9225);
const home = 'https://jimeng.jianying.com/ai-tool/home';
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
    }, 15000);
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

const findAgentEntry = `(() => {
  const els = [...document.querySelectorAll('*')].filter((e) => {
    const t = (e.innerText || '').replace(/\\s+/g, ' ').trim();
    return t === 'Agent 模式' && e.offsetWidth > 0 && e.offsetHeight > 0;
  }).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
  const e = els[0];
  return { found: !!e, url: location.href };
})()`;

await send('Page.enable');
await send('Page.navigate', { url: home });
let found = false;
for (let i = 0; i < 80; i += 1) {
  await sleep(250);
  const value = await evalValue(findAgentEntry);
  if (value?.found) { found = true; console.log(`Agent 模式 entry found at poll ${i}`); break; }
  if (i % 16 === 0) console.log(`waiting for Agent 模式 (${i})`, value?.url || '');
}
if (!found) {
  console.error('Agent 模式 entry not found; the page may have redirected or the UI changed.');
  ws.close();
  process.exit(1);
}

const clicked = await evalValue(`(() => {
  const els = [...document.querySelectorAll('*')].filter((e) => {
    const t = (e.innerText || '').replace(/\\s+/g, ' ').trim();
    return t === 'Agent 模式' && e.offsetWidth > 0 && e.offsetHeight > 0;
  }).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
  if (!els[0]) return { clicked: false };
  els[0].click();
  return { clicked: true, tag: els[0].tagName };
})()`);
console.log('click:', JSON.stringify(clicked));
await sleep(2500);
const state = await evalValue(`({
  url: location.href,
  title: document.title,
  hasPrompt: !!document.querySelector('[contenteditable="true"][aria-label="提示词"]'),
  hasGenerate: !!document.querySelector('button[aria-label="生成"]:not([disabled])')
})`);
console.log(JSON.stringify(state, null, 2));
ws.close();
