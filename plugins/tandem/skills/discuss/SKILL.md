---
description: Tandem discuss. Claude and OpenAI Codex each propose independently, critique each other, and bring the user one recommendation to approve, adjust or reject. Use when the user asks for Codex's view, a second opinion, or for Claude and Codex to discuss, debate or agree on something (a design concept, an architecture choice, a plan, a bug's cause), or replies to a Tandem discussion card ("approve", "adjust: …", "reject").
argument-hint: "<topic and any context: files, constraints, URLs, a design skill to use>"
allowed-tools: Bash(node:*) Read Glob Grep
---

# Tandem discuss

You (Claude) and Codex work a topic through as equals. First each of you proposes independently. Then you critique each other. Then the user decides. Tandem relays the messages and enforces the order. The user isn't in the conversation: they read where you both land and decide. The point is to get the user the best answer, fast, without making them pass messages back and forth.

The user's words, if this came in as a command:

```
$ARGUMENTS
```

## Principles

- **Peers.** Neither of you leads. Concede when Codex is right, and push back with reasons when it isn't. Don't agree just to finish, and don't invent disagreement either.
- **Independent first.** Your proposal is sealed before Codex proposes, and Codex never sees it until both are in. Keep your opinion out of the brief.
- **Fast.** Keep messages short and specific. Every message is a round trip that costs time and money.
- **The user decides.** During a discussion, don't edit project files or act on the outcome. Act only after the user approves. Tandem refuses to record an approval before the card has been shown.
- **Honest.** Show Codex's words as written. Never claim Codex agreed or said something it didn't. If a run fails, show the exact error.

## 1. The brief (shared, no opinions)

Read only what you need to understand the topic: the files the user named, the relevant code.

Write the brief. Both of you work from it:
- **Topic:** one line.
- **Context:** the user's words close to verbatim, constraints, and relevant file paths (Codex can read the project). Include any URLs. GitHub URLs are cloned so Codex can read them. If the user names a design skill or guide, include its URL and say both proposals should apply it.
- **The question:** what a good answer must settle.

Don't put your view in the brief.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss start --topic "<one-line topic>" <<'TANDEM_BRIEF'
<the brief>
TANDEM_BRIEF
```

## 2. Your sealed proposal

Write your own proposal now, before you see Codex's:
- your recommendation
- the main reason for it
- the strongest argument against it

Send it with a timeout of 600000 ms. Tandem seals it, Codex proposes from the brief alone, and Tandem then shows you Codex's proposal.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss propose <<'TANDEM_MESSAGE'
<your proposal>
TANDEM_MESSAGE
```

## 3. Exchange

Each reply from Tandem shows:
- Codex's message, its `status` (`continue`, `agree` or `needs-user`) and its position
- open disagreements and questions for the user
- the round trip count and the cost so far
- a **Next:** line

After each reply, tell the user in one line where things stand, e.g. *"Both proposals in: Codex favors X, I favored Y. Comparing."*

Follow the **Next:** line:
- **Keep talking:** answer Codex's actual points concisely. After the proposals, say honestly what's stronger in Codex's proposal and what's weaker.
  ```
  node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss reply <<'TANDEM_MESSAGE'
  <your message>
  TANDEM_MESSAGE
  ```
- **Go to the card** when any of these is true:
  - You and Codex agree.
  - Codex says `needs-user`.
  - Tandem says a limit is reached: 3 round trips or $1.00 per stage, Codex and Claude combined.

## 4. The card

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss card`. It prints the data for the card, and the discussion then waits for the user.

Present the card, then **stop and wait**:
- **Recommendation:** where you both landed, in a few lines. Mark where each key idea came from: **(Claude)**, **(Codex)** or **(both)**. Give credit by merit, not by who you are.
- **Agreed:** the key points you both support.
- **Still disagree:** each open point, as "Claude: … / Codex: …". Leave this out if there are none.
- **Your call:** questions only the user can answer. Leave this out if there are none.
- **Cost:** the "Cost so far" line, word for word.
- **Conversation:** a link to the conversation file, as a relative markdown link.
- **Next:** one line: *"Approve, adjust (tell us what to change), or reject."*

## 5. Act on the user's decision

- **Approve:** run `discuss end approved`. Then do what was approved, and only that. If the outcome is a lasting decision, offer to add it to `.tandem/decisions.md` as `- YYYY-MM-DD: decision (rationale)`.
- **Adjust:** pass the user's note to Tandem verbatim. It starts a new stage with fresh limits.
  ```
  node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss adjust <<'TANDEM_NOTE'
  <the user's note, verbatim>
  TANDEM_NOTE
  ```
  Then send your own message, which takes the note into account, with `discuss reply`, and continue from step 3.
- **Reject:** run `discuss end rejected`. This also works at any point if the user wants to cancel. Ask what they'd like instead only if it isn't clear.
- **A question about the discussion:** answer from the conversation file. No new round trip is needed.

`discuss status` shows the open discussion, its state, what it's waiting for, and its cost, at any time.
