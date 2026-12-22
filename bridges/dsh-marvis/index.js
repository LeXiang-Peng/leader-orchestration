/**
 * dsh-marvis —— drive the local Tencent Marvis desktop client over CDP.
 *
 * Marvis must be started with `--remote-debugging-port=<port>`; the client also
 * needs its own working directory (otherwise it may exit immediately). The page
 * is served from https://marvis-client.yyb.qq.com/ (title "Marvis").
 *
 * DOM hooks observed in the author's environment (version-sensitive; re-check
 * after a Marvis update):
 *   input  : .tiptap.ProseMirror[contenteditable="true"]
 *   send   : button.semi-aiChatInput-footer-action-send
 *   new chat: [dt-eid="sidebar_new_chat_btn"]
 *   user   : [dt-eid="xiaobao_user_message_content"]
 *   agent  : [dt-eid="xiaobao_agent_card"], answer text in .semi-markdownRender
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const name = 'dsh-marvis';
export const inject = ['tools'];

const INPUT = '.tiptap.ProseMirror[contenteditable="true"]';
const SEND = 'button[class*="semi-aiChatInput-footer-action-send"]';
const NEW_CHAT = '[dt-eid="sidebar_new_chat_btn"]';
const USER_MSG = '[dt-eid="xiaobao_user_message_content"]';
const AGENT_CARD = '[dt-eid="xiaobao_agent_card"]';

const text = (value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
const OBJECT_OUTPUT = { type: 'object', additionalProperties: true };

async function findPage(port, waitMs = 3000) {
  const started = Date.now();
  let lastError;
  do {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) throw new Error(`CDP list HTTP ${response.status}`);
      const list = await response.json();
      const pages = list.filter((target) => target.type === 'page');
      const page = pages.find((target) => target.url.includes('marvis-client')) || pages.find((target) => target.title === 'Marvis');
      if (page) return page;
      lastError = new Error('Marvis page not loaded yet');
    } catch (error) {
      lastError = error;
    }
    await sleep(300);
  } while (Date.now() - started < waitMs);
  throw new Error(
    `Marvis CDP not reachable on port ${port}: ${String((lastError && lastError.message) || lastError)}. ` +
      'Start Marvis with --remote-debugging-port or use marvis_launch.',
  );
}

async function withPage(port, fn, waitMs = 3000) {
  const target = await findPage(port, waitMs);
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
  const input = document.querySelector(${JSON.stringify(INPUT)});
  const send = document.querySelector(${JSON.stringify(SEND)});
  const sendClass = send ? String(send.className || '') : '';
  return {
    url: location.href,
    title: document.title,
    composer: input ? { found: true, empty: (input.innerText || '').trim() === '' } : { found: false },
    sendButton: send ? { found: true, disabled: sendClass.includes('disabled') || send.disabled === true || send.getAttribute('aria-disabled') === 'true' } : { found: false },
    userMessages: document.querySelectorAll(${JSON.stringify(USER_MSG)}).length,
    agentCards: document.querySelectorAll(${JSON.stringify(AGENT_CARD)}).length
  };
})()`;

const READ_EXPR = `((limit) => {
  const nodes = [...document.querySelectorAll(${JSON.stringify(USER_MSG)} + ',' + ${JSON.stringify(AGENT_CARD)})];
  return nodes.slice(-limit).map((node) => {
    if (node.getAttribute('dt-eid') === 'xiaobao_user_message_content') {
      return { role: 'user', text: (node.innerText || '').replace(/\\s*\\d{1,2}:\\d{2}\\s*$/, '').trim() };
    }
    const markdown = node.querySelector('.semi-markdownRender');
    return { role: 'assistant', text: ((markdown ? markdown.innerText : node.innerText) || '').trim() };
  });
})`;

const LAST_AGENT_EXPR = `(() => {
  const cards = [...document.querySelectorAll(${JSON.stringify(AGENT_CARD)})];
  const last = cards[cards.length - 1];
  if (!last) return { count: cards.length, text: '' };
  const markdown = last.querySelector('.semi-markdownRender');
  return { count: cards.length, text: ((markdown ? markdown.innerText : last.innerText) || '').trim() };
})()`;

async function marvisStatus(port) {
  return withPage(port, async ({ evaluate, target }) => ({
    ok: true,
    port,
    page: { title: target.title, url: target.url },
    ui: await evaluate(STATUS_EXPR),
  }));
}

async function marvisRead(port, limit) {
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

async function marvisSend(port, message, waitMs) {
  const body = String(message || '');
  if (!body.trim()) throw new Error('text is required');
  return withPage(port, async ({ send, evaluate }) => {
    const focused = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(INPUT)}); if (!el) return false; el.focus(); return true; })()`);
    if (!focused) throw new Error('Marvis input not found');
    await send('Input.insertText', { text: body });
    await sleep(500);
    const sendFound = await evaluate(`(() => !![...document.querySelectorAll('button')].find((b) => String(b.className).includes('semi-aiChatInput-footer-action-send') && !String(b.className).includes('disabled')))()`);
    if (!sendFound) {
      await clearComposer(send);
      throw new Error('send button unavailable after typing');
    }
    const countBefore = await evaluate(`document.querySelectorAll(${JSON.stringify(AGENT_CARD)}).length`);
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => String(x.className).includes('semi-aiChatInput-footer-action-send') && !String(x.className).includes('disabled')); if (!b) return false; b.click(); return true; })()`);
    const started = Date.now();
    let snapshot = { count: countBefore, text: '' };
    let stable = 0;
    let previous = '';
    while (Date.now() - started < waitMs) {
      await sleep(500);
      snapshot = await evaluate(LAST_AGENT_EXPR);
      const placeholder = /^(正在思考|思考中|正在工作中|正在生成|正在处理)[。.…！!\s]*$/.test(snapshot.text.trim());
      if (snapshot.count > countBefore && snapshot.text && !placeholder) {
        if (snapshot.text === previous) {
          stable += 1;
          if (stable >= 3) {
            return { ok: true, sent: true, reply: snapshot.text, agents: snapshot.count, waitedMs: Date.now() - started };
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
      agents: snapshot.count,
      waitedMs: Date.now() - started,
    };
  });
}

async function marvisNewChat(port) {
  return withPage(port, async ({ evaluate }) => {
    const clicked = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(NEW_CHAT)}); if (!el) return false; el.click(); return true; })()`);
    if (!clicked) throw new Error('new-chat control not found');
    await sleep(800);
    return { ok: true, port, ui: await evaluate(STATUS_EXPR) };
  });
}

function findMarvisExe(config) {
  const root = config.installRoot;
  try {
    const dirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dir of dirs) {
      const exe = path.join(root, dir, 'Marvis.exe');
      if (fs.existsSync(exe)) return exe;
    }
  } catch {
    /* fall through */
  }
  return config.exe;
}

