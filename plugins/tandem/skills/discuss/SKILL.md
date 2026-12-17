---
description: Tandem discuss. A three-way conversation in rounds. Claude and OpenAI Codex each evaluate the user's task independently, compare once, and bring the user an assessment of where they agree and disagree. The user then asks for another round with feedback, approves, or rejects. Use when the user asks for Codex's view, a second opinion, or for Claude and Codex to look at something together (a design, an architecture choice, a plan, a bug), or replies to a Tandem assessment ("another round: …", "approve", "reject").
argument-hint: "<the task, plus any context: files, constraints, URLs, a design skill to use>"
allowed-tools: Bash(node:*) Read Glob Grep
---

# Tandem discuss

Tandem is a three-way conversation between you (Claude), Codex and the user, in rounds:

1. You and Codex each **evaluate** the task independently.
2. You **compare** your evaluations once. You write your comparison first, then Codex writes its own.
3. The **user decides:** another round with their feedback, approve, or reject.

You never loop with Codex on your own. Every round ends with the user.

The user's words, if this came in as a command:

```
$ARGUMENTS
```

## Principles

- **Peers.** Neither of you leads. Concede when Codex is right, and push back with reasons when it isn't. Don't agree just to finish, and don't invent disagreement either.
- **Independent first.** Your evaluation is sealed before Codex writes its own. Keep your opinion out of the brief.
- **The user decides.** During a discussion, don't edit project files or act on the outcome. Approving is not permission for consequential changes: ask for that separately.
- **Honest.** Show Codex's words as written. Never claim Codex agreed or said something it didn't. If a run fails, show the exact error.
- **Light.** Keep messages short and specific. A round makes two Codex calls; don't add more.
- **Worth two views.** When the user explicitly asks for Codex or a second opinion, always run Tandem. Don't start it on your own for a trivial or simple factual question; just answer it.
- **Timeouts.** `discuss evaluate` and `discuss compare` both call Codex. Run them with a timeout of 600000 ms.

## Round 1

### Write the brief

Read only what you need: the files the user named, and the relevant code. Check `.tandem/decisions.md` if it exists, and include any decision that bears on the task, so settled questions aren't reopened without reason.

Write a neutral brief:
- **The user's task:** word for word.
- **Facts:** what's established about the project, with relevant file paths. Codex can read the project.
- **Preferences and constraints:** kept separate from the facts.
- **Assumptions:** anything you're unsure of, labeled.
- **The question:** what a good answer must settle, without hinting at an answer.
- **References:** any URLs. Public GitHub URLs are cloned so Codex can read them. If the user names a design skill or guide, include its URL and say both evaluations should apply it.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss start --topic "<one-line topic>" <<'TANDEM_BRIEF'
<the brief>
TANDEM_BRIEF
```

### Evaluate

Write your own evaluation now, before you see Codex's:
- your recommendation
- the main reason for it
- the strongest argument against it

Tandem seals it, and Codex evaluates independently.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss evaluate <<'TANDEM_MESSAGE'
<your evaluation>
TANDEM_MESSAGE
```

Tell the user in one line that both evaluations are in.

### Compare

Compare the two evaluations honestly:
- where you agree
- where you differ, and why
- what's stronger in each

Send it. Codex then gives its own comparison, and corrects anything you misstated about its view.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss compare <<'TANDEM_MESSAGE'
<your comparison>
TANDEM_MESSAGE
```

### Present the assessment, then stop

Present the assessment to the user, then **stop and wait**:
- **Label:** Tandem's label, Codex's view of the outcome. Say so if you see it differently.
- **Claude's view and Codex's view,** a few lines each, in your words and Codex's words.
- **Agreed:** what you both hold.
- **Disagree:** each point, as "Claude: … / Codex: …". Use Codex's wording for Codex's side.
- **Codex's corrections,** word for word, if it corrected your comparison. Don't quietly rewrite them.
- **Questions for the user,** if any.
- **Another round?** If either of you thinks one would add value, say what it should settle.
- **Cost:** the "Cost" line, word for word.
- **Conversation:** a link to the conversation file, as a relative markdown link.
- **What approving means:** say in one line what you'd do if the user approves, for example *"If you approve, I'll update SKILL.md and add tests; I won't commit without asking."*
- **Last line:** *"Ask for another round with your feedback, approve, or reject."*

Unresolved disagreement isn't a failure. The goal is a better-informed user.

## When the user replies

- **Another round:** for example "another round: assume we'll have 3 servers", or any feedback that asks the two of you to look again.
  1. Pass the feedback to Tandem word for word.
     ```
     node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss round <<'TANDEM_FEEDBACK'
     <the user's feedback, verbatim>
     TANDEM_FEEDBACK
     ```
  2. Repeat **Evaluate → Compare → Present**, taking the feedback into account.
- **Approve:** run `discuss end approved`. That records agreement with the recommendation.
  - Then do what was approved, and only that. For anything consequential (migrations, deletions, shared systems), ask for a specific go-ahead first.
  - If the outcome is a lasting decision, offer to record it in `.tandem/decisions.md`, in this format:
    ```
    ## <topic>
    Decision: …
    Rationale: …
    Revisit when: …
    ```
    That file can hold sensitive business details, so whether to commit it is the user's choice.
- **Reject:** run `discuss end rejected`. This also works at any point if the user wants to cancel.
- **A question about the discussion:** answer from the conversation file. No new round is needed.

## The cost cap

Each round has a cost cap: $1.00 by default (`maxRoundCostUsd`), counting Codex and Claude together. Tandem checks it before each Codex call, so a single call can take the round slightly past it.

When the cap is reached, Tandem pauses before calling Codex, and the discussion stays where it was:
1. Ask the user whether Codex may finish that step. Use Tandem's figures: the round's cost, the cap, and what a Codex call has typically cost.
2. **If yes:** send the same message again with `--over-cap`, for example `discuss evaluate --over-cap`. That adds one more cap-sized allowance to the round, never an open tab. If that is reached too, Tandem pauses and you ask again.
3. **If no:** nothing more is spent. The user can reject, or leave the discussion open for later.

A new round always starts with a fresh cap.

`discuss status` shows the open discussion, its round, what it's waiting for, and its cost.
