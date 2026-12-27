#!/usr/bin/env node
/**
 * Zero-dependency Bluesky (AT Protocol) thread publisher.
 * - Runs tools/security-gate.mjs before doing anything.
 * - Enforces Bluesky's 300-grapheme limit using Intl.Segmenter.
 * - Automatically generates clickable URL facets (exact UTF-8 byte offsets).
 * - Prevents duplicate posting via social/posted-bsky.jsonl unless --force.
 *
 * Usage:
 *   node tools/post-bsky.mjs social/<thread>.json --dry-run
 *   node tools/post-bsky.mjs social/<thread>.json [--force]
 *
 * Required env vars (for live posting):
 *   BSKY_HANDLE        (e.g. paperlantern.bsky.social)
 *   BSKY_APP_PASSWORD  (App Password from Settings -> Privacy & Security -> App Passwords)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTED_LOG = path.join(ROOT, "social", "posted-bsky.jsonl");
const PDS_HOST = process.env.BSKY_PDS || "https://bsky.social";
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

export function graphemeLength(text) {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

export function buildUrlFacets(text) {
  const facets = [];
  const re = /https?:\/\/[^\s)>,]+/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const uri = m[0];
    const byteStart = Buffer.byteLength(text.slice(0, m.index), "utf8");
    const byteEnd = byteStart + Buffer.byteLength(uri, "utf8");
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: "app.bsky.richtext.facet#link", uri }],
    });
  }
  return facets;
}

function alreadyPosted(id) {
  if (!fs.existsSync(POSTED_LOG)) return false;
  for (const line of fs.readFileSync(POSTED_LOG, "utf8").split(/\r?\n/).filter(Boolean)) {
    try {
      if (JSON.parse(line).id === id) return true;
    } catch {
      // ignore malformed log line
    }
  }
  return false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const fileArg = args.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    console.error("Usage: node tools/post-bsky.mjs social/<thread>.json [--dry-run] [--force]");
    process.exit(2);
  }

  const gate = runSecurityGate({ quiet: false });
  if (!gate.ok) {
    console.error("POST_BSKY_ABORTED: security gate failed.");
    process.exit(1);
  }

  const fullPath = path.resolve(ROOT, fileArg);
  const spec = JSON.parse(fs.readFileSync(fullPath, "utf8"));
  const items = (Array.isArray(spec.posts) && spec.posts.length) ? spec.posts : spec.tweets;
  if (!spec.id || !Array.isArray(items) || items.length === 0) {
    console.error("POST_BSKY_ERROR: JSON must contain { id, posts: [...] } (or tweets)");
    process.exit(2);
  }

  let errors = 0;
  items.forEach((text, i) => {
    const len = graphemeLength(text);
    const facets = buildUrlFacets(text);
    const mark = len <= 300 ? "OK" : "OVER";
    console.log(`[${i + 1}/${items.length}] graphemes=${len}/300 links=${facets.length} ${mark}\n${text}\n`);
    if (len > 300) errors++;
  });

  if (errors > 0) {
    console.error(`POST_BSKY_FAIL: ${errors} post(s) exceed Bluesky 300-grapheme limit.`);
    process.exit(1);
  }

  if (dryRun) {
    console.log(`POST_BSKY_DRY_RUN_OK id=${spec.id} posts=${items.length}`);
    return;
  }

  if (!force && alreadyPosted(spec.id)) {
    console.error(`POST_BSKY_SKIP: '${spec.id}' already in social/posted-bsky.jsonl (use --force to repost).`);
    process.exit(0);
  }

  const handle = (process.env.BSKY_HANDLE || "").replace(/^@/, "").trim();
  const appPassword = (process.env.BSKY_APP_PASSWORD || "").trim();
  if (!handle || !appPassword) {
    console.error("POST_BSKY_MISSING_ENV: set BSKY_HANDLE and BSKY_APP_PASSWORD.");
    process.exit(2);
  }

  const sessionRes = await fetch(`${PDS_HOST}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: handle, password: appPassword }),
  });
  const session = await sessionRes.json().catch(() => ({}));
  if (!sessionRes.ok || !session.accessJwt || !session.did) {
    console.error(`POST_BSKY_AUTH_FAIL status=${sessionRes.status}`, JSON.stringify(session));
    process.exit(1);
  }

  const langs = spec.lang ? [spec.lang] : ["en"];
  const created = [];
  let rootRef = null;
  let parentRef = null;

  for (let i = 0; i < items.length; i++) {
    const text = items[i];
    const facets = buildUrlFacets(text);
    const record = {
      $type: "app.bsky.feed.post",
      text,
      langs,
      createdAt: new Date().toISOString(),
    };
    if (facets.length > 0) record.facets = facets;
    if (rootRef && parentRef) {
      record.reply = { root: rootRef, parent: parentRef };
    }

    const res = await fetch(`${PDS_HOST}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.accessJwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        repo: session.did,
        collection: "app.bsky.feed.post",
        record,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.uri || !data.cid) {
      console.error(`POST_BSKY_API_FAIL step=${i + 1} status=${res.status}`, JSON.stringify(data));
      process.exit(1);
    }
    const ref = { uri: data.uri, cid: data.cid };
    if (!rootRef) rootRef = ref;
    parentRef = ref;
    created.push(ref);
    console.log(`POSTED [${i + 1}/${items.length}] uri=${data.uri}`);
    if (i + 1 < items.length) await sleep(1000);
  }

  const rkey = rootRef.uri.split("/").pop();
  const rootUrl = `https://bsky.app/profile/${session.handle || handle}/post/${rkey}`;
  fs.mkdirSync(path.dirname(POSTED_LOG), { recursive: true });
  fs.appendFileSync(
    POSTED_LOG,
    JSON.stringify({
      id: spec.id,
      posted_at: new Date().toISOString(),
      uris: created.map((c) => c.uri),
      url: rootUrl,
    }) + "\n",
  );
  console.log(`POST_BSKY_OK id=${spec.id} root_url=${rootUrl}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
