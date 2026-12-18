---
name: context-guardian
description: Control context use during broad repository discovery, cross-file work, or noisy diagnostics while preserving the evidence needed for a correct change.
---

# Context Guardian

- Search filenames, symbols, and errors with `rg` before reading; load only relevant sections and dependencies needed to verify behavior.
- Reuse gathered evidence, batch independent searches, and keep tool output focused. Avoid redundant calls, broad context gathering, and unnecessary refactoring.
- Preserve correctness and security when they require more context or verification; token savings are secondary.
