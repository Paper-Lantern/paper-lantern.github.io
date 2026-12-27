---
title: "Why Coding Agents Keep Resurrecting Deprecated Designs (and a Zero-JSON Fix)"
slug: ax-ledger-zero-json-decision-lifecycle
date: 2026-12-27
lang: en
category: Methods
evidence: Reproducible Bench
alt_slug: ax-ledger-zero-json-ko
alt_lang: ko
description: "Grep and naive BM25 both hit 23–26 deprecated design traps on a 192-file multi-repo corpus. Parsing existing ADR status sections and frontmatter eliminated every trap with zero JSON cards."
tags: [aiagents, contextengineering, mcp, opensource]
---

Once you trim bloated `CLAUDE.md` and `AGENTS.md` files — the problem [harness-maze](/posts/your-agent-rules-are-a-program/) measures — most of your engineering context moves out of always-on prompts and into pull-based search.

That creates a quieter failure mode. When a coding agent searches your repo for how webhooks, auth, or retries work, `grep` and naive BM25 treat a superseded 2024 architecture decision and its active 2026 replacement as equally valid matches. Worse, retired documents often match older vocabulary more loudly, so the agent confidently re-implements a design your team deleted months ago.

Memory layers solve part of this with databases and LLM extraction pipelines, and local hybrid search tools solve lexical/semantic recall. I wanted to see how far a much smaller approach could go: **zero runtime dependencies, plain Git-reviewed files, and zero JSON concept cards required to start.**

