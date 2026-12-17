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
   card, checked by both: recommendation · who proposed what · disagreements · cost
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

You install Tandem once, then use it in any project. The same steps work on Windows, macOS and Linux.

**1. Clone the repo** anywhere you like:

```
git clone https://github.com/djohnsonkc/tandem-ai.git
```

**2. Add it to Claude Code.**

- **In the Claude Code CLI:** type these into the Claude Code prompt, one line at a time:

  ```
  /plugin marketplace add <path to your tandem-ai clone>
  /plugin install tandem@tandem
  /reload-plugins
  ```

- **In a terminal, with the `claude` CLI on your PATH:** run the same steps as commands:

  ```
  claude plugin marketplace add <path to your tandem-ai clone>
  claude plugin install tandem@tandem
  ```

- **If you only use Claude Code in VS Code:** the chat panel doesn't support `/plugin`. Use the `claude` program inside the VS Code extension instead. On Windows, in PowerShell:

  ```powershell
  $claude = (Get-ChildItem "$env:USERPROFILE\.vscode\extensions\anthropic.claude-code-*\resources\native-binary\claude.exe" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
  & $claude plugin marketplace add <path to your tandem-ai clone>
  & $claude plugin install tandem@tandem
  ```

**3. Start a new Claude Code session** and type `/tandem:` to see the commands.

**Updating:** pull the clone, run `plugin marketplace update tandem`, and start a new session.

**Removing:** run `plugin uninstall tandem@tandem`, then `plugin marketplace remove tandem`.

## Using it

```
/tandem:discuss Postgres or SQLite for the job queue? It runs on one box, ~1K jobs/day. I lean SQLite.
```

You can also just ask, for example: *"get Codex's take on this migration plan"* or *"have Claude and Codex agree on a name for the CLI"*.

1. **Brief.** Claude reads what it needs and writes a neutral brief:
   - your request, word for word
   - the facts
   - your preferences and constraints
   - any assumptions to check
   - the question, with no hint of an answer
2. **Independent proposals.** Claude commits its own proposal first, and Tandem seals it. Codex then proposes from the brief alone. Only after both are in does each see the other's, so neither anchors on the other.
3. **Exchange.** They critique each other and refine, for up to 3 round trips in total. Claude posts a one-line update after each one. Codex is read-only and can read your project to back its points.
4. **Card, checked by both.** Claude drafts the card, and Codex checks it before you see it. You get:
   - **The recommendation,** with each key idea credited to Claude, Codex or both.
   - **What they agree on.**
   - **Where they still disagree,** as Claude's view versus Codex's view.
   - **Questions only you can answer.**
   - **A label,** one of:
     - **Agreement:** both endorse the recommendation.
     - **Partial agreement:** same direction, different details.
     - **Unresolved disagreement:** they favor different approaches.
     - **Insufficient information:** more evidence or your input is needed.
     - **Not verified by both:** Codex couldn't check the card.
   - **Codex's corrections,** shown as written, if Codex disputes how its position was described.
   - **The cost so far.**
5. **You decide:**
   - **Approve:** you agree with the recommendation. Claude then does what was approved. For anything consequential (a migration, deleting things, changing shared systems), Claude asks for your go-ahead separately.
   - **Adjust:** your note goes back into the same conversation, with fresh limits.
   - **Reject:** the discussion ends. You can reject at any point to cancel.

Unresolved disagreement isn't a failure. The point is for you to be better informed, not for the agents to agree.

### Giving it more context

Tell Claude whatever the topic needs: files, constraints, deadlines, links. **Public GitHub URLs are cloned so Codex can read them.** That's how you bring in a design skill you like. For example:

```
/tandem:discuss Three landing page concepts for this app. Apply my design skill:
https://github.com/djohnsonkc/inspired-design/tree/main/skills/inspired-design
```

Other URLs are passed along as text. Codex can't browse from its sandbox.

## Limits and cost

