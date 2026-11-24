---
description: Ask Codex (the designer) for a UI design concept, delivered as an image or an HTML mockup, before Claude builds it
argument-hint: "<what to design> [as an image | as an HTML mockup] (say '2 options' for alternatives, '1 option' in Discover mode for one; paste GitHub or website URLs as references)"
disable-model-invocation: true
allowed-tools: Bash(node:*) AskUserQuestion
---

My design request:

```
$ARGUMENTS
```

1. Run this with the Bash tool, passing my request on stdin exactly as written. Set the timeout to 600000 ms, because design takes a few minutes:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" design <<'TANDEM_REQUEST'
   $ARGUMENTS
   TANDEM_REQUEST
   ```

2. If the output starts with `TANDEM_NEEDS_FORMAT`, ask me with AskUserQuestion which format I want:
   - **Image**: desktop and phone pictures of the design.
   - **HTML mockup**: a page I open in a browser and click around.

   Then rerun the same command with `--format image` or `--format html` added right after `design`.

3. Show me the result **verbatim**, keeping concept letters, ids and file paths.

4. **Stop and wait.** Don't build anything yet. I'll pick a concept, ask for changes, or ask Codex for another round.

5. If the design did not run, show me the exact error. Don't claim a design was produced.
