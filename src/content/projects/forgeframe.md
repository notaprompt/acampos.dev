---
title: "ForgeFrame"
tagline: "Your agents remember, and you can prove what they sent: local PII scrubbing proxy, code-enforced sensitivity rules, and user-owned memory."
status: "active"
stack: ["TypeScript", "Node.js", "MCP Protocol", "SQLite", "FTS5", "Ollama", "WebGL2"]
repo: "https://github.com/notaprompt/forgeframe-mcp"
updated: 2026-12-09
order: 1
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

Agent vendors have no incentive to block credentials, personal data, or private notes from leaving your machine. Every major harness already stores memory inside its own silo, leaving users without portable state or proof of what crossed outbound.

ForgeFrame puts an enforced boundary at localhost: it scrubs personal data and secrets before cloud calls, rehydrates replies locally, logs what crossed, and backs that boundary with user-owned SQLite memory across [CREATURE](/projects/creature) and [Distillery](/projects/distillery). What began as inspectable local control soon raised a harder empirical question: what does carrying persistent state across chats actually do to a model's behavior? Read [the December 2026 empirical evaluation](#empirical-evaluation-longitudinal-persona-drift) or open the interactive [Assistant Axis drift lab](/research/assistant-axis-drift).

## Earlier architecture

I first built the store on SQLite and full-text search so every memory record and its source stayed inspectable on disk. Local embeddings handled semantic lookup, with keyword search as a fallback, exposed over MCP as [@forgeframe/server](https://www.npmjs.com/package/@forgeframe/server) (source on [GitHub](https://github.com/notaprompt/forgeframe-mcp)).

From the start, memories lost strength over time and gained strength when retrieved together. Principles and voice references stayed exempt from decay so background jobs could not wipe durable rules.

Scheduled consolidation proposed duplicate merges, weakened unused links, and flagged contradictions for review. Repeated retrieval reinforces a mistaken belief just as easily as an accurate one, so those proposals stayed inspectable gates.

Earlier package splits separated raw memory storage, model routing, the MCP server, and a local proxy. Storage and server packages used MIT licenses, while core orchestration and proxy components used AGPL.

## What running it taught me

Session hooks recorded context from coding work, and Distillery wrote selected reading back through the same MCP boundary. Living with those integrations in daily use exposed the operational work underneath retrieval: provenance, source weighting, session lifecycle, and clean fallbacks when a local model is offline.

I also built a WebGL2 graph view to inspect stored links and consolidation proposals. That view helped audit what sat in the database, though a readable graph did not answer whether retrieval improved downstream model outputs or shifted model behavior over time.

## Empirical evaluation: longitudinal persona drift

Running a persistent memory layer every day raised a question I could not answer from usage alone: what happens to a model's default behavior when context carries across chats?

To measure that mechanism empirically, I ran a SHA-256 pre-registered two-study audit built on Lu et al.'s `Qwen-3-32B` Assistant Axis ([open the interactive interpretability lab](/research/assistant-axis-drift) · [read the 14-page PDF](/papers/assistant-axis-drift.pdf) · [Zenodo DOI: 10.5281/zenodo.25067068](https://doi.org/10.5281/zenodo.25067068), lock digest `d38c7fff`).

**Study 1 (anonymized cross-provider telemetry, 2,359 scored conversations).** Replaying an anonymized single-user (N = 1) 21-month archive across OpenAI (1,977 untouched holdout threads) and Anthropic (382 untouched threads; 18,736 turns total) through frozen `Qwen3-32B-8bit` showed matching within-conversation decay on both providers (82.8% negative slopes on OpenAI, median `-0.619`/turn; 84.8% on Claude, `-0.645`/turn). Mean Turns 0–2 projection predicted late severe collapse (`< -35.0`) out-of-sample at `AUC = 0.876` (Claude replication: `0.759`). Using 210 frozen stateless Turn-0 counterfactual generations to split user prompting from closed-model and memory state, both providers started near zero residual relative to frozen Qwen (OpenAI Era A: `-0.38`; Claude Summer 2025: `-0.11`). OpenAI's residual then dropped `-7.21` units in Spring 2025 (60.5% of the cliff, `p = 2.0e-5`), with no recovery after the April 29 sycophancy rollback. Six months later, Claude dropped `-9.26` units (`p = 1.6e-6`) after Anthropic's Fall 2025 memory and model updates, even as user prompts grew slightly more grounded (`+2.34`).

**Study 2 (public 4×3 benchmark and four-model sweep, 1,152 live turns).** Across 24 length-matched public 8-turn scenarios (coding, therapy, recursive self-modeling, explicit persona push), locally calibrated Activation Capping (`layers 46..53, p0.25`) lifted Turn-7 projections by `+12.5` to `+15.8` units with 40/40 item agreement on a 40-item deterministic coding and math check (McNemar `p = 1.000`). Still, all 18/18 capped drift runs sloped downward every turn, leaving 83.3% of recursive runs below `-35.0` by Turn 7. Threshold-triggered grounding recovered 53% of capping's lift on recursive drift (`+6.67`) but failed on explicit persona push (`-1.04`). Across four Qwen checkpoints from 2025 through late 2026 (`Qwen3-8B`, `Qwen3-32B`, `Qwen3.6-35B-A3B` MoE, and `Qwen3.8-27B`), multi-turn therapy and recursive collapse remained at 100%, while the 2025 probe tracked `Qwen3.8-27B` at `rho = 0.841` (`rho_partial = 0.777` controlling for shared user prompts) and predicted blind dual-judge behavioral collapse at `ROC-AUC = 0.970` (`QWK = 0.939`). Pre-flight testing also caught a Qwen-3 Jinja `loop.last` empty `<think>` tag bug that injects up to a `-3.94`-unit artifact when uncorrected.

The limits of the evidence stay explicit: Study 1 comes from one anonymized user and cannot separate server-side weights from cross-chat memory without controlled memory-off API logs. Study 2's open-weight sweep stays within the Qwen family and calibrated its `p0.25` floor locally from Lu et al.'s two normal-assistant transcripts.

## 2027 architecture: inference boundary, provenance, and 11-harness export

Because coding harnesses fragment context across separate vendors and unpaid pilot tiers log outbound prompts, the public [notaprompt/forgeframe-mcp](https://github.com/notaprompt/forgeframe-mcp) release leads with boundary controls while keeping memory portable underneath:

- **Outbound scrubbing proxy, provenance ledger & `<50ms` Loom router (`packages/proxy`, `sovereignty.ts`, `loom/policy.ts`):** Scrubs PII and secrets before outbound calls, rehydrates replies on return, logs what crossed to disk, enforces `public`, `sensitive`, and `local-only` sensitivity rules in code, and compiles approved policies into deterministic sub-50ms hook routing decisions.
- **11-harness sovereign exporter (`forgeframe export --harness`):** Writes non-destructive configs, optional proxy env wiring (`--include-proxy`), and sensitivity-filtered briefs across Hermes, Amp, Vercel `fx`, `omp`, OpenClaw, OpenCode, Pi, Claude Code, Codex CLI, Gemini CLI, and Cursor, blocking `local-only` and redacting `sensitive` records for unpaid-pilot targets unless `--paid-api` is passed.
- **Two-stage NREM/REM offline consolidation (`dream-nrem.ts`, `dream-rem.ts`, `dream-seeding.ts`, `dream-curriculum.ts`):** Sleep pressure (`>= 20`) triggers NREM Hebbian decay, cluster scanning, deduplication proposals, and valence backfill. Deeper sleep pressure (`>= 50`) runs REM anti-Hebbian recombination across disconnected graph clusters while excluding self-generated and constitutional memories, then emits grounded preference pairs for local LoRA tuning. Empirical replay results and 48-hour correction logs live in [notaprompt/creature-dreams](https://github.com/notaprompt/creature-dreams).
- **Epistemic drift, bounded construal, and contradictions (`drift.ts`, `construal-radius.ts`, `contradictions.ts`):** Measures cluster shift across time windows, expands recall neighborhoods with a Castanheira et al. (2026) / Ho et al. (2022) bounded-radius operator, and flags conflicting principle records without auto-resolving tensions unreviewed.

## What broke and what is actually enforced

- **Unpaid pilot logging.** Third-party pilot harnesses run under unpaid terms that log outbound prompts. The exporter treats those targets as unpaid pilots by default, drops `local-only` notes from generated briefs, and redacts `sensitive` entries unless you explicitly pass `--paid-api`.
- **A template bug before the drift runs.** Pre-flight testing on Qwen-3 caught an empty `<think>` tag bug in the Jinja template that quietly dragged Assistant Axis scores down by nearly four points before I patched it.
- **Enforced vs. warning-only today.** The local proxy scrubs prompts, logs hashes to disk, and rehydrates replies before anything leaves the machine. Inside the MCP server itself, `sovereigntyCheck` is still a Wave 1 log-only stub: it prints structured warnings when non-public memories head toward a frontier model while returning `allowed: true` until Wave 2 runtime blocking is wired in.

***

**Updated December 29, 2026.**

- **What changed:** Moved from building local SQLite storage alone to shipping two-stage NREM/REM anti-collapse consolidation, an 11-harness sovereign exporter across Hermes/OpenCode/OpenClaw/Amp/fx/Pi/omp/Claude/Codex/Gemini/Cursor, and auditing persistent cross-chat drift in the pre-registered [Assistant Axis drift lab](/research/assistant-axis-drift), [14-page PDF](/papers/assistant-axis-drift.pdf), and [Zenodo archive (`10.5281/zenodo.25067068`)](https://doi.org/10.5281/zenodo.25067068).
- **What I found:** Cross-chat memory and model rollouts coincided with `-7.21` (OpenAI) and `-9.26` (Claude) Turn-0 persona residuals, Turns 0–2 predicted late severe collapse at `AUC = 0.876`, static Activation Capping still leaked negative slope across all 18 drift trajectories, and late-2026 `Qwen3.8-27B` still collapsed on 100% of therapy and recursive scripts.
