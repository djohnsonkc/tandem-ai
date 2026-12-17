---
description: Show tokens and estimated cost per agent (Codex replies, and Claude turns during discussions) for today, 7 days, 30 days and all time
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this with the Bash tool and show me the output verbatim, in a code block:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" usage
```
