#!/usr/bin/env node
/**
 * Zero-dependency X (Twitter) API v2 thread publisher (OAuth 1.0a User Context).
 * - Always runs tools/security-gate.mjs before doing anything.
 * - Verifies weighted character limits (<= 280; CJK weight 2, URLs weight 23).
 * - Prevents duplicate posting via social/posted.jsonl unless --force is passed.
 *
 * Usage:
 *   node tools/post-x.mjs social/<file>.json --dry-run
 *   node tools/post-x.mjs social/<file>.json [--force]
 *
 * Required env vars (for live posting):
 *   X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTED_LOG = path.join(ROOT, "social", "posted.jsonl");
const ENDPOINT = "https://api.x.com/2/tweets";

function percentEncode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Approximate X weighted character length (URLs=23, CJK/wide=2, ASCII/Latin=1). */
export function xWeightedLength(text) {
  const withoutUrls = text.replace(/https?:\/\/\S+/g, () => "U".repeat(23));
  let weight = 0;
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0);
    // CJK Unified Ideographs, Hangul, Kana, Fullwidth forms, Emoji ranges
    if (
      (cp >= 0x1100 && cp <= 0x11ff) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      cp >= 0x1f000
    ) {
      weight += 2;
    } else {
      weight += 1;
    }
  }
  return weight;
}

function buildOAuthHeader({ method, url, apiKey, apiSecret, accessToken, accessTokenSecret }) {
  const oauthParams = {
    oauth_consumer_key: apiKey,
    oauth_nonce: crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: accessToken,
    oauth_version: "1.0",
  };
  const paramStr = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(oauthParams[k])}`)
    .join("&");
  const baseStr = [method.toUpperCase(), percentEncode(url), percentEncode(paramStr)].join("&");
  const signingKey = `${percentEncode(apiSecret)}&${percentEncode(accessTokenSecret)}`;
  oauthParams.oauth_signature = crypto.createHmac("sha1", signingKey).update(baseStr).digest("base64");

  const header = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}="${percentEncode(oauthParams[k])}"`)
    .join(", ");
  return `OAuth ${header}`;
}

function alreadyPosted(id) {
  if (!fs.existsSync(POSTED_LOG)) return false;
  const lines = fs.readFileSync(POSTED_LOG, "utf8").split(/\r?\n/).filter(Boolean);
  for (const l of lines) {
    try {
      const row = JSON.parse(l);
      if (row.id === id) return true;
    } catch {
      // ignore malformed log line
    }
  }
  return false;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const fileArg = args.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    console.error("Usage: node tools/post-x.mjs social/<thread>.json [--dry-run] [--force]");
    process.exit(2);
  }

  const gate = runSecurityGate({ quiet: false });
  if (!gate.ok) {
    console.error("POST_X_ABORTED: security gate failed.");
    process.exit(1);
  }

  const fullPath = path.resolve(ROOT, fileArg);
  const spec = JSON.parse(fs.readFileSync(fullPath, "utf8"));
  if (!spec.id || !Array.isArray(spec.tweets) || spec.tweets.length === 0) {
    console.error("POST_X_ERROR: thread JSON must contain { id, tweets: [...] }");
    process.exit(2);
  }

  let lengthErrors = 0;
  spec.tweets.forEach((t, i) => {
    const w = xWeightedLength(t);
    const mark = w <= 280 ? "OK" : "OVER";
    console.log(`[${i + 1}/${spec.tweets.length}] weight=${w}/280 ${mark}\n${t}\n`);
    if (w > 280) lengthErrors++;
  });

  if (lengthErrors > 0) {
    console.error(`POST_X_FAIL: ${lengthErrors} tweet(s) exceed X 280 weighted char limit.`);
    process.exit(1);
  }

  if (dryRun) {
    console.log(`POST_X_DRY_RUN_OK id=${spec.id} tweets=${spec.tweets.length}`);
    return;
  }

  if (!force && alreadyPosted(spec.id)) {
    console.error(`POST_X_SKIP: thread '${spec.id}' already in social/posted.jsonl (use --force to repost).`);
    process.exit(0);
  }

  const apiKey = process.env.X_API_KEY;
  const apiSecret = process.env.X_API_SECRET;
  const accessToken = process.env.X_ACCESS_TOKEN;
  const accessTokenSecret = process.env.X_ACCESS_TOKEN_SECRET;
  if (!apiKey || !apiSecret || !accessToken || !accessTokenSecret) {
    console.error("POST_X_MISSING_ENV: set X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET.");
    process.exit(2);
  }

  const postedIds = [];
  let replyTo = null;
  for (let i = 0; i < spec.tweets.length; i++) {
    const payload = { text: spec.tweets[i] };
    if (replyTo) payload.reply = { in_reply_to_tweet_id: replyTo };
    const auth = buildOAuthHeader({
      method: "POST",
      url: ENDPOINT,
      apiKey,
      apiSecret,
      accessToken,
      accessTokenSecret,
    });
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.data?.id) {
      console.error(`POST_X_API_FAIL step=${i + 1} status=${res.status}`, JSON.stringify(data));
      process.exit(1);
    }
    replyTo = data.data.id;
    postedIds.push(replyTo);
    console.log(`POSTED [${i + 1}/${spec.tweets.length}] id=${replyTo}`);
  }

  fs.mkdirSync(path.dirname(POSTED_LOG), { recursive: true });
  fs.appendFileSync(
    POSTED_LOG,
    JSON.stringify({
      id: spec.id,
      posted_at: new Date().toISOString(),
      tweet_ids: postedIds,
      url: `https://x.com/i/status/${postedIds[0]}`,
    }) + "\n",
  );
  console.log(`POST_X_OK id=${spec.id} root_url=https://x.com/i/status/${postedIds[0]}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
