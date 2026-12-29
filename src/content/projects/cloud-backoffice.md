---
title: "Cloud Backoffice"
tagline: "A $0/mo Cloudflare Worker and D1 reference architecture for cloud-native small-business operations, bounded edge inference, and fail-closed routing."
status: "active"
stack: ["Cloudflare Workers", "D1", "Workers AI", "Cron Triggers", "Webhooks"]
updated: 2026-12-29
order: 2
---

Small and mid-sized businesses rarely fail on their core craft. They leak money in the quiet operational seams: missed after-hours calls, slow inbox triage, follow-ups that fire after someone already replied, and fragile SaaS glue stacks that run several hundred dollars a month before a single workflow holds together.

My first automated operating loop ran on a MacBook. Closing the lid broke everything: timers stopped, inbound checks piled up, and follow-up queues drifted out of sync. Moving unattended work off a laptop raised a practical architecture question: how far can a real, cloud-native operating layer go inside Cloudflare's `$0/mo` free tier when every failure mode has to fail closed?

The result is a pair of Cloudflare Workers backed by D1 (SQLite at the edge), Workers AI, and two cron schedules. Treated as a working reference architecture, it shows how thin a cloud-native operating backbone can get once fixed server costs drop out of the equation.

```text
Cron / Webhook (HMAC + keyed SHA-256)
  │
  ▼
D1 Atomic Reserve (UPDATE ... CASE · 2-error halt · thread check)
  │
  ▼
Layer 1 · Pre-Model Gate ──(0ms safety hit)──▶ Halt & alert
  │
  ▼
Layer 2 · Bounded Model (4s Promise.race · closed JSON schema)
  │                         │
  │                    (timeout / invalid JSON)
  ▼                         ▼
Layer 3 · Grounding Guard  Deterministic Fallback
  │ (strips invented parts) │
  └────────────┬────────────┘
               ▼
Delivery ──(3.5s stall)──▶ Raw-MIME OAuth / DTMF keypad
```

## Operating invariants over glue code

Every design decision came from an operational failure that breaks trust in real customer workflows:

- **Real business hours, paced execution.** Customers do not operate on static UTC offsets that shift twice a year for daylight saving time. Two weekday cron schedules drive paced outbound ticks and fifteen-minute inbox and escalation sweeps, computing Eastern wall-clock time at runtime before touching the queue.
- **One ledger over scattered state.** Operations fall apart when queue state lives in one tool, engagement events in another, and consent logs in a spreadsheet. Storing queues, daily send and error caps, consent records, and interaction events in one D1 database keeps every decision auditable in SQL. Non-bot interaction signals written from the edge feed straight back into the next morning's ranking query, prioritizing active threads while pacing quiet ones out.
- **Zero double-messages under retries or crashes.** In customer operations, texting someone twice or following up after they already answered destroys trust faster than silence. On the webhook side, a single atomic SQLite `UPDATE ... CASE` checks consent and reserves the outbound SMS in one write before touching the network; if a worker crashes or a provider retries a webhook, the durable decision is already on disk. On the email side, the worker queries live thread state right before sending any follow-up and aborts if a human reply already landed. Inbound webhooks verify HMAC signatures and hash caller identifiers with keyed SHA-256 before writing anything.
- **Channel failovers when vendors hiccup.** A dropped API key or slow voice provider should never strand an active inbound request. Primary alert delivery fails over automatically to raw-MIME OAuth mail. On the voice worker, an external streaming voice agent sits behind a 3.5-second abort timeout and drops straight to a plain DTMF keypad menu if the stream stalls or returns invalid XML.

## Where rigid rules end and bounded models begin

Running live workflows through the loop made the boundary between deterministic code and language models obvious:

- **Where rules broke:** Static string matching kept misclassifying messy human replies, mixing up automated out-of-office bounces, polite declines, and genuine responses. Moving inbox classification onto a small cloud model on the fifteen-minute sweep fixed triage under one hard operating rule: the model only classifies and alerts. It never sends an automatic reply to a human.
- **Where the model broke:** Handing urgent inbound notes to an unconstrained model turned a two-word `"furnace clicking"` message into a fabricated part-replacement diagnosis after stalling for ~55 seconds. Putting that call inside a three-layer path fixed both failure modes: a `0ms` pre-model deterministic gate intercepts safety keywords before any model runs, a bounded edge model executes inside a four-second `Promise.race` timeout with a closed JSON schema, and a post-model grounding validator strips any diagnosis or part term absent from the raw input while falling back deterministically whenever the model times out.

## Ceilings, circuit breakers, and limits

Running an unattended operating layer on a free edge tier forces tight controls:

- **Reputation circuit breaker:** An unattended cron that keeps firing into a broken upstream burns trust fast. Daily volume caps and a two-error halt switch in D1 shut down the rest of the day automatically and send an alert, stopping the loop before it hammers a failing integration.
- **Edge compute ceiling:** Free-tier Worker CPU and wall-clock caps rule out heavy batch analysis or long-horizon reasoning. Everything running at the edge stays short, bounded, and stateless between ticks; deeper work still belongs offline or on local hardware.
- **Scope:** Kept deliberately small as a reference architecture so every queue state, timeout, and failure path stays inspectable without an ops team managing servers underneath it.
