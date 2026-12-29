---
title: "Slop Cop"
tagline: "A small local script that checks my drafts for lazy phrasing and synthetic cadence before anything goes up."
status: "shipped"
stack: ["Python", "MLX", "Qwen3.5-9B", "Gemma 4 E4B", "Stylometry"]
repo: "https://github.com/notaprompt/slop-cop"
updated: 2026-12-29
order: 2
---

I use language models while I work. Pretending I do not is pointless, and publishing text that still sounds like a model wrote it is embarrassing. So every page on this site, along with my preprints and public READMEs, runs through a small script on my laptop before anything goes up.

## Two passes on one laptop

One regex list misses smooth synthetic rhythm, and one small model has its own blind spots. Slop Cop checks a draft twice.

First it runs a plain text pass looking for habits I keep catching in drafts: em-dashes, tidy "not X, but Y" setups, and filler words nobody says over coffee.

Then it strips the markup and scores the prose through two local open-weight models from different families, one after the other. If a paragraph reads too predictably, the script exits red and points to the file that needs another pass.

## Why Qwen3.5-9B, why Gemma 4 E4B, and why 4-bit on a 48 GB M5

On paper, 48 GB of unified memory on an M5 sounds like plenty of room. In practice, that pool is shared by macOS, the GPU, a browser full of tabs, an editor, and whatever larger local coding model I might already have parked in memory. A 32B or 70B checker would either evict everything else on the desk or take long enough that I would stop running it before a commit.

The two weights I landed on were picked for that budget:

- **Qwen3.5-9B (4-bit MLX)** handles the first pass. Nine billion parameters in 4-bit sits around 5 to 6 GB, loads fast on Metal, and is large enough to have tight English token calibration without acting like a bloated gatekeeper. It looks for the flat probability curvature that shows up when a draft has been smoothed over by a model.
- **Gemma 4 E4B IT (4-bit MLX)** handles the second pass. Google's Gemma family uses a different tokenizer and training mix from Qwen, so phrasing that slips past one family has to clear a second one. Because this checkpoint is instruction-tuned, it already expects polite assistant cadence; feeding the draft in under an assistant turn lets me measure whether Gemma finds the prose surprisingly un-assistant-like.
- **Sequential loading keeps the ceiling near 6 GB.** Slop Cop runs Qwen across the whole batch of files, unloads it, clears the Metal cache, and only then loads Gemma. One swap per run keeps a full site audit around fifteen seconds while leaving forty gigabytes free for actual work.

## What broke while building it

- **Raw markup fooled the scorer.** Early runs fed whole `.astro` and `.tex` files straight into the model. Frontmatter fences, HTML tags, and CSS braces looked weird enough that the script cheerfully graded boilerplate as original human writing. Writing dedicated text extractors fixed that.
- **One cutoff did not travel across model families.** Instruction-tuned Gemma 4 compresses its token probabilities differently from Qwen3.5. Forcing both onto one number produced noisy false alarms until each model got the check it was actually calibrated for.
- **Loading both at once fought the rest of the laptop.** Running both models side by side competed with the browser and editor for unified RAM, which is why the sequential unload became permanent.

## What it proves

Passing Slop Cop does not mean a paragraph is good, or true, or even worth reading. It just catches the obvious tells before I hit publish. Reading the page out loud still does the real work.
