---
description: Show this project's design profile and which curated design guidance Codex and Claude get, and why. Optionally include or exclude a guide.
argument-hint: "[include <id> | exclude <id> | reset]"
disable-model-invocation: true
allowed-tools: Bash(node:*) Read Edit
---

My request: `$ARGUMENTS`

1. Run this with the Bash tool and show me the output verbatim, in a code block:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" skills
   ```

2. If my request asks to include or exclude a skill id, change the matching line in the `## Design skills` section of `.tandem/design.md` with the Edit tool. Lines look like `Include: id-one, id-two`.
   - Use only ids listed in the output.
   - Remove the id from the other line if it's there.
   - Keep any `<!-- -->` hint after the values.

   If my request is `reset`, clear both lines' values.

   Then run the command again and show me what changed in "What each agent gets".

3. Don't change anything else, and don't install or download anything.
