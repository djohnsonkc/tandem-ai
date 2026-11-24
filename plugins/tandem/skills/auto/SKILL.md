---
description: Turn automatic Codex review on or off for this project, or show its status
argument-hint: "on | off | status"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this with the Bash tool and report the one-line result back to me verbatim:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" auto $ARGUMENTS
```
