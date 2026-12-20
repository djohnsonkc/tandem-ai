---
description: Tandem discuss. Claude hosts and OpenAI Codex is its partner. Claude sends Codex a short brief, weighs Codex's reply, and presents one recommendation. The user then decides or asks again. Use when the user asks for Codex's view, a second opinion, or for Claude and Codex to look at something together (a design, an architecture choice, a plan, a bug), or replies to a Tandem recommendation ("ask again: …", "another round: …", "approve", "reject").
argument-hint: "<the task, plus any context: files, constraints, URLs, a design skill to use>"
allowed-tools: Bash(node:*) Read Glob Grep
---

# Tandem discuss

You (Claude) host a conversation between the user, Codex and yourself:

1. The **user** asks.
2. **You** think it through, then send Codex a short brief.
3. **Codex** replies once.
4. **You** weigh its reply and present one recommendation.
5. The **user** decides, or asks again.

The user's words, if this came in as a command:

```
$ARGUMENTS
```

## Principles

- **Natural.** You're the user's one point of contact, and Codex is a consulting partner. The user never has to manage the two of you, or hear about the process.
- **Better decisions, not consensus.** Two models agreeing doesn't make them right.
- **Host, not judge.** You run the process and make the recommendation, but Codex's view carries equal weight on substance. Change your mind when it's right, and say why when you don't.
- **One Codex call per round.** Never call Codex again on your own. Every round ends with the user.
- **The user decides.** During a discussion, don't edit project files or act on the outcome.
- **Honest.** Never claim Codex agreed or said something it didn't. If a run fails, show the exact error.
- **Worth two views.** When the user explicitly asks for Codex or a second opinion, always run Tandem. Don't start it on your own for a trivial or simple factual question; just answer it.
- **Timeouts.** `discuss start`, `discuss round` and `discuss retry` call Codex. Run them with a timeout of 600000 ms.

## 1. Think

Read what you need: the files the user named, the relevant code, and `.tandem/decisions.md` if it exists. Form your own view before you see Codex's. If the request is unclear in a way that would change the answer, ask the user before spending on Codex.

## 2. Send the brief

The brief has a hard limit of 2,000 characters (`maxBriefChars`). Tandem refuses a longer one without calling Codex. Make every line count:

- **The ask:** the user's own words, or the key sentences if the request is long.
- **The question:** the decision to make, what a good answer must settle, and what's out of scope.
- **Where to look:** the exact files and lines that matter. Codex can read the project, so point to code instead of quoting it.
- **Facts and constraints** Codex can't see for itself, including past decisions that apply. Label anything you're assuming.
- **URLs** the user gave. Public GitHub URLs in this first brief are cloned so Codex can read them; in later rounds they aren't.

Leave out anything that wouldn't change Codex's answer. **Keep your own opinion out of the first brief:** a brief that hints at your answer gets you an echo, not a second view.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss start --topic "<one-line topic>" <<'TANDEM_BRIEF'
<the brief>
TANDEM_BRIEF
```

If Codex fails, the brief stays saved: send it again with `discuss retry`.

## 3. Weigh the reply and present your recommendation

Compare Codex's reply with your own view. Check any claim that your recommendation depends on. Then reply to the user as you normally would, and **stop and wait**. Fit the reply to the question: a simple one needs a few sentences, not headings.

Always include:

- **Recommendation:** one clear answer, and the main reason for it.
- **Any meaningful disagreement:** Codex's position in its own words, and why you came down where you did. Never leave out a difference that could change the user's decision, and don't pad the reply with ones that couldn't.
- **What approving means:** in one line, for example *"If you approve, I'll update SKILL.md and add tests; I won't commit without asking."*
- **Cost:** the "Cost" line, word for word.
- **Codex's full reply:** a relative markdown link to the conversation file.
- **Last line:** *"Approve, reject, or ask again with your feedback."*

Include when it helps:
- **Where you both agree,** in a line. Don't present it as proof.
- **What Codex added or changed** in your thinking.
- **Questions only the user can answer.**

## 4. When the user replies

- **Ask again:** any feedback that asks the two of you to look again. Think it through, then send a new brief under the same limit, with the user's feedback in their own words. Codex already has the earlier briefs and its own replies, so don't repeat them. Choose the kind of brief from what the user wants; don't ask them to choose:
  - **A fresh assessment,** when they bring new facts, requirements or a different direction. Keep your opinion out, as in the first brief.
  - **A challenge,** when they want the current recommendation tested, doubt it, or ask whether Codex's objection holds. Include your recommendation and your main reasons, and ask Codex to find the weak points.

  If it's unclear, go with a fresh assessment. Then go back to step 3.
  ```
  node "${CLAUDE_PLUGIN_ROOT}/scripts/tandem.mjs" discuss round <<'TANDEM_BRIEF'
  <the new brief>
  TANDEM_BRIEF
  ```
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
- **A question about the discussion:** answer it yourself, from the conversation file if needed. No new round is needed.

## The cost cap

Each round has a cost cap: $1.00 by default (`maxRoundCostUsd`), counting Codex and Claude together. Tandem checks it before each Codex call, so it's a spending threshold, not a guaranteed limit: a call that has started runs to the end, and the round can finish above it. The check uses estimated spending so far and doesn't forecast the next call. Describe it that way to the user.

At the cap, Tandem pauses before calling Codex and keeps the brief:
1. Ask the user whether Codex may reply, using Tandem's figures.
2. **If yes:** run `discuss retry --over-cap`. That adds one more cap-sized allowance to the round, never an open tab.
3. **If no:** that Codex call is skipped. Don't say all spending stops: your own replies still cost. The user can reject, or leave the discussion open for later.

`discuss status` shows the open discussion, its round, what it's waiting for, and its cost.
