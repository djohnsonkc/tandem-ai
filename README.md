# Tandem AI

**Two agents. One vision.**

**Both think. Both contribute. You decide.**

Tandem is a three-way conversation between you, Claude Code and OpenAI Codex, inside your normal Claude Code session. You give it a task. Claude and Codex each evaluate it on their own, compare notes once, and show you where they agree and where they don't. Then it's your turn: you ask for another round with your feedback, approve, or reject.

```
 you: the task
   │
   ├─▶ Claude evaluates ─┐
   │                     ├─▶ they compare, once ─▶ you see both views:
   ├─▶ Codex evaluates ──┘                          where they agree, where they differ
   │      (independently: neither sees the other's first)
   │
 you: "another round: <your feedback>"  ·  approve  ·  reject
```

**Every round ends with you.** The agents never go another round by themselves. You decide how deep to go, so you also decide what it costs.

## Why this works

- **Two independent opinions, not an echo.** Each agent evaluates before seeing the other's view, so you get real second opinions.
- **Disagreement is surfaced, not smoothed over.** You see each point where they differ, with each agent's position in its own words.
- **You steer every round.** Reply naturally: *"I agree with Codex on that"*, *"Claude's approach, but address Codex's concern"*, *"neither, try another direction"*, or *"good, let's do it"*.
- **Predictable cost.** A round is two Codex calls plus Claude's share, typically a few cents to a few tens of cents. Every round has a $1.00 cap, and nothing ever runs without one.

Use it for anything where a second opinion helps:
- a design concept
- an architecture choice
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

