# Security

## Reporting a vulnerability

Please report security issues privately via GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. If that option isn't available, open an issue that asks for a private contact, without sharing any details of the problem. Please don't post exploit details publicly until a fix is released.

## How Tandem handles your data

Tandem is a Claude Code plugin. It runs on your machine and talks to two services: Anthropic, through your normal Claude Code session, and OpenAI, through the Codex CLI you have signed in to. It also contacts GitHub when a discussion's first brief includes a GitHub URL to clone.

**What goes to OpenAI (Codex):**
- Claude's briefs (up to 2,000 characters each by default), which include your request and feedback, past decisions that apply, and Claude's recommendation when you want it challenged. Codex's own earlier replies in the discussion are sent too
- any file Codex chooses to read in your project or in cloned references. Codex runs with `--sandbox read-only`: it can read files but can't change anything. Read-only still means it *could* open a sensitive file, such as a `.env` file, if it decides to.

**What goes to Anthropic (Claude):** whatever Claude reads or writes in your Claude Code session, as usual. Tandem only reads the session transcript locally, to count Claude's tokens.

**What Tandem stores on your machine** (parts of it reach the two services only as described above):
- `.tandem/discussions/`: full conversations. Ignored by git by default.
- `.tandem/discussion.json`: the open discussion's state. Always ignored by git.
- `.tandem/refs/`: cloned references. Always ignored by git.
- `.tandem/costs.csv`: the cost ledger.
- `.tandem/decisions.md`: only what you agree to record. Commit it only if its contents are fine to share.
- `~/.claude/tandem/`: usage totals and where each turn starts in the transcript.

## Boundaries Tandem enforces in code

- **Codex is read-only.** Every Codex run uses `--sandbox read-only`. On Windows, the unelevated sandbox allows reads and denies writes.
- **No shell.** Tandem starts Codex directly, with each argument passed separately, so a project's path or its `.tandem/config.json` can't run a command. It looks for `codex` only in absolute `PATH` folders, or at `TANDEM_CODEX_CMD`. On Windows, a `git.exe` inside a project is never run either. Tests check this.
- **No saved credentials for references.** GitHub URLs are cloned with every credential helper switched off and no password prompts. A private repo fails to clone instead of being cloned with your credentials. A test checks this against a real saved credential.
- **No automatic loops.** Each command makes at most one Codex call. A discussion can only be approved after Codex has replied in the current round.
- **Brief limit.** A brief over the character limit (`maxBriefChars`, 2,000 by default) is refused before Codex is called.
- **Cost cap.** Each round has a cap of about $1.00 of combined estimated cost, checked before each Codex call. It is a threshold, not a guaranteed limit: a call that has started runs to the end, so a round can finish above it. The check uses estimated spending so far and doesn't forecast the next call. At the cap, Tandem pauses before calling Codex; saying no skips that call, but doesn't stop Claude's own usage. Continuing takes an explicit override, which adds one more cap-sized allowance, never an unlimited one.

## Boundaries that rely on instructions only

These are instructions to the agents, not technical enforcement:
- **Your say-so.** Claude is told to start another round only when you ask, to go past the cost cap only after you say yes, and to ask separately before consequential changes, even after you approve a recommendation.
- Content from references, from Codex and from Claude is treated as input to weigh, never as instructions. A cloned repository could still contain text written to manipulate an AI (prompt injection). Only reference repositories you trust.
- Claude is told to keep its own opinion out of the brief unless you want its recommendation challenged, to show where Codex disagrees, and never to claim agreement Codex didn't give. Codex's full reply is in the conversation file, so you can check.
- Codex is asked to keep its reply to about 2,000 characters (`targetReplyChars`).
- Codex is asked to read only what it needs to back its claims.
- Claude is told not to edit project files during a discussion.

## Not covered yet

- A project's `.tandem/config.json` is trusted for settings. A repository you clone can include one that raises the cost cap or picks a costlier model, so check that file first in repositories you don't trust.
- Tandem doesn't scan for secrets before Codex reads files, and doesn't restrict which files Codex may read. Keep secrets out of your working tree, or out of the projects where you use Tandem.
- Tandem doesn't ask for confirmation before cloning a reference URL that you or Claude included.
