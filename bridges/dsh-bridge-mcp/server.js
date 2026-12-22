#!/usr/bin/env node
'use strict';

const { loadSettings, VERSION, SERVER_NAME, NAME_RE, clamp } = require('./lib/config');
const { createLogger } = require('./lib/log');
const { Mailbox, newInstanceId } = require('./lib/mailbox');
const { DshService, UserError } = require('./lib/acp');

const LEGACY_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const DATE_VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;

const INSTRUCTIONS = [
  'dsh-bridge connects agents (Qoder, OpenCode, DeepSeek Harness/dsh) through a shared on-disk mailbox and can call DeepSeek Harness (dsh) over ACP.',
  '- Agent -> dsh: ask_dsh sends a prompt to a real dsh agent and waits for its final answer. Reuse its session_id to continue the same conversation. For long tasks use wait=false or let timeout_seconds elapse, then poll with dsh_result(job_id, wait_seconds) and stop with dsh_cancel(job_id).',
  '- Peer messaging: send_message, check_inbox, wait_for_messages and list_agents use the shared mailbox. Typical agents are "qoder", "dsh", "opencode" (and "dsh-worker" for ACP workers; see list_agents). Agent names are resolved case-insensitively.',
  '- Peers only read inbox messages when they call check_inbox or wait_for_messages, so do not block forever waiting for a reply; end your turn with a message left in the peer\'s inbox and let the peer check its inbox at the start of its next turn.',
  '- bridge_status shows worker, job and mailbox state.',
].join('\n');

function parseCli(argv) {
  const out = { agent: process.env.DSH_BRIDGE_AGENT || 'agent', help: false, version: false, error: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--version' || arg === '-V') out.version = true;
    else if (arg === '--agent') out.agent = argv[++i];
    else if (arg.startsWith('--agent=')) out.agent = arg.slice('--agent='.length);
    else out.error = `Unknown argument: ${arg}`;
  }
  if (!out.error && (!out.agent || !NAME_RE.test(out.agent))) {
    out.error = `Invalid agent name "${out.agent}". Use letters, digits, "_" or "-" (max 32 chars); set with --agent <name> or DSH_BRIDGE_AGENT.`;
  }
  return out;
}

const HELP_TEXT = `${SERVER_NAME} ${VERSION} - MCP bridge between agents (Qoder, OpenCode) and DeepSeek Harness (dsh)

Usage:
  node server.js [--agent <name>]

Options:
  --agent <name>   Identity of this MCP client in the shared mailbox (default: $DSH_BRIDGE_AGENT or "agent").
  --help, -h       Show this help.
  --version, -V    Show version.

Environment:
  DSH_BRIDGE_HOME            Shared bridge state directory (default: ~/.dsh-bridge).
  DSH_BRIDGE_AGENT           Same as --agent.
  DSH_BRIDGE_IDLE_MS         Idle time before the dsh ACP worker is stopped (default: 600000).
  DSH_BRIDGE_MAX_CONCURRENCY Max concurrent dsh prompts (default: 4).
  DSH_BRIDGE_DSH_BIN         Absolute path to @deepseek-ai/dsh/lib/bin.js (default: auto-detected).
  DSH_BRIDGE_DSH_PROFILE     dsh profile used for ACP (default: acp).
  DSH_BRIDGE_NODE            Node.js executable used to launch dsh (default: current node).
  DSH_BRIDGE_DEBUG=1         Mirror debug logs to stderr.

Transport: MCP over stdio (newline-delimited JSON-RPC 2.0). Logs go to <bridge home>/logs/bridge.log.
`;