That tool is [ax-ledger](https://github.com/Paper-Lantern/ax-ledger) (`ax`), an MIT-licensed Node.js 18+ CLI and read-only MCP server.

## What `ax-ledger` does

- **Zero-JSON decision lifecycle and anti-resurrection:** Reads multi-line MADR/Nygard `## Status` sections and YAML frontmatter (`status: deprecated`, `replaced_by`, `aliases`, `keywords`) straight from existing Markdown. Normal `search` hides retired designs and auto-forwards active replacements; direct `lookup` and `brief` surface tombstone warnings.
- **Strictly in-process multi-repo federation:** Links sibling repos with a single entry in `ontology/ax.json`. Hub peers (`"hub": true`) enable cycle-safe 2-hop routing without executing arbitrary shell commands (`search.cmd` / `search.env` are rejected). Owner-side `private_kinds` and `export_kinds` filter results before `limit`, and every cross-repo hit carries a caller-relative verified `openPath`.
- **Built-in retrieval eval vs word-boundary `grep`:** Measures `R@1`, `R@3`, `R@5`, `MRR`, and deprecated-result `Traps` on real queries with `--baseline` and `--fail-on-regression` CI gating.
- **Zero-dependency surfaces:** CLI (`ax-ledger` / `ax`, English and Korean aliases), stdio MCP server (`ax mcp`, `readOnlyHint: true`), GitHub Action with SARIF 2.1.0 output, and an offline single-file zero-CDN HTML explorer (`ax map`).

Optional JSON concept cards still exist for cases where cross-file aliases, deprecated plain docs, or external references earn their maintenance cost — but you do not need to write one to get anti-resurrection.

## Reproducible benchmarks (isolated ablations)

All benchmarks run deterministically with zero network calls. Zero-config and flat-authority BM25 baselines bypass `ontology/ax.json` completely so hand-tuned weights never contaminate the baseline.

### Compact fixture — `examples/acme-workspace` (3 repos, 28 local + 4 federated queries)

| Method | R@1 | R@3 | R@5 | MRR | Traps |
| --- | ---: | ---: | ---: | ---: | ---: |
| `grep` baseline (docs, word-boundary) | 0.607 | 0.714 | 0.714 | 0.661 | 10 |
| BM25 only (0 cards, no lifecycle) | 0.5 | 0.714 | 0.714 | 0.605 | 8 |
| `ax` zero-config (0 cards, lifecycle ON) | 0.786 | 0.786 | 0.786 | 0.786 | 0 |
| `ax` + cards (no syn, lifecycle ON) | 0.964 | 1 | 1 | 0.982 | 0 |
| `ax` + cards + clique syn (lifecycle ON) | 0.964 | 1 | 1 | 0.982 | 0 |
| **`ax` (full, section & file)** | **0.964** | **1** | **1** | **0.982** | **0** |

- **Federation (4 cross-repo queries via hub):** `R@1 = 1`, `R@3 = 1`, `MRR = 1`, verified `openPath` `33 / 33`, privacy canary leaks `0`.
- **Context footprint:** always-on `AGENTS.md`/`CLAUDE.md` = `143 tok`; single `ax brief --with-peers` = `451 tok` (corpus reference total `1660 tok`).

### Scale fixture — Forgemesh (4 repos, 192 Markdown files, 54 local + 6 federated queries)

4 repos (1 hub + 3 satellites), 192 Markdown files, 47 concept cards, and 543 indexed items (`~136` per repo):

| Method | R@1 | R@3 | R@5 | MRR | Traps |
| --- | ---: | ---: | ---: | ---: | ---: |
| `grep` baseline (docs, word-boundary) | 0.667 | 0.889 | 0.944 | 0.773 | 26 |
| BM25 only (0 cards, no lifecycle) | 0.481 | 0.852 | 0.944 | 0.657 | 23 |
| **`ax` zero-config (0 cards, lifecycle ON)** | **1** | **1** | **1** | **1** | **0** |
| `ax` + cards (no syn, lifecycle ON) | 0.981 | 1 | 1 | 0.991 | 0 |
| `ax` + cards + clique syn (lifecycle ON) | 0.907 | 1 | 1 | 0.954 | 0 |
| `ax` (full, section & file) | 0.944 | 1 | 1 | 0.972 | 0 |

- **Federation (6 cross-repo queries):** `R@1 = 1`, `R@3 = 1`, `MRR = 1`, verified `openPath` `59 / 59`, privacy canary leaks `0`.
- **Latency & footprint (machine-dependent wall-clock timing):** cold index build (4 repos) `103 ms`, warm cache load `14.5 ms`, per-repo local query p50/p95 `29.08 ms / 37.47 ms`, `ax brief --with-peers` `223 ms` (`135 tok` vs `164 tok` always-on; corpus reference `82,195 tok`).

## What the ablations actually showed (including where cards hurt)

The most useful result was not the headline score — it was which layers pulled their weight and which ones backfired:

1. **Zero-config lifecycle parsing did most of the heavy lifting.** On Forgemesh, parsing existing ADR status sections and frontmatter with zero JSON cards eliminated all `26` grep traps (and `23` naive BM25 traps) and hit `R@1 = 1` (`R@3 = 1`).
2. **Concept cards are worth adding only for real vocabulary gaps.** On `acme-workspace`, bilingual and alias queries pushed `ax` from `0.786` to `0.964` `R@1`. On the synthetic Forgemesh corpus, adding 47 concept cards actually dipped `R@1` from `1` to `0.944` because 3 cards outranked their target ADRs (`sp04`, `sm04`, `sm08`).
3. **Clique synonyms degrade precision.** Expanding terms symmetrically across a whole cluster dropped Forgemesh `R@1` to `0.907`, while unidirectional expansion (`keywords -> aliases` only) kept it at `0.944`.

That is why `ax init` prints a Decision Lifecycle Audit instead of auto-generating active cards over retired ADRs, and why `ax eval --fail-on-regression` exists: measure before trusting extra metadata.

## Honest limits and when to use something else

`ax-ledger` is deliberately small: Node.js 18+ stdlib only, `38/38` tests passing, `22` files (`~71 KB` tarball). It is not trying to replace everything:

- If you need raw regex or literal identifier search across source code, use **`rg`**.
- If you need local semantic/vector reranking over unstructured prose notes, **`qmd`** (SQLite FTS5 + local GGUF) is a better fit.
- If you need automatic extraction of conversational facts or bi-temporal event graphs from live chats, a memory layer like **Zep/Graphiti** or **Letta** solves a different problem.
- If you need AST call graphs across source symbols, use an AST indexer like **GitNexus**.

`ax-ledger` fits teams that already keep engineering decisions in Markdown/ADR files in Git and want deterministic anti-resurrection, privacy-safe sibling-repo federation, and measurable retrieval without adding databases or model calls.

## Try it now (no npm registry required)

Explore the `acme-workspace` output directly in your browser with the [live interactive map](/ax-ledger/) (single-file HTML, zero CDN requests).

To run locally on any repository with zero config (the disposable cache stays outside your repo):

```bash
# Universal install via the GitHub Release tarball (works on npm 10/11/12+)
curl -fsSLO https://github.com/Paper-Lantern/ax-ledger/releases/download/v0.1.1/ax-ledger-0.1.1.tgz && npm i -g ./ax-ledger-0.1.1.tgz
ax-ledger --root . brief "webhook retries"
ax-ledger --root . map --out ax-map.html

# One-shot runs (flags target npm 12+ defaults; npm 10/11 users can omit --allow-remote=root / --allow-git=root)
npx --yes --allow-remote=root https://github.com/Paper-Lantern/ax-ledger/releases/download/v0.1.1/ax-ledger-0.1.1.tgz --root . search "auth"
npx --yes --allow-git=root github:Paper-Lantern/ax-ledger#v0.1.1 --root . search "auth"
```

Source, reproducible benchmarks, and docs are on [GitHub](https://github.com/Paper-Lantern/ax-ledger). Pair it with [harness-maze](https://github.com/Paper-Lantern/harness-maze) to measure both sides of your agent context: always-on instruction bloat and pull-based decision retrieval.
