# Tandem AI: Claude Code Instructions

## Project purpose

**Tandem AI** ("Two agents. One vision." / "Both think. Both contribute. You decide.") is a lightweight **Claude Code plugin** for a **three-way conversation between the user, Claude and OpenAI Codex, in rounds**.

- **Claude and Codex are peers.** Each evaluates the user's task independently, then they compare once. Neither owns design, implementation or the final word.
- **Every round ends with the user.** The user reads the assessment and asks for another round with their feedback, approves, or rejects. The agents never start a round on their own.
- **It replaces copy-and-paste.** The user no longer moves work between Claude and ChatGPT by hand.

Naming: the product is **Tandem AI** (an internal working name was "Tandem lite"; don't use it publicly). The plugin id, command prefix and project folder are `tandem` (`/tandem:discuss`, `.tandem/`).

## Branches

- **`main`:** Tandem AI, `/tandem:discuss` only.
- **`full-backup`:** the earlier, design-focused Tandem (`/tandem:design`, Codex UI reviews, design guidance), as it was on `main` before 2026-12-17. Kept for reference and for reusing parts later. Not developed further.

## Direction (approved 2026-12-17)

- **Simple, affordable, understandable: the user's standing priority.**
  - Prefer the smallest mechanism that is easy to explain.
  - Don't add machinery the user never sees, or that doesn't clearly earn its keep.
  - Removed for this reason:
    - a card-revision token for approvals
  - silently skipping Codex's comparison at the cap (the user decides instead)
    - a separate Codex cost limit
    - quick, collaborative and deep modes
    - the multi-turn agent exchange
- **One command: `/tandem:discuss <task and context>`.**
  - It is also model-invoked when the user asks for Codex's view or a second opinion.
  - The user gives Claude whatever context the task needs: files, constraints, URLs, a design skill to use.
  - Tandem adds no built-in guidance. Public GitHub URLs in the brief are shallow-cloned so Codex can read them.
- **A round** (two Codex calls), in states enforced in code:
  1. **`discuss start`:** Claude's neutral brief opens the discussion (→ evaluating, round 1). The brief contains:
     - the user's task, word for word
     - the facts
     - preferences and constraints, kept separate from the facts
     - labeled assumptions
     - the question, without a preferred answer
     - relevant decisions from `.tandem/decisions.md`

     Starting another discussion supersedes the open one.
  2. **`discuss evaluate`:** Claude's evaluation is sealed. Codex evaluates independently (`evaluation-schema.json`), and its prompt never contains Claude's evaluation for the current round (a test enforces this). → comparing.
  3. **`discuss compare`:** Claude's comparison goes to Codex. Codex returns its own comparison (`comparison-schema.json`):
     - outcome: agreement, partial agreement, unresolved disagreement, or insufficient information
     - agreements
     - disagreements, each with Claude's and Codex's positions
     - corrections to anything Claude misstated about its view
     - its recommendation
     - questions for the user
     - whether another round would add value

     → awaiting-user.
  4. **Claude presents the assessment** and stops:
     - both views
     - agreed points
     - disagreements in Codex's wording
     - Codex's corrections, word for word
     - questions for the user
     - the cost
- **The user decides:**
  - **Another round:** `discuss round` with their feedback, verbatim (→ evaluating, next round). Both evaluate independently again: earlier rounds are visible, the current round's Claude evaluation is sealed.
  - **Approve:** `discuss end approved`, only after an assessment. It records agreement with the recommendation, and is not permission for consequential changes (migrations, deletions, shared systems), which Claude asks for separately. Claude may offer to record a lasting decision in `.tandem/decisions.md` (Decision / Rationale / Revisit when). That file can hold sensitive business details, so committing it is the user's call.
  - **Reject:** `discuss end rejected`. Also how the user cancels at any time.
- **Cost cap per round:** $1.00, Codex plus Claude combined (`maxRoundCostUsd`; the older `maxStageCostUsd` is still read).
  - It is checked before each Codex call, including Claude's tokens so far in the current turn, read live from the transcript.
  - **There is always a cap** (the user's rule).
  - At the cap, Tandem pauses before the Codex call, leaves the state unchanged, and Claude asks the user whether Codex may finish that step.
  - A yes is `discuss evaluate|compare --over-cap`: it adds one more cap-sized allowance to the round (`capExtensions`), never an open tab, and Tandem pauses again if that runs out.
  - A no spends nothing more.
  - A new round starts with a fresh cap.
- **Honest:**
  - Disagreements are shown, never quietly settled.
  - Neither agent claims to have verified what it didn't read.
  - Codex's words are shown as written.
- **Costs for both agents** are recorded in `.tandem/costs.csv`:
  - one row per Codex call (`run` = `evaluation` or `comparison`, `agent` = `codex`)
  - one row per Claude turn while the agents are working (`claude-turn`, `agent` = `claude`). The assessment turn is recorded when the assessment is made, and the decision turn when the discussion ends. Turns while the discussion waits for the user are not charged to it, because unrelated work may happen then.
  - The `cycle` column holds the discussion id. The ledger keeps the columns of the earlier version, so existing ledgers stay compatible.
  - Claude's tokens come from the hook input's `transcript_path`, counted once per response by message id and priced from `prices.json` (`claude`).
  - If Claude's tokens can't be read, the ledger says "Claude cost unavailable" and Tandem carries on.
- Use only supported extension points: Claude Code hooks and plugin skills, `codex exec`, and the git CLI.
- Keep it small: Node and git. No npm dependencies.

## Layout

- `plugins/tandem/partner.md`: Codex's ground rules as Claude's peer. Prepended to every Codex prompt.
- `plugins/tandem/skills/discuss/SKILL.md`: how Claude runs a discussion. User-invocable and model-invoked.
- `plugins/tandem/skills/usage/SKILL.md`: `/tandem:usage`, tokens and cost per agent.
- `plugins/tandem/hooks/hooks.json`: `UserPromptSubmit` and `Stop` hooks. They only track Claude's cost: the prompt hook notes where the turn starts in the transcript, and the Stop hook records Claude's tokens for the turn when a discussion is open. Neither runs Codex.
- `plugins/tandem/scripts/tandem.mjs`: all commands and hooks. It uses:
  - `claude-usage.mjs`: Claude's tokens per turn, read from the transcript and priced.
  - `references.mjs`: shallow clones of public GitHub URLs. Every git call passes `NO_CREDENTIALS` (`-c credential.helper= -c core.askPass=`), so saved credentials are never used; a test proves it against a real stored credential.
  - `evaluation-schema.json` and `comparison-schema.json`: the formats Codex must return.
  - `prices.json`: Codex and Claude prices for cost estimates.
- **Per-project files in `.tandem/`:**
  - **Not ignored:**
    - `costs.csv`: the cost ledger
    - `decisions.md`: only what the user agrees to record; committing it is the user's call
  - **Ignored by git:**
    - `refs/`: cloned references
    - `discussion.json`: the open discussion's state and running totals
    - `discussions/<id>.md`: the full conversation. Ignored by default because it can hold code excerpts and private context; `keepDiscussions: true` in config lets it be committed.
- **Machine-wide state** in `~/.claude/tandem/` (override with `TANDEM_DATA_DIR`):
  - `usage.jsonl`, for `/tandem:usage`
  - `turns/`: where each project's current turn starts in the transcript
  - This location is the same for hooks and for commands Claude runs, so both see the same state.

## Windows

`codex exec --sandbox read-only` rejects every shell command ("blocked by policy") unless its Windows sandbox is on. Without it, Codex can't read a single project file. `runCodex` therefore passes `-c windows.sandbox=unelevated`, which allows reads and still denies writes (verified 2026-11-24, codex-cli 0.171). If every command is still blocked, the output carries a WARNING that Codex's view isn't grounded in the project.

## Verified live (2026-12-17)

With `codex-cli 0.167.0-alpha.3.2`, from the Codex desktop app:

- **An earlier flow** (independent proposals, one exchange, card check) ran end to end. Each Codex call took 6–19 seconds and cost about $0.04–0.05.
  - The later calls had no cached input. Each Codex call's roughly 20K input tokens are mostly Codex's own built-in instructions; Tandem's text is about 2–3K of that. So compacting Tandem's prompt would save little, and fewer calls is what saves money.
- **The `codex.exe` in `~/.codex/.sandbox-bin` (0.162) is incomplete:** its tool host is missing, so Codex can't read anything. Tandem warns when this happens. Use the npm CLI, or the `codex.exe` next to `codex-code-mode-host.exe`.
- **Claude's live in-turn cost** is read mid-turn and counted toward the cap. In a very long session, Claude's share was about $0.04 per response.

## Not yet verified

- The round-based flow (0.6.0) with a real Codex.
- Whether independent evaluation improves decisions, compared with a single agent or a sequential review. Don't claim it does until that has been measured.
- A full end-to-end session through the installed plugin, with the hooks recording Claude's turns.
- `-c model_reasoning_effort=<level>` (config `reasoningEffort`) as a speed and cost setting.
- `codex exec resume` with Tandem's flags.
- Whether subagent turns appear in the main transcript.

## Implementation discipline

- Work incrementally and keep changes focused.
- Hooks must never wedge a session. On any error they print nothing and let Claude carry on.
- Never claim Codex said or agreed to something it didn't, and never claim tests passed unless they ran.
- Automated tests use a fake Codex (`TANDEM_CODEX_CMD`), fake transcripts and local git fixtures (`TANDEM_GITHUB_BASE`). A live Codex run is the final acceptance check.
- Keep secrets out of what's sent to Codex. Reference clones never use saved git credentials. `SECURITY.md` says what is enforced in code and what relies on instructions; keep it accurate.
- Don't commit, push or publish without the user's permission.

## Commands

- Tests: `npm test` runs `node --test test/discuss.test.mjs`. Name test files explicitly: `cmd.exe` and Node 20 don't expand globs. Nothing to install. CI (`.github/workflows/test.yml`) runs on pull requests and pushes to main, on Ubuntu and Windows.
- Validate the plugin: `claude plugin validate .`
- Record user-visible changes in `CHANGELOG.md`, and bump the version in `package.json` and `plugin.json` together.

## Reporting

After each piece of work, summarize what was implemented, what was tested, what passed or failed, open issues, and exact steps to try it locally on Windows.