async function marvisLaunch(config) {
  // If the port already answers, nothing to do.
  try {
    const response = await fetch(`http://127.0.0.1:${config.port}/json/version`, { signal: AbortSignal.timeout(2000) });
    if (response.ok) return { ok: true, alreadyRunning: true, port: config.port };
  } catch {
    /* need to launch */
  }
  const exe = findMarvisExe(config);
  if (!exe || exe.includes('<') || !fs.existsSync(exe)) {
    throw new Error(
      'Marvis executable is not configured: set config.exe / config.installRoot (or env DSH_MARVIS_EXE / DSH_MARVIS_INSTALL_ROOT)',
    );
  }
  const cwd = path.dirname(exe);
  const launcher = path.join(os.tmpdir(), 'dsh-marvis-launch.cmd');
  fs.writeFileSync(
    launcher,
    `@echo off\r\ncd /d "${cwd}"\r\nstart "" "${exe}" --remote-debugging-port=${config.port}\r\n`,
    'ascii',
  );
  const taskName = 'dsh-marvis-launch';
  await execFileAsync('schtasks', ['/delete', '/tn', taskName, '/f'], { windowsHide: true }).catch(() => undefined);
  await execFileAsync('schtasks', ['/create', '/tn', taskName, '/tr', `"${launcher}"`, '/sc', 'once', '/st', '23:59', '/f'], {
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
  return { ok, alreadyRunning: false, port: config.port, exe, waitedMs: Date.now() - started };
}

export function apply(ctx, rawConfig) {
  const config = {
    port: 9333,
    installRoot: process.env.DSH_MARVIS_INSTALL_ROOT || '<MARVIS_INSTALL_ROOT>',
    exe: process.env.DSH_MARVIS_EXE || '<MARVIS_EXE>',
    waitMs: 60000,
    readLimit: 30,
    relaunchWaitMs: 25000,
    ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}),
  };
  const register = (definition) => ctx.effect(() => ctx.tools.register(definition));

  register({
    name: 'marvis_status',
    description: 'Check whether the local Marvis desktop client is reachable over CDP and report UI state. Read-only, no model call.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await marvisStatus(config.port);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'marvis_read',
    description: 'Read the most recent messages of the currently open Marvis conversation from the app UI. Read-only.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: `How many recent messages to return (default ${config.readLimit}).` } },
      additionalProperties: false,
    },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async (args) => {
      try {
        const limit = Math.max(1, Math.min(Number((args && args.limit) || config.readLimit), 200));
        return await marvisRead(config.port, limit);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'marvis_send',
    description:
      "Type a message into Marvis and click Send, so the task runs inside the Marvis app itself (used with the app's own account). Waits up to waitMs for a new, stable assistant reply. Uses trusted CDP input events.",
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
        return await marvisSend(config.port, args && args.text, waitMs);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'marvis_new_chat',
    description: 'Click "新建对话" in Marvis to get a fresh, empty conversation. Returns the resulting UI state.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await marvisNewChat(config.port);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });

  register({
    name: 'marvis_launch',
    description:
      'Start Marvis with the CDP debug port when the port is missing. Launches it via a scheduled task with the correct working directory; does not terminate an existing Marvis.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OBJECT_OUTPUT, render: (_args, value) => text(value) },
    execute: async () => {
      try {
        return await marvisLaunch(config);
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error) };
      }
    },
  });
}
