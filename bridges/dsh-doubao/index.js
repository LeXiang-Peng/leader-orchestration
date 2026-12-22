/**
 * dsh-doubao —— drive the local Doubao desktop client over CDP.
 *
 * The Doubao client only exposes a DevTools endpoint when it is started with
 * `--remote-debugging-port=<port>`. The chat page selectors below were observed
 * in the author's environment; they are version-sensitive, so re-check them
 * after a Doubao update:
 *   input  : [data-testid="chat_input_input"] .tiptap.ProseMirror[contenteditable="true"]
 *   send   : [data-testid="chat_input_send_button"]
 *   list   : [data-testid="message-list"] [data-message-role="user|assistant"]
 *   stream : [data-streaming="true"] inside the assistant message node
 *   new    : [data-testid="create_conversation_button"]
 *   history: [data-testid="conversation-list-v2-item"]
 */

import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const name = 'dsh-doubao';
export const inject = ['tools'];

const INPUT = '[data-testid="chat_input_input"] .tiptap.ProseMirror[contenteditable="true"]';
const SEND = '[data-testid="chat_input_send_button"]';
const MESSAGE_LIST = '[data-testid="message-list"]';

const text = (value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
const OBJECT_OUTPUT = { type: 'object', additionalProperties: true };

async function findChatPage(port, waitMs = 3000) {
  const started = Date.now();
  let lastError;
  do {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) throw new Error(`CDP list HTTP ${response.status}`);
      const list = await response.json();
      const pages = list.filter((target) => target.type === 'page');
      const chat = pages.find((target) => target.url.includes('doubao-chat/chat'));
      if (chat) return chat;
      lastError = new Error('Doubao chat page not loaded yet');
    } catch (error) {
      lastError = error;
    }
    await sleep(300);
  } while (Date.now() - started < waitMs);
  throw new Error(
    `Doubao CDP not reachable on port ${port}: ${String((lastError && lastError.message) || lastError)}. ` +
      'Start Doubao with --remote-debugging-port or use doubao_relaunch.',
  );
}

async function withPage(port, fn, waitMs = 3000) {
  const target = await findChatPage(port, waitMs);
  if (typeof globalThis.WebSocket !== 'function') throw new Error('This Node runtime has no global WebSocket (need Node >= 22.4).');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket connect timed out')), 5000);
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    socket.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket connect failed'));
      },
      { once: true },
    );
  });
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'page script failed');
    }
    return result.result ? result.result.value : undefined;
  };
  try {
    return await fn({ send, evaluate, target });
  } finally {
    try {
      socket.close();
    } catch {
      /* already closed */
    }
  }
}

const STATUS_EXPR = `(() => {
  const q = (s) => document.querySelector(s);
  const input = q(${JSON.stringify(INPUT)});
  const sendButton = q(${JSON.stringify(SEND)});
  const messages = [...document.querySelectorAll(${JSON.stringify(MESSAGE_LIST)} + ' [data-message-role]')];
  const last = messages[messages.length - 1];
  return {
    url: location.href,
    title: document.title,
    composer: input
      ? { found: true, empty: input.classList.contains('is-empty') || (input.innerText || '').trim() === '' }
      : { found: false },
    sendButton: sendButton
      ? { found: true, disabled: sendButton.disabled === true || sendButton.getAttribute('aria-disabled') === 'true' }
      : { found: false },
    messageCount: messages.length,
    streaming: !!document.querySelector('[data-streaming="true"]'),
    lastRole: last ? last.getAttribute('data-message-role') : null
  };
})()`;

const READ_EXPR = `((limit) => {
  const nodes = [...document.querySelectorAll(${JSON.stringify(MESSAGE_LIST)} + ' [data-message-role]')];
  return nodes.slice(-limit).map((node) => {
    const content = node.querySelector('[data-testid="message_content"]');
    return {
      role: node.getAttribute('data-message-role'),
      text: ((content ? content.innerText : node.innerText) || '').trim(),
      streaming: !!node.querySelector('[data-streaming="true"]')
    };
  });
})`;

const SESSIONS_EXPR = `(() => [...document.querySelectorAll('[data-testid="conversation-list-v2-item"]')].map((el, index) => ({
  index,
  id: el.getAttribute('data-conversation-id'),
  active: el.getAttribute('data-conversation-active') === 'true',
  title: ((el.innerText || '').replace(/\\s+/g, ' ').trim()).slice(0, 160)
})))()`;

