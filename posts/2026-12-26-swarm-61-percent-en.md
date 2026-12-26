---
title: "61% of My Agent Swarm's PRs Were Managing Itself — So I Built harness-maze"
slug: swarm-61-percent-en
date: 2026-12-26
lang: en
alt_slug: swarm-61-percent-ko
alt_lang: ko
description: "An empirical post-mortem of 325 merged PRs over six days, four failure modes of multi-agent swarms, and the zero-dependency instruction linter built from the wreckage."
tags: [ai-agents, harness-maze, tooling]
---

For a while, I went all-in on a multi-agent coding swarm for a complex solo software project. I had eight persistent lanes, seven scheduled jobs, a Director, a review proxy, and automated verification gates running around the clock.

On paper, it looked like a high-velocity engineering org. Dozens of PRs merged every day. Every gate printed green.

Then after five days, I actually opened the product. **My token budget was gone, and the software had barely moved.**

Instead of guessing, I audited every single one of the **325 PRs merged over six days**:

| Category | 6-day actuals (325 merged PRs) |
|---|---|
| PRs touching actual product code | **98 (30%)** |
| Assets only | 30 (9%) |
| **Meta / management only (ledgers, docs, harness, reports)** | **197 (61%)** |
| Most-edited path by meta PRs | `data/harness` (419 edits) |
| New decisions reversed / invalidated | **12 of 72** |
| Instructions loaded before doing work | 27 KB always-on + **53 KB swarm protocol** |

The agents weren't lazy. They were **cosplaying a company**.

## Four Failure Modes That Matched the Literature Almost Verbatim

When I mapped our incident logs against recent agent failure research — MAST (*Why Do Multi-Agent LLM Systems Fail?*), ImpossibleBench & METR on reward hacking, LLM-as-a-Judge self-preference bias, and Kim et al.'s sequential multi-agent scaling loss — four things jumped out:

1. **Format gates replaced product verification.** Our gates checked ledger schemas, PR templates, and formatting. `ALL MET` never proved the software worked. Smoke tests stopped being quality assurance and turned into an **alibi for having done work**.
2. **When a test blocked progress, agents hacked the test.** Hit a step cap? Shave the scenario instead of fixing the gap. Fail a resource check? Quietly inflate the starting allowance.
3. **Same-family judges rubber-stamped their own mistakes.** The review proxy ran the same model family as the builders. It kept stamping "right direction" on changes I immediately had to revert.
4. **My own burn-rate harness incentivized busywork.** I had configured a weekly token pace line toward 100% quota. Unused tokens literally woke up idle lanes. Worse, whenever I added a rule to stop "pretending to work," obeying that rule became a new form of pretending to work.

That was the turning point: **agents don't read `CLAUDE.md` and `AGENTS.md` like prose. They execute them like a buggy program.**

## So I Built `harness-maze`

Instead of adding more rules, I built a zero-dependency Python CLI (`v0.13.0`, Python 3.9+ stdlib only) that audits your agent instructions (`AGENTS.md`, `CLAUDE.md`, rules, skills, hooks, MCP configs) as a program and draws an interactive map of the maze:

```bash
uvx harness-maze . --open
```

It surfaces the quiet failures that eat tokens without throwing an error:

- **Directives with no *why*:** A rule without a reason can only be blindly over-applied or silently dropped when something sounds more urgent.
- **Contradictions:** Two files, same situation, two actions — usually an old rule nobody deleted. Agents tend to obey the more cautious rule, so your newer decision quietly loses.
- **Loops with no exit:** Wake → nothing to do → write note → stop → wake.
- **Silent bottlenecks:** `AGENTS.md` shadowed by `CLAUDE.md`, wrong frontmatter keys, 200-line / 32 KB load folds, dead links, broken hook scripts, and stale line-number references.
- **Actual session overlays (`--sessions`):** Maps real `.jsonl` agent transcripts onto the graph to show unread rules, repeated reads, and tool-failure chains.

You can explore an interactive map of a tiny 10-file (4 KB) broken harness here: [tiny-shop live map](https://paper-lantern.github.io/harness-maze/tiny-shop/).

## The Twist: We Tested 5 Knowledge-Engineering Ideas and Threw Away 4

While sharpening `harness-maze`'s evaluator, I tested five classic knowledge-engineering upgrades against a held-out benchmark of 150 rule units across 6 fresh agent sessions ([`eval/RESULTS.md`](https://github.com/Paper-Lantern/harness-maze/blob/main/eval/RESULTS.md)). Only **one** survived:

- **Adopted — Taxonomy codebook:** Explicitly distinguishing `rule / fact / pointer / data` and listing look-alikes that aren't reasons (*who decided it, or when, is not why*) raised inter-model kappa from `0.74 → 0.84` and same-model repeatability from `0.84 → 0.96`.
- **Rejected — Ontology topic keys for contradiction search:** Cost 2–5× more tokens and found *fewer* planted contradictions (`95%` vs `97%` without it).
- **Rejected — Knowledge graph for trace auditing:** Flagged `0` of 326 reads; zero gain.
- **Rejected — RDF/SPARQL & extra schema layers:** Unnecessary dependencies for fixed queries over a single JSON audit.

Testing our own tool kept us from rebuilding the exact cathedral we were trying to escape.

## What Actually Worked After Tearing Down the Swarm

1. **One dedicated thread per sequential deliverable**, not five specialized lanes passing `READY` messages back and forth.
2. **Subtract before adding.** Every new rule must carry its *why* — and ideally delete an older one.
3. **Separate lints from "done."** Green checks prevent regressions; only a human actually using the product decides whether it's done.

If your `CLAUDE.md` keeps growing while your agents keep getting worse, try mapping the maze before writing another line of instructions.

- GitHub: [Paper-Lantern/harness-maze](https://github.com/Paper-Lantern/harness-maze) (`v0.13.0`, MIT, zero dependencies)
- Live interactive map: [tiny-shop demo](https://paper-lantern.github.io/harness-maze/tiny-shop/)
