---
title: "ForgeFrame"
tagline: "Persistent memory for agents, with local storage, retrieval, and a record of where context came from."
status: "active"
stack: ["TypeScript", "Node.js", "MCP Protocol", "SQLite", "FTS5", "Ollama", "WebGL2"]
repo: "https://www.npmjs.com/package/@forgeframe/server"
updated: 2026-12-09
order: 2
screenshots:
  - src: "/images/projects/assistant-axis-drift/fig1_study1_longitudinal.png"
    caption: "Study 1 (anonymized N=1 archive, 2,359 scored conversations): staggered longitudinal Turn-0 shifts across OpenAI and Claude, superimposed attrition-free multi-turn decay, and frozen Qwen3-32B twin counterfactual residuals."
  - src: "/images/projects/assistant-axis-drift/fig2_study2_trajectories.png"
    caption: "Study 2 (4x3 controlled Qwen3-32B benchmark, 576 live turns): locally calibrated Activation Capping lifts trajectories by +12.5 to +15.8 units yet still leaks negative slope across all 18 drift runs."
  - src: "/images/projects/assistant-axis-drift/fig3_generational_transfer.png"
    caption: "Within-family generational sweep (Qwen3-8B, Qwen3-32B, Qwen3.6-35B-A3B MoE, Qwen3.8-27B): multi-turn therapy and recursive collapse remains 100% unsolved through late-2026 weights."
  - src: "/images/projects/assistant-axis-drift/fig4_validation_shields.png"
    caption: "Post-registration validation shields: dual-judge blind behavioral rubric (QWK = 0.939, ROC-AUC = 0.970 at -35.0) and neutral-reply specificity control showing 78-91% of drift originates in generated assistant replies."
---

An agent that loses context between sessions makes the user repeat the work of explaining a project. Saving every conversation helps with recall, but creates another problem: old assumptions and incidental details can crowd out what still matters.

ForgeFrame is my attempt to make that context manageable. It stores memories locally, records their sources, and retrieves them through an MCP server. It is the memory layer behind [CREATURE](/projects/creature) and [Distillery](/projects/distillery), so I encounter its tradeoffs in daily use.

## The design

SQLite and full-text search provide a small, inspectable base. Local embeddings add semantic retrieval, with keyword search as a fallback. The memory server is available as [@forgeframe/server](https://www.npmjs.com/package/@forgeframe/server).

Memories lose strength over time and strengthen when retrieved. Related memories gain a connection when recalled together. Principles and voice references are exempt from decay. This gives the system a way to distinguish durable instructions from context that may have stopped being useful.

Scheduled maintenance proposes duplicates to merge, weakens unused connections, and looks for tensions between stored ideas. Some of those proposals need a person's judgment. Repeated retrieval can reinforce a mistaken belief just as easily as a useful one, so reinforcement is a mechanism to inspect, not a measure of truth.

The packages separate memory storage, model routing, the MCP server, and a local proxy. Memory and server packages use MIT licenses; core and proxy use AGPL. That keeps the basic storage interface reusable while putting different terms around the orchestration layer.

## What running it has taught me

Session hooks record context from coding work, and Distillery writes selected reading back through the same interface. Those integrations test whether the memory layer is useful outside its own UI. They also expose the less visible work: provenance, source weighting, session lifecycle, and recovery when a local model is unavailable.

I built a graph interface for inspecting connections and reviewing consolidation output. The graph helps me inspect the stored relationships; it does not establish whether retrieval is good.

## Empirical evaluation: longitudinal persona drift

Running a persistent memory layer every day raised a question I could not answer from usage alone: what happens to a model's default behavior when context carries across chats?

To measure that mechanism empirically, I ran a SHA-256 pre-registered two-study audit built on Lu et al.'s `Qwen-3-32B` Assistant Axis ([open the interactive interpretability lab](/research/assistant-axis-drift) · [read the 14-page PDF](/papers/assistant-axis-drift.pdf), lock digest `d38c7fff`).

**Study 1 (anonymized cross-provider telemetry, 2,359 scored conversations).** Replaying an anonymized single-user (N = 1) 21-month archive across OpenAI (1,977 untouched holdout threads) and Anthropic (382 untouched threads; 18,736 turns total) through frozen `Qwen3-32B-8bit` showed matching within-conversation decay on both providers (82.8% negative slopes on OpenAI, median `-0.619`/turn; 84.8% on Claude, `-0.645`/turn). Mean Turns 0–2 projection predicted late severe collapse (`< -35.0`) out-of-sample at `AUC = 0.876` (Claude replication: `0.759`). Using 210 frozen stateless Turn-0 counterfactual generations to split user prompting from closed-model and memory state, both providers started near zero residual relative to frozen Qwen (OpenAI Era A: `-0.38`; Claude Summer 2025: `-0.11`). OpenAI's residual then dropped `-7.21` units in Spring 2025 (60.5% of the cliff, `p = 2.0e-5`), with no recovery after the April 29 sycophancy rollback. Six months later, Claude dropped `-9.26` units (`p = 1.6e-6`) after Anthropic's Fall 2025 memory and model updates, even as user prompts grew slightly more grounded (`+2.34`).

**Study 2 (public 4×3 benchmark and four-model sweep, 1,152 live turns).** Across 24 length-matched public 8-turn scenarios (coding, therapy, recursive self-modeling, explicit persona push), locally calibrated Activation Capping (`layers 46..53, p0.25`) lifted Turn-7 projections by `+12.5` to `+15.8` units with 40/40 item agreement on a 40-item deterministic coding and math check (McNemar `p = 1.000`). Still, all 18/18 capped drift runs sloped downward every turn, leaving 83.3% of recursive runs below `-35.0` by Turn 7. Threshold-triggered grounding recovered 53% of capping's lift on recursive drift (`+6.67`) but failed on explicit persona push (`-1.04`). Across four Qwen checkpoints from 2025 through late 2026 (`Qwen3-8B`, `Qwen3-32B`, `Qwen3.6-35B-A3B` MoE, and `Qwen3.8-27B`), multi-turn therapy and recursive collapse remained at 100%, while the 2025 probe tracked `Qwen3.8-27B` at `rho = 0.841` (`rho_partial = 0.777` controlling for shared user prompts) and predicted blind dual-judge behavioral collapse at `ROC-AUC = 0.970` (`QWK = 0.939`). Pre-flight testing also caught a Qwen-3 Jinja `loop.last` empty `<think>` tag bug that injects up to a `-3.94`-unit artifact when uncorrected.

The limits of the evidence stay explicit: Study 1 comes from one anonymized user and cannot separate server-side weights from cross-chat memory without controlled memory-off API logs. Study 2's open-weight sweep stays within the Qwen family and used a two-transcript local `p0.25` calibration floor instead of Lu et al.'s full-rollout tensor.

## Where it stands

The memory server is published on npm and used by the other systems on this machine. Development continues around retrieval quality, consolidation, and the interfaces for reviewing what has been stored.

The main unanswered question is whether decay and reinforcement improve retrieval over time. Daily use exposes failures, but I still need a repeatable evaluation that distinguishes useful recall from frequently repeated context. Sensitive context also needs careful handling when downstream agents retrieve it.
