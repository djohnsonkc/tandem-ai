---
description: Create or update this project's Tandem design brief (.tandem/design.md), which Codex and Claude both read
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this with the Bash tool and show me the result:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" init
```

It creates `.tandem/design.md`. If the file already exists, it adds any missing design-profile sections without touching the rest.

Don't ask me any questions. Every section of the brief is optional. Tandem reads the product from the project's CLAUDE.md, README and home page, and proposes the brand tone and palette itself in `/tandem:design`. Approving a concept fills in the design direction.

Finally, in one line, tell me I can describe the look I want in the brief's `In my words:` line at any time, for example: "calm and confident, like a well-made desk tool; warm off-white, one saturated accent for actions; no gradients".
