#!/usr/bin/env node
/**
 * Zero-dependency static site generator for https://paper-lantern.github.io/
 * Runs security-gate.mjs first, then compiles posts/*.md and assets/ into _site/
 * with dark-first editorial typography, Writing/Work/About pages, featured
 * harness-maze card, EN/KO cross-links, RSS (/rss.xml & /feed.xml), /llms.txt,
 * /sitemap.xml, and legacy URL redirects.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTS_DIR = path.join(ROOT, "posts");
const ASSETS_DIR = path.join(ROOT, "assets");
const DEMOS_DIR = path.join(ROOT, "demos");
const SITE_DIR = path.join(ROOT, "_site");
const BASE_URL = "https://paper-lantern.github.io";

const LEGACY_REDIRECTS = [
  { from: "/posts/swarm-61-percent-en/", to: "/posts/760-decisions-61-percent-housekeeping/" },
  { from: "/writing/760-decisions-61-percent-housekeeping/", to: "/posts/760-decisions-61-percent-housekeeping/" },
  { from: "/writing/your-agent-rules-are-a-program/", to: "/posts/your-agent-rules-are-a-program/" },
];

function escHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = iso.split("-").map(Number);
  return `${months[m - 1]} ${d}, ${y}`;
}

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

function inlineMd(text) {
  let s = escHtml(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  return s;
}

function renderMarkdown(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const code = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        code.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code${lang ? ` class="lang-${escHtml(lang)}"` : ""}>${escHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Standalone image
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/);
    if (imgMatch) {
      out.push(
        `<figure class="media-frame"><img src="${escHtml(imgMatch[2])}" alt="${escHtml(imgMatch[1])}" loading="lazy">${
          imgMatch[1] ? `<figcaption>${escHtml(imgMatch[1])}</figcaption>` : ""
        }</figure>`,
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      out.push("<hr>");
      i++;
      continue;
    }

    // Headings
    const hm = line.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const level = hm[1].length;
      out.push(`<h${level}>${inlineMd(hm[2])}</h${level}>`);
      i++;
      continue;
    }

    // Table
    if (line.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) {
      const parseRow = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      out.push(
        `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${inlineMd(h)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }

    // Blockquote
    if (line.startsWith("> ")) {
      const q = [];
      while (i < lines.length && lines[i].startsWith("> ")) {
        q.push(lines[i].slice(2));
        i++;
      }
      out.push(`<blockquote>${q.map((x) => `<p>${inlineMd(x)}</p>`).join("")}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^[-*]\s+/, "");
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i])) {
          item += " " + lines[i].trim();
          i++;
        }
        items.push(`<li>${inlineMd(item)}</li>`);
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\d+\.\s+/, "");
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i])) {
          item += " " + lines[i].trim();
          i++;
        }
        items.push(`<li>${inlineMd(item)}</li>`);
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith("```") &&
      !lines[i].startsWith("#") &&
      !lines[i].startsWith("> ") &&
      !/^!\[[^\]]*\]\(/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !/^---+$/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${inlineMd(para.join(" "))}</p>`);
  }

  return out.join("\n");
}

const CSS = `
:root {
  --bg: #0c0d11;
  --surface: #13151d;
  --surface-hover: #181b25;
  --ink: #eef0f5;
  --ink-soft: #c9ced8;
  --muted: #8b93a5;
  --accent: #f0a454;
  --accent-soft: rgba(240, 164, 84, 0.14);
  --border: #232735;
  --code-bg: #161923;
}
* { box-sizing: border-box; }
html { font-size: 16.5px; color-scheme: dark; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
}
.wrap {
  max-width: 760px;
  margin: 0 auto;
  padding: 2rem 1.35rem 4.5rem;
}
header.site-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 1.25rem;
  margin-bottom: 3rem;
  border-bottom: 1px solid var(--border);
  gap: 1rem;
  flex-wrap: wrap;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: -0.01em;
  color: var(--ink);
  text-decoration: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
.lantern-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 12px 2px rgba(240, 164, 84, 0.7);
  display: inline-block;
}
nav { display: flex; gap: 1.35rem; align-items: center; flex-wrap: wrap; }
nav a {
  color: var(--muted);
  text-decoration: none;
  font-size: 0.92rem;
  transition: color 0.15s ease;
}
nav a:hover, nav a.active { color: var(--ink); }
.hero { margin-bottom: 3.2rem; }
.hero h1 {
  font-size: clamp(2rem, 5vw, 2.75rem);
  line-height: 1.16;
  letter-spacing: -0.03em;
  margin: 0 0 1rem;
  font-weight: 800;
}
.hero p {
  font-size: 1.08rem;
  color: var(--muted);
  max-width: 60ch;
  margin: 0;
}
.eyebrow {
  font-size: 0.74rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
  font-weight: 600;
  margin: 0 0 0.85rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
.eyebrow.accent { color: var(--accent); margin-bottom: 0.45rem; }
.section { margin-top: 3rem; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 1.65rem;
  margin-bottom: 1.25rem;
}
.card h2, .card h3 { margin: 0 0 0.45rem; font-size: 1.35rem; letter-spacing: -0.02em; }
.card .tagline { color: var(--ink); font-weight: 600; margin: 0 0 0.65rem; }
.card p { color: var(--muted); margin: 0 0 1rem; font-size: 0.96rem; }
.card-preview {
  display: block;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: #fff;
  margin: 1.15rem 0 1.2rem;
}
.card-preview img { width: 100%; height: auto; display: block; }
.actions { display: flex; gap: 0.85rem; flex-wrap: wrap; align-items: center; margin-top: 0.85rem; }
.btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.48rem 0.9rem;
  border-radius: 8px;
  font-size: 0.88rem;
  font-weight: 600;
  text-decoration: none;
  border: 1px solid var(--border);
  color: var(--ink);
  background: var(--surface-hover);
  transition: border-color 0.15s ease, color 0.15s ease;
}
.btn:hover { border-color: var(--accent); color: var(--accent); }
.btn.primary {
  background: var(--accent-soft);
  border-color: rgba(240, 164, 84, 0.45);
  color: var(--accent);
}
.btn.primary:hover { background: rgba(240, 164, 84, 0.22); }
.cmd {
  display: inline-block;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.84rem;
  background: var(--code-bg);
  border: 1px solid var(--border);
  padding: 0.35rem 0.7rem;
  border-radius: 6px;
  color: var(--ink-soft);
}
h1 {
  font-size: clamp(1.7rem, 4vw, 2.2rem);
  line-height: 1.24;
  letter-spacing: -0.025em;
  margin: 0 0 0.8rem;
  font-weight: 800;
}
h2 {
  font-size: 1.32rem;
  line-height: 1.35;
  margin: 2.3rem 0 0.85rem;
  letter-spacing: -0.015em;
}
h3 { font-size: 1.08rem; margin: 1.6rem 0 0.5rem; }
p { margin: 0 0 1.15rem; color: var(--ink-soft); }
strong { color: var(--ink); }
a { color: var(--accent); text-underline-offset: 3px; }
a:hover { opacity: 0.88; }
.back-link {
  display: inline-block;
  color: var(--muted);
  text-decoration: none;
  font-size: 0.88rem;
  margin-bottom: 1.1rem;
}
.back-link:hover { color: var(--accent); }
.lead { font-size: 1.05rem; color: var(--muted); margin-bottom: 1.15rem; }
.meta {
  color: var(--muted);
  font-size: 0.85rem;
  margin-bottom: 1.9rem;
  display: flex;
  gap: 0.65rem;
  flex-wrap: wrap;
  align-items: center;
}
.pill {
  display: inline-block;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0.08rem 0.62rem;
  font-size: 0.78rem;
  color: var(--muted);
  text-decoration: none;
}
.pill.lang { color: var(--accent); border-color: rgba(240, 164, 84, 0.38); }
.pill:hover { border-color: var(--accent); color: var(--accent); }
.post-list { list-style: none; padding: 0; margin: 0; }
.post-item {
  padding: 1.25rem 0;
  border-bottom: 1px solid var(--border);
}
.post-item:first-child { padding-top: 0.25rem; }
.post-item h3 { margin: 0 0 0.35rem; font-size: 1.18rem; line-height: 1.38; }
.post-item h3 a { color: var(--ink); text-decoration: none; }
.post-item h3 a:hover { color: var(--accent); }
.post-item .meta { margin-bottom: 0.45rem; }
.post-item p { margin: 0; color: var(--muted); font-size: 0.94rem; }
pre {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1rem 1.15rem;
  overflow-x: auto;
  font-size: 0.88rem;
  line-height: 1.55;
  margin: 1.3rem 0;
}
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  background: var(--code-bg);
  padding: 0.12rem 0.36rem;
  border-radius: 4px;
  font-size: 0.87em;
  color: var(--ink);
}
pre code { background: none; padding: 0; }
blockquote {
  margin: 1.4rem 0;
  padding: 0.2rem 0 0.2rem 1rem;
  border-left: 3px solid var(--accent);
  color: var(--muted);
}
ul, ol { padding-left: 1.35rem; margin: 0 0 1.25rem; color: var(--ink-soft); }
li { margin-bottom: 0.48rem; }
.table-wrap { overflow-x: auto; margin: 1.4rem 0; }
table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
th, td { border-bottom: 1px solid var(--border); padding: 0.6rem 0.75rem; text-align: left; vertical-align: top; }
th { color: var(--muted); font-weight: 600; font-size: 0.84rem; text-transform: uppercase; letter-spacing: 0.04em; }
td { color: var(--ink-soft); }
.media-frame {
  margin: 1.65rem 0;
  padding: 0;
}
.media-frame img {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #fff;
}
.media-frame figcaption {
  margin-top: 0.55rem;
  font-size: 0.82rem;
  color: var(--muted);
}
hr { border: 0; border-top: 1px solid var(--border); margin: 2.2rem 0; }
footer {
  margin-top: 4rem;
  padding-top: 1.35rem;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.85rem;
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.85rem;
}
.footer-links { display: flex; gap: 1.15rem; flex-wrap: wrap; }
.footer-links a { color: var(--muted); text-decoration: none; }
.footer-links a:hover { color: var(--accent); }
`.trim();

function layout({ title, description, lang = "en", urlPath = "/", activeNav = "", bodyHtml }) {
  const fullUrl = `${BASE_URL}${urlPath}`;
  const navCls = (key) => (activeNav === key ? ' class="active"' : "");
  return `<!doctype html>
<html lang="${escHtml(lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(description)}">
  <link rel="canonical" href="${escHtml(fullUrl)}">
  <link rel="alternate" type="application/rss+xml" title="Paper Lantern RSS" href="/rss.xml">
  <meta property="og:type" content="${urlPath.startsWith("/posts/") ? "article" : "website"}">
  <meta property="og:title" content="${escHtml(title)}">
  <meta property="og:description" content="${escHtml(description)}">
  <meta property="og:url" content="${escHtml(fullUrl)}">
  <meta property="og:site_name" content="Paper Lantern">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(title)}">
  <meta name="twitter:description" content="${escHtml(description)}">
  <style>${CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="site-header">
      <a class="brand" href="/"><span class="lantern-dot" aria-hidden="true"></span>Paper Lantern</a>
      <nav>
        <a href="/writing/"${navCls("writing")}>Writing</a>
        <a href="/work/"${navCls("work")}>Work</a>
        <a href="/about/"${navCls("about")}>About</a>
        <a href="https://github.com/Paper-Lantern">GitHub</a>
      </nav>
    </header>
    <main>${bodyHtml}</main>
    <footer>
      <span>&copy; 2026 Paper Lantern</span>
      <div class="footer-links">
        <a href="https://github.com/Paper-Lantern">GitHub</a>
        <a href="/rss.xml">RSS</a>
        <a href="/llms.txt">llms.txt</a>
      </div>
    </footer>
  </div>
</body>
</html>
`;
}

function renderPostListItem(p) {
  const metaParts = [
    `<span>${escHtml(formatDate(p.date))}</span>`,
    p.category ? `<span>${escHtml(p.category)}</span>` : "",
    p.evidence ? `<span class="pill">${escHtml(p.evidence)}</span>` : "",
    `<span class="pill lang">${escHtml(p.lang.toUpperCase())}</span>`,
  ].filter(Boolean);

  return `
    <li class="post-item">
      <h3><a href="${p.urlPath}">${escHtml(p.title)}</a></h3>
      <div class="meta">${metaParts.join("")}</div>
      <p>${escHtml(p.description)}</p>
    </li>`;
}

function writeRedirect(fromPath, toPath) {
  const dir = path.join(SITE_DIR, fromPath.replace(/^\/|\/$/g, ""));
  fs.mkdirSync(dir, { recursive: true });
  const target = `${BASE_URL}${toPath}`;
  fs.writeFileSync(
    path.join(dir, "index.html"),
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Redirecting…</title>
  <link rel="canonical" href="${escHtml(target)}">
  <meta http-equiv="refresh" content="0; url=${escHtml(toPath)}">
</head>
<body>
  <p>Redirecting to <a href="${escHtml(toPath)}">${escHtml(target)}</a>…</p>
</body>
</html>
`,
  );
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function build() {
  const gate = runSecurityGate({ quiet: false });
  if (!gate.ok) {
    console.error("BUILD_ABORTED: security gate failed.");
    process.exit(1);
  }

  fs.rmSync(SITE_DIR, { recursive: true, force: true });
  fs.mkdirSync(SITE_DIR, { recursive: true });
  fs.writeFileSync(path.join(SITE_DIR, ".nojekyll"), "");
  copyDir(ASSETS_DIR, path.join(SITE_DIR, "assets"));
  copyDir(DEMOS_DIR, SITE_DIR);

  const postFiles = fs.existsSync(POSTS_DIR)
    ? fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith(".md")).sort()
    : [];

  const posts = postFiles.map((file) => {
    const raw = fs.readFileSync(path.join(POSTS_DIR, file), "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const slug = meta.slug || file.replace(/\.md$/, "");
    return {
      file,
      slug,
      title: meta.title || slug,
      description: meta.description || "",
      date: meta.date || "",
      lang: meta.lang || "en",
      category: meta.category || "",
      evidence: meta.evidence || "",
      altSlug: meta.alt_slug || "",
      altLang: meta.alt_lang || "",
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      urlPath: `/posts/${slug}/`,
      html: renderMarkdown(body),
    };
  });

  // Sort newest first; EN before KO on identical dates
  posts.sort((a, b) => {
    const d = b.date.localeCompare(a.date);
    if (d !== 0) return d;
    if (a.lang !== b.lang) return a.lang === "en" ? -1 : 1;
    return a.slug.localeCompare(b.slug);
  });

  // 1. Individual post pages
  for (const post of posts) {
    const outDir = path.join(SITE_DIR, "posts", post.slug);
    fs.mkdirSync(outDir, { recursive: true });
    const altLink = post.altSlug
      ? `<a class="pill lang" href="/posts/${escHtml(post.altSlug)}/">${post.altLang === "ko" ? "한국어 버전" : "English version"}</a>`
      : "";
    const metaParts = [
      `<span>${escHtml(formatDate(post.date))}</span>`,
      post.category ? `<span>&middot; ${escHtml(post.category)}</span>` : "",
      post.evidence ? `<span class="pill">${escHtml(post.evidence)}</span>` : "",
      altLink,
    ].filter(Boolean);

    const bodyHtml = `
      <article>
        <a class="back-link" href="/writing/">&larr; Writing</a>
        <h1>${escHtml(post.title)}</h1>
        ${post.description ? `<p class="lead">${escHtml(post.description)}</p>` : ""}
        <div class="meta">${metaParts.join("")}</div>
        ${post.html}
      </article>
    `;
    fs.writeFileSync(
      path.join(outDir, "index.html"),
      layout({
        title: `${post.title} · Paper Lantern`,
        description: post.description,
        lang: post.lang,
        urlPath: post.urlPath,
        activeNav: "writing",
        bodyHtml,
      }),
    );
  }

  // Shared showcase cards
  const axCard = `
    <div class="card">
      <div class="eyebrow accent">Open Source &middot; Zero-Dep Node 18+ CLI &amp; MCP Server</div>
      <h3>ax-ledger</h3>
      <p class="tagline">Stop coding agents from resurrecting deprecated designs &mdash; zero JSON required.</p>
      <p>Zero-dependency Node.js 18+ decision &amp; context ledger. Parses existing MADR/Nygard ADRs and YAML frontmatter directly to hide retired designs, auto-forward replacements, federate sibling repos with owner-side privacy boundaries, and benchmark retrieval against <code>grep</code>.</p>
      <div class="actions">
        <code class="cmd">npx --yes --allow-git=root github:Paper-Lantern/ax-ledger#v0.1.1 search "auth"</code>
        <a class="btn primary" href="https://github.com/Paper-Lantern/ax-ledger">View on GitHub &rarr;</a>
        <a class="btn" href="/ax-ledger/">Live interactive map</a>
        <a class="btn" href="/posts/ax-ledger-zero-json-decision-lifecycle/">Benchmarks</a>
      </div>
    </div>
  `;

  const hasDemoImg = fs.existsSync(path.join(ASSETS_DIR, "harness-maze-demo.png"));
  const harnessCard = `
    <div class="card">
      <div class="eyebrow accent">Open Source &middot; Python CLI &amp; Claude Code Plugin</div>
      <h3>harness-maze</h3>
      <p class="tagline">Your CLAUDE.md is a program. Read it like one.</p>
      <p>Reads agent instruction files (<code>CLAUDE.md</code>, <code>AGENTS.md</code>, rules, skills, hooks) and real session logs as data and algorithm, then draws one interactive map: orders without reasons, dead links, contradictions, and loops with no exit.</p>
      ${
        hasDemoImg
          ? `<a class="card-preview" href="https://paper-lantern.github.io/harness-maze/tiny-shop/"><img src="/assets/harness-maze-demo.png" alt="A harness-maze map of the tiny-shop example harness"></a>`
          : ""
      }
      <div class="actions">
        <code class="cmd">uvx harness-maze . --open</code>
        <a class="btn primary" href="https://github.com/Paper-Lantern/harness-maze">View on GitHub &rarr;</a>
        <a class="btn" href="https://paper-lantern.github.io/harness-maze/tiny-shop/">Live interactive map</a>
      </div>
    </div>
  `;

  // 2. Home page (/)
  const homeBody = `
    <section class="hero">
      <h1>Building with AI agents — and auditing what breaks.</h1>
      <p>I design the rules, pipelines, and tools that let a small crew of AI agents ship real software, and write empirical notes on what breaks, what survives, and how to build undefined experiences.</p>
    </section>

    <section class="section">
      <div class="eyebrow">Featured projects</div>
      ${axCard}
      ${harnessCard}
    </section>

    <section class="section">
      <div class="eyebrow">Recent writing</div>
      <ul class="post-list">${posts.map(renderPostListItem).join("\n")}</ul>
    </section>

    <section class="section">
      <div class="eyebrow">Follow &amp; code</div>
      <p>Open-source tools, reproducible benchmarks, and field logs live on <a href="https://github.com/Paper-Lantern">GitHub</a>. Subscribe via <a href="/rss.xml">RSS</a> or read the machine index at <a href="/llms.txt">llms.txt</a>.</p>
    </section>
  `;
  fs.writeFileSync(
    path.join(SITE_DIR, "index.html"),
    layout({
      title: "Paper Lantern · Building with AI agents, tools, and undefined experiences",
      description: "Empirical notes on AI agent harnesses, open-source tools like ax-ledger and harness-maze, and building undefined experiences.",
      lang: "en",
      urlPath: "/",
      bodyHtml: homeBody,
    }),
  );

  // 3. Writing archive (/writing/)
  fs.mkdirSync(path.join(SITE_DIR, "writing"), { recursive: true });
  fs.writeFileSync(
    path.join(SITE_DIR, "writing", "index.html"),
    layout({
      title: "Writing · Paper Lantern",
      description: "Empirical notes, methods, and field logs on AI agent harnesses and interactive tools.",
      lang: "en",
      urlPath: "/writing/",
      activeNav: "writing",
      bodyHtml: `
        <h1>Writing</h1>
        <p class="lead">Empirical observations and methods from building with AI agents — what looked busy, what broke, and what survived measurement.</p>
        <ul class="post-list">${posts.map(renderPostListItem).join("\n")}</ul>
      `,
    }),
  );

  // 4. Work page (/work/)
  fs.mkdirSync(path.join(SITE_DIR, "work"), { recursive: true });
  fs.writeFileSync(
    path.join(SITE_DIR, "work", "index.html"),
    layout({
      title: "Work · Paper Lantern",
      description: "Open-source tools and experiments from Paper Lantern, including ax-ledger and harness-maze.",
      lang: "en",
      urlPath: "/work/",
      activeNav: "work",
      bodyHtml: `
        <h1>Work</h1>
        <p class="lead">Small, zero-dependency tools and experiments extracted from real agent workflows.</p>
        ${axCard}
        ${harnessCard}
        <div class="card">
          <div class="eyebrow">Ongoing</div>
          <h3>Agent harnesses &amp; interactive experience prototypes</h3>
          <p>Most of what I build lives in the layer between human intent and model execution: instruction linters, reproducible evaluation benches, and small interactive experiments exploring undefined experiences. Tools that hold up in daily use get extracted and open-sourced on <a href="https://github.com/Paper-Lantern">GitHub</a>.</p>
        </div>
      `,
    }),
  );

  // 5. About page (/about/)
  fs.mkdirSync(path.join(SITE_DIR, "about"), { recursive: true });
  fs.writeFileSync(
    path.join(SITE_DIR, "about", "index.html"),
    layout({
      title: "About · Paper Lantern",
      description: "About Paper Lantern — systems, instruction harnesses, and tools for building undefined experiences with AI agents.",
      lang: "en",
      urlPath: "/about/",
      activeNav: "about",
      bodyHtml: `
        <h1>About</h1>
        <p>I build interactive software, small tools, and the systems that let AI agents help ship them.</p>
        <p>Most of my work is the unglamorous layer around the model: the rule files agents read, the order they read them in, the checks that catch them when they drift, and the logs that show where a day of work actually went. When that layer is wrong, agents look busy and ship nothing. When it is right, one person can run a team and focus on creating undefined experiences instead of babysitting machinery.</p>
        <p>Treating agent instruction sets as programs — algorithm plus data — and drawing them as flowcharts turned out to be the fastest way I have found to see contradictions, dead links, and loops with no exit. That map became <a href="https://github.com/Paper-Lantern/harness-maze">harness-maze</a>.</p>
        <p>Once always-on rules are thinned, context moves to pull-based search &mdash; where naive <code>grep</code> and BM25 happily resurrect retired designs. Parsing existing ADR statuses and frontmatter directly to hide deprecated decisions, federate sibling repos safely, and measure retrieval against <code>grep</code> became <a href="https://github.com/Paper-Lantern/ax-ledger">ax-ledger</a>.</p>
        <p>If you are building with agents and something feels stuck, open an issue or join a discussion on <a href="https://github.com/Paper-Lantern">github.com/Paper-Lantern</a>.</p>
      `,
    }),
  );

  // 6. Legacy redirects
  for (const r of LEGACY_REDIRECTS) {
    writeRedirect(r.from, r.to);
  }

  // 7. RSS feeds (/rss.xml and /feed.xml)
  const rssItems = posts
    .map(
      (p) => `
    <item>
      <title>${escHtml(p.title)}</title>
      <link>${BASE_URL}${p.urlPath}</link>
      <guid>${BASE_URL}${p.urlPath}</guid>
      <pubDate>${new Date(`${p.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${escHtml(p.description)}</description>
    </item>`,
    )
    .join("");
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Paper Lantern</title>
    <link>${BASE_URL}/</link>
    <description>Empirical notes, open-source tools, and field logs from Paper Lantern.</description>
    ${rssItems}
  </channel>
</rss>
`;
  fs.writeFileSync(path.join(SITE_DIR, "rss.xml"), rssXml);
  fs.writeFileSync(path.join(SITE_DIR, "feed.xml"), rssXml);

  // 8. llms.txt
  const byCategory = (cat) => posts.filter((p) => p.category === cat);
  const obsLines = byCategory("Observations")
    .map((p) => `- [${p.title}](${BASE_URL}${p.urlPath}): ${p.description}`)
    .join("\n");
  const methodLines = byCategory("Methods")
    .map((p) => `- [${p.title}](${BASE_URL}${p.urlPath}): ${p.description}`)
    .join("\n");
  const otherLines = posts
    .filter((p) => p.category !== "Observations" && p.category !== "Methods")
    .map((p) => `- [${p.title}](${BASE_URL}${p.urlPath}): ${p.description}`)
    .join("\n");

  const llmsTxt = `# Paper Lantern

> Empirical notes on building with AI agents, auditing instruction harnesses, and creating undefined experiences.

Code: https://github.com/Paper-Lantern

## Projects

- [ax-ledger](https://github.com/Paper-Lantern/ax-ledger): Zero-dependency Node 18+ concept and decision ledger for AI coding agents that parses existing ADR statuses and YAML frontmatter with zero JSON required, prevents resurrection of deprecated designs, federates sibling repos in-process with owner-side privacy boundaries, and benchmarks retrieval against grep. Live map: ${BASE_URL}/ax-ledger/
- [harness-maze](https://github.com/Paper-Lantern/harness-maze): Zero-dependency Python CLI and Claude Code plugin that reads agent instruction files (CLAUDE.md, AGENTS.md, rules, skills, hooks) as algorithm plus data and renders one interactive map of directives without reasons, dead links, contradictions, and exitless loops.

## Observations

${obsLines}

## Methods

${methodLines}
${otherLines ? `\n## Notes\n\n${otherLines}\n` : ""}
## Optional

- [Writing](${BASE_URL}/writing/)
- [Work](${BASE_URL}/work/)
- [About](${BASE_URL}/about/)
- [RSS](${BASE_URL}/rss.xml)
`;
  fs.writeFileSync(path.join(SITE_DIR, "llms.txt"), llmsTxt.trim() + "\n");

  // 9. Sitemap
  const hasAxDemo = fs.existsSync(path.join(DEMOS_DIR, "ax-ledger", "index.html"));
  const urls = [
    `${BASE_URL}/`,
    `${BASE_URL}/writing/`,
    `${BASE_URL}/work/`,
    `${BASE_URL}/about/`,
    ...(hasAxDemo ? [`${BASE_URL}/ax-ledger/`] : []),
    ...posts.map((p) => `${BASE_URL}${p.urlPath}`),
  ];
  fs.writeFileSync(
    path.join(SITE_DIR, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`,
  );

  console.log(`BUILD_OK posts=${posts.length} out=${path.relative(ROOT, SITE_DIR)}`);
}

build();
