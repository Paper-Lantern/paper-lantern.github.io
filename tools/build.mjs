#!/usr/bin/env node
/**
 * Zero-dependency static site generator for https://paper-lantern.github.io/
 * Runs security-gate.mjs first, then compiles posts/*.md into _site/ with
 * clean editorial typography, EN/KO cross-links, OG/X cards, RSS, and sitemap.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSecurityGate } from "./security-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTS_DIR = path.join(ROOT, "posts");
const SITE_DIR = path.join(ROOT, "_site");
const BASE_URL = "https://paper-lantern.github.io";

function escHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  --bg: #faf8f4;
  --surface: #ffffff;
  --ink: #1a1917;
  --muted: #625f59;
  --accent: #b84a27;
  --border: #e6e1d6;
  --code-bg: #f1ede4;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #141311;
    --surface: #1c1a17;
    --ink: #ece8df;
    --muted: #a19b90;
    --accent: #e07a55;
    --border: #2c2924;
    --code-bg: #221f1b;
  }
}
* { box-sizing: border-box; }
html { font-size: 17px; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", "Inter", system-ui, sans-serif;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
}
.wrap {
  max-width: 720px;
  margin: 0 auto;
  padding: 2.5rem 1.25rem 4.5rem;
}
header.site-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  border-bottom: 1px solid var(--border);
  padding-bottom: 1rem;
  margin-bottom: 2.5rem;
  gap: 1rem;
  flex-wrap: wrap;
}
.brand {
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: -0.01em;
  color: var(--ink);
  text-decoration: none;
}
nav a {
  color: var(--muted);
  text-decoration: none;
  margin-left: 1rem;
  font-size: 0.9rem;
}
nav a:hover { color: var(--accent); }
h1 {
  font-size: 1.9rem;
  line-height: 1.3;
  letter-spacing: -0.02em;
  margin: 0 0 0.75rem;
}
h2 {
  font-size: 1.35rem;
  line-height: 1.35;
  margin: 2.3rem 0 0.8rem;
  letter-spacing: -0.01em;
}
h3 { font-size: 1.1rem; margin: 1.6rem 0 0.5rem; }
p { margin: 0 0 1.15rem; }
a { color: var(--accent); text-underline-offset: 3px; }
.meta {
  color: var(--muted);
  font-size: 0.88rem;
  margin-bottom: 1.8rem;
  display: flex;
  gap: 0.9rem;
  flex-wrap: wrap;
  align-items: center;
}
.pill {
  display: inline-block;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0.1rem 0.65rem;
  font-size: 0.8rem;
  color: var(--muted);
  text-decoration: none;
}
.pill:hover { border-color: var(--accent); color: var(--accent); }
.post-list { list-style: none; padding: 0; margin: 1.5rem 0 0; }
.post-item {
  padding: 1.25rem 0;
  border-bottom: 1px solid var(--border);
}
.post-item h2 { margin: 0 0 0.35rem; font-size: 1.25rem; }
.post-item h2 a { color: var(--ink); text-decoration: none; }
.post-item h2 a:hover { color: var(--accent); }
.post-item p { margin: 0.4rem 0 0; color: var(--muted); font-size: 0.95rem; }
.intro { color: var(--muted); font-size: 1rem; margin-bottom: 2rem; }
pre {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.95rem 1.1rem;
  overflow-x: auto;
  font-size: 0.88rem;
  line-height: 1.55;
  margin: 1.25rem 0;
}
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  background: var(--code-bg);
  padding: 0.12rem 0.35rem;
  border-radius: 4px;
  font-size: 0.88em;
}
pre code { background: none; padding: 0; }
blockquote {
  margin: 1.4rem 0;
  padding: 0.2rem 0 0.2rem 1rem;
  border-left: 3px solid var(--accent);
  color: var(--muted);
}
ul, ol { padding-left: 1.35rem; margin: 0 0 1.2rem; }
li { margin-bottom: 0.45rem; }
.table-wrap { overflow-x: auto; margin: 1.3rem 0; }
table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
th, td { border-bottom: 1px solid var(--border); padding: 0.55rem 0.7rem; text-align: left; }
th { color: var(--muted); font-weight: 600; }
hr { border: 0; border-top: 1px solid var(--border); margin: 2.2rem 0; }
footer {
  margin-top: 3.5rem;
  padding-top: 1.2rem;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.85rem;
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}
`.trim();

function layout({ title, description, lang = "en", urlPath = "/", bodyHtml }) {
  const fullUrl = `${BASE_URL}${urlPath}`;
  return `<!doctype html>
<html lang="${escHtml(lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(description)}">
  <link rel="canonical" href="${escHtml(fullUrl)}">
  <link rel="alternate" type="application/rss+xml" title="Paper Lantern RSS" href="/feed.xml">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escHtml(title)}">
  <meta property="og:description" content="${escHtml(description)}">
  <meta property="og:url" content="${escHtml(fullUrl)}">
  <meta property="og:site_name" content="Paper Lantern">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escHtml(title)}">
  <meta name="twitter:description" content="${escHtml(description)}">
  <style>${CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="site-header">
      <a class="brand" href="/">Paper Lantern</a>
      <nav>
        <a href="/">Notes</a>
        <a href="https://github.com/Paper-Lantern/harness-maze">harness-maze</a>
        <a href="https://github.com/Paper-Lantern">GitHub</a>
        <a href="/feed.xml">RSS</a>
      </nav>
    </header>
    <main>${bodyHtml}</main>
    <footer>
      <span>Paper Lantern — field logs on AI agents, tools, and undefined experiences.</span>
      <a href="/feed.xml">RSS</a>
    </footer>
  </div>
</body>
</html>
`;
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
      altSlug: meta.alt_slug || "",
      altLang: meta.alt_lang || "",
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      urlPath: `/posts/${slug}/`,
      html: renderMarkdown(body),
    };
  });

  posts.sort((a, b) => (b.date + b.slug).localeCompare(a.date + a.slug));

  for (const post of posts) {
    const outDir = path.join(SITE_DIR, "posts", post.slug);
    fs.mkdirSync(outDir, { recursive: true });
    const altLink = post.altSlug
      ? `<a class="pill" href="/posts/${escHtml(post.altSlug)}/">${post.altLang === "ko" ? "한국어 버전" : "English version"}</a>`
      : "";
    const tagHtml = post.tags.map((t) => `<span class="pill">#${escHtml(t)}</span>`).join(" ");
    const bodyHtml = `
      <article>
        <h1>${escHtml(post.title)}</h1>
        <div class="meta">
          <span>${escHtml(post.date)}</span>
          ${altLink}
          ${tagHtml}
        </div>
        ${post.html}
      </article>
    `;
    fs.writeFileSync(
      path.join(outDir, "index.html"),
      layout({
        title: `${post.title} — Paper Lantern`,
        description: post.description,
        lang: post.lang,
        urlPath: post.urlPath,
        bodyHtml,
      }),
    );
  }

  // Group posts by pair or list cleanly on index
  const listHtml = posts
    .map(
      (p) => `
      <li class="post-item">
        <h2><a href="${p.urlPath}">${escHtml(p.title)}</a></h2>
        <div class="meta">
          <span>${escHtml(p.date)}</span>
          <span class="pill">${escHtml(p.lang.toUpperCase())}</span>
        </div>
        <p>${escHtml(p.description)}</p>
      </li>`,
    )
    .join("\n");

  const indexBody = `
    <h1>Field Logs &amp; Tools</h1>
    <p class="intro">Empirical notes on building with AI agents, auditing instruction harnesses, and crafting undefined experiences — by Paper Lantern.</p>
    <ul class="post-list">${listHtml}</ul>
  `;
  fs.writeFileSync(
    path.join(SITE_DIR, "index.html"),
    layout({
      title: "Paper Lantern — Field Logs & Tools",
      description: "Empirical notes on AI agents, open-source tools like harness-maze, and crafting undefined experiences.",
      lang: "en",
      urlPath: "/",
      bodyHtml: indexBody,
    }),
  );

  // RSS feed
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
  fs.writeFileSync(
    path.join(SITE_DIR, "feed.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Paper Lantern</title>
    <link>${BASE_URL}/</link>
    <description>Field logs, open-source tools, and essays from Paper Lantern.</description>
    ${rssItems}
  </channel>
</rss>
`,
  );

  // Sitemap
  const urls = [`${BASE_URL}/`, ...posts.map((p) => `${BASE_URL}${p.urlPath}`)];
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