async function doubaoStatus(port) {
  return withPage(port, async ({ evaluate, target }) => ({
    ok: true,
    port,
    page: { title: target.title, url: target.url },
    ui: await evaluate(STATUS_EXPR),
  }));
}

async function doubaoRead(port, limit) {
  return withPage(port, async ({ evaluate }) => ({
    ok: true,
    port,
    messages: await evaluate(`(${READ_EXPR})(${JSON.stringify(limit)})`),
  }));
}

async function clearComposer(send) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
}

async function doubaoSend(port, message, waitMs) {
  const body = String(message || '');
  if (!body.trim()) throw new Error('text is required');
  return withPage(port, async ({ send, evaluate }) => {
    const focused = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(INPUT)}); if (!el) return false; el.focus(); return true; })()`);
    if (!focused) throw new Error('Doubao input not found');
    await send('Input.insertText', { text: body });
    await sleep(400);
    const sendState = await evaluate(`(() => {
      const b = document.querySelector(${JSON.stringify(SEND)});
      if (!b) return { present: false };
      return { present: true, disabled: b.disabled === true || b.getAttribute('aria-disabled') === 'true' };
    })()`);
    if (!sendState.present || sendState.disabled) {
      await clearComposer(send);
      throw new Error(`send button unavailable: ${JSON.stringify(sendState)}`);
    }
    const countBefore = await evaluate(`document.querySelectorAll(${JSON.stringify(MESSAGE_LIST)} + ' [data-message-role="assistant"]').length`);
    await evaluate(`document.querySelector(${JSON.stringify(SEND)}).click()`);
    const started = Date.now();
    let snapshot = { count: countBefore, text: '', streaming: false };
    let stable = 0;
    let previous = '';
    while (Date.now() - started < waitMs) {
      await sleep(500);
      snapshot = await evaluate(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(MESSAGE_LIST)} + ' [data-message-role="assistant"]')];
        const last = nodes[nodes.length - 1];
        if (!last) return { count: nodes.length, text: '', streaming: false };
        const content = last.querySelector('[data-testid="message_content"]');
        return {
          count: nodes.length,
          text: ((content ? content.innerText : last.innerText) || '').trim(),
          streaming: !!last.querySelector('[data-streaming="true"]')
        };
      })()`);
      const placeholder = /^(正在工作中|正在思考|思考中|正在生成|努力思考中)[。.…！!\s]*$/.test(snapshot.text.trim());
      if (snapshot.count > countBefore && !snapshot.streaming && snapshot.text && !placeholder) {
        if (snapshot.text === previous) {
          stable += 1;
          if (stable >= 2) {
            return { ok: true, sent: true, reply: snapshot.text, messages: snapshot.count, waitedMs: Date.now() - started };
          }
        } else {
          stable = 0;
          previous = snapshot.text;
        }
      }
    }
    return {
      ok: true,
      sent: true,
      timedOut: true,
      reply: snapshot.text || null,
      streaming: snapshot.streaming,
      messages: snapshot.count,
      waitedMs: Date.now() - started,
    };
  });
}

async function doubaoNewChat(port) {
  return withPage(port, async ({ evaluate }) => {
    const clicked = await evaluate(`(() => {
      const wrapper = document.querySelector('[data-testid="create_conversation_button"]');
      if (!wrapper) return false;
      const inner = wrapper.querySelector('[role="button"]');
      (inner || wrapper).click();
      return true;
    })()`);
    if (!clicked) throw new Error('new-conversation button not found');
    await sleep(700);
    return { ok: true, port, ui: await evaluate(STATUS_EXPR) };
  });
}

async function doubaoSessions(port) {
  return withPage(port, async ({ evaluate }) => ({
    ok: true,
    port,
    items: await evaluate(SESSIONS_EXPR),
  }));
}

