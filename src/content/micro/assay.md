---
title: "Assay"
tagline: "A local rubric workbench that handles scoring math and blocks generated text from shipped evaluation fields."
status: "shipped"
stack: ["TypeScript", "Node.js", "Vitest", "XLSX Export"]
repo: "https://github.com/notaprompt/assay"
updated: 2026-12-29
order: 1
---

Writing adversarial finance evaluations by hand gets sloppy around hour nine. The judgment is the real work. Counting weights, checking formatting rules, and catching arithmetic slips at the end of a long night is where good tasks get rejected. I built Assay so the machine handles the bookkeeping while the reviewer keeps the pen.

## Putting the authorship rule in the compiler

The engagement rule was blunt: zero model-generated text in any field that ships. Relying on discipline late at night is a weak control, so I moved the rule into TypeScript. Reference examples live under a separate branded type (`Foil`) that the compiler refuses to assign to a shipped rubric item (`Criterion`).

Version 1 does not even wire up a text generator. Contrast comes from the public corpus, prior bad examples, and hand-written foils. If a generator ever gets added later, its output stays behind that wall and fails the build if someone tries to paste it into a shipped field.

## Things that broke against real workbooks

Testing the tool against worked accounting and finance tasks caught four mistakes a clean first draft makes:

- **Raw count vs. weighted score.** My early draft blocked export if either raw count or weighted score crossed the pass-rate ceiling. Running it on real accepted workbooks broke that immediately: tasks the client had already approved passed by weight while sitting well above the ceiling by raw count. Assay now shows both side by side and gates strictly on weight.
- **Negative guardrail math.** Negative penalty criteria created a sign question until I checked a worked example by hand. They sum raw into both the score and the total. Taking absolute values looked cleaner in code and gave the wrong percentage.
- **Unchecked is a separate state.** An unverified item reads `not checked`, never `pass` and never `0%`. Not having looked yet is a different fact from a failure.
- **Linter false alarms.** A linter that cries wolf gets turned off by Tuesday. Every error rule runs against several thousand accepted criteria from the public corpus, and the test suite fails if any rule flags too many of them. When that test breaks, you fix the rule.

## How it sits together

The core scoring, linting, and gate logic imports nothing from the web server or filesystem, so the rules stay easy to test. Work moves through eight ordered stages from trap design to export, and the workbook download re-runs the evaluation gate so a task over the ceiling cannot leave the tool. Client task files stay on local disk outside git.

## Limits

Assay checks arithmetic, structural rules, type boundaries, and workbook columns. It cannot tell you whether a finance question is genuinely hard for a frontier model, or whether a tired reviewer actually read the attached spreadsheet before clicking pass.
