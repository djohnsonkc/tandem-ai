# Tandem AI

**Two agents. One vision.**

**Both think. Both contribute. You decide.**

Tandem brings Claude Code and OpenAI Codex together as collaborative partners, under your direction. They explore ideas independently, challenge each other's assumptions, and bring you one recommendation, with their remaining disagreements shown openly. It all runs inside your normal Claude Code sessions, and you no longer copy work between Claude and ChatGPT.

```
            you: topic + context
                    │
        ┌───────────┴───────────┐
   Claude proposes        Codex proposes        (independently: neither sees the other's first)
        └───────────┬───────────┘
          exchange and critique                 (up to 3 round trips)
                    │
   card: recommendation · who proposed what · disagreements · cost
                    │
   you: approve / adjust / reject
```

Use it for anything where a second, independent opinion helps:
- design concepts
- architecture choices
- a migration plan
- picking a library
- the likely cause of a bug

## What you need

- [Claude Code](https://code.claude.com), in the VS Code extension or the CLI.
- Node.js 18 or later, and Git.
- The Codex CLI, signed in:
  ```
  npm i -g @openai/codex
  codex login
  ```

## Install

You install Tandem once, then use it in any project.

**If you use Claude Code in VS Code:** the chat panel doesn't support `/plugin`. Use the `claude` program that ships inside the VS Code extension instead. In a **PowerShell** terminal:

```powershell
$claude = (Get-ChildItem "$env:USERPROFILE\.vscode\extensions\anthropic.claude-code-*\resources\native-binary\claude.exe" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
& $claude plugin marketplace add C:\path\to\your\tandem-ai\clone
& $claude plugin install tandem@tandem
& $claude plugin list
```

- The last line should show `tandem@tandem` with status **enabled**.
- If `claude` is on your PATH, type `claude plugin …` directly.

**If you use the Claude Code CLI:** type these into the Claude Code prompt, one line at a time:

```
/plugin marketplace add C:\path\to\your\tandem-ai\clone
/plugin install tandem@tandem
/reload-plugins
```

Then start a **new** Claude Code session and type `/tandem:` to see the commands.

**Updating:** pull the clone, run `plugin marketplace update tandem`, and start a new session.

**Removing:** run `plugin uninstall tandem@tandem`, then `plugin marketplace remove tandem`.

## Using it

```
/tandem:discuss Postgres or SQLite for the job queue? It runs on one box, ~1K jobs/day. I lean SQLite.
```

You can also just ask, for example: *"get Codex's take on this migration plan"* or *"have Claude and Codex agree on a name for the CLI"*.

1. **Brief.** Claude reads what it needs and writes a shared brief: the topic, the context and the question, with no opinions in it.
2. **Independent proposals.** Claude commits its own proposal first, and Tandem seals it. Codex then proposes from the brief alone. Only after both are in does each see the other's, so neither anchors on the other.
3. **Exchange.** They critique each other and refine, for up to 3 round trips in total. Claude posts a one-line update after each one. Codex is read-only and can read your project to back its points.
4. **You get a card:**
   - their recommendation, with each key idea credited to Claude, Codex or both
   - what they agree on
   - where they still disagree, as Claude's view versus Codex's view
   - questions only you can answer
   - the cost so far
5. **You decide:**
   - **Approve:** Claude does what was approved, and offers to record it in `.tandem/decisions.md`. Tandem won't record an approval until you've been shown a card.
   - **Adjust:** your note goes back into the same conversation, with fresh limits.
   - **Reject:** the discussion ends. You can reject at any point to cancel.

### Giving it more context

Tell Claude whatever the topic needs: files, constraints, deadlines, links. **GitHub URLs are cloned so Codex can read them.** That's how you bring in a design skill you like. For example:

```
/tandem:discuss Three landing page concepts for this app. Apply my design skill:
https://github.com/djohnsonkc/inspired-design/tree/main/skills/inspired-design
```

Other URLs are passed along as text. Codex can't browse from its sandbox.

## Limits and cost

- **Each stage is limited** to **3 round trips** or **$1.00** of estimated cost, Codex and Claude combined, whichever comes first. **Adjust** starts a new stage with fresh limits.
- **Every reply shows the running cost per agent:** *"Codex $0.05 · Claude $0.19 · total $0.24 (this stage $0.24 of $1.00)"*.
- **How Claude's cost is measured:** Claude's tokens are read from Claude Code's session transcript. Only Claude's work during a discussion is counted.
- **`/tandem:usage`** shows totals per agent for today, the last 7 days, the last 30 days and all time.
- **`.tandem/costs.csv`** is the project's ledger: one row per Codex reply and per Claude turn, with the agent and the discussion id.
- **How the figures are estimated:** at API rates, from [prices.json](plugins/tandem/scripts/prices.json). With a ChatGPT plan or a Claude subscription, usage counts against your plan's allowance instead of being billed per token.

## Commands

| Command | What it does |
|---|---|
| `/tandem:discuss <topic>` | Starts a discussion between Claude and Codex, or continues one when you approve, adjust or reject. |
| `/tandem:usage` | Tokens and estimated cost per agent. |

## Settings

Optional, in `.tandem/config.json`:

```json
{
  "maxRoundTrips": 3,
  "maxStageCostUsd": 1.0,
  "keepDiscussions": false,
  "model": "",
  "reasoningEffort": "",
  "priceModel": ""
}
```

- `model` sets which Codex model is used. Leave it empty for Codex's default. `TANDEM_MODEL` works too.
- `reasoningEffort` (e.g. `low`) asks Codex to think less, for faster replies. This isn't verified yet.
- `priceModel` sets which Codex price is used for cost estimates.
- `keepDiscussions: true` stops ignoring `.tandem/discussions/` in git, so you can commit your conversations.

## What Tandem keeps in your project

- `.tandem/discussions/<id>.md`: every discussion, word for word. **Ignored by git by default**, because conversations can include code excerpts and private context. Set `keepDiscussions: true` to commit them.
- `.tandem/costs.csv` and `.tandem/decisions.md`: worth committing.
- `.tandem/refs/` (cloned references) and `.tandem/discussion.json` (the open discussion): always ignored by git.

## What gets sent to Codex

- **What Codex receives:** Claude's messages, your notes when you adjust, and the conversation so far.
- **What Codex can read:** it runs `--sandbox read-only`, so it can read files in your project and in cloned references, but can't change anything. Read-only means it *could* still open a secret file.
- **No credentials:** Tandem disables git credential prompts, so private repos can't be cloned.

## Troubleshooting

- **"Codex is not signed in":** run `codex logout`, then `codex login`.
- **"Limit reached":** that's working as intended. Claude presents the card, and you can adjust to continue with fresh limits.
- **Slow replies:** each round trip is a Codex run of roughly 20 seconds to a few minutes. Try `"reasoningEffort": "low"`.

## Branches

- **`main`:** Tandem lite. `/tandem:discuss` only.
- **`full-backup`:** the earlier, design-focused Tandem:
  - `/tandem:design` concepts
  - automatic Codex UI reviews
  - curated design guidance

## Development

```
npm test                          # tests use a fake Codex, fake transcripts and local git fixtures
claude plugin validate .          # check the plugin and marketplace manifests
```

See [CLAUDE.md](CLAUDE.md) for the architecture and current direction.

## License

[MIT](LICENSE).
