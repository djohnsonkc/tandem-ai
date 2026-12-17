# Tandem AI (lite): Claude Code Instructions

## Project purpose

**Tandem AI** ("Two agents. One vision.") is a lightweight **Claude Code plugin** that lets Claude and OpenAI Codex discuss a topic directly, so the user never copies feedback from one to the other. The user steps in only to decide.

- **Claude and Codex are peers.** They discuss any topic as equals: a design concept, an architecture choice, a plan, a bug's likely cause.
- **The user decides.** Nothing is acted on until the user approves.
- It replaces the old manual loop of pasting Claude's work into ChatGPT and pasting the answer back.

Naming: the product is **Tandem AI**. The plugin id, command prefix and project folder are `tandem` (`/tandem:discuss`, `.tandem/`).

## Branches

- **`main`:** Tandem lite, `/tandem:discuss` only. Approved 2026-12-17 as the foundation to build on; developed on `tandem-lite` and merged into `main`.
- **`full-backup`:** the earlier, full design-focused Tandem (`/tandem:design`, Codex UI reviews, design guidance), as it was on `main` before the merge. Kept for reference and for reusing parts later. Not developed further.

## Direction (approved 2026-12-17)

- **One command: `/tandem:discuss <topic and context>`.** It is general purpose and built for fast collaboration.
  - Also model-invoked when the user asks for Codex's view or for the two agents to talk something through.
  - The user gives Claude whatever context the topic needs: files, constraints, URLs, a design skill to use.
- **Tandem adds no built-in guidance.** For design topics, the user can point to a design skill. GitHub URLs in the conversation are shallow-cloned so Codex can read them.
- **The conversation:**
  - Claude writes an opening message: the topic, the context, and its own view, formed before hearing Codex's.
  - `tandem.mjs discuss start|reply|adjust` sends Claude's message to Codex. Each Codex reply has a message, a `status` (`continue`, `agree` or `needs-user`), Codex's current position, open disagreements and questions for the user.
  - Claude drives the loop within its own turn and posts a one-line update per exchange.
  - Codex is read-only, and can read the project to ground its view.
  - Each turn resends the conversation (verified `codex exec` flags only). `codex exec resume` is a later speed-up, once it's verified on a real install.
- **Limits per stage:** **3 round trips** or **$0.50 combined** (Codex plus Claude), whichever comes first.
  - Configurable as `maxRoundTrips` and `maxStageCostUsd` in `.tandem/config.json`.
  - The cost check includes Claude's tokens so far in the current turn, read live from the transcript.
  - Every send is checked first. One Codex run can take a stage slightly past the limit; the card shows the real figure.
- **The card:** when they agree, when either needs the user, or when a limit is hit, Claude presents:
  - the joint recommendation
  - what they agree on
  - where they still disagree, as Claude's view versus Codex's view
  - questions only the user can answer
  - the cost so far
- **The user decides:**
  - **Approve:** `discuss end approved`. Claude then acts on what was approved, and offers to record a lasting decision in `.tandem/decisions.md`.
  - **Adjust:** `discuss adjust` puts the user's note, verbatim, into the same conversation and starts a new stage with fresh limits.
  - **Reject:** `discuss end rejected`.
- **Equal and honest:**
  - Each agent states its own view and the strongest counterargument to the joint position.
  - Disagreements are shown, never quietly settled.
  - Neither claims to have verified what it didn't read.
- **Costs for both agents** are recorded in `.tandem/costs.csv`:
  - one row per Codex run (`run` = `discuss`, `agent` = `codex`)
  - one row per Claude turn while a discussion is active (`claude-turn`, `agent` = `claude`)
  - The `cycle` column holds the discussion id. The ledger keeps main's columns, so existing ledgers stay compatible.
  - Claude's tokens come from the hook input's `transcript_path`, counted once per response by message id and priced from `prices.json` (`claude`).
  - If Claude's tokens can't be read, the ledger says "Claude cost unavailable" and Tandem carries on.
- Use only supported extension points: Claude Code hooks and plugin skills, `codex exec`, and the git CLI.
- Keep it small: Node and git. No npm dependencies.

## Layout

- `plugins/tandem/partner.md`: Codex's ground rules as Claude's discussion partner. Prepended to every Codex prompt.
- `plugins/tandem/skills/discuss/SKILL.md`: how Claude runs a discussion. User-invocable and model-invoked.
- `plugins/tandem/skills/usage/SKILL.md`: `/tandem:usage`, tokens and cost per agent.
- `plugins/tandem/hooks/hooks.json`: `UserPromptSubmit` and `Stop` hooks. They only track Claude's cost: the prompt hook notes where the turn starts in the transcript, and the Stop hook records Claude's tokens for the turn when a discussion is active. Neither runs Codex.
- `plugins/tandem/scripts/tandem.mjs`: all commands and hooks. It uses:
  - `claude-usage.mjs`: Claude's tokens per turn, read from the transcript and priced.
  - `references.mjs`: shallow clones of GitHub URLs (website screenshots are not part of lite).
  - `discuss-schema.json`: the reply format Codex must return.
  - `prices.json`: Codex and Claude prices for cost estimates.
- **Per-project files in `.tandem/`:**
  - **Worth committing:**
    - `discussions/<id>.md`: the full conversation
    - `decisions.md`
    - `costs.csv`: the cost ledger
  - **Ignored by git:**
    - `refs/`: cloned references
    - `discussion.json`: the active discussion's state and running totals
- **Machine-wide state** in `~/.claude/tandem/` (override with `TANDEM_DATA_DIR`):
  - `usage.jsonl`, for `/tandem:usage`
  - `turns/`: where each project's current turn starts in the transcript
  - This location is the same for hooks and for commands Claude runs, so both see the same state.

## Windows

`codex exec --sandbox read-only` rejects every shell command ("blocked by policy") unless its Windows sandbox is on. Without it, Codex can't read a single project file. `runCodex` therefore passes `-c windows.sandbox=unelevated`, which allows reads and still denies writes (verified 2026-11-24, codex-cli 0.171). If every command is still blocked, the output carries a WARNING that Codex's view isn't grounded in the project.

## Not yet verified

- A live discussion end to end: reply quality, how fast it converges, and real token and cost figures.
- Whether Claude's in-turn tokens are already in the transcript when `discuss reply` reads them mid-turn. If they lag, the live cost check undercounts, and the Stop hook still records the turn.
- `codex exec resume` with Tandem's flags: `--output-schema`, `--sandbox read-only`, the Windows sandbox.
- `-c model_reasoning_effort=<level>` (config `reasoningEffort`) as a speed setting.
- Whether subagent turns appear in the main transcript.

## Implementation discipline

- Work incrementally and keep changes focused.
- Hooks must never wedge a session. On any error they print nothing and let Claude carry on.
- Never claim Codex said or agreed to something it didn't, and never claim tests passed unless they ran.
- Automated tests use a fake Codex (`TANDEM_CODEX_CMD`), fake transcripts and local git fixtures (`TANDEM_GITHUB_BASE`). A live Codex run is the final acceptance check.
- Keep secrets out of what's sent to Codex. Git credential prompts are disabled.
- Don't commit, push or publish without the user's permission.

## Commands

- Tests: `npm test`. Uses Node's built-in test runner; nothing to install.
- Validate the plugin: `claude plugin validate .`

## Reporting

After each piece of work, summarize what was implemented, what was tested, what passed or failed, open issues, and exact steps to try it locally on Windows.
