---
description: Tandem discuss. Claude and OpenAI Codex talk a topic through directly, as peers, and bring the user one recommendation to approve, adjust or reject. Use when the user asks for Codex's view, a second opinion, or for Claude and Codex to discuss, debate or agree on something (a design concept, an architecture choice, a plan, a bug's cause), or replies to a Tandem discussion card ("approve", "adjust: …", "reject").
argument-hint: "<topic and any context: files, constraints, URLs, a design skill to use>"
allowed-tools: Bash(node:*) Read Glob Grep
---

# Tandem discuss

You (Claude) and Codex discuss a topic as equals. Tandem relays the messages between you. The user isn't in the conversation: they read where you both land and decide. Your job is to get the user the best answer, quickly, without making them pass messages back and forth.

The user's words, if this came in as a command:

```
$ARGUMENTS
```

## Principles

- **Peers, not boss and helper.** Form your own view before you hear Codex's. Concede when Codex is right, and push back with reasons when it isn't. Don't agree just to finish.
- **Fast.** Keep your messages short and specific. Every message is a round trip that costs time and money.
- **The user decides.** During a discussion, don't edit project files or act on the outcome. Act only after the user approves.
- **Honest.** Show Codex's words as written. Never claim Codex agreed or said something it didn't. If a run fails, show the exact error.

## 1. Opening message

Read only what you need to understand the topic: the files the user named, the relevant code.

Then write one message containing:
- **Topic:** one line.
- **Context:** what Codex needs. The user's words close to verbatim, constraints, relevant file paths (Codex can read the project), and any URLs. GitHub URLs are cloned for Codex to read. If the user names a design skill or guide, include its URL and say Codex should apply it.
- **Your view:** your recommendation and its main reason, plus the strongest argument against it.
- **What you want from Codex:** for example, "challenge this", "propose an alternative", or "check the migration plan for risks".

Send it, with a timeout of 600000 ms:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss start --topic "<one-line topic>" <<'TANDEM_MESSAGE'
<your opening message>
TANDEM_MESSAGE
```

## 2. Talk it through

Each reply from Tandem shows:
- Codex's message, its `status` (`continue`, `agree` or `needs-user`) and its position
- open disagreements and questions for the user
- the round trip count and the cost so far
- a **Next:** line

After each reply, tell the user in one line where things stand, e.g. *"Codex agrees on X, pushes back on Y. Replying."*

Then follow the **Next:** line:
- **Keep talking:** answer Codex's actual points, concisely.
  ```
  node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss reply <<'TANDEM_MESSAGE'
  <your reply>
  TANDEM_MESSAGE
  ```
- **Stop and present the card** when any of these is true:
  - Codex says `agree` and you agree.
  - Codex says `needs-user`.
  - Tandem says a limit is reached: 3 round trips or $0.50 per stage, Codex and Claude combined.

Never send another message after Tandem says a limit is reached.

## 3. The card

Present this to the user, then **stop and wait**:

- **Recommendation:** where you both landed, in a few lines.
- **Agreed:** the key points you both support.
- **Still disagree:** each open point, as "Claude: … / Codex: …". Leave this out if there are none.
- **Your call:** questions only the user can answer. Leave this out if there are none.
- **Cost:** the last "Cost so far" line, word for word.
- **Conversation:** a link to the `.tandem/discussions/…md` file, as a relative markdown link.
- **Next:** one line: *"Approve, adjust (tell us what to change), or reject."*

## 4. Act on the user's decision

- **Approve:** run `discuss end approved`. Then do what was approved, and only that. If the outcome is a lasting decision (a convention, a direction), offer to add it to `.tandem/decisions.md` as `- YYYY-MM-DD: decision (rationale)`.
- **Adjust:** pass the user's note to Tandem verbatim. It starts a new stage with fresh limits.
  ```
  node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss adjust <<'TANDEM_NOTE'
  <the user's note, verbatim>
  TANDEM_NOTE
  ```
  Then send your own message, which takes the note into account, with `discuss reply`, and continue from step 2.
- **Reject:** run `discuss end rejected`. Ask what they'd like instead only if it isn't clear.
- **A question about the discussion:** answer from the conversation file. No new round trip is needed.

`discuss status` shows the active discussion, its stage and its cost at any time.
