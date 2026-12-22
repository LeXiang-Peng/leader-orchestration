#!/usr/bin/env node
// Read-only CDP helper: evaluate an expression in a matching page target.
// Usage: node cdp-eval.mjs [port] [urlSubstring] [expression|@expressionFile]
// Requires Node.js >= 22.4 (global fetch + WebSocket).
import fs from 'node:fs';

const port = Number(process.argv[2] || process.env.JIMENG_CDP_PORT || 9225);
const filter = (process.argv[3] || 'jimeng').toLowerCase();
let expression = process.argv[4] || `(() => ({
  url: location.href,
  title: document.title,
  hasPrompt: !!document.querySelector('[contenteditable="true"][aria-label="提示词"]'),
  hasGenerate: !!document.querySelector('button[aria-label="生成"]:not([disabled])'),
  bodyTextLength: (document.body?.innerText || '').length
}))()`;
if (expression.startsWith('@')) expression = fs.readFileSync(expression.slice(1), 'utf8');

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const pages = targets.filter((t) => t.type === 'page' && (!filter || `${t.url || ''} ${t.title || ''}`.toLowerCase().includes(filter)));
if (!pages.length) {
  console.error(`No matching page on port ${port}. Open the dedicated Edge window first.`);
  process.exit(1);
}

for (const target of pages) {
  console.log(`\n=== ${target.title || '(untitled)'} ===\n${target.url}`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  try {
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cdp eval timeout')), 15000);
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id === 1) { clearTimeout(timer); resolve(msg); }
      };
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    if (result.result?.exceptionDetails) console.error('EXCEPTION', JSON.stringify(result.result.exceptionDetails).slice(0, 800));
    else console.log(JSON.stringify(result.result?.result?.value, null, 2));
  } finally {
    ws.close();
  }
}
