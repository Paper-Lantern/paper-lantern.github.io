#!/usr/bin/env node
/**
 * Zero-dependency Dev.to (Forem API) article publisher.
 * - Runs tools/security-gate.mjs first.
 * - Publishes posts/*.md directly with canonical_url pointing back to https://paper-lantern.github.io/posts/<slug>/.
 * - Normalizes tags to Dev.to rules (<= 4 alphanumeric lowercase tags).
 * - Prevents duplicate publishing via social/posted-devto.jsonl unless --force.
 *
 * Usage:
 *   node tools/post-devto.mjs posts/<file>.md --dry-run
 *   node tools/post-devto.mjs posts/<file>.md [--draft] [--force]
 *
 * Required env var (for live publishing):
 *   DEVTO_API_KEY  (from https://dev.to/settings/extensions -> DEV Community API Keys)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTED_LOG = path.join(ROOT, "social", "posted-devto.jsonl");
const BASE_URL = "https://paper-lantern.github.io";
const ENDPOINT = "https://dev.to/api/articles";

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else if (val.startsWith("[") && val.endsWith("]")) {
      val = val.slice(1, -1).split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    }
    meta[kv[1]] = val;
  }
  return { meta, body: m[2].trim() };
}

function normalizeDevtoTags(tags) {
  const raw = Array.isArray(tags) ? tags : [];
  const cleaned = raw
    .map((t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);
  const unique = [...new Set(cleaned)];
  return unique.slice(0, 4);
}

function alreadyPosted(slug) {
  if (!fs.existsSync(POSTED_LOG)) return false;
  for (const line of fs.readFileSync(POSTED_LOG, "utf8").split(/\r?\n/).filter(Boolean)) {
    try {
      if (JSON.parse(line).slug === slug) return true;
    } catch {
      // ignore malformed log line
    }
  }
  return false;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const draft = args.includes("--draft");
  const force = args.includes("--force");
  const fileArg = args.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    console.error("Usage: node tools/post-devto.mjs posts/<post>.md [--dry-run] [--draft] [--force]");
    process.exit(2);
  }

  const gate = runSecurityGate({ quiet: false });
  if (!gate.ok) {
    console.error("POST_DEVTO_ABORTED: security gate failed.");
    process.exit(1);
  }

  const fullPath = path.resolve(ROOT, fileArg);
  const raw = fs.readFileSync(fullPath, "utf8");
  const { meta, body } = parseFrontmatter(raw);
  const slug = meta.slug || path.basename(fullPath, ".md");
  const title = meta.title;
  if (!title) {
    console.error("POST_DEVTO_ERROR: post frontmatter must include 'title'.");
    process.exit(2);
  }

  const tags = normalizeDevtoTags(meta.tags);
  const canonicalUrl = `${BASE_URL}/posts/${slug}/`;
  const payload = {
    article: {
      title,
      published: !draft,
      body_markdown: body,
      description: meta.description || "",
      canonical_url: canonicalUrl,
      tags,
    },
  };

  console.log(`DEVTO_PREVIEW slug=${slug} published=${!draft} tags=[${tags.join(",")}] canonical=${canonicalUrl} chars=${body.length}`);

  if (dryRun) {
    console.log(`POST_DEVTO_DRY_RUN_OK slug=${slug}`);
    return;
  }

  if (!force && alreadyPosted(slug)) {
    console.error(`POST_DEVTO_SKIP: '${slug}' already in social/posted-devto.jsonl (use --force to republish).`);
    process.exit(0);
  }

  const apiKey = (process.env.DEVTO_API_KEY || "").trim();
  if (!apiKey) {
    console.error("POST_DEVTO_MISSING_ENV: set DEVTO_API_KEY.");
    process.exit(2);
  }

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/vnd.forem.api-v1+json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    console.error(`POST_DEVTO_API_FAIL status=${res.status}`, JSON.stringify(data));
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(POSTED_LOG), { recursive: true });
  fs.appendFileSync(
    POSTED_LOG,
    JSON.stringify({
      slug,
      article_id: data.id,
      published: !draft,
      posted_at: new Date().toISOString(),
      url: data.url,
    }) + "\n",
  );
  console.log(`POST_DEVTO_OK slug=${slug} id=${data.id} url=${data.url}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
