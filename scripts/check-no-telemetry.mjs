import fs from 'node:fs';
import path from 'node:path';

const ROOTS = ['src', 'entrypoints'];
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']);
const SKIP_DIRS = new Set(['__tests__']);
const SKIP_PREFIXES = ['src/background/checks/', 'src/background/scenarios/'];
const FETCH_ALLOWLIST_PREFIXES = ['src/llm/'];
const FETCH_ALLOWLIST_FILES = new Set(['src/store/mcp.ts', 'src/background/autorun.ts']);

const BANNED_PATTERNS = [
  { name: 'navigator.sendBeacon', regex: /navigator\.sendBeacon/i },
  { name: 'XMLHttpRequest', regex: /\bXMLHttpRequest\b/i },
  { name: 'WebSocket', regex: /\bWebSocket\b/i },
  { name: 'EventSource', regex: /\bEventSource\b/i },
  { name: 'setUninstallURL', regex: /\bsetUninstallURL\b/i },
  { name: 'posthog', regex: /posthog/i },
  { name: 'sentry', regex: /sentry/i },
  { name: 'mixpanel', regex: /mixpanel/i },
  { name: 'amplitude', regex: /amplitude/i },
  { name: 'google-analytics', regex: /google-analytics/i },
  { name: 'gtag(', regex: /\bgtag\s*\(/i },
  { name: 'utm_source', regex: /utm_source/i },
  { name: 'utm_medium', regex: /utm_medium/i },
  { name: 'HTTP-Referer', regex: /http-referer/i },
  { name: 'X-Title', regex: /x-title/i },
];

const FETCH_CALL_REGEX = /\bfetch\s*\(/;

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function isSkippedPath(relPosix) {
  return SKIP_PREFIXES.some(prefix => relPosix.startsWith(prefix));
}

function isFetchAllowlisted(relPosix) {
  if (FETCH_ALLOWLIST_FILES.has(relPosix)) {
    return true;
  }
  return FETCH_ALLOWLIST_PREFIXES.some(prefix => relPosix.startsWith(prefix));
}

/**
 * Strips single-line (//) and block (/* *\/) comments while preserving newlines
 * and skipping over quoted string literals so URLs like "https://..." are kept intact.
 */
function stripComments(source) {
  let result = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          result += '\n';
        }
        i += 1;
      }
      i += 2;
      continue;
    }

    // String or template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      result += ch;
      i += 1;
      while (i < len) {
        const cur = source[i];
        result += cur;
        if (cur === '\\' && i + 1 < len) {
          i += 1;
          result += source[i];
          i += 1;
          continue;
        }
        i += 1;
        if (cur === quote) {
          break;
        }
      }
      continue;
    }

    result += ch;
    i += 1;
  }

  return result;
}

function collectFiles(rootDir, baseDir, out) {
  if (!fs.existsSync(rootDir)) {
    return;
  }
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    const relPosix = toPosix(path.relative(baseDir, fullPath));

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || isSkippedPath(`${relPosix}/`)) {
        continue;
      }
      collectFiles(fullPath, baseDir, out);
      continue;
    }

    if (!entry.isFile() || isSkippedPath(relPosix)) {
      continue;
    }
    if (!CODE_EXTENSIONS.has(path.extname(entry.name))) {
      continue;
    }
    out.push({ fullPath, relPosix });
  }
}

function main() {
  const cwd = process.cwd();
  const files = [];
  for (const root of ROOTS) {
    collectFiles(path.join(cwd, root), cwd, files);
  }
  files.sort((a, b) => a.relPosix.localeCompare(b.relPosix));

  const violations = [];

  for (const { fullPath, relPosix } of files) {
    const content = fs.readFileSync(fullPath, 'utf8');
    const rawLines = content.split(/\r?\n/);

    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      for (const pattern of BANNED_PATTERNS) {
        if (pattern.regex.test(line)) {
          violations.push({
            file: relPosix,
            line: i + 1,
            rule: pattern.name,
            snippet: line.trim(),
          });
        }
      }
    }

    if (!isFetchAllowlisted(relPosix)) {
      const codeLines = stripComments(content).split(/\r?\n/);
      for (let i = 0; i < codeLines.length; i += 1) {
        if (FETCH_CALL_REGEX.test(codeLines[i])) {
          violations.push({
            file: relPosix,
            line: i + 1,
            rule: 'fetch() outside allowlist',
            snippet: rawLines[i].trim(),
          });
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(`Found ${violations.length} telemetry/network policy violation(s):\n`);
    for (const v of violations) {
      console.error(`${v.file}:${v.line} [${v.rule}] ${v.snippet}`);
    }
    process.exit(1);
  }

  console.log(`check-no-telemetry: scanned ${files.length} file(s), 0 violations.`);
}

main();
