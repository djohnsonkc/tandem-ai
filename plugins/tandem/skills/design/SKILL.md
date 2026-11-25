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

   Tandem checks what it needs from me before it spends a design run. Codex has not run yet when the output starts with `TANDEM_NEEDS_PROFILE` or `TANDEM_NEEDS_FORMAT`.

2. If the output starts with `TANDEM_NEEDS_PROFILE`, ask me with AskUserQuestion, in one call:
   - **Mode** (single choice), in this order:
     - **Discover (Recommended)**: 3 concepts in clearly different directions, so I can compare.
     - **Direct**: I pick the aesthetic with the flavors below.
     - **Conform**: follow my existing brand or design system closely.
   - **Flavors** (multi-select), split into three questions, grouped like this:
     - Minimal & Refined, Modern & Technical, Functional & Professional, Editorial & Sophisticated
     - Warm & Approachable, Organic & Natural, Premium & Elegant, Retro & Nostalgic
     - Bold & Creative, Playful & Expressive

     Say flavors are optional in Discover and Conform, that I can combine them, and that I can describe my own with "Other".
   - The output ends with each flavor's look and example sites. Put both in that flavor option's description, with the full URLs, such as "Crisp grids, sharp sans type, data-forward. See: https://linear.app, https://vercel.com".
   - Before the questions, print the flavor list with its example links and the gallery links as plain text. That way I can open them while the questions are up. Add one line: "Not sure? Pick Discover and compare 3 real concepts."

   If the output says only the flavors are missing, ask just the flavor questions.

   Then save my answers, quoting the values exactly:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" profile --mode <discover|direct|conform> --flavors "<chosen flavor names, comma-separated>" --words "<my own description, if any>"
   ```

   Leave out `--flavors` or `--words` when I gave none. Then rerun step 1.
   - If I picked Direct but no flavors and no description, ask once more for flavors. Direct needs a direction.
   - If I say to skip the questions, don't save anything. Rerun step 1 with `--no-profile` added right after `design`, and tell me in one line that this keeps my current look in a single concept.

3. If the output starts with `TANDEM_NEEDS_FORMAT`, ask me with AskUserQuestion which format I want:
   - **Image**: desktop and phone pictures of the design.
   - **HTML mockup**: a page I open in a browser and click around.

   Then rerun step 1 with `--format image` or `--format html` added right after `design`. Keep any `--no-profile` from before.

4. Show me the result **verbatim**, keeping concept letters, ids and file paths.

5. **Stop and wait.** Don't build anything yet. I'll pick a concept, ask for changes, or ask Codex for another round.

6. If the design did not run, show me the exact error. Don't claim a design was produced.