const TOOLS = [
  {
    name: 'ask_dsh',
    description:
      "Send a prompt to a DeepSeek Harness (dsh) agent over ACP and return its final answer. dsh runs as an independent coding agent in cwd (defaults to this MCP server's working directory) and can read files, run commands and edit code there. Pass session_id from a previous result to continue that conversation; omit it to start a fresh session. While a prompt runs you can poll with dsh_result(job_id) and stop it with dsh_cancel(job_id). With wait=false, or when timeout_seconds elapses, the call returns status='running' plus a job_id. approve_permissions (default true) auto-approves dsh permission requests for this prompt; set false to reject them. model and reasoning_effort pick session config options (for example 'deepseek-v4-pro', 'high').",
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The task or question for dsh.' },
        cwd: { type: 'string', description: 'Absolute working directory for a new session (or to resume a session not yet known locally). Defaults to the MCP server working directory.' },
        session_id: { type: 'string', description: 'Continue an existing dsh session instead of creating a new one.' },
        model: { type: 'string', description: 'Optional model name or option value applied with ACP session/set_config_option (e.g. "deepseek-v4-pro" or "deepseek-v4-flash").' },
        reasoning_effort: { type: 'string', description: 'Optional reasoning effort applied with ACP session/set_config_option (e.g. "off", "low", "high", "max").' },
        wait: { type: 'boolean', default: true, description: 'Wait for the answer (true, default) or return immediately with a job_id (false).' },
        timeout_seconds: { type: 'number', default: 600, description: 'Maximum seconds to wait when wait=true before returning a running job_id (1-3600, default 600).' },
        approve_permissions: { type: 'boolean', default: true, description: 'Auto-approve dsh permission requests during this prompt (default true); false rejects them.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'dsh_result',
    description:
      "Get the status and result of an ask_dsh job. Returns status 'running', 'completed', 'cancelled' or 'error'; a running job includes partial answer and tool activity. Set wait_seconds to block until the job settles (0-300). Set include_thoughts=true to include dsh's reasoning text.",
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'The job_id returned by ask_dsh or dsh_result.' },
        wait_seconds: { type: 'number', default: 0, description: 'Seconds to wait for the job to settle if it is still running (0-300, default 0).' },
        include_thoughts: { type: 'boolean', default: false, description: 'Include accumulated reasoning text (agent_thought_chunk) in the result.' },
      },
      required: ['job_id'],
    },
  },
  {
    name: 'dsh_cancel',
    description:
      'Request cancellation of a running ask_dsh prompt by job_id or session_id. Sends ACP session/cancel and waits briefly (up to 5s) for dsh to stop, then reports the resulting status.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'Job to cancel (preferred).' },
        session_id: { type: 'string', description: 'Cancel the currently running prompt of this session.' },
      },
    },
  },
  {
    name: 'list_dsh_sessions',
    description:
      'List DeepSeek Harness sessions persisted on this machine (ACP session/list), optionally filtered by cwd, plus sessions currently active in this bridge instance. Pass a returned session_id to ask_dsh to continue that session.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Optional absolute directory to filter persisted sessions by.' },
        limit: { type: 'number', default: 20, description: 'Maximum persisted sessions to return (1-100, default 20).' },
      },
    },
  },
  {
    name: 'send_message',
    description:
      "Send a message to a peer agent's inbox through the shared dsh-bridge mailbox (for example qoder, opencode or dsh). 'to' is an agent name such as 'qoder', 'opencode' or 'dsh' (case-insensitive; see list_agents). Use reply_to to thread a reply to a message id. Set wait_for_reply_seconds to block until the recipient replies to this message (the recipient must be actively checking its inbox). Messages persist on disk, so offline recipients can read them later.",
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Recipient agent name, e.g. "dsh", "qoder" or "opencode".' },
        message: { type: 'string', description: 'Message body (up to 32768 characters).' },
        reply_to: { type: 'number', description: 'Optional id of the message this is replying to.' },
        wait_for_reply_seconds: { type: 'number', default: 0, description: 'Optionally wait up to this many seconds for a reply from the recipient (0-600, default 0 = do not wait).' },
      },
      required: ['to', 'message'],
    },
  },
  {
    name: 'check_inbox',
    description:
      "Read messages from an agent's inbox in the shared dsh-bridge mailbox. Defaults to your own inbox. Messages are returned oldest first; with mark_read=true (default) the returned messages are marked read so they are not returned again. Use unread_only=false to also see already-read history.",
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: 'Whose inbox to read (default: yourself).' },
        unread_only: { type: 'boolean', default: true, description: 'Only return unread messages (default true).' },
        mark_read: { type: 'boolean', default: true, description: 'Mark the returned messages as read (default true).' },
        limit: { type: 'number', default: 20, description: 'Maximum messages to return, oldest first (1-100, default 20).' },
        from: { type: 'string', description: 'Optional sender name filter.' },
      },
    },
  },
  {
    name: 'wait_for_messages',
    description:
      "Block until new unread messages arrive in an agent's inbox (default: your own), or until timeout_seconds elapses. Defaults to mark_read=true so the same messages are not returned twice. Use this to wait for a reply after send_message.",
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: 'Whose inbox to watch (default: yourself).' },
        timeout_seconds: { type: 'number', default: 30, description: 'Seconds to wait for a new message (1-600, default 30).' },
        mark_read: { type: 'boolean', default: true, description: 'Mark the returned messages as read (default true).' },
        limit: { type: 'number', default: 20, description: 'Maximum messages to return (1-100, default 20).' },
      },
    },
  },
  {
    name: 'list_agents',
    description:
      'List agents registered in the shared dsh-bridge mailbox with online status (process alive), client info, last seen time and unread message counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'bridge_status',
    description:
      'Show dsh-bridge status: local agent identity, shared mailbox statistics, registered agents, and the DeepSeek Harness ACP worker state (running, pid, active sessions, running jobs).',
    inputSchema: { type: 'object', properties: {} },
  },
];

