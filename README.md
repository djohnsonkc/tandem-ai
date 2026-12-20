# Tandem AI

**Two AI perspectives. One human decision.**

**[See how it works](https://djohnsonkc.github.io/tandem-ai/)** on the Tandem AI website.

Tandem is a three-way conversation between you, Claude Code and OpenAI Codex, inside your normal Claude Code session. You ask. Claude thinks it through and sends Codex a short brief. Codex replies. Claude weighs that reply against its own view and gives you one recommendation. Then you decide, or ask again.

```
 you ask
   │
   ▼
 Claude thinks ──▶ short brief ──▶ Codex replies
                                       │
 one recommendation ◀── Claude weighs it
   │
   ▼
 you: approve  ·  reject  ·  ask again
```

**Every round ends with you.** The agents never go another round by themselves. You decide how deep to go, so you also decide what it costs.

## Why this works

- **A second view, not an echo.** Claude forms its own view first, and is told to keep it out of the first brief, so Codex isn't led to the same answer.
- **One clear recommendation.** You don't have to referee two essays. Claude tells you what it recommends and what Codex added.
- **Better decisions, not consensus.** Two AI models agreeing doesn't make them right. Where Codex meaningfully disagrees, you see its position in its own words and why Claude came down where it did. Codex's full reply is always one click away.
- **You steer every round.** Reply naturally: *"go with Codex on that"*, *"ask again, but assume 3 servers"*, or *"good, let's do it"*.
- **Visible cost.** A round is one Codex call plus Claude's share, and each reply shows the estimate so far. If a round has already reached $1.00, Tandem asks you before calling Codex. That's a pause point, not a guaranteed maximum.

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

## Before you start

Tandem is an early, independent open-source project, not affiliated with Anthropic or OpenAI.

- **Your code goes to both services.** Codex can read any file in your project, including secrets such as `.env` files. Use Tandem only where that's acceptable.
- **Costs are estimates.** The $1.00 cap is a pause point, not a guaranteed maximum.
- **AI advice can be wrong, even when both agree.** Check anything important before acting on it.
- **Be careful with repositories you don't trust.** Their files and settings can influence both agents.

See [SECURITY.md](SECURITY.md) for details.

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

**Updating:** pull the clone, run `plugin marketplace update tandem`, then `plugin update tandem@tandem`, and start a new session.

**Removing:** run `plugin uninstall tandem@tandem`, then `plugin marketplace remove tandem`.

## Using it

```
/tandem:discuss Postgres or SQLite for the job queue? It runs on one box, ~1K jobs/day.
```

You can also just ask, for example *"get Codex's take on this migration plan"*.

**One round:**
1. **Think.** Claude reads what it needs, including any past decisions in `.tandem/decisions.md`, and forms its own view.
2. **Brief.** Claude sends Codex a brief of up to 2,000 characters: what you asked, the question to settle, the files to look at, and the facts and constraints that matter.
3. **Reply.** Codex reads your project as needed and replies once with its own evaluation.
4. **Recommendation.** Claude weighs the reply and answers you naturally, at a length that fits the question. You get:
   - one recommendation, and why
   - any meaningful disagreement, in Codex's own words
   - where they agree, what Codex added, and questions only you can answer, when that helps
   - what Claude will do if you approve
   - the cost, and a link to Codex's full reply

**Then you decide:**
- **Ask again:** reply with your feedback, e.g. *"ask again: assume we'll have 3 servers next year"*. Claude sends Codex a new brief that includes it. If you bring new facts or requirements, Codex takes a fresh look. If you want the recommendation tested, Codex sees it and tries to find its weak points. Claude works out which from what you say.
- **Approve:** Claude does what you approved. For anything consequential (a migration, deleting things, changing shared systems), it asks for your go-ahead separately. It can also record a lasting decision in `.tandem/decisions.md`, so future discussions don't reopen it.
- **Reject:** the discussion ends. You can reject at any time.

Unresolved disagreement isn't a failure. The point is for you to be better informed.

### Bringing your own context

Tell Claude whatever the task needs: files, constraints, deadlines, links. **Public GitHub URLs in your first request are cloned so Codex can read them.** That's how you bring in a design skill you like:

```
/tandem:discuss Three landing page concepts for this app. Apply my design skill:
https://github.com/djohnsonkc/inspired-design/tree/main/skills/inspired-design
```

Other URLs are passed along as text, and so are GitHub URLs you add when you ask again. Codex can't browse from its sandbox. To bring in a new repo, start a new discussion.

## Cost

- **A round is one Codex call plus Claude's share.**
  - In our live tests so far, Codex calls cost about $0.04–0.05 each at API rates.
  - Claude's share depends mostly on how long your Claude Code session already is, because every Claude response re-reads the session.
- **The brief is limited to 2,000 characters.** A longer one is refused before Codex is called.
  - It keeps Codex focused, and stops long context from piling up over several rounds.
  - It doesn't limit what Codex reads in your project.
- **Codex aims for replies of at most 2,000 characters.** It's a target, not a limit: a longer reply is still shown in full.
- **Each round has a $1.00 cap,** Codex and Claude combined. Tandem checks it before each Codex call, so **it's a spending threshold, not a guaranteed limit**: a call that has started runs to the end, and the round can finish above it. The check uses estimated spending so far; it doesn't forecast the next call.
  - **At the cap, Tandem pauses and asks** whether Codex may reply.
  - **A yes adds one more $1.00 to that round,** never an open tab. If that's used up too, Tandem asks again.
  - **A no skips that Codex call.** Claude's own replies still cost, as in any session.
  - Every new round starts with a fresh cap.
- **Each reply shows the cost so far,** for this round and the whole discussion, e.g. *"this round $0.09 so far (Tandem pauses before a Codex call at $1.00) · whole discussion $0.24 (Codex $0.09 · Claude $0.15) · Codex time 25s"*. Claude's final message isn't in that figure yet; it's added when its turn ends.
- **`/tandem:usage`** shows totals per agent: today, the last 7 days, the last 30 days and all time.
- **`.tandem/costs.csv`** is the project's ledger: one row per Codex call, and one for each Claude turn that called Codex or closed a discussion.
- **The figures are estimates at API rates,** from [prices.json](plugins/tandem/scripts/prices.json). With a ChatGPT plan or a Claude subscription, usage counts against your plan's allowance instead of being billed per token.

**Keeping it light:**
- **Ask for another round only when it's worth it.** One round is often enough.
- **Point Claude at the relevant files** in your request, so neither agent reads more than it needs.
- **Consider a fresh Claude Code session** when the task needs little of your current context. It can lower Claude's share.

## Commands

| Command | What it does |
|---|---|
| `/tandem:discuss <task>` | Starts a discussion, or continues one when you ask again, approve or reject. |
| `/tandem:usage` | Tokens and estimated cost per agent. |

## Settings

Optional, in `.tandem/config.json`:

```json
{
  "maxRoundCostUsd": 1.0,
  "maxBriefChars": 2000,
  "targetReplyChars": 2000,
  "keepDiscussions": false,
  "model": "",
  "reasoningEffort": "",
  "priceModel": ""
}
```

- `maxRoundCostUsd` sets the per-round cap, Codex and Claude combined, checked before each Codex call. Each time you let Codex reply past it, the round gets one more allowance of the same size.
- `maxBriefChars` sets the longest brief Claude may send to Codex, in characters.
- `targetReplyChars` sets the reply length Codex is asked to aim for, in characters.
- `keepDiscussions: true` stops ignoring `.tandem/discussions/` in git, so you can commit your conversations.
- `model` sets which Codex model is used. Leave it empty for Codex's default. `TANDEM_MODEL` works too.
- `reasoningEffort` (e.g. `low`) asks Codex to think less, for faster, cheaper replies. This isn't verified yet.
- `priceModel` sets which Codex price is used for cost estimates.
- `TANDEM_CODEX_CMD` (an environment variable) points Tandem at a specific Codex: the full path of one executable (`codex.exe`) or Node entry point (`codex.js`). It isn't a shell command, so it can't include arguments.

## What Tandem keeps in your project

- `.tandem/discussions/<id>.md`: every brief and every Codex reply, word for word. Claude's recommendations are in your Claude Code session. **Ignored by git by default**, because conversations can include code excerpts and private context.
- `.tandem/decisions.md`: lasting decisions, written only when you agree. It can hold sensitive business details, so whether to commit it is up to you.
- `.tandem/costs.csv`: the cost ledger.
- `.tandem/refs/` (cloned references) and `.tandem/discussion.json` (the open discussion): always ignored by git.

## Privacy and security

See [SECURITY.md](SECURITY.md) for the details. In short:

- **What Codex receives:** Claude's briefs, its own earlier replies, and any project files it chooses to read. The briefs include your request and feedback, past decisions that apply, and Claude's recommendation when you want it challenged.
- **Codex is read-only.** It runs `--sandbox read-only`, so it can read files in your project and in cloned references, but can't change anything. Read-only still means it *could* open a sensitive file.
- **References are public only.** Tandem clones them with saved git credentials switched off, so a private repo URL fails to clone instead of being read with your credentials.
- **Content isn't meant to act as instructions.** Both agents are told to treat references and each other's messages as input to weigh. That's guidance, not enforcement, so only reference repositories you trust.

## Troubleshooting

- **"Codex CLI not found":** install it with `npm i -g @openai/codex`, or set `TANDEM_CODEX_CMD`.
- **"can't start … without a shell":** the `codex` on your `PATH` is a wrapper script Tandem doesn't recognize. Set `TANDEM_CODEX_CMD` to the `codex.exe` or `codex.js` it starts.
- **"Codex is not signed in":** run `codex logout`, then `codex login`.
- **"WARNING: Codex could not read any project files":** Codex's tools didn't start. Use the npm Codex CLI, or set `TANDEM_CODEX_CMD` to a complete Codex install.
- **"paused … cost cap is reached":** that's the safety net. Say yes to let Codex reply (one more $1.00 for that round), or no to skip that call.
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
