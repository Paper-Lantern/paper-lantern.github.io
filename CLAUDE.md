# CLAUDE.md — Paper Lantern Public Publishing Hub

This public repository builds [`https://paper-lantern.github.io/`](https://paper-lantern.github.io/) (home, Writing, Work, About, RSS, `llms.txt`) and holds the free-API publishing pipeline (Bluesky, Dev.to, and optional X) for Paper Lantern's non-game field logs, tools, and engineering essays.

## Rules

1. **Public repo hygiene (hard rule):** Never commit personal names, employer/company details, internal private repository structures, private companion logs, unannounced game specifics, absolute local paths, emails, or API secrets.
2. **Mandatory security gate before build or post:** Always run `node tools/security-gate.mjs` before committing, building, or publishing. When working alongside a private workspace, pass `PUBLISH_DENY_FILE=<path-to-private-deny-list>` so private terms are checked locally without ever entering this public repo.
3. **Autonomous publishing scope:** Posts and social threads that pass `security-gate.mjs` and match the public non-game topics (open-source tools, agent engineering empirics, personal tooling/context architecture, AI companion design philosophy) may be built, merged, and published autonomously without waiting for manual copy-pasting.
4. **Honest empirics only:** Quote only verified measurements, real commands, and public references. Never invent numbers or hype.
5. **Social thread & article limits:** `tools/post-bsky.mjs --dry-run` checks Bluesky's 300-grapheme limit and URL facets; `tools/post-devto.mjs --dry-run` validates Dev.to frontmatter, tags, and canonical URL; `tools/post-x.mjs --dry-run` checks X's 280 weighted-char limit. All publishers run `security-gate.mjs` automatically.

## Commands

```bash
node tools/security-gate.mjs                                      # Public safety & secret scan
PUBLISH_DENY_FILE=/path/to/private-deny.txt node tools/security-gate.mjs
node tools/build.mjs                                              # Build static site into _site/
node tools/post-bsky.mjs social/<file>.json --dry-run             # Validate Bluesky thread (300 graphemes)
node tools/post-bsky.mjs social/<file>.json                       # Publish thread to Bluesky (free API)
node tools/post-devto.mjs posts/<file>.md --dry-run               # Validate Dev.to article & canonical URL
node tools/post-devto.mjs posts/<file>.md                         # Publish article to Dev.to (free API)
node tools/post-x.mjs social/<file>.json --dry-run                # Validate optional X thread
```

## Notes on Metadata & Schemas

- **`ontology/`:** Passive public-only concept metadata (`ontology/ax.json`, `ontology/concepts/core.json`, `ontology/search_evals.json`) with `"peers": []` and zero references to private repositories.
- **Secondary deny sources:** Besides `PUBLISH_DENY_FILE`, `tools/security-gate.mjs` checks gitignored `.publish-deny.local.txt` (if present) and comma-separated `PUBLISH_DENY_TERMS`.
- **`posts/*.md` frontmatter keys:** `title`, `slug`, `date`, `lang`, `category`, `description`, `tags` (optional: `alt_slug`, `alt_lang`, `evidence`).
- **`social/*.json` keys:** `id`, `lang`, `post_url`, `posts` (array of thread items; `tweets` accepted for optional `post-x.mjs`).

