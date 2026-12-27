#!/usr/bin/env node
/**
 * Zero-dependency X (Twitter) API v2 thread publisher.
 * Supports both:
 *  - OAuth 2.0 User Context Bearer token (X_OAUTH2_ACCESS_TOKEN, or X_ACCESS_TOKEN when non-OAuth1 format)
 *    with optional auto-refresh via X_CLIENT_ID (+ X_CLIENT_SECRET) & X_REFRESH_TOKEN (or X_ACCESS_TOKEN_SECRET)
 *  - OAuth 1.0a User Context (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN [<digits>-...], X_ACCESS_TOKEN_SECRET)
 *
 * Always runs tools/security-gate.mjs first, validates X weighted length (<= 280),
 * and records posted thread IDs in social/posted.jsonl to prevent double posting.
 *
 * Usage:
 *   node tools/post-x.mjs social/<file>.json --dry-run
 *   node tools/post-x.mjs social/<file>.json [--force]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTED_LOG = path.join(ROOT, "social", "posted.jsonl");
const ENDPOINT = "https://api.x.com/2/tweets";
const OAUTH2_TOKEN_URL = "https://api.x.com/2/oauth2/token";

function percentEncode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Approximate X weighted character length (URLs=23, CJK/wide=2, ASCII/Latin=1). */
export function xWeightedLength(text) {
  const withoutUrls = text.replace(/https?:\/\/\S+/g, () => "U".repeat(23));
  let weight = 0;
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0);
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

function buildOAuth1Header({ method, url, apiKey, apiSecret, accessToken, accessTokenSecret }) {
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

function detectAuthMode() {
  if (process.env.X_OAUTH2_ACCESS_TOKEN) {
    return { mode: "oauth2", token: process.env.X_OAUTH2_ACCESS_TOKEN };
  }
  const token = process.env.X_ACCESS_TOKEN || "";
  if (token && !/^\d+-/.test(token)) {
    return { mode: "oauth2", token };
  }
  if (process.env.X_API_KEY && process.env.X_API_SECRET && token && process.env.X_ACCESS_TOKEN_SECRET) {
    return {
      mode: "oauth1",
      apiKey: process.env.X_API_KEY,
      apiSecret: process.env.X_API_SECRET,
      accessToken: token,
      accessTokenSecret: process.env.X_ACCESS_TOKEN_SECRET,
    };
  }
  return null;
}

async function tryRefreshOAuth2() {
  const refreshToken = process.env.X_REFRESH_TOKEN || process.env.X_ACCESS_TOKEN_SECRET;
  const clientId = process.env.X_CLIENT_ID;
  const clientSecret = process.env.X_CLIENT_SECRET;
  if (!refreshToken || !clientId) return null;

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
  });
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  if (clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  }
  const res = await fetch(OAUTH2_TOKEN_URL, { method: "POST", headers, body: body.toString() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) return null;
  return data.access_token;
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function postTweet(auth, payload) {
  const authHeader =
    auth.mode === "oauth2"
      ? `Bearer ${auth.token}`
      : buildOAuth1Header({
          method: "POST",
          url: ENDPOINT,
          apiKey: auth.apiKey,
          apiSecret: auth.apiSecret,
          accessToken: auth.accessToken,
          accessTokenSecret: auth.accessTokenSecret,
        });
  return fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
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

  const auth = detectAuthMode();
  if (!auth) {
    console.error("POST_X_MISSING_ENV: set X_OAUTH2_ACCESS_TOKEN (OAuth 2.0) or OAuth 1.0a env vars.");
    process.exit(2);
  }
  console.log(`POST_X_AUTH mode=${auth.mode}`);

  const postedIds = [];
  let replyTo = null;
  for (let i = 0; i < spec.tweets.length; i++) {
    const payload = { text: spec.tweets[i] };
    if (replyTo) payload.reply = { in_reply_to_tweet_id: replyTo };
    let res = await postTweet(auth, payload);
    if (res.status === 401 && auth.mode === "oauth2") {
      const refreshed = await tryRefreshOAuth2();
      if (refreshed) {
        auth.token = refreshed;
        res = await postTweet(auth, payload);
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.data?.id) {
      console.error(`POST_X_API_FAIL step=${i + 1} status=${res.status}`, JSON.stringify(data));
      process.exit(1);
    }
    replyTo = data.data.id;
    postedIds.push(replyTo);
    console.log(`POSTED [${i + 1}/${spec.tweets.length}] id=${replyTo}`);
    if (i + 1 < spec.tweets.length) await sleep(1500);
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