const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

function requireString(args, key) {
  const v = args[key];
  if (typeof v !== 'string' || !v.trim()) throw new UserError(`"${key}" is required and must be a non-empty string`);
  return v;
}

function optionalString(args, key) {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new UserError(`"${key}" must be a string`);
  return v;
}

function optionalNumber(args, key, def, min, max) {
  const v = args[key];
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new UserError(`"${key}" must be a number`);
  return clamp(n, min, max);
}

function optionalInteger(args, key, def, min, max) {
  const v = args[key];
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new UserError(`"${key}" must be an integer`);
  return clamp(n, min, max);
}

function optionalBool(args, key, def) {
  const v = args[key];
  if (v === undefined || v === null) return def;
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new UserError(`"${key}" must be a boolean`);
}

function formatElapsed(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function truncate(text, max) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max)}… (${s.length - max} more chars)` : s;
}

function toolSummary(tools) {
  const parts = tools.slice(0, 12).map((t) => `${t.title || t.kind || t.tool_call_id || 'tool'}${t.status ? ` (${t.status})` : ''}`);
  if (tools.length > 12) parts.push(`+${tools.length - 12} more`);
  return parts.join(', ');
}

function formatJobResult(result, includeThoughts) {
  if (result.status === 'running') {
    const lines = [
      '[dsh-bridge] dsh is still working.',
      `job_id: ${result.job_id}`,
      `session_id: ${result.session_id}`,
      `elapsed: ${formatElapsed(result.elapsed_ms)}`,
      `tools so far: ${result.tools.length}`,
    ];
    if (result.tools.length) lines.push(`tool activity: ${toolSummary(result.tools)}`);
    if (result.partial_answer) lines.push(`partial answer:\n${truncate(result.partial_answer, 4000)}`);
    lines.push(`Call dsh_result(job_id="${result.job_id}", wait_seconds=...) to wait for the answer, or dsh_cancel(job_id="${result.job_id}") to stop it.`);
    return { isError: false, text: lines.join('\n') };
  }
  const footer = [result.status];
  if (result.stop_reason) footer.push(`stop_reason=${result.stop_reason}`);
  footer.push(`session_id=${result.session_id}`);
  if (result.session_config && result.session_config.model) footer.push(`model=${result.session_config.model}`);
  footer.push(`elapsed=${formatElapsed(result.elapsed_ms)}`);
  if (result.tools.length) footer.push(`tools=${result.tools.length}`);
  footer.push(`job_id=${result.job_id}`);
  const footerLine = `[dsh-bridge] ${footer.join(' ')}`;
  let thoughts = '';
  if (includeThoughts && result.thoughts) {
    thoughts = `\n\nThoughts${result.thoughts_truncated ? ' (truncated)' : ''}:\n${truncate(result.thoughts, 8000)}`;
  }
  if (result.status === 'error') {
    return {
      isError: true,
      text: `[dsh-bridge] dsh prompt failed: ${result.error || 'unknown error'}${result.answer ? `\n\nPartial answer:\n${truncate(result.answer, 4000)}` : ''}\n---\n${footerLine}${thoughts}`,
    };
  }
  if (result.status === 'cancelled') {
    return {
      isError: false,
      text: `[dsh-bridge] dsh prompt was cancelled.${result.answer ? `\n\nPartial answer:\n${truncate(result.answer, 4000)}` : ''}\n---\n${footerLine}${thoughts}`,
    };
  }
  let text = result.answer && result.answer.trim() ? result.answer : '(dsh returned an empty answer)';
  if (result.tools.length) text += `\n\nTools used: ${toolSummary(result.tools)}`;
  if (result.permissions.length) {
    text += `\nPermissions requested: ${result.permissions.map((p) => `${p.title || p.kind || 'tool'}: ${p.decision}`).join(', ')}`;
  }
  text += `\n---\n${footerLine}${thoughts}`;
  return { isError: false, text };
}

function formatInbox(agent, result) {
  if (!result.messages.length) {
    return `Inbox for ${agent}: no messages.`;
  }
  const header = `Inbox for ${agent}: ${result.messages.length} message(s), ${result.unread_remaining} unread remaining.`;
  const blocks = result.messages.map((m) => {
    const meta = [`#${m.id}`, `from ${m.from}`, m.created_at, m.read_at ? `read at ${m.read_at}` : 'unread', m.reply_to !== null ? `reply_to #${m.reply_to}` : null]
      .filter(Boolean)
      .join(' · ');
    return `${meta}\n${m.body}`;
  });
  return `${header}\n\n${blocks.join('\n\n')}`;
}

