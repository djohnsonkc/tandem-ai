# Tandem AI: Claude Code Instructions

## Project purpose

**Tandem AI** ("Two AI perspectives. One human decision.") is a lightweight **Claude Code plugin** for a **three-way conversation between the user, Claude and OpenAI Codex, in rounds**.

- **Claude hosts; Codex is its partner.** Claude runs the process and makes the recommendation. Codex's view carries equal weight on substance, and its meaningful disagreements are always shown.
- **Every round ends with the user.** The user reads the recommendation and approves, rejects, or asks again. The agents never start a round on their own.
- **The goal is better-informed human decisions, not consensus.** Two models agreeing doesn't make them right.
- **It feels like a conversation with Claude.** The user never manages the two agents.
- **It replaces copy-and-paste.** The user no longer moves work between Claude and ChatGPT by hand.

Naming: the product is **Tandem AI** (an internal working name was "Tandem lite"; don't use it publicly). The plugin id, command prefix and project folder are `tandem` (`/tandem:discuss`, `.tandem/`).

## Branches

- **`main`:** Tandem AI, `/tandem:discuss` only.
- **`full-backup`:** the earlier, design-focused Tandem (`/tandem:design`, Codex UI reviews, design guidance), as it was on `main` before 2026-12-17. Kept for reference and for reusing parts later. Not developed further.

## Direction (approved 2026-12-17, flow changed 2026-12-18)

- **Simple, affordable, understandable: the user's standing priority.**
  - Prefer the smallest mechanism that is easy to explain.
  - Don't add machinery the user never sees, or that doesn't clearly earn its keep.
  - Removed for this reason:
    - a card-revision token for approvals
    - sealed evaluations and the comparison step (2026-12-18)
    - silently skipping Codex's comparison at the cap (the user decides instead)
    - a separate Codex cost limit
    - quick, collaborative and deep modes
    - the multi-turn agent exchange
- **One command: `/tandem:discuss <task and context>`.**
  - It is also model-invoked when the user asks for Codex's view or a second opinion.
  - The user gives Claude whatever context the task needs: files, constraints, URLs, a design skill to use.
  - Tandem adds no built-in guidance. Public GitHub URLs in the first brief are shallow-cloned so Codex can read them. URLs added in a later round are passed as text.
- **A round** (one Codex call), as the user defined it on 2026-12-18:
  1. **The user asks.**
  2. **Claude thinks, then sends Codex a short brief:** `discuss start`, or `discuss round` when the user asks again (→ asking).
     - The brief has a hard limit, `maxBriefChars` (2,000 by default). A longer one is refused before anything is spent, never trimmed.
     - It holds the ask in the user's words, the question to settle, where to look, and the facts, constraints and past decisions that matter.
     - In a fresh assessment, Claude keeps its own opinion out, so Codex's view isn't an echo. This relies on the skill's instructions; code doesn't check it.
  3. **Codex replies once** with its own evaluation (`evaluation-schema.json`) (→ awaiting-user). Its prompt asks for at most `targetReplyChars` (2,000 by default). That's a target: trimming a reply afterwards would save nothing and could lose its main objection.
  4. **Claude weighs the reply and presents one recommendation,** then stops. The reply is natural and sized to the question. It always has the recommendation and why, any meaningful disagreement in Codex's words, what approving means, the cost, and a link to Codex's full reply. Agreement, what Codex added and questions for the user appear when they help.
  5. **The user decides, or asks again.**
  - If Codex fails, or the cap pauses the call, the brief stays saved and `discuss retry` sends it again.
  - Starting another discussion supersedes the open one.
- **The user decides:**
  - **Ask again:** `discuss round` with a new brief that includes the user's feedback in their own words. Codex also sees the earlier briefs and its own replies. Claude picks the kind of brief from the user's intent, with no command or setting:
    - **Fresh assessment** (the default): new facts, requirements or direction. Claude's opinion stays out.
    - **Challenge:** the user wants the recommendation tested. Claude includes its recommendation and reasons, and Codex looks for the weak points.
  - **Approve:** `discuss end approved`, only after Codex has replied in the current round. It records agreement with the recommendation, and is not permission for consequential changes (migrations, deletions, shared systems), which Claude asks for separately. Claude may offer to record a lasting decision in `.tandem/decisions.md` (Decision / Rationale / Revisit when). That file can hold sensitive business details, so committing it is the user's call.
  - **Reject:** `discuss end rejected`. Also how the user cancels at any time.
- **Cost cap per round:** $1.00, Codex plus Claude combined (`maxRoundCostUsd`; the older `maxStageCostUsd` is still read).
  - It is checked before each Codex call, including Claude's tokens so far in the current turn, read live from the transcript.
  - **There is always a cap** (the user's rule). It's a threshold checked before a call, not a guaranteed limit: a call that has started runs to the end. Always describe it that way.
  - The cost line shows this round and the whole discussion.
  - At the cap, Tandem pauses before the Codex call, leaves the state unchanged, and Claude asks the user whether Codex may reply.
  - A yes is `discuss retry --over-cap`: it adds one more cap-sized allowance to the round (`capExtensions`), never an open tab, and Tandem pauses again if that runs out.
  - A no skips that Codex call. It doesn't stop all spending: Claude's own replies still cost.
  - A new round starts with a fresh cap.
- **Honest:**
  - Disagreements are shown, never quietly settled.
  - Neither agent claims to have verified what it didn't read.
  - Codex's words are shown as written.
- **Costs for both agents** are recorded in `.tandem/costs.csv`:
  - one row per Codex call (`run` = `evaluation`, `agent` = `codex`)
  - one row per Claude turn that called Codex (`claude-turn`, `agent` = `claude`), recorded when the turn ends, so weighing the reply and writing the recommendation count. The decision turn is recorded when the discussion ends. Other turns are not charged to it, because unrelated work may happen before the user decides.
  - The `cycle` column holds the discussion id. The ledger keeps the columns of the earlier version, so existing ledgers stay compatible.
  - Claude's tokens come from the hook input's `transcript_path`, counted once per response by message id and priced from `prices.json` (`claude`).
  - If Claude's tokens can't be read, the ledger says "Claude cost unavailable" and Tandem carries on.
- Use only supported extension points: Claude Code hooks and plugin skills, `codex exec`, and the git CLI.
- Keep it small: Node and git. No npm dependencies.

## Layout

- `plugins/tandem/partner.md`: Codex's ground rules as Claude's partner. Prepended to every Codex prompt.
- `plugins/tandem/skills/discuss/SKILL.md`: how Claude runs a discussion. User-invocable and model-invoked.
- `plugins/tandem/skills/usage/SKILL.md`: `/tandem:usage`, tokens and cost per agent.
- `plugins/tandem/hooks/hooks.json`: `UserPromptSubmit` and `Stop` hooks. They only track Claude's cost: the prompt hook notes where the turn starts in the transcript, and the Stop hook records Claude's tokens for a turn that called Codex. Neither runs Codex.
- `plugins/tandem/scripts/tandem.mjs`: all commands and hooks. It uses:
  - `codex-command.mjs`: finds Codex and how to start it without a shell. On Windows it reads npm's `codex.cmd` for the Node entry point it starts. Never start Codex through a shell: a cloned repo's config reaches the arguments.
  - `programs.mjs`: finds programs on `PATH` and runs git. Start every program by full path: by name, Windows may run one from the project folder.
  - `claude-usage.mjs`: Claude's tokens per turn, read from the transcript and priced.
  - `references.mjs`: shallow clones of public GitHub URLs. Every git call passes `NO_CREDENTIALS` (`-c credential.helper= -c core.askPass=`), so saved credentials are never used; a test proves it against a real stored credential.
  - `evaluation-schema.json`: the format Codex must return.
  - `prices.json`: Codex and Claude prices for cost estimates.
- `index.html` and `assets/`: the website, self-contained with no build. `.github/workflows/deploy.yml` publishes them to GitHub Pages on every push to `main`.
- **Per-project files in `.tandem/`:**
  - **Not ignored:**
    - `costs.csv`: the cost ledger
    - `decisions.md`: only what the user agrees to record; committing it is the user's call
  - **Ignored by git:**
    - `refs/`: cloned references
    - `discussion.json`: the open discussion's state and running totals
    - `discussions/<id>.md`: the briefs and Codex's replies. Ignored by default because it can hold code excerpts and private context; `keepDiscussions: true` in config lets it be committed.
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

**0.7.0, first round only (2026-12-18, codex-cli 0.171.0, npm):** one Codex call took 9 seconds and cost about $0.04 (17.5K input tokens, none cached, 190 output). The question needed no project files, and Claude's cost wasn't recorded because the hooks weren't running.

## Not yet verified

- In 0.7.0 with a real Codex: follow-up rounds (fresh assessment and challenge) and Codex reading project files. Also whether 2,000 characters is the right brief limit and reply target. Gather real usage before adding token limits or tool restrictions.
- Whether a second view from Codex improves decisions, compared with a single agent or a sequential review. Don't claim it does until that has been measured.
- A full end-to-end session through the installed plugin, with the hooks recording Claude's turns.
- `-c model_reasoning_effort=<level>` (config `reasoningEffort`) as a speed and cost setting.
- `codex exec resume` with Tandem's flags.
- Whether subagent turns appear in the main transcript.

## Implementation discipline

- Work incrementally and keep changes focused.
- Hooks must never wedge a session. On any error they print nothing and let Claude carry on.
- Never claim Codex said or agreed to something it didn't, and never claim tests passed unless they ran.
- Automated tests use a fake Codex (`TANDEM_CODEX_CMD`, one path with no arguments), fake transcripts and local git fixtures (`TANDEM_GITHUB_BASE`). A live Codex run is the final acceptance check.
- Keep secrets out of what's sent to Codex. Reference clones never use saved git credentials. `SECURITY.md` says what is enforced in code and what relies on instructions; keep it accurate.
- Don't commit, push or publish without the user's permission.

## Commands

- Tests: `npm test` runs `node --test test/discuss.test.mjs`. Name test files explicitly: `cmd.exe` and Node 20 don't expand globs. Nothing to install. CI (`.github/workflows/test.yml`) runs on pull requests and pushes to main, on Ubuntu and Windows.
- Validate the plugin: `claude plugin validate .`
- Record user-visible changes in `CHANGELOG.md`, and bump the version in `package.json` and `plugin.json` together.

## Reporting

After each piece of work, summarize what was implemented, what was tested, what passed or failed, open issues, and exact steps to try it locally on Windows.
