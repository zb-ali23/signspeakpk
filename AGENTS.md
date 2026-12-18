# Codex skills

- Use `$context-guardian` for broad discovery, cross-file work, or noisy diagnostics; use `$project-handoff` when resuming or handing off multi-session work.
- Use `$caveman` only when requested for concise chat; keep technical facts, code, commands, and paths exact.
- For complex work, selectively use Superpowers: `$writing-plans` for planning, `$executing-plans` for planned implementation, `$systematic-debugging` for unexpected failures, `$test-driven-development` for regression-prone changes, and `$requesting-code-review` or `$receiving-code-review` for review. Keep routine edits direct.
- Keep selected workflows within the requested scope. Inspect third-party scripts before execution; preserve security, correctness, and meaningful verification.

## Implementation handoff

Read PROGRESS.md and docs/HANDOFF.md, then inspect Git status before editing. Use docs/IMPLEMENTATION_PROGRESS.md for acceptance evidence and the next unverified task. Record architecture and provider decisions in docs/IMPLEMENTATION_DECISIONS.md. Never store provider credentials, raw media, or landmarks.
