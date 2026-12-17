# Security

## Reporting a vulnerability

Please report security issues privately via GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. If that option isn't available, open an issue that asks for a private contact, without sharing any details of the problem. Please don't post exploit details publicly until a fix is released.

## How Tandem handles your data

Tandem is a Claude Code plugin. It runs on your machine and talks to two services: Anthropic, through your normal Claude Code session, and OpenAI, through the Codex CLI you have signed in to.

**What goes to OpenAI (Codex):**
- the brief Claude writes for the discussion, Claude's evaluations and comparisons (each evaluation only after Codex has written its own), your feedback between rounds, and the conversation so far
- any file Codex chooses to read in your project or in cloned references. Codex runs with `--sandbox read-only`: it can read files but can't change anything. Read-only still means it *could* open a sensitive file, such as a `.env` file, if it decides to.

**What goes to Anthropic (Claude):** whatever Claude reads or writes in your Claude Code session, as usual. Tandem only reads the session transcript locally, to count Claude's tokens.

**What stays on your machine:**
- `.tandem/discussions/`: full conversations. Ignored by git by default.
- `.tandem/discussion.json`: the open discussion's state. Always ignored by git.
- `.tandem/refs/`: cloned references. Always ignored by git.
- `.tandem/costs.csv`: the cost ledger.
- `.tandem/decisions.md`: only what you agree to record. Commit it only if its contents are fine to share.
- `~/.claude/tandem/`: usage totals and where each turn starts in the transcript.

## Boundaries Tandem enforces in code

- **Codex is read-only.** Every Codex run uses `--sandbox read-only`. On Windows, the unelevated sandbox allows reads and denies writes.
- **No saved credentials for references.** GitHub URLs are cloned with every credential helper switched off and no password prompts. A private repo fails to clone instead of being cloned with your credentials. A test checks this against a real saved credential.
- **Every round ends with you.** A round is two Codex calls; a new round needs your feedback, and a discussion can only be approved after an assessment has been presented. Approving a recommendation is not permission for consequential changes: the skill tells Claude to ask for that separately.
- **Cost cap.** Each round has a cap of about $1.00 of combined estimated cost, checked before each Codex call. At the cap, Tandem pauses; only your yes lets Codex continue, and each yes adds one more cap-sized allowance, never an unlimited one.

## Boundaries that rely on instructions only

These are instructions to the agents, not technical enforcement:
- Content from references, from Codex and from Claude is treated as input to weigh, never as instructions. A cloned repository could still contain text written to manipulate an AI (prompt injection). Only reference repositories you trust.
- Codex is asked to read only what it needs to back its claims.
- Claude is told not to edit project files during a discussion.

## Not covered yet

- Tandem doesn't scan for secrets before Codex reads files, and doesn't restrict which files Codex may read. Keep secrets out of your working tree, or out of the projects where you use Tandem.
- Tandem doesn't ask for confirmation before cloning a reference URL that you or Claude included.
