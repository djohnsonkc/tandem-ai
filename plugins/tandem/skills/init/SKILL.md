---
description: Create or update this project's Tandem design brief and design profile (.tandem/design.md), which Codex and Claude both read
disable-model-invocation: true
allowed-tools: Bash(node:*) AskUserQuestion Read Edit
---

Run this with the Bash tool and show me the result:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" init
```

It creates `.tandem/design.md`. If the file already exists, it adds any missing design-profile sections without touching the rest.

Then set up the design profile with me right away. Don't just offer it. `/tandem:design` asks for the same answers before its first run, so answering now saves a step. I can skip any question; if I skip them all, stop.

1. Read `.tandem/design.md`. Skip any question it already answers. If Mode is already set, go to step 3.
2. Ask me about **mode** and **flavors** with AskUserQuestion, in one call:
   - **Mode** (single choice), in this order:
     - **Discover (Recommended)**: explore a few contrasting directions first. `/tandem:design` makes 3 concepts by default.
     - **Direct**: I pick the aesthetic and Tandem picks the guidance.
     - **Conform**: follow an existing brand, design system or component library.
   - **Flavors** (multi-select), split into three questions, grouped like this:
     - Minimal & Refined, Modern & Technical, Functional & Professional, Editorial & Sophisticated
     - Warm & Approachable, Organic & Natural, Premium & Elegant, Retro & Nostalgic
     - Bold & Creative, Playful & Expressive

     Say flavors are optional in Discover and Conform, that I can combine them, and that I can describe my own with "Other".
   - The init output ends with each flavor's look and example sites. Put both in that flavor option's description, with the full URLs, such as "Crisp grids, sharp sans type, data-forward. See: https://linear.app, https://vercel.com".
   - Before the questions, print the flavor list with its example links and the gallery links as plain text. That way I can open them while the questions are up. Add one line: "Not sure? Pick Discover and compare 3 real concepts."

   Save my answers, quoting the values exactly, and leaving out `--flavors` or `--words` when I gave none:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" profile --mode <discover|direct|conform> --flavors "<chosen flavor names, comma-separated>" --words "<my own description, if any>"
   ```

   If I picked Direct but gave no flavors and no description, ask once more for flavors.
3. Ask me in plain conversation, briefly:
   - what the product is and who it's for
   - for Conform: where the brand and design system live, such as token files, a component library or a DESIGN.md
   - any must-haves for accessibility or interaction
4. Write those answers into the matching sections of `.tandem/design.md` with the Edit tool. Leave the `<!-- -->` hints in place.
5. Use my words. Don't invent answers, and don't fill in sections I skipped.
6. Finally, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" skills` and show me the "What each agent gets" part. That way I can see which design guidance Codex and Claude will use.
