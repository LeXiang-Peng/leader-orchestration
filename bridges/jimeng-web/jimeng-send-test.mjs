#!/usr/bin/env node
// Attach optional local reference images, send a prompt in Jimeng's web Agent mode,
// and poll the page for a reply. WARNING: real send may consume account credits.
// Requires Node.js >= 22.4 (global fetch + WebSocket).
// Usage:
//   node jimeng-send-test.mjs [--image <path>]... [--attach-only] [prompt]
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.env.JIMENG_CDP_PORT || 9225);
const argv = process.argv.slice(2);
const images = [];
let attachOnly = false;
const promptParts = [];
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--image') {
    if (!argv[i + 1]) {
      console.error('--image requires a file path');
      process.exit(1);
    }
    images.push(path.resolve(argv[++i]));
  } else if (arg.startsWith('--image=')) {
    images.push(path.resolve(arg.slice('--image='.length)));
  } else if (arg === '--attach-only') {
    attachOnly = true;
  } else {
    promptParts.push(arg);
  }
}
for (const image of images) {
  if (!fs.existsSync(image) || !fs.statSync(image).isFile()) {
    console.error(`Image not found: ${path.basename(image)}`);
    process.exit(1);
  }
}

const prompt = promptParts.join(' ') || '请只回复：即梦 Agent 探针通过。不要生成图片或视频。';
const expected = process.env.JIMENG_EXPECT || '探针通过';
const waitMs = Number(process.env.JIMENG_WAIT_MS || 60000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mimeByExt = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const countOccurrences = (text, needle) => {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while ((index = text.indexOf(needle, index)) !== -1) {
    count += 1;
    index += needle.length;
  }
  return count;
};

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
async function referenceImageCount() {
  const value = await evalValue(`(() => {
    const root = document.querySelector('[data-content-generator-references]');
    return root ? root.querySelectorAll('img').length : -1;
  })()`);
  return typeof value === 'number' ? value : -1;
}
async function promptRect() {
  return evalValue(`(() => {
    const e = document.querySelector('[contenteditable="true"][aria-label="提示词"]');
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
}

await send('Page.enable');
for (const image of images) {
  const before = await referenceImageCount();
  if (before < 0) {
    console.error('Jimeng reference container not found; open the Agent mode composer first.');
    ws.close();
    process.exit(1);
  }
  const rect = await promptRect();
  if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y)) {
    console.error('Prompt field not ready; run jimeng-enter-agent.mjs first.');
    ws.close();
    process.exit(1);
  }
  const mime = mimeByExt[path.extname(image).toLowerCase()] || 'application/octet-stream';
  const data = { items: [{ mimeType: mime, data: '', title: '', baseURL: '' }], files: [image], dragOperationsMask: 1 };
  await send('Input.dispatchDragEvent', { type: 'dragEnter', x: rect.x, y: rect.y, data });
  await send('Input.dispatchDragEvent', { type: 'dragOver', x: rect.x, y: rect.y, data });
  await sleep(250);
  await send('Input.dispatchDragEvent', { type: 'drop', x: rect.x, y: rect.y, data });
  const deadline = Date.now() + 10000;
  let after = before;
  while (Date.now() < deadline) {
    await sleep(300);
    after = await referenceImageCount();
    if (after > before) break;
  }
  if (after <= before) {
    console.error(`Reference image did not appear in composer: ${path.basename(image)}`);
    ws.close();
    process.exit(1);
  }
  console.log(`attached ${path.basename(image)} (reference images: ${after})`);
}

if (attachOnly) {
  console.log(JSON.stringify({ attachedImages: await referenceImageCount(), attachOnly: true }));
  ws.close();
  process.exit(0);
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
const baselineState = await evalValue(`(() => ({ text: (document.body.innerText || '').replace(/\\s+/g, ' ') }))()`);
const baselineCount = countOccurrences(baselineState?.text || '', expected);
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
    return { path: location.pathname, title: document.title, text: text.slice(-1200) };
  })()`);
  last = state;
  const text = state?.text || '';
  if (countOccurrences(text, expected) > baselineCount || text.includes('生成失败') || text.includes('积分不足')) break;
}

const text = last?.text || '';
console.log(JSON.stringify({
  elapsedMs: Date.now() - started,
  path: last?.path || null,
  title: last?.title || null,
  referenceImages: await referenceImageCount(),
  baselineExpectedCount: baselineCount,
  expectedCount: countOccurrences(text, expected),
  expectedMatched: countOccurrences(text, expected) > baselineCount,
  generationFailed: text.includes('生成失败'),
  insufficientCredits: text.includes('积分不足'),
  tail: text.slice(-600),
}, null, 2));
ws.close();
