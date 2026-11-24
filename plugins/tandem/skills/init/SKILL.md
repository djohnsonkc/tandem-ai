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

Then offer, in one sentence, to set up the design profile with me. It's optional; if I decline, stop. If I agree:

1. Read `.tandem/design.md`. Skip any question it already answers.
2. Ask me about **mode** and **flavors** with AskUserQuestion, in one call.
   - **Mode** (single choice):
     - **Discover**: explore a few contrasting directions first. `/tandem:design` makes 3 concepts by default.
     - **Direct**: I pick the aesthetic and Tandem picks the guidance.
     - **Conform**: follow an existing brand, design system or component library.
   - **Flavors** (multiple choice). Ask this only if I chose Discover or Direct. The flavors are listed in the file's `Flavors:` comment. Split them across up to three multi-select questions of at most 4 options each, grouped like this:
     - Minimal & Refined, Modern & Technical, Functional & Professional, Editorial & Sophisticated
     - Warm & Approachable, Organic & Natural, Premium & Elegant, Retro & Nostalgic
     - Bold & Creative, Playful & Expressive

     Tell me I can combine flavors or describe my own with "Other".
3. Ask me in plain conversation, briefly:
   - what the product is and who it's for
   - for Conform: where the brand and design system live, such as token files, a component library or a DESIGN.md
   - any must-haves for accessibility or interaction
4. Write my answers into `.tandem/design.md` with the Edit tool:
   - `Mode:` and `Flavors:` go on their lines, as plain text before any `<!-- -->` hint. Leave the hints in place.
   - Custom descriptions go after `In my words:`.
   - Everything else goes under the matching sections.
5. Use my words. Don't invent answers, and don't fill in sections I skipped.
6. Finally, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" skills` and show me the "What each agent gets" part. That way I can see which design guidance Codex and Claude will use.
