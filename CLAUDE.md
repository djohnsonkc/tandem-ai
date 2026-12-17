# Tandem AI: Claude Code Instructions

## Project purpose

**Tandem AI** ("Two agents. One vision.") is a lightweight **Claude Code plugin** that lets Claude and OpenAI Codex discuss a topic directly, so the user never copies feedback from one to the other. The user steps in only to decide.

- **Claude and Codex are peers.** They discuss any topic as equals: a design concept, an architecture choice, a plan, a bug's likely cause.
- **The user decides.** Nothing is acted on until the user approves.
- It replaces the old manual loop of pasting Claude's work into ChatGPT and pasting the answer back.

Naming: the product is **Tandem AI**. The plugin id, command prefix and project folder are `tandem` (`/tandem:discuss`, `.tandem/`).

## Branches

- **`main`:** Tandem AI, `/tandem:discuss` only. Approved 2026-12-17 as the foundation to build on. Its internal working name was "Tandem lite"; publicly it is just **Tandem AI**.
- **`full-backup`:** the earlier, full design-focused Tandem (`/tandem:design`, Codex UI reviews, design guidance), as it was on `main` before the merge. Kept for reference and for reusing parts later. Not developed further.

## Direction (approved 2026-12-17)

- **One command: `/tandem:discuss <topic and context>`.** It is general purpose and built for fast collaboration.
  - Also model-invoked when the user asks for Codex's view or for the two agents to talk something through.
  - The user gives Claude whatever context the topic needs: files, constraints, URLs, a design skill to use.
