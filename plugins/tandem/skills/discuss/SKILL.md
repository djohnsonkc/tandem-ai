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

Write the brief. Both of you work from it, so keep it neutral:
- **The user's request:** word for word.
- **Facts:** what's established about the project, with relevant file paths (Codex can read the project).
- **Preferences and constraints:** what the user wants or has ruled out. Keep these separate from the facts.
- **Assumptions:** anything you're unsure of, labeled so it can be checked.
- **The question:** what a good answer must settle, without hinting at an answer.
- **References:** any URLs. GitHub URLs are cloned so Codex can read them. If the user names a design skill or guide, include its URL and say both proposals should apply it.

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
  - Tandem says a limit is reached: 3 round trips or $1.00 per stage, Codex and Claude combined. Tandem checks the limit between turns, so one run can go slightly past it.

## 4. The card

Draft the card:
- **Recommendation:** where you both landed, in a few lines. Mark where each key idea came from: **(Claude)**, **(Codex)** or **(both)**. Give credit by merit, not by who you are.
- **Agreed:** the key points you both support.
- **Still disagree:** each open point, as "Claude: … / Codex: …". Leave this out if there are none.
- **Your call:** questions only the user can answer. Leave this out if there are none.

Send the draft to Tandem. Codex checks it before the user sees it: is its position represented accurately, and does it really endorse the recommendation?

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss card <<'TANDEM_CARD'
<your draft card>
TANDEM_CARD
```

Present the card to the user, then **stop and wait**:
- Start with Tandem's **label**:
  - Agreement
  - Partial agreement
  - Unresolved disagreement
  - Insufficient information
  - Not verified by both
- Call it a joint recommendation only when Tandem says you may.
- If Codex disputed how its position was described, show its corrections word for word. Don't quietly rewrite the card.
- Add the "Cost so far" line, word for word.
- Add a link to the conversation file, as a relative markdown link.
- End with one line: *"Approve, adjust (tell us what to change), or reject."*

Unresolved disagreement isn't a failure. The goal is a better-informed user, not agreement.

## 5. Act on the user's decision

- **Approve:** run `discuss end approved`. That records agreement with the recommendation. It is **not** permission to make consequential changes. Before you migrate data, delete things or change shared systems, ask for that specifically. If the outcome is a lasting decision, offer to record it in `.tandem/decisions.md`. That file can hold sensitive business details, so let the user decide whether to commit it.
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