async function doubaoOpen(port, index) {
  return withPage(port, async ({ evaluate }) => {
    const clicked = await evaluate(`(() => {
      const items = [...document.querySelectorAll('[data-testid="conversation-list-v2-item"]')];
      const el = items[${Number(index)}];
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!clicked) throw new Error(`conversation index ${index} not found`);
    await sleep(800);
    return { ok: true, port, ui: await evaluate(STATUS_EXPR) };
  });
}

async function doubaoRelaunch(config) {
  if (!config.exe || config.exe.includes('<') || !fs.existsSync(config.exe)) {
    throw new Error(
      'Doubao executable is not configured: set config.exe (or env DSH_DOUBAO_EXE) to the full path of Doubao.exe',
    );
  }
  const taskName = 'dsh-doubao-relaunch';
  const flags = [`--remote-debugging-port=${config.port}`].join(' ');
  await execFileAsync('taskkill', ['/IM', 'Doubao.exe', '/T', '/F'], { windowsHide: true }).catch(() => undefined);
  await sleep(1500);
  await execFileAsync('schtasks', ['/delete', '/tn', taskName, '/f'], { windowsHide: true }).catch(() => undefined);
  const command = `"${config.exe}" ${flags}`;
  await execFileAsync('schtasks', ['/create', '/tn', taskName, '/tr', command, '/sc', 'once', '/st', '23:59', '/f'], {
    windowsHide: true,
    timeout: 15000,
  });
  await execFileAsync('schtasks', ['/run', '/tn', taskName], { windowsHide: true, timeout: 15000 }).catch(() => undefined);
  const started = Date.now();
  let ok = false;
  while (Date.now() - started < config.relaunchWaitMs) {
    await sleep(500);
    try {
      const response = await fetch(`http://127.0.0.1:${config.port}/json/version`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        ok = true;
        break;
      }
    } catch {
      /* keep waiting */
    }
  }
  await execFileAsync('schtasks', ['/delete', '/tn', taskName, '/f'], { windowsHide: true }).catch(() => undefined);
  return { ok, port: config.port, exe: config.exe, waitedMs: Date.now() - started };
}

export function apply(ctx, rawConfig) {
  const config = {
    port: 9222,
    exe: process.env.DSH_DOUBAO_EXE || '<DOUBAO_EXE>',
    waitMs: 60000,
    readLimit: 30,
    relaunchWaitMs: 25000,
    ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}),
  };
  const register = (definition) => ctx.effect(() => ctx.tools.register(definition));

  register({
    name: 'doubao_status',
    description:
      'Check whether the local Doubao desktop client is reachable over CDP and report UI state: chat page, composer, send button, message count, streaming. Read-only, no model call.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await doubaoStatus(config.port);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_read',
    description:
      'Read the most recent messages of the currently open Doubao conversation straight from the app UI (role, text, streaming). Read-only.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: `How many recent messages to return (default ${config.readLimit}).` } },
      additionalProperties: false,
    },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async (args) => {
      try {
        const limit = Math.max(1, Math.min(Number((args && args.limit) || config.readLimit), 200));
        return await doubaoRead(config.port, limit);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_send',
    description:
      "Type a message into the Doubao chat and click Send, so the task runs inside the Doubao app itself (billed to the app's own account). Waits up to waitMs for a new assistant reply. Uses trusted CDP input events because the composer is a Tiptap editor.",
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The message/task to send.' },
        waitMs: { type: 'number', description: `How long to wait for the reply (default ${config.waitMs}ms).` },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async (args) => {
      try {
        const waitMs = Math.max(1000, Number((args && args.waitMs) || config.waitMs));
        return await doubaoSend(config.port, args && args.text, waitMs);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_new_chat',
    description: 'Click the new-conversation control in the Doubao UI to get a fresh, empty chat. Returns the resulting UI state.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await doubaoNewChat(config.port);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_sessions',
    description: 'List the conversation cards in the Doubao sidebar (index, id, active, title). Read-only.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await doubaoSessions(config.port);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_open',
    description: 'Open a Doubao conversation in the app UI by its index from doubao_sessions.',
    parameters: {
      type: 'object',
      properties: { index: { type: 'number', description: 'Zero-based index from doubao_sessions.' } },
      required: ['index'],
      additionalProperties: false,
    },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async (args) => {
      try {
        return await doubaoOpen(config.port, Number(args && args.index));
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'doubao_relaunch',
    description:
      'Restart Doubao with the CDP debug port when the port is missing. This closes the running Doubao app (conversations are persisted), relaunches it via a scheduled task so it survives the command, and waits until the port answers.',
    parameters: {
      type: 'object',
      properties: { confirm: { type: 'boolean', description: 'Must be true: this closes the running Doubao app.' } },
      additionalProperties: false,
    },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async (args) => {
      if (!args || args.confirm !== true) return { ok: false, reason: 'confirm:true is required — this closes the running Doubao app' };
      try {
        return await doubaoRelaunch(config);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });
}