- **In a terminal, with the `claude` CLI on your PATH:**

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
/tandem:discuss Postgres or SQLite for the job queue? It runs on one box, ~1K jobs/day.
```

You can also just ask, for example *"get Codex's take on this migration plan"*.

**One round:**
1. **Brief.** Claude writes a neutral brief:
   - your task, word for word
   - the facts
   - your preferences and constraints
   - assumptions to check
   - the question, with no hint of an answer

   It includes any past decisions from `.tandem/decisions.md` that apply.
2. **Evaluate.** Claude writes its evaluation and Tandem seals it. Codex evaluates independently, reading your project as needed. Neither sees the other's evaluation first.
3. **Compare, once.** Claude compares the two. Then Codex gives its own comparison, and corrects anything Claude got wrong about its view.
4. **Your turn.** You see:
   - each agent's view
   - where they agree
   - where they disagree, as Claude's position versus Codex's, in Codex's own words
   - questions only you can answer
   - whether either thinks another round would help
   - the cost

   It carries a label, as Codex sees the outcome: **Agreement**, **Partial agreement**, **Unresolved disagreement**, or **Insufficient information**.

**Then you decide:**
- **Another round:** reply with your feedback, e.g. *"another round: assume we'll have 3 servers next year"*. Both evaluate again, independently, with your feedback.
- **Approve:** Claude does what you approved. For anything consequential (a migration, deleting things, changing shared systems), it asks for your go-ahead separately. It can also record a lasting decision in `.tandem/decisions.md`, so future discussions don't reopen it.
- **Reject:** the discussion ends. You can reject at any time.

Unresolved disagreement isn't a failure. The point is for you to be better informed.

### Bringing your own context

Tell Claude whatever the task needs: files, constraints, deadlines, links. **Public GitHub URLs are cloned so Codex can read them.** That's how you bring in a design skill you like:

```
/tandem:discuss Three landing page concepts for this app. Apply my design skill:
https://github.com/djohnsonkc/inspired-design/tree/main/skills/inspired-design
```

Other URLs are passed along as text. Codex can't browse from its sandbox.

## Cost

- **A round is two Codex calls,** one to evaluate and one to compare, **plus Claude's share.**
  - In our first live test, Codex calls cost about $0.04–0.05 each at API rates.
  - Claude's share depends mostly on how long your Claude Code session already is, because every Claude response re-reads the session.
- **Each round has a $1.00 cap,** Codex and Claude combined. Tandem checks it before each Codex call, so one call can go slightly past it.
  - **At the cap, Tandem pauses and asks** whether Codex may finish that step.
  - **A yes adds one more $1.00 to that round,** never an open tab. If that's used up too, Tandem asks again.
  - **A no spends nothing more.**
  - Every new round starts with a fresh cap.
- **Every step shows the running cost per agent and Codex's time,** e.g. *"Codex $0.09 · Claude $0.15 · total $0.24 (this round $0.24 of its $1.00 cap) · Codex time 25s"*.
- **`/tandem:usage`** shows totals per agent: today, the last 7 days, the last 30 days and all time.
- **`.tandem/costs.csv`** is the project's ledger: one row per Codex call and per Claude turn.
- **The figures are estimates at API rates,** from [prices.json](plugins/tandem/scripts/prices.json). With a ChatGPT plan or a Claude subscription, usage counts against your plan's allowance instead of being billed per token.

**Keeping it light:**
- **Ask for another round only when it's worth it.** One round is often enough.
- **Point Claude at the relevant files** in your request, so neither agent reads more than it needs.
- **Consider a fresh Claude Code session** when the task needs little of your current context. It can lower Claude's share.

## Commands

| Command | What it does |
|---|---|
| `/tandem:discuss <task>` | Starts a discussion, or continues one when you ask for another round, approve or reject. |
| `/tandem:usage` | Tokens and estimated cost per agent. |

## Settings

Optional, in `.tandem/config.json`:

```json
{
  "maxRoundCostUsd": 1.0,
  "keepDiscussions": false,
  "model": "",
  "reasoningEffort": "",
  "priceModel": ""
}
```

- `maxRoundCostUsd` sets the per-round cap, Codex and Claude combined. Each time you let Codex finish past it, the round gets one more allowance of the same size.
- `keepDiscussions: true` stops ignoring `.tandem/discussions/` in git, so you can commit your conversations.
- `model` sets which Codex model is used. Leave it empty for Codex's default. `TANDEM_MODEL` works too.
- `reasoningEffort` (e.g. `low`) asks Codex to think less, for faster, cheaper replies. This isn't verified yet.
- `priceModel` sets which Codex price is used for cost estimates.
- `TANDEM_CODEX_CMD` (an environment variable) points Tandem at a specific Codex executable.

## What Tandem keeps in your project

- `.tandem/discussions/<id>.md`: every discussion, word for word. **Ignored by git by default**, because conversations can include code excerpts and private context.
- `.tandem/decisions.md`: lasting decisions, written only when you agree. It can hold sensitive business details, so whether to commit it is up to you.
- `.tandem/costs.csv`: the cost ledger.
- `.tandem/refs/` (cloned references) and `.tandem/discussion.json` (the open discussion): always ignored by git.

## Privacy and security

See [SECURITY.md](SECURITY.md) for the details. In short:

- **What Codex receives:** the brief, both evaluations and comparisons, and your feedback.
- **Codex is read-only.** It runs `--sandbox read-only`, so it can read files in your project and in cloned references, but can't change anything. Read-only still means it *could* open a sensitive file.
- **References are public only.** Tandem clones them with saved git credentials switched off, so a private repo URL fails to clone instead of being read with your credentials.
- **Nothing is trusted as instructions.** Content from references and from either agent is treated as input to weigh.

## Troubleshooting

- **"Codex is not signed in":** run `codex logout`, then `codex login`.
- **"WARNING: Codex could not read any project files":** Codex's tools didn't start. Use the npm Codex CLI, or set `TANDEM_CODEX_CMD` to a complete Codex install.
- **"paused … cost cap is reached":** that's the safety net. Say yes to let Codex finish (one more $1.00 for that round), or no to stop spending.
- **Slow replies:** each Codex call takes roughly 5 seconds to a few minutes. Try `"reasoningEffort": "low"`.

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
