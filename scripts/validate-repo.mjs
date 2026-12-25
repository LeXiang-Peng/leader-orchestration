#!/usr/bin/env node
/**
 * Repository structure and Markdown link validation.
 *
 * Usage: node scripts/validate-repo.mjs [--root .]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
let root = process.cwd();
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--root' && args[i + 1]) root = path.resolve(args[++i]);
}

const errors = [];
const requiredFiles = [
  'README.md',
  'AGENTS.md',
  'LICENSE',
  'NOTICE.md',
  '.gitignore',
  '.github/workflows/validate.yml',
  'scripts/test-skill-tools.ps1',
  'skills/leader-orchestration/SKILL.md',
  'skills/leader-orchestration/CHANGELOG.md',
  'skills/leader-orchestration/references/context-and-budget.md',
  'skills/leader-orchestration/references/leadership-and-review.md',
  'skills/leader-orchestration/references/maintenance.md',
  'skills/leader-orchestration/references/members.md',
  'skills/leader-orchestration/references/recovery.md',
  'skills/leader-orchestration/references/economy.md',
  'skills/leader-orchestration/references/cost-policy.json',
  'skills/leader-orchestration/references/templates.md',
  'skills/leader-orchestration/references/worklist.md',
  'skills/leader-orchestration/scripts/check-worklist.ps1',
  'skills/leader-orchestration/scripts/check-metrics.ps1',
  'skills/leader-orchestration/scripts/summarize-metrics.ps1',
  'skills/leader-orchestration/scripts/budgets.json',
  'skills/leader-orchestration/scripts/new-version.ps1',
  'skills/leader-orchestration/scripts/start-member.ps1',
  'skills/leader-orchestration/scripts/validate-skill.ps1',
  'skills/leader-orchestration/snapshots/v3.0/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.1/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.2/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.3/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.4/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.5/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.6/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.7/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.8/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.9/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.10/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.11/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.12/SKILL.md',
  'skills/leader-orchestration/snapshots/v3.13/SKILL.md',
  'skills/leader-orchestration/snapshots/v4.0/SKILL.md',
  'bridges/dsh-doubao/index.js',
  'bridges/dsh-doubao/package.json',
  'bridges/dsh-doubao/README.md',
  'bridges/dsh-doubao/LICENSE',
  'bridges/dsh-marvis/index.js',
  'bridges/dsh-marvis/package.json',
  'bridges/dsh-marvis/README.md',
  'bridges/dsh-marvis/LICENSE',
  'bridges/dsh-wb/index.js',
  'bridges/dsh-wb/client.js',
  'bridges/dsh-wb/package.json',
  'bridges/dsh-wb/LICENSE',
  'bridges/dsh-bridge-mcp/server.js',
  'bridges/dsh-bridge-mcp/package.json',
  'bridges/dsh-bridge-mcp/README.md',
  'bridges/dsh-bridge-mcp/LICENSE',
  'bridges/dsh-bridge-mcp/VERIFICATION.md',
  'bridges/jimeng-web/LICENSE',
  'bridges/jimeng-web/README.md',
  'bridges/jimeng-web/VERIFICATION.md',
  'bridges/jimeng-web/cdp-eval.mjs',
  'bridges/jimeng-web/jimeng-enter-agent.mjs',
  'bridges/jimeng-web/jimeng-send-test.mjs',
  'docs/compatibility.md',
  'docs/bridge-authoring.md',
  'docs/architecture.md',
  'docs/permissions.md',
  'docs/agents/doubao.md',
  'docs/agents/marvis.md',
  'docs/agents/workbuddy.md',
  'docs/agents/cursor.md',
  'docs/agents/opencode.md',
  'docs/agents/qoder-cn.md',
  'docs/agents/dsh.md',
  'docs/agents/jimeng.md',
];

for (const rel of requiredFiles) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) errors.push(`missing required file: ${rel}`);
}

// Skill version consistency: the latest snapshot must match the README badge,
// the top CHANGELOG heading, and the requiredFiles list above.
const skillRootRel = 'skills/leader-orchestration';
const snapshotRoot = path.join(root, skillRootRel, 'snapshots');
if (fs.existsSync(snapshotRoot)) {
  const snapshots = fs.readdirSync(snapshotRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^v\d+\.\d+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const [am, an] = a.slice(1).split('.').map(Number);
      const [bm, bn] = b.slice(1).split('.').map(Number);
      return am - bm || an - bn;
    });
  const latest = snapshots.at(-1);
  if (!latest) {
    errors.push('no skill snapshot found under snapshots/');
  } else {
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    const badge = readme.match(/\[!\[Skill (v\d+\.\d+)\]\(/);
    if (!badge) errors.push('README.md missing Skill version badge');
    else if (badge[1] !== latest) errors.push(`README.md Skill badge ${badge[1]} != latest snapshot ${latest}`);

    const changelog = fs.readFileSync(path.join(root, skillRootRel, 'CHANGELOG.md'), 'utf8');
    const firstHeading = changelog.match(/^##\s+(v\d+\.\d+)(（当前）)?\s*$/m);
    if (!firstHeading) errors.push('CHANGELOG.md missing version heading');
    else {
      if (firstHeading[1] !== latest) errors.push(`CHANGELOG.md first version ${firstHeading[1]} != latest snapshot ${latest}`);
      if (!firstHeading[2]) errors.push(`CHANGELOG.md first version ${firstHeading[1]} must be marked （当前）`);
    }

    const latestRel = `${skillRootRel}/snapshots/${latest}/SKILL.md`;
    if (!requiredFiles.includes(latestRel)) errors.push(`requiredFiles missing latest snapshot: ${latestRel}`);
  }
}

const skipDirs = new Set(['.git', 'node_modules', '_control', '.leader', 'coverage', '.cache', '.dsh-bridge']);
const mdFiles = [];
const jsonFiles = [];
const jsonlFiles = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const full = path.join(dir, entry.name);
      if (entry.name.toLowerCase().endsWith('.md')) mdFiles.push(full);
      if (entry.name.toLowerCase().endsWith('.json')) jsonFiles.push(full);
      if (entry.name.toLowerCase().endsWith('.jsonl')) jsonlFiles.push(full);
    }
  }
}

walk(root);

for (const file of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(`invalid JSON: ${path.relative(root, file)} (${error.message})`);
  }
}

const metricsEnums = {
  mode: ['orchestrated', 'single-agent', 'mixed'],
  independentVerify: ['pass', 'fail', 'pending', 'not_required'],
  failureCause: ['none', 'rule', 'model', 'env', 'requirement'],
};
const metricsRequired = ['task', 'level', 'mode', 'reworkRounds', 'firstPassAccept', 'independentVerify', 'blocked', 'stallStop', 'durationMin', 'tokens', 'calls', 'failureCause', 'lesson'];

function validateMetricsRow(row, where) {
  const errs = [];
  if (!row || typeof row !== 'object' || Array.isArray(row)) return [`${where}: row must be a JSON object`];
  for (const key of metricsRequired) {
    if (!Object.hasOwn(row, key)) errs.push(`${where}: missing field '${key}'`);
  }
  if ('task' in row && (typeof row.task !== 'string' || row.task.trim() === '')) errs.push(`${where}: task must be a non-empty string`);
  if ('level' in row && row.level !== 'L2') errs.push(`${where}: level must be 'L2'`);
  for (const [key, allowed] of Object.entries(metricsEnums)) {
    if (key in row && !allowed.includes(row[key])) errs.push(`${where}: ${key} must be one of ${allowed.join('/')}`);
  }
  if ('reworkRounds' in row && (!Number.isInteger(row.reworkRounds) || row.reworkRounds < 0)) errs.push(`${where}: reworkRounds must be an integer >= 0`);
  for (const key of ['firstPassAccept', 'blocked', 'stallStop']) {
    if (key in row && typeof row[key] !== 'boolean') errs.push(`${where}: ${key} must be boolean`);
  }
  if ('lesson' in row && typeof row.lesson !== 'string') errs.push(`${where}: lesson must be string`);
  if ('durationMin' in row && row.durationMin !== null && (typeof row.durationMin !== 'number' || !Number.isFinite(row.durationMin) || row.durationMin < 0)) errs.push(`${where}: durationMin must be number >= 0 or null`);
  for (const key of ['tokens', 'calls']) {
    if (key in row && row[key] !== null && (!Number.isInteger(row[key]) || row[key] < 0)) errs.push(`${where}: ${key} must be integer >= 0 or null`);
  }
  if (row.firstPassAccept === true && Number.isInteger(row.reworkRounds) && row.reworkRounds !== 0) errs.push(`${where}: firstPassAccept=true requires reworkRounds=0`);
  if (row.firstPassAccept === true && ['fail', 'pending'].includes(row.independentVerify)) errs.push(`${where}: firstPassAccept=true conflicts with independentVerify=${row.independentVerify}`);
  return errs;
}

for (const file of jsonlFiles) {
  const rel = path.relative(root, file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  let rows = 0;
  lines.forEach((line, idx) => {
    if (line.trim() === '') return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      errors.push(`invalid JSONL: ${rel}:${idx + 1} (${error.message})`);
      return;
    }
    rows += 1;
    if (path.basename(file) === 'metrics.jsonl') {
      for (const message of validateMetricsRow(parsed, `${rel}:${idx + 1}`)) errors.push(message);
    }
  });
  if (path.basename(file) === 'metrics.jsonl' && rows === 0) errors.push(`empty metrics file: ${rel}`);
}

const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
for (const file of mdFiles) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  let inFence = false;
  lines.forEach((line, idx) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const prose = line.replace(/`[^`]*`/g, '');
    for (const m of prose.matchAll(linkRe)) {
      let target = m[1].trim();
      if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
      if (!target || /^(?:https?:|mailto:|#)/i.test(target)) continue;
      const targetPath = target.split('#')[0].trim();
      if (!targetPath) continue;
      if (/[<>{}]/.test(targetPath)) {
        errors.push(`placeholder link: ${path.relative(root, file)}:${idx + 1} -> ${target}`);
        continue;
      }
      let decoded = targetPath;
      try { decoded = decodeURIComponent(targetPath); } catch { /* keep raw */ }
      const resolved = path.resolve(path.dirname(file), decoded);
      if (!fs.existsSync(resolved)) {
        errors.push(`broken link: ${path.relative(root, file)}:${idx + 1} -> ${target}`);
      }
    }
  });
}

for (const dir of ['examples/configs/qoder-cn', 'examples/configs/opencode', 'examples/configs/cursor', 'examples/configs/dsh']) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full) || fs.readdirSync(full).length === 0) {
    errors.push(`missing or empty config example directory: ${dir}`);
  }
}

if (errors.length > 0) {
  console.error(`FAIL: ${errors.length} repository validation error(s)`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}

console.log(`PASS: ${requiredFiles.length} required files, ${mdFiles.length} markdown files, ${jsonFiles.length} JSON files, ${jsonlFiles.length} JSONL files checked`);
