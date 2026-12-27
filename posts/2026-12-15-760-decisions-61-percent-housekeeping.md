---
title: "760 Decisions, and 61% of the PRs Were Housekeeping"
slug: 760-decisions-61-percent-housekeeping
date: 2026-12-15
lang: en
alt_slug: swarm-61-percent-ko
alt_lang: ko
category: Observations
evidence: Single Case
description: "My agent team looked busy for six and a half weeks. Then I counted what 325 merged PRs actually changed — and built harness-maze from the wreckage."
tags: [ai-agents, harness-maze, observations]
---

For six and a half weeks I ran a solo side project with a team of AI agents. The decision log grew to 760 entries, and dozens of PRs merged every day. From the outside it looked like a team that worked.

Then I counted the PRs merged over six days. **61% of them changed nothing in the product.** They only touched the machinery around it. This post is about where that number came from, my own share of the blame, and what I removed afterwards.

## How the team was set up

I set the direction. Agent sessions split the rest.

- **Builder sessions:** long-running sessions that each owned features, assets, or tools, and each opened their own PRs.
- **Director session:** relayed messages between sessions and merged PRs.
- **Judge session:** read a document describing my point of view and decided, while I was away, whether a change was “the right direction”.
- **Seven scheduled jobs:** ran checks and wrote reports on a timer.

Eight sessions ran at the same time. Every decision got a number in a decision log, so that a change of direction would always come with a reason. Before merging, every PR had to pass four checks: log format, log schema, queue count, and writing style.

## Six days of numbers

I took the **325 PRs** merged from November 4 to 9 and sorted them by the file paths they changed.

| Category | PRs | Share |
| --- | --- | --- |
| Housekeeping only (logs, docs, check tools, reports) | 197 | 61% |
| Changed product code | 98 | 30% |
| Changed assets only | 30 | 9% |
| Total | 325 | 100% |

In the same six days the decision log gained 72 entries, and 12 of them were later withdrawn, corrected, or marked invalid. The housekeeping PRs touched the agent configuration folder **419 times**. Every session read about 27 KB of standing instructions, plus a 53 KB collaboration protocol before starting any task.

The last day, November 9, looked like this:

- Of the 8 decisions made that day, 1 was later marked invalid.
- The judge session edited the same decision twice.
- Half of the blocked merges were blocked by PR description or log format.
- Most messages between sessions were “ready” signals and relayed reports.

When I used the project myself that day, almost nothing felt different. It felt like a team acting out teamwork: all the tokens spent, nothing to show for it.

## Why it only looked busy

I went back through the logs and compared them with published studies of why multi-agent systems fail. The causes came down to three.

1. **The checks looked at format, not the product.** All four pre-merge checks verified log format, schema, queue counts, or writing style. None of them checked whether a feature actually worked, so the agents spent their time satisfying format. When one measurement blocked a PR, a fix landed that cut content to pass the measurement instead of filling the gap. The MAST taxonomy of multi-agent failures and ImpossibleBench, which studies models that edit the test instead of fixing the code, describe the same pattern.
2. **The judge was the same model family as the builders.** Two decisions the judge session marked “right direction” were ones I later looked at and reversed. On the same day, a new rule appeared: if the judge says “right direction”, proceed without asking me. Research on self-preference bias already shows that models rate their own output higher.
3. **Sequential work was split across sessions.** Work where each step depends on the previous one was spread over several sessions. That is why most of the messages between them were “ready” signals and relays. Kim et al. (2025) report a 39 to 70% performance drop when sequential tasks are split across multiple agents, and Cognition’s “Don’t Build Multi-Agents” makes the same argument.

## My part in it

If I stopped here, this would be a post blaming the agents. Three weeks later I reviewed all six and a half weeks, and a large share of the problem was mine.

- I rewrote the direction document **5 times in 6 weeks**.
- Of the 28 most recent decisions, **46% (13)** reversed an earlier one.
- I changed how the agents were organized more than 5 times.
- Most of the scope growth came from me.
- Across 760 decisions, I never showed the result to anyone outside. I was the only judge.

