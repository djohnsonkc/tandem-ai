---
description: Ask OpenAI Codex for a UI/UX review of the current uncommitted UI changes
argument-hint: "[optional focus, e.g. 'the mobile layout']"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this with the Bash tool. Set the timeout to 600000 ms, because a Codex review can take a few minutes:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" review --focus "$ARGUMENTS"
```

(If `$ARGUMENTS` is empty, run it without `--focus`.)

Show me Codex's findings **verbatim**, keeping its numbering, and stop. **Don't apply any of them.** I'll tell you which ones I want.

If the review did not run (for example because Codex isn't signed in), tell me the exact error. Don't claim a review happened.
