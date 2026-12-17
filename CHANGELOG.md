# Changelog

## 0.6.0 (2026-12-17)

- **Rounds that end with you.** A discussion is now a three-way conversation in rounds:
  - Claude and Codex each evaluate the task independently (sealed), compare once, and present an assessment.
  - You then ask for another round with your feedback, approve, or reject.
  - The agents never start a round by themselves.
- **Two Codex calls per round:** one evaluation and one comparison. Codex's comparison also corrects anything Claude misstated about its view. It replaces the separate card check and the multi-turn exchange.
- **One cost cap, per round:** $1.00, Codex and Claude combined (`maxRoundCostUsd`). The round-trip limit is gone.
  - The older `maxStageCostUsd` setting is still read.
  - **At the cap, Tandem pauses and you decide** whether Codex may finish the step (`--over-cap`). Each yes adds one more $1.00 to that round, never an open tab. Nothing is skipped silently.
- **Commands changed.** `discuss evaluate`, `discuss compare` and `discuss round` replace `propose`, `reply`, `card` and `adjust`. A discussion left open by 0.5.0 carries on in the matching state.
- **Decisions are reused.** Claude includes relevant decisions from `.tandem/decisions.md` in the brief, and records new ones only with your approval, as decision, rationale and revisit-when.
- **Clearer skill.** Both Codex steps use the long timeout. The cap is described accurately. Claude says what approving would lead it to do, and doesn't start paid rounds on its own for trivial questions. These fixes came out of a live Tandem round.
- **The README** is repositioned around the three-way, round-by-round conversation.
- **Cost fix.** While a discussion waits for your decision, Claude's other turns are no longer charged to it.
- **CI fix.** The test script names its test file directly. Windows CI failed because `cmd.exe` and Node 20 don't expand `test/*.test.mjs`.

## 0.5.0 (2026-12-17)

- **Codex checks the card.** Claude's draft card goes to Codex before the user sees it. Codex confirms or disputes how its position is represented, and says which outcome is true:
  - agreement
  - partial agreement
  - unresolved disagreement
  - insufficient information

  A recommendation is called joint only when Codex endorses it. If the check can't run, the card says "Not verified by both".
- **Approving is not permission to act.** Approving a recommendation records agreement only. Consequential changes need the user's separate go-ahead.
- **Neutral brief.** The brief keeps the user's request word for word, separates facts from preferences, labels assumptions, and states the question without a preferred answer. Codex is invited to challenge how the question is framed.
- **Security fix.** Reference clones no longer use saved git credentials. Before, a credential helper could silently clone a private repo for Codex to read.
- **Elapsed time.** Codex's time is shown alongside the cost.
- **Docs.**
  - The install steps work on Windows, macOS and Linux, and include cloning the repo.
  - New `SECURITY.md` and this changelog.
  - The README no longer recommends committing `decisions.md`.
  - The public name is Tandem AI.
- **CI.** Tests run on pull requests, on Ubuntu and Windows.

## 0.4.0 (2026-12-17)

- **One command, `/tandem:discuss`:** Claude and Codex discuss any topic as peers, and the user approves, adjusts or rejects. This replaced the design-focused commands, which are kept on the `full-backup` branch.
- **Independent proposals:** Claude's proposal is sealed, and Codex proposes from the brief alone. Then both are revealed, and they critique each other.
- **Discussion states enforced in code:** proposing, exchanging, awaiting the user, then approved, rejected or superseded.
- **Limits:** 3 round trips or $1.00 of combined estimated cost per stage.
- **Costs for both agents:** Codex's tokens come from its event stream, and Claude's from the session transcript. Both are recorded in `.tandem/costs.csv` and `/tandem:usage`.
- **Privacy:** conversations are ignored by git by default.
- **References:** public GitHub URLs are cloned for Codex to read.
- **A warning** when Codex's tools fail to start.
- **MIT license** and CODEOWNERS added.

## 0.3.0 (2026-11-24)

The design-focused Tandem, now on the `full-backup` branch:
- Codex designed concepts (`/tandem:design`) and reviewed the UI after each turn.
- Claude built the approved design.