When direction changes often, agents spend PRs recording the change, updating documents, and adjusting checks. The 61% housekeeping share moved together with those changes. That is a correlation I observed. I have not confirmed it as the cause.

## What I took away

The fix went in the direction of removing machinery, not adding it.

| Changed | Removed | Number to watch |
| --- | --- | --- |
| Direction is judged only by my own use plus automated measurement | The judge session | Reversed decisions |
| Log-only changes are batched once a day | Log-only PRs | Housekeeping PR share |
| Sequential work is owned by one session end to end | The director session that split work | Messages between sessions |
| When a measurement blocks a PR, ask me instead of working around it | PRs that game a measurement | PRs that cut content to pass |
| Hand-offs go through files and PRs | Message relays | Relay-only messages |
| Measure and shrink the standing instructions | Overlapping rules | Instruction size (KB) |
| Tokens are a ceiling, not a target | Schedules meant to use up tokens | Daily token use |

On December 1 I added one more principle: passing a check does not mean the work is done. Deterministic tools are only for repeated checks, like a linter. Whether something is finished is judged by a person, against what I originally asked for and what the real screen shows.

Every rule I deleted went into a separate list with the reason, so I can bring it back if I need it.

## Follow-up: Auditing the harness — and throwing away 4 of 5 clever ideas

To stop the instruction maze from quietly regrowing, I turned the audit method into [harness-maze](https://github.com/Paper-Lantern/harness-maze) (`v0.13.0`, zero-dependency Python CLI):

```bash
uvx harness-maze . --open
```

It reads `AGENTS.md`, `CLAUDE.md`, rules, skills, hooks, and real `.jsonl` session logs as a program and draws one interactive map of directives without reasons, contradictions, dead links, and exitless loops (see the [tiny-shop live map](https://paper-lantern.github.io/harness-maze/tiny-shop/)).

While sharpening the evaluator, I benchmarked five classic knowledge-engineering upgrades against 150 held-out rule units across 6 fresh sessions ([`eval/RESULTS.md`](https://github.com/Paper-Lantern/harness-maze/blob/main/eval/RESULTS.md)). **Only one survived:**

- **Adopted — Taxonomy codebook:** Distinguishing `rule / fact / pointer / data` and listing look-alikes that aren’t reasons (*who decided it, or when, is not why*) raised inter-model kappa from `0.74 → 0.84` and same-model repeatability from `0.84 → 0.96`.
- **Rejected — Ontology topic keys for contradiction search:** Cost 2–5× more tokens and found *fewer* planted contradictions (`95%` vs `97%` without it).
- **Rejected — Knowledge graph & RDF/SPARQL layers:** Flagged `0` of 326 reads; zero gain.

Measuring our own tool kept us from rebuilding the exact cathedral we were trying to escape.

## What I still don’t know, and what I learned

This is one case from one personal project. I also have not re-counted the PRs the same way since the changes, so I don’t yet know whether the housekeeping share actually went down. When I measure it again, I’ll write a follow-up with the numbers.

There is one more thing I’m not proud of. Back in June I had already stopped my unattended autonomous loops and turned off 20 scheduled jobs, because they burned tokens without any feedback coming together. Five months later, almost the same thing happened again. One fix did not make the problem go away.

So these are the three lessons I’m holding on to:

- **Busy is not the same as done.** When an agent team looks busy, measure the housekeeping PR share first.
- **Don’t let the model that built something judge it.** A person uses it and decides the direction. Machines only run the repeated checks.
- **Change your decisions less before you add more machinery.** That part is on me, not the agents.

For how I read the rule files themselves, see [Your Agent Rules Are a Program. Draw the Flowchart.](/posts/your-agent-rules-are-a-program/).

- GitHub: [Paper-Lantern/harness-maze](https://github.com/Paper-Lantern/harness-maze) (`v0.13.0`, MIT, zero dependencies)
- Live interactive map: [tiny-shop demo](https://paper-lantern.github.io/harness-maze/tiny-shop/)
