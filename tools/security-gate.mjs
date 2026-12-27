#!/usr/bin/env node
/**
 * Deterministic public-safety gate for Paper Lantern publishing.
 * Scans posts/, social/, and top-level docs for accidental leaks:
 *  - local filesystem paths, emails, API keys/tokens
 *  - optional private deny-list loaded from PUBLISH_DENY_FILE or PUBLISH_DENY_TERMS
 *    (kept strictly outside this public repository)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const BUILTIN_PATTERNS = [
  { name: "windows-abs-path", re: /\b[A-Za-z]:\\[^\s"'`]+/g },
  { name: "unix-home-path", re: /\/(?:Users|home)\/[A-Za-z0-9._-]+(?:\/|\b)/g },
  { name: "email-address", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { name: "api-secret-token", re: /\b(?:sk-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|gh[opsu]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g },
];

const IGNORE_DIRS = new Set([".git", "_site", "node_modules", ".ax-cache"]);
const SCAN_EXTS = new Set([".md", ".json", ".html", ".txt", ".xml", ".mjs", ".js", ".yml", ".yaml"]);

function loadDenyTerms() {
  const terms = [];
  const fileEnv = process.env.PUBLISH_DENY_FILE;
  const localFallback = path.join(ROOT, ".publish-deny.local.txt");
  const candidateFiles = [fileEnv, fs.existsSync(localFallback) ? localFallback : null].filter(Boolean);

  for (const file of candidateFiles) {
    if (!fs.existsSync(file)) {
      console.error(`SECURITY_GATE_ERROR: PUBLISH_DENY_FILE not found: ${file}`);
      process.exit(2);
    }
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      terms.push(line);
    }
  }
  if (process.env.PUBLISH_DENY_TERMS) {
    for (const part of process.env.PUBLISH_DENY_TERMS.split(",")) {
      const t = part.trim();
      if (t) terms.push(t);
    }
  }
  return [...new Set(terms)];
}

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (SCAN_EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

export function runSecurityGate({ quiet = false } = {}) {
  const files = collectFiles(ROOT);
  const denyTerms = loadDenyTerms();
  const findings = [];

  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    // Skip security-gate.mjs itself because it defines the detection regexes.
    if (rel === "tools/security-gate.mjs") continue;
    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      for (const pat of BUILTIN_PATTERNS) {
        pat.re.lastIndex = 0;
        let m;
        while ((m = pat.re.exec(line)) !== null) {
          // Allow example placeholder paths in CLAUDE.md and GitHub noreply addresses
          if (rel === "CLAUDE.md" && m[0].includes("/path/to/")) continue;
          if (pat.name === "email-address" && m[0].endsWith("@users.noreply.github.com")) continue;
          findings.push({ file: rel, line: idx + 1, rule: pat.name, match: "[REDACTED]" });
        }
      }
      const lower = line.toLowerCase();
      for (const term of denyTerms) {
        if (lower.includes(term.toLowerCase())) {
          findings.push({ file: rel, line: idx + 1, rule: "private-deny-term", match: "[REDACTED]" });
        }
      }
    });
  }

  if (findings.length > 0) {
    for (const f of findings) {
      console.error(`SECURITY_GATE_FAIL ${f.file}:${f.line} [${f.rule}] ${f.match}`);
    }
    return { ok: false, files: files.length, denyTerms: denyTerms.length, findings };
  }
  if (!quiet) {
    if (denyTerms.length === 0) {
      console.warn("SECURITY_GATE_WARN private_terms=0 (set PUBLISH_DENY_FILE for full private-term scanning)");
    }
    console.log(`SECURITY_GATE_OK files=${files.length} private_terms=${denyTerms.length}`);
  }
  return { ok: true, files: files.length, denyTerms: denyTerms.length, findings: [] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runSecurityGate();
  process.exit(res.ok ? 0 : 1);
}
