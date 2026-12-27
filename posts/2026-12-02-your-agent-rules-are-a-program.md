---
title: "Your Agent Rules Are a Program. Draw the Flowchart."
slug: your-agent-rules-are-a-program
date: 2026-12-02
lang: en
category: Methods
evidence: Verified Once
description: "My agents got busier every time I added a rule, and finished less. Reading the rule files as algorithm plus data, and drawing them as a map, showed why."
tags: [ai-agents, harness-maze, methods]
---

Every team that works with coding agents ends up with a pile of instruction files: `CLAUDE.md`, `AGENTS.md`, a rules folder, a handful of skills, a memory file. Each one was written to fix a real incident. Each one made sense on the day it was written.

Mine grew the same way. And at some point the agents started looking busier while finishing less. They read more before doing anything, asked questions they should have known the answer to, and occasionally did two opposite things on two different days for the same situation. Adding another rule to fix that made it worse.

The fix was not another rule. It was a change in how I looked at the rules.

## Rules are a program

An agent’s instruction files are not documentation. They are a program the agent executes at the start of every task:

- **The algorithm** is the order of reading: which file loads on every turn, which loads when a path matches, which only when a skill is invoked, which only when some other file links to it. That order decides what the agent does first, what it checks, and where it branches.
- **The data** is the sentences themselves: orders, reasons, examples, links.

Once you see it that way, you can do what you would do with any program. You can measure it, and you can draw its control flow.

## What to measure

A few numbers turned out to matter more than the rest:

| Number | Why it matters |
| --- | --- |
| Orders with no reason | A rule without a *why* can only be obeyed or broken. The agent cannot tell when it applies, so it over-applies it, or drops it when something sounds more urgent. |
| Contradictions | Same situation, two files, two actions. Usually an old rule nobody deleted. The agent follows whichever it read last, so behaviour looks random. |
| Steps and kilobytes before the first action | The reading tax on every task. Rules at the end of a long path get the least attention. |
| Dead links | Each one is a search the agent pays for, or a rule it silently loses. |
| Loops with no exit | Wake, find nothing to do, write a note, stop, wake again. It burns runs forever. |
| Repetition | A rule copied into five files gets edited in one. That is where the next contradiction comes from. |

None of these are visible from inside a single file. That is the whole problem: every file looks reasonable on its own.

## Draw the flowchart

Numbers tell you that something is wrong. The map tells you where.

For each way a task can start (a person’s message, a scheduled run, a review comment), trace what the agent reads, in order, until it does its first real piece of work. Mark every branch, every place two rules disagree, every link that goes nowhere, every point where the agent waits for an answer with no way out.

![A harness-maze map of a small example harness](/assets/harness-maze-demo.png)

This is a small fictional harness (`tiny-shop`): a handful of instruction files totaling a few kilobytes. Even at that size, most of its orders give no reason, rules contradict each other across files, links are dead, and an hourly watchdog drives an agent around a loop with no exit. You can explore the interactive map directly in the [tiny-shop live demo](https://paper-lantern.github.io/harness-maze/tiny-shop/). On a real harness that has grown for months, the picture is the same, only bigger.

## What the real one looked like

I ran the same method on a harness in daily use, the one that had been making my agents busy and stuck:

| Measure | Value |
| --- | --- |
| Content lines | 2,380 |
| Orders | 955, of which 66% gave no reason |
| Contradictions | 9, plus 2 places where the rules went silent |
| Dead links | 56 of 420 |
| Before the first code edit | 11 steps, about 107 KB of reading |
| Most repeated rule | written in 14 places |
| Loops with no exit | 1: an idle agent woken every hour, finding nothing, stopping again |

Every one of those rules had been added on purpose. None of the problems were visible from inside any single file. Every one was obvious on the map.

## What I changed after seeing the map

- **Subtract before you add.** Most fixes were deletions: old rules that a newer rule had replaced in spirit but not in text.
- **One rule, one place.** Everything else links to it.
- **Every order carries its reason.** With the reason, the agent can tell when the rule does not apply.
- **Give every wait an exit.** If an agent waits for a person, say what it does in the meantime and when it stops checking.

## Limits

The order-versus-reason split is heuristic. Trust the direction, not the last digit. The kilobyte count is a lower bound. And the flowchart is a reading, not an execution trace: two people can trace the same entry point differently. When that happens, the disagreement is itself a finding, because the agent faces the same ambiguity.

## Try it on your own harness

I packaged the method as [harness-maze](https://github.com/Paper-Lantern/harness-maze), a zero-dependency Python CLI (`uvx harness-maze . --open`) and Claude Code plugin. It scans your instruction files, overlays real session logs, and renders one self-contained page you can click through.

For the full multi-agent post-mortem behind why these files grew out of control in the first place, see [760 Decisions, and 61% of the PRs Were Housekeeping](/posts/760-decisions-61-percent-housekeeping/).

If your agents feel busy but stuck, feel free to open an issue or share what your map looks like on [GitHub](https://github.com/Paper-Lantern/harness-maze).