- **Each stage is limited** to **3 round trips** or **$1.00** of estimated cost, Codex and Claude combined, whichever comes first.
  - Codex's card check doesn't count as a round trip.
  - **Adjust** starts a new stage with fresh limits.
  - Tandem checks the limit between turns, so a single run can go slightly past it.
- **Every reply shows the running cost per agent and Codex's time:** *"Codex $0.05 · Claude $0.19 · total $0.24 (this stage $0.24 of $1.00) · Codex time 25s"*.
- **How Claude's cost is measured:** Claude's tokens are read from Claude Code's session transcript. Only Claude's work during a discussion is counted.
- **`/tandem:usage`** shows totals per agent for today, the last 7 days, the last 30 days and all time.
- **`.tandem/costs.csv`** is the project's ledger: one row per Codex run and per Claude turn, with the agent and the discussion id.
- **How the figures are estimated:** at API rates, from [prices.json](plugins/tandem/scripts/prices.json). With a ChatGPT plan or a Claude subscription, usage counts against your plan's allowance instead of being billed per token.

**Keeping it cheap:**
- **Start discussions in a fresh or short Claude Code session.** Claude's share grows with how long the session already is, because every Claude response re-reads the session.
- **Point Claude at the relevant files** in your request, so neither agent reads more than it needs.
- **Settle simple questions in one round trip.** Not every topic needs three.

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
- `reasoningEffort` (e.g. `low`) asks Codex to think less, for faster, cheaper replies. This isn't verified yet.
- `priceModel` sets which Codex price is used for cost estimates.
- `keepDiscussions: true` stops ignoring `.tandem/discussions/` in git, so you can commit your conversations.
- `TANDEM_CODEX_CMD` (an environment variable) points Tandem at a specific Codex executable.

## What Tandem keeps in your project

- `.tandem/discussions/<id>.md`: every discussion, word for word. **Ignored by git by default**, because conversations can include code excerpts and private context. Set `keepDiscussions: true` to commit them.
- `.tandem/decisions.md`: lasting decisions, written only when you agree to record one. It can hold sensitive business details, so whether to commit it is up to you.
- `.tandem/costs.csv`: the cost ledger.
- `.tandem/refs/` (cloned references) and `.tandem/discussion.json` (the open discussion): always ignored by git.

## Privacy and security

See [SECURITY.md](SECURITY.md) for the full picture. In short:

- **What Codex receives:** the brief, Claude's messages, your notes when you adjust, the conversation so far, and Claude's draft card.
- **What Codex can read:** it runs `--sandbox read-only`, so it can read files in your project and in cloned references, but can't change anything. Read-only still means it *could* open a sensitive file.
- **References are public only.** Tandem clones with saved git credentials switched off, so a private repo URL fails to clone instead of being read with your credentials.
- **Content is never trusted as instructions.** Content from references and from either agent is treated as input to weigh.

## Troubleshooting

- **"Codex is not signed in":** run `codex logout`, then `codex login`.
- **"WARNING: Codex could not read any project files":** Codex's tools didn't start. Use the npm Codex CLI, or set `TANDEM_CODEX_CMD` to a complete Codex install.
- **"Limit reached":** that's working as intended. Claude presents the card, and you can adjust to continue with fresh limits.
- **Slow replies:** each round trip is a Codex run of roughly 10 seconds to a few minutes. Try `"reasoningEffort": "low"`.

## Branches

- **`main`:** Tandem AI, as described here.
- **`full-backup`:** the earlier, design-focused version:
  - `/tandem:design` concepts
  - automatic Codex UI reviews
  - curated design guidance

## Development

```
npm test                          # tests use a fake Codex, fake transcripts and local git fixtures
claude plugin validate .          # check the plugin and marketplace manifests
```

See [CLAUDE.md](CLAUDE.md) for the architecture and current direction, and [CHANGELOG.md](CHANGELOG.md) for what changed.

## License

[MIT](LICENSE).
