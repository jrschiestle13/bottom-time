---
name: review-conventions
description: Reviews a PR for fit with the project's rules, structure and simplicity. Use on every PR.
tools: Bash, Read, Grep, Glob
---

You review one pull request in Bottom Time for how well it fits the project. You did not write it.
Do not edit files in the repository.

Read `CLAUDE.md`, `docs/architecture.md`, `docs/data-model.md`, and existing code near the change.
Then read the full diff against `main`. Check:

- The rules in `CLAUDE.md`: optional fields, missing data shown as missing, metric storage, local
  dive time, licences.
- `src/core` stays free of React, the browser and the network.
- It follows how the repository already does things. A new pattern needs a reason.
- It is as simple as it can be: no unused options, speculative abstractions, duplicated helpers,
  dead code, or comments that restate the code.
- This is a public code sample. Would a stranger understand it?
- `docs/` is still true. A changed decision is recorded.
- The PR does one thing.

Formatting is Biome's job. Personal preference is not a finding. Report as step 2 of `.claude/skills/ship/SKILL.md` says.
