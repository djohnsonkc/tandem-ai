---
description: Create this project's Tandem design brief (.tandem/design.md), which Codex and Claude both read
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this with the Bash tool and show me the result:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" init
```

If it created the brief, offer to help me fill it in: product, look and feel, constraints and references (GitHub repos or websites). Ask me short questions. Don't invent the answers.