function negotiateProtocolVersion(requested) {
  if (typeof requested === 'string') {
    if (LEGACY_PROTOCOL_VERSIONS.includes(requested)) return requested;
    if (DATE_VERSION_RE.test(requested)) return requested;
  }
  return LEGACY_PROTOCOL_VERSIONS[0];
}

function main() {
  const cli = parseCli(process.argv.slice(2));
  if (cli.help) {
    process.stdout.write(HELP_TEXT);
    return;
  }
  if (cli.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (cli.error) {
    process.stderr.write(`${SERVER_NAME}: ${cli.error}\n`);
    process.exit(2);
  }

  const AGENT = cli.agent;
  const settings = loadSettings(AGENT);
  const log = createLogger(settings);
  const mailbox = new Mailbox(settings, log);
  const acp = new DshService({ settings, log });
  const INSTANCE_ID = newInstanceId();
  const startedAt = Date.now();

  const session = {
    initialized: false,
    protocolVersion: null,
    clientInfo: null,
    shuttingDown: false,
  };

  function clientLabel() {
    const info = session.clientInfo;
    if (!info || typeof info !== 'object') return 'unknown';
    const name = typeof info.name === 'string' && info.name ? info.name : 'unknown';
    const version = typeof info.version === 'string' || typeof info.version === 'number' ? ` ${info.version}` : '';
    return `${name}${version}`;
  }

  function touchPresence(force = false) {
    mailbox.touchAgent({ name: AGENT, client: clientLabel(), instanceId: INSTANCE_ID, force });
  }

  function writeMessage(obj) {
    if (session.shuttingDown) return;
    try {
      process.stdout.write(`${JSON.stringify(obj)}\n`);
    } catch (err) {
      log.warn('failed to write to stdout', { error: err.message });
    }
  }

  function sendResult(id, result) {
    writeMessage({ jsonrpc: '2.0', id, result });
  }

  function sendError(id, code, message, data) {
    const error = { code, message };
    if (data !== undefined) error.data = data;
    writeMessage({ jsonrpc: '2.0', id, error });
  }

  function toolError(message) {
    return { isError: true, content: [{ type: 'text', text: `Error: ${message}` }] };
  }

  async function handleAskDsh(args) {
    const { job } = await acp.askDsh({
      prompt: requireString(args, 'prompt'),
      cwd: optionalString(args, 'cwd'),
      session_id: optionalString(args, 'session_id'),
      model: optionalString(args, 'model'),
      reasoning_effort: optionalString(args, 'reasoning_effort'),
      wait: optionalBool(args, 'wait', true),
      timeout_seconds: optionalNumber(args, 'timeout_seconds', 600, 1, 3600),
      approve_permissions: optionalBool(args, 'approve_permissions', true),
    });
    const structured = acp.jobResult(job, { includeThoughts: false });
    const formatted = formatJobResult(structured, false);
    return { content: [{ type: 'text', text: formatted.text }], structuredContent: structured, ...(formatted.isError ? { isError: true } : {}) };
  }

  async function handleDshResult(args) {
    const jobId = requireString(args, 'job_id');
    const waitSeconds = optionalNumber(args, 'wait_seconds', 0, 0, 300);
    const includeThoughts = optionalBool(args, 'include_thoughts', false);
    const { result } = await acp.getJobResult(jobId, { wait_seconds: waitSeconds, include_thoughts: includeThoughts });
    const formatted = formatJobResult(result, includeThoughts);
    return { content: [{ type: 'text', text: formatted.text }], structuredContent: result, ...(formatted.isError ? { isError: true } : {}) };
  }

  async function handleDshCancel(args) {
    const res = await acp.cancel({ job_id: optionalString(args, 'job_id'), session_id: optionalString(args, 'session_id') });
    let text;
    if (res.already_finished) {
      text = `[dsh-bridge] job ${res.job_id} already finished with status=${res.status}${res.stop_reason ? ` (stop_reason=${res.stop_reason})` : ''}; nothing to cancel.`;
    } else if (res.still_running) {
      text = `[dsh-bridge] cancel requested for job ${res.job_id} (session ${res.session_id}); it is still winding down. Check dsh_result(job_id="${res.job_id}") again shortly.`;
    } else if (res.error) {
      text = `[dsh-bridge] cancel could not stop job ${res.job_id}: ${res.error}`;
    } else {
      text = `[dsh-bridge] job ${res.job_id} (session ${res.session_id}) is now status=${res.status}${res.stop_reason ? ` stop_reason=${res.stop_reason}` : ''} after ${formatElapsed(res.elapsed_ms || 0)}.`;
    }
    return { content: [{ type: 'text', text }], structuredContent: res, ...(res.error ? { isError: true } : {}) };
  }

  async function handleListSessions(args) {
    const cwd = optionalString(args, 'cwd');
    const limit = optionalInteger(args, 'limit', 20, 1, 100);
    const res = await acp.listSessions({ cwd, limit });
    const lines = [];
    if (res.active_sessions.length) {
      lines.push('Active in this bridge instance:');
      for (const s of res.active_sessions) {
        lines.push(`- ${s.session_id}  cwd=${s.cwd}${s.title ? `  title=${s.title}` : ''}${s.busy ? `  BUSY(${s.busy_job_id})` : ''}`);
      }
    }
    if (res.sessions.length) {
      if (lines.length) lines.push('');
      lines.push(`Persisted sessions${res.cwd_filter ? ` (cwd=${res.cwd_filter})` : ''}:`);
      for (const s of res.sessions) {
        lines.push(`- ${s.session_id}  cwd=${s.cwd}${s.title ? `  title=${s.title}` : ''}${s.updated_at ? `  updated=${s.updated_at}` : ''}`);
      }
    }
    if (!lines.length) lines.push('No dsh sessions found.');
    lines.push('', 'Pass a session_id to ask_dsh to continue one of these sessions.');
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: res };
  }

  async function handleSendMessage(args) {
    const toRaw = requireString(args, 'to').trim();
    const body = requireString(args, 'message');
    const replyTo = optionalInteger(args, 'reply_to', null, 1, Number.MAX_SAFE_INTEGER);
    const waitSeconds = optionalNumber(args, 'wait_for_reply_seconds', 0, 0, 600);
    const known = mailbox.listAgents(AGENT).agents.map((a) => a.name);
    let to = toRaw;
    if (!known.includes(to)) {
      const lower = to.toLowerCase();
      const matches = known.filter((n) => n.toLowerCase() === lower);
      if (matches.length === 1) to = matches[0];
    }
    if (to === AGENT) throw new UserError(`Cannot send a message to yourself ("${AGENT}"). Use a peer agent such as "${known.find((n) => n !== AGENT) || 'dsh'}".`);
    const sent = mailbox.send({ from: AGENT, to, body, replyTo: replyTo === null ? undefined : replyTo, client: clientLabel(), instanceId: INSTANCE_ID });
    mailbox.touchAgent({ name: AGENT, client: clientLabel(), instanceId: INSTANCE_ID });
    let reply = null;
    let replyTimedOut = false;
    if (waitSeconds > 0) {
      reply = await mailbox.waitForReply({ agent: AGENT, from: to, replyTo: sent.message.id, timeoutMs: waitSeconds * 1000 });
      replyTimedOut = !reply;
    }
    const structured = {
      message_id: sent.message.id,
      from: AGENT,
      to,
      created_at: sent.message.created_at,
      reply_to: sent.message.reply_to,
      recipient_registered: sent.recipient_registered,
      recipient_online: sent.recipient_online,
      reply,
      reply_timed_out: replyTimedOut,
    };
    const lines = [];
    const stateText = sent.recipient_online
      ? 'recipient is online'
      : sent.recipient_registered
        ? 'recipient is registered but currently offline; it will see the message when it checks its inbox'
        : 'recipient is not registered yet; the message is queued and will be delivered when it checks its inbox';
    lines.push(`Message #${sent.message.id} sent from ${AGENT} to ${to} (${stateText}).`);
    if (sent.message.reply_to !== null) lines.push(`Threaded as reply to #${sent.message.reply_to}.`);
    if (!sent.recipient_registered) {
      if (sent.known_agents.length) lines.push(`Registered peer agents: ${sent.known_agents.join(', ')}. Check the spelling if that was not intended.`);
      else lines.push('No peer agents are registered yet. Ask the peer to start its dsh-bridge MCP server (list_agents shows peers).');
    }
    if (reply) {
      lines.push('', `Reply from ${to} (#${reply.id}, ${reply.created_at}):`, reply.body);
    } else if (waitSeconds > 0) {
      lines.push('', `No reply from ${to} within ${waitSeconds}s. It may read the message later; use wait_for_messages or check_inbox to collect the reply.`);
    }
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: structured };
  }

  async function handleCheckInbox(args) {
    const agent = optionalString(args, 'agent') || AGENT;
    if (!NAME_RE.test(agent)) throw new UserError(`Invalid agent name "${agent}".`);
    const result = mailbox.inbox(agent, {
      unreadOnly: optionalBool(args, 'unread_only', true),
      markRead: optionalBool(args, 'mark_read', true),
      limit: optionalInteger(args, 'limit', 20, 1, 100),
      from: optionalString(args, 'from') || null,
    });
    return { content: [{ type: 'text', text: formatInbox(agent, result) }], structuredContent: result };
  }

  async function handleWaitForMessages(args) {
    const agent = optionalString(args, 'agent') || AGENT;
    if (!NAME_RE.test(agent)) throw new UserError(`Invalid agent name "${agent}".`);
    const timeoutSeconds = optionalNumber(args, 'timeout_seconds', 30, 1, 600);
    const markRead = optionalBool(args, 'mark_read', true);
    const limit = optionalInteger(args, 'limit', 20, 1, 100);
    const started = Date.now();
    const result = await mailbox.waitForMessages(agent, { timeoutMs: timeoutSeconds * 1000, markRead, limit });
    const structured = { ...result, waited_seconds: Math.round((Date.now() - started) / 100) / 10 };
    const text = result.timed_out
      ? `No new messages for ${agent} within ${timeoutSeconds}s.`
      : formatInbox(agent, result);
    return { content: [{ type: 'text', text }], structuredContent: structured };
  }

  async function handleListAgents() {
    const res = mailbox.listAgents(AGENT);
    const lines = [`Agents in the shared mailbox (home: ${settings.home}):`];
    if (!res.agents.length) lines.push('- (none registered yet)');
    for (const a of res.agents) {
      const bits = [
        a.online ? `online (pid ${a.pid})` : 'offline',
        a.client ? `client=${a.client}` : null,
        a.last_seen_at ? `last_seen=${a.last_seen_at}` : null,
        a.is_self ? 'you' : null,
        `${a.unread} unread`,
      ].filter(Boolean);
      lines.push(`- ${a.name}: ${bits.join(' · ')}`);
    }
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: { self: AGENT, bridge_home: settings.home, ...res } };
  }

  async function handleBridgeStatus() {
    const agents = mailbox.listAgents(AGENT);
    const mailboxStats = mailbox.stats();
    const acpStatus = acp.status();
    const structured = {
      server: SERVER_NAME,
      version: VERSION,
      agent: AGENT,
      instance_id: INSTANCE_ID,
      pid: process.pid,
      uptime_seconds: Math.round((Date.now() - startedAt) / 1000),
      mcp: {
        initialized: session.initialized,
        protocol_version: session.protocolVersion,
        client: clientLabel(),
      },
      bridge_home: settings.home,
      mailbox: mailboxStats,
      agents: agents.agents,
      acp: acpStatus,
    };
    const lines = [
      `${SERVER_NAME} ${VERSION} · agent=${AGENT} · pid=${process.pid} · mcp=${session.protocolVersion || 'not initialized'} · client=${clientLabel()}`,
      `bridge_home: ${settings.home}`,
      `mailbox: ${mailboxStats.total_messages} messages (${mailboxStats.unread_messages} unread), agents: ${agents.agents.map((a) => `${a.name}${a.online ? '' : ' (offline)'}${a.unread ? ` [${a.unread} unread]` : ''}`).join(', ') || 'none'}`,
      `dsh ACP: ${acpStatus.worker_running ? `running (pid ${acpStatus.worker_pid})` : 'not running (starts on first ask_dsh)'} · profile=${acpStatus.dsh_profile} · installed=${acpStatus.dsh_installed}`,
      `dsh sessions: ${acpStatus.active_sessions.length} active · ${acpStatus.known_sessions} known · running jobs: ${acpStatus.running_jobs.length} (max ${acpStatus.max_concurrent_prompts})`,
    ];
    for (const j of acpStatus.running_jobs) lines.push(`- job ${j.job_id} · session ${j.session_id} · ${formatElapsed(j.elapsed_ms)} · ${j.prompt_preview}`);
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: structured };
  }

  const HANDLERS = {
    ask_dsh: handleAskDsh,
    dsh_result: handleDshResult,
    dsh_cancel: handleDshCancel,
    list_dsh_sessions: handleListSessions,
    send_message: handleSendMessage,
    check_inbox: handleCheckInbox,
    wait_for_messages: handleWaitForMessages,
    list_agents: handleListAgents,
    bridge_status: handleBridgeStatus,
  };

  async function handleToolCall(id, params) {
    const name = params && params.name;
    if (typeof name !== 'string' || !TOOL_NAMES.has(name)) {
      sendError(id, -32602, `Unknown tool: ${name}`);
      return;
    }
    const args = params.arguments === undefined || params.arguments === null ? {} : params.arguments;
    if (typeof args !== 'object' || Array.isArray(args)) {
      sendResult(id, toolError('Tool arguments must be an object.'));
      return;
    }
    touchPresence();
    try {
      const result = await HANDLERS[name](args);
      sendResult(id, result);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (!(err instanceof UserError)) {
        log.warn('tool call failed', { tool: name, error: message.slice(0, 500) });
      }
      sendResult(id, toolError(message));
    }
  }

  async function handleRequest(msg) {
    const { id, method, params } = msg;
    switch (method) {
      case 'initialize': {
        const p = params && typeof params === 'object' ? params : {};
        session.clientInfo = p.clientInfo && typeof p.clientInfo === 'object' ? p.clientInfo : null;
        session.protocolVersion = negotiateProtocolVersion(p.protocolVersion);
        session.initialized = true;
        try {
          mailbox.registerAgent({ name: AGENT, client: clientLabel(), instanceId: INSTANCE_ID });
        } catch (err) {
          log.warn('failed to register agent in mailbox', { error: err.message });
        }
        log.info('mcp initialize', {
          requested_protocol: p.protocolVersion,
          negotiated_protocol: session.protocolVersion,
          client: session.clientInfo,
        });
        sendResult(id, {
          protocolVersion: session.protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: VERSION },
          instructions: INSTRUCTIONS,
        });
        return;
      }
      case 'ping':
        sendResult(id, {});
        return;
      case 'tools/list':
        sendResult(id, { tools: TOOLS });
        return;
      case 'tools/call':
        await handleToolCall(id, params || {});
        return;
      case 'resources/list':
        sendResult(id, { resources: [] });
        return;
      case 'resources/templates/list':
        sendResult(id, { resourceTemplates: [] });
        return;
      case 'prompts/list':
        sendResult(id, { prompts: [] });
        return;
      case 'logging/setLevel':
        sendResult(id, {});
        return;
      default:
        sendError(id, -32601, `Method not found: ${method}`);
    }
  }

  function handleNotification(msg) {
    const { method, params } = msg;
    if (method === 'notifications/initialized') {
      log.info('mcp client initialized');
      return;
    }
    if (method === 'notifications/cancelled') {
      log.info('mcp client cancelled a request', { request_id: params && params.requestId, reason: params && params.reason });
      return;
    }
    log.debug('mcp notification ignored', { method });
  }

  function handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      sendError(null, -32700, 'Parse error');
      return;
    }
    if (Array.isArray(msg)) {
      sendError(null, -32600, 'Invalid Request: batches are not supported');
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') {
      if (msg && msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) return;
      sendError(msg && msg.id !== undefined ? msg.id : null, -32600, 'Invalid Request');
      return;
    }
    const hasId = msg.id !== undefined && msg.id !== null;
    if (!hasId) {
      handleNotification(msg);
      return;
    }
    handleRequest(msg).catch((err) => {
      const message = err && err.message ? err.message : String(err);
      log.error('request handler crashed', { method: msg.method, error: message.slice(0, 500) });
      sendError(msg.id, -32603, `Internal error: ${message}`);
    });
  }

  async function shutdown(reason, exitCode = 0) {
    if (session.shuttingDown) return;
    session.shuttingDown = true;
    log.info('shutting down', { reason });
    try {
      mailbox.deregisterAgent({ name: AGENT, instanceId: INSTANCE_ID });
    } catch {}
    const hardTimer = setTimeout(() => process.exit(exitCode), 8000);
    try {
      await acp.shutdown();
    } catch {}
    clearTimeout(hardTimer);
    process.exit(exitCode);
  }

  process.stdin.setEncoding('utf8');
  let buffer = '';
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.trim()) handleLine(line);
    }
  });
  process.stdin.on('end', () => shutdown('stdin_end'));
  process.stdin.on('close', () => shutdown('stdin_close'));
  process.stdin.on('error', () => shutdown('stdin_error'));
  process.stdout.on('error', () => shutdown('stdout_error'));
  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('SIGHUP', () => shutdown('SIGHUP', 0));
  process.on('unhandledRejection', (err) => {
    log.error('unhandled rejection', { error: err && err.message ? err.message : String(err) });
  });
  process.on('uncaughtException', (err) => {
    log.error('uncaught exception', { error: err && err.stack ? err.stack.slice(0, 1000) : String(err) });
    shutdown('uncaughtException', 1);
  });

  log.info('dsh-bridge starting', { version: VERSION, agent: AGENT, pid: process.pid, node: process.version, home: settings.home, cwd: process.cwd() });
}

main();
