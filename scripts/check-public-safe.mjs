#!/usr/bin/env node
/**
 * Public-release privacy/secret scan.
 *
 * Usage:
 *   node scripts/check-public-safe.mjs
 *   node scripts/check-public-safe.mjs --terms 12345,internal-handle
 *   node scripts/check-public-safe.mjs --root .
 *
 * This is a deterministic backstop, not a substitute for human review.
 * It prints only file/line/rule and a masked snippet, never the raw match.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
let root = process.cwd();
const extraTerms = [];

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--root' && args[i + 1]) {
    root = path.resolve(args[++i]);
  } else if (args[i] === '--terms' && args[i + 1]) {
    extraTerms.push(...args[++i].split(',').map((s) => s.trim()).filter(Boolean));
  }
}

const skipDirs = new Set([
  '.git',
  'node_modules',
  '_control',
  '.leader',
  'coverage',
  '.cache',
  '.dsh-bridge',
  '.test-home',
  '.tmp',
]);

const binaryExt = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.exe', '.dll', '.zip',
  '.tgz', '.gz', '.7z', '.pdf', '.woff', '.woff2', '.ttf', '.mp3', '.mp4',
  '.asar', '.node',
]);

const rules = [
  { id: 'private-key', re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g },
  { id: 'openai-style-key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { id: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/gi },
  { id: 'seed-token-query', re: /[?&]wbSeedToken=[A-Za-z0-9]+/gi },
  { id: 'windows-user-path', re: /[A-Za-z]:\\Users\\[^\\\s`'"<>]+/g },
  { id: 'posix-user-path', re: /(?:^|[\s`'"(])\/(?:home|Users)\/[A-Za-z0-9._-]+/g },
  { id: 'email-address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { id: 'cn-mobile', re: /(?<!\d)1[3-9]\d{9}(?!\d)/g },
  { id: 'labelled-qq', re: /\bQQ\s*[:：]?\s*\d{5,12}\b/gi },
  { id: 'private-ipv4', re: /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g },
  { id: 'credential-assignment', re: /(?:access_token|refresh_token|api[_-]?key|apikey|client_secret|password)\s*[=:]\s*["']?[A-Za-z0-9_\-./+=]{12,}/gi },
];

const dynamicTerms = new Set(extraTerms);
if (process.env.DSH_SCAN_TERMS) {
  for (const term of process.env.DSH_SCAN_TERMS.split(',').map((s) => s.trim())) {
    if (term) dynamicTerms.add(term);
  }
}

try {
  const username = os.userInfo().username;
  if (username && username.length >= 4 && !['runner', 'root', 'user', 'admin'].includes(username)) {
    dynamicTerms.add(username);
  }
} catch {
  // No OS user info (for example, a locked-down CI container): skip this rule.
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const full = path.join(dir, entry.name);
      if (binaryExt.has(path.extname(entry.name).toLowerCase())) continue;
      if (fs.statSync(full).size > 2 * 1024 * 1024) continue;
      files.push(full);
    }
  }
}

walk(root);

const hits = [];
for (const file of files) {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8192).includes(0)) continue;
  const text = buf.toString('utf8');
  const lines = text.split(/\r?\n/);

  for (const term of dynamicTerms) {
    const re = new RegExp(escapeRe(term), 'g');
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(re)) {
        hits.push({
          file,
          line: idx + 1,
          rule: 'local-user-term',
          masked: line.slice(0, m.index) + '***' + line.slice(m.index + m[0].length),
        });
      }
    });
  }

  for (const rule of rules) {
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(rule.re)) {
        if (rule.id === 'email-address') {
          if (/@example\.(?:com|org|net|invalid)$/i.test(m[0])) continue;
          if (m[0].toLowerCase() === 'git@github.com') continue;
        }
        const start = m.index ?? 0;
        const masked = line.slice(0, start) + '***' + line.slice(start + m[0].length);
        hits.push({ file, line: idx + 1, rule: rule.id, masked });
      }
    });
  }
}

if (hits.length > 0) {
  console.error(`FAIL: ${hits.length} potential privacy/secret hit(s) in public files`);
  for (const hit of hits) {
    const rel = path.relative(root, hit.file).replaceAll('\\', '/');
    console.error(`  ${rel}:${hit.line} [${hit.rule}] ${hit.masked.trim().slice(0, 180)}`);
  }
  process.exit(1);
}

console.log(`PASS: privacy scan clean (${files.length} public text files checked)`);