- **Tandem adds no built-in guidance.** For design topics, the user can point to a design skill. GitHub URLs in the conversation are shallow-cloned so Codex can read them.
- **Positioning (approved 2026-12-17, from the ChatGPT briefs):** "Two agents. One vision." plus "Both think. Both contribute. You decide." No agent permanently owns design or implementation. The measure of success is a better-informed user, not agreement.
- **Simple and affordable for everyday use (the user's standing priority):** prefer the smallest mechanism that is easy to explain. Don't add machinery that the user never sees or that doesn't clearly earn its keep. Example: a card-revision token for approvals was built and then removed on 2026-12-17 as theater.
- **The conversation:** independent proposals first, then exchange (approved 2026-12-17).
  1. **The brief:** Claude writes a neutral shared brief (`discuss start`) containing:
     - the user's request, word for word
     - the facts
     - preferences and constraints, kept separate from the facts
     - labeled assumptions
     - the question, without a preferred answer

     Codex is invited to challenge the framing.
  2. **Sealed proposal:** Claude commits its own proposal (`discuss propose`). Tandem seals it.
  3. **Independent proposal:** Codex proposes from the brief alone. Its prompt never contains Claude's proposal; a test enforces this.
  4. **Reveal:** both proposals are revealed. This is round trip 1.
  5. **Exchange:** `discuss reply` sends Claude's critique or reply. Codex critiques Claude's proposal in return, and both credit the strongest ideas whichever side they came from.
  - **Each Codex reply** has a message, a `status` (`continue`, `agree` or `needs-user`), Codex's current position, open disagreements and questions for the user.
  - **Claude drives the loop** within its own turn and posts a one-line update per exchange.
  - **Codex is read-only,** and can read the project to ground its view.
  - **Each turn resends the conversation,** using only verified `codex exec` flags. `codex exec resume` is a later speed-up, once it has been measured.
- **Explicit states, enforced in code:**
  - `start` → proposing
  - `propose` → exchanging
  - `reply` keeps it exchanging
  - `card` (Claude's draft on stdin) → awaiting-user, after Codex's check
  - `adjust` → exchanging (a new stage)
  - `end approved`: only from awaiting-user, so approval needs a card the user has seen
  - `end rejected`: from any open state (cancelling)
  - a new `start` supersedes the open discussion
  - Commands in the wrong state are refused, with a hint about what the discussion is waiting for.
- **Limits per stage:** **3 round trips** (the proposals count as one; the card check doesn't count) or **$1.00 combined** (Codex plus Claude), whichever comes first.
  - Changed from $0.50 on 2026-12-17, after a live test in a long session where Claude's share alone passed $0.50.
  - A separate Codex-only limit was considered and dropped to keep one simple rule.
  - Configurable as `maxRoundTrips` and `maxStageCostUsd` in `.tandem/config.json`.
  - The cost check includes Claude's tokens so far in the current turn, read live from the transcript.
  - Every send is checked first. One Codex run can take a stage slightly past the limit; the card shows the real figure.
- **The card, checked by both:** when they agree, when either needs the user, or when a limit is hit:
  1. Claude drafts the card:
     - the recommendation, with each key idea credited to Claude, Codex or both
     - what they agree on
     - where they still disagree, as Claude's view versus Codex's view
     - questions only the user can answer
  2. `discuss card` sends the draft to Codex (`card-check-schema.json`). Codex confirms or disputes how its position is represented, and picks the outcome: agreement, partial agreement, unresolved disagreement, or insufficient information.
  3. Tandem labels the card with that outcome. It is called joint only if Codex chose agreement and confirmed its position is represented accurately.
  4. If Codex disputes its representation, its corrections are shown word for word.
  5. If the check fails, or the cost limit is reached, the card is labeled "Not verified by both".
  6. Codex is told not to read files for the check, which keeps it cheap.
- **The user decides:**
  - **Approve:** `discuss end approved`, only after a checked card. It records agreement with the recommendation. It is not permission for consequential changes (migrations, deletions, shared systems): Claude asks for those separately. Claude may offer to record a lasting decision in `.tandem/decisions.md`. That file can hold sensitive business details, so whether to commit it is the user's call.
  - **Adjust:** `discuss adjust` puts the user's note, verbatim, into the same conversation and starts a new stage with fresh limits.
  - **Reject:** `discuss end rejected`. Also how the user cancels at any point.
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
  - `references.mjs`: shallow clones of public GitHub URLs. Every git call passes `NO_CREDENTIALS` (`-c credential.helper= -c core.askPass=`), so saved credentials are never used; a test proves it against a real stored credential.
  - `discuss-schema.json`: the reply format Codex must return.
  - `card-check-schema.json`: the format of Codex's card check.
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

- **One round trip against the real Codex,** using the earlier opening-message flow (before independent proposals and the card check) and `codex-cli 0.167.0-alpha.3.2` from the Codex desktop app: a schema-valid reply in 12.5 seconds, at about $0.04 of Codex cost.
  - The `codex.exe` in `~/.codex/.sandbox-bin` (0.162) is incomplete: its tool host is missing, so Codex can't read anything. Tandem now warns when this happens. Use the npm CLI, or the `codex.exe` next to `codex-code-mode-host.exe`.
- **Claude's live in-turn cost** is read mid-turn and counted toward the limit. In a long session it passed $0.50 by itself.

## Not yet verified

- The independent-proposals flow with a real Codex: whether isolation changes the quality of the recommendation, compared with a single agent and with the earlier flow. Don't claim it improves quality until that has been measured.
- A full end-to-end session through the installed plugin, with the hooks recording Claude's turns.
- `codex exec resume` with Tandem's flags: `--output-schema`, `--sandbox read-only`, the Windows sandbox.
- `-c model_reasoning_effort=<level>` (config `reasoningEffort`) as a speed setting.
- Whether subagent turns appear in the main transcript.

## Implementation discipline

- Work incrementally and keep changes focused.
- Hooks must never wedge a session. On any error they print nothing and let Claude carry on.
- Never claim Codex said or agreed to something it didn't, and never claim tests passed unless they ran.
- Automated tests use a fake Codex (`TANDEM_CODEX_CMD`), fake transcripts and local git fixtures (`TANDEM_GITHUB_BASE`). A live Codex run is the final acceptance check.
- Keep secrets out of what's sent to Codex. Reference clones never use saved git credentials. `SECURITY.md` says what is enforced in code and what relies on instructions; keep it accurate.
- Don't commit, push or publish without the user's permission.

## Commands

- Tests: `npm test`. Uses Node's built-in test runner; nothing to install. CI (`.github/workflows/test.yml`) runs it on pull requests and pushes to main, on Ubuntu and Windows.
- Validate the plugin: `claude plugin validate .`
- Record user-visible changes in `CHANGELOG.md`, and bump the version in `package.json` and `plugin.json` together.

## Reporting

After each piece of work, summarize what was implemented, what was tested, what passed or failed, open issues, and exact steps to try it locally on Windows.
