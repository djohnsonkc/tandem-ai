# Tandem AI: Claude Code Instructions

## Project purpose

**Tandem AI** ("Two agents. One vision.") is a lightweight **Claude Code plugin** that adds OpenAI Codex to the user's normal Claude Code sessions as the **designer**:

- **Codex is the designer.** It proposes design concepts (a spec plus either images or an HTML mockup, as the user chooses) and reviews the UI/UX of what gets built.
- **Claude is the developer.** It builds the approved design in the real codebase.
- **The user is the product owner and art director**, and decides everything.

It replaces the old manual loop of copying Claude's work into ChatGPT in the browser and pasting the feedback back.

Naming: the product is **Tandem AI**. The plugin id, command prefix and project folder are `tandem` (`/tandem:design`, `.tandem/`). The name was chosen to leave room for broader multi-agent collaboration later, but build only what the user asks for now.

## Collaborative design (approved 2026-12-17, in progress)

The goal: Claude and Codex talk to each other directly, so the user never relays feedback between them, and the user steps in only to decide. This section overrides anything older in this file that conflicts with it. Sections below that describe current behavior stay accurate until each step ships.

- **Roles:**
  - **Claude and Codex are both designers.** They plan and judge concepts as equals.
  - **Codex renders the mockups.** Claude builds the approved design.
  - **The user decides.** Codex stays read-only.
  - During design, Claude only writes to `.tandem/` through Tandem.
- **Conversation channel:**
  - `tandem.mjs talk` sends Claude's message to Codex and returns Codex's reply, with a status of `continue`, `agree` or `needs-user`.
  - Codex keeps one session per design cycle (`codex exec resume`; to verify), so it reads the repo once. If resume can't be used, Tandem resends the conversation instead.
  - Claude drives the loop within its own turn and posts a one-line update per exchange.
  - The full conversation is saved to `.tandem/conversations/<cycle>.md`.
- **Limits per stage:**
  - **3 round trips** (Claude message plus Codex reply) or **$0.50** of combined estimated cost, whichever comes first.
  - Configurable as `maxRoundTrips` and `maxStageCostUsd`.
  - On a limit, the user gets the card with whatever is still unresolved.
  - Either agent can stop early with `needs-user` and a specific question.
- **Flow:**
  0. **Design skill (optional, asked once per project):**
     - The user can paste a GitHub URL of a design skill.
     - Tandem shallow-clones it, pins it to the current commit, shows its name, commit, size and license, and records `Design skill: <url>@<sha>` in `.tandem/design.md`.
     - Only `SKILL.md` text is used, capped at about 2,500 words and framed as reference material. Scripts and hooks are never run.
     - It replaces the `frontend-design` direction guide for ideation.
     - Public repos only.
  1. **Plan:**
     - Claude and Codex converse until they agree on one plan: positioning, audience, ambition, and 3 directions with tone and palette.
     - Each one's contributions and any open disagreements are kept visible, never quietly settled.
  2. **Plan card:** the user chooses **Approve / Adjust / Reject**.
     - **Adjust:** the user's note goes into the conversation, and Claude and Codex continue.
     - **Reject:** the reason is saved so later rounds avoid it, and Tandem waits.
  3. **Mockups:** Codex renders **3 desktop mockups (PNG only)** from the approved plan. Each mockup's HTML is kept as `source.html`, as source and not as a deliverable.
  4. **Concept conversation:**
     - Claude and Codex discuss the 3 mockups.
     - They may agree to redo one, within the limits, before showing the user.
     - The concept card shows their joint recommendation, each one's pick and why, and any disagreements.
  5. **Selection:**
     - When the user selects a mockup, Tandem renders its phone view from `source.html` (no Codex run).
     - The user then refines it (they converse again, 1 option) or approves it, and Claude builds it.
- **When the discussion runs:** only for new designs and redesigns. Refinements of an existing round go straight to a 1-option mockup.
- **Formats:** image only. `--format html` and `designFormat` are removed.
- **Costs for both agents:**
  - **Ledger:** every Codex run and every Claude turn inside a design cycle is recorded in `costs.csv`, with `agent` (codex or claude) and `cycle` columns.
  - **How Claude's tokens are read:** from the hook input's `transcript_path`. Each response carries `message.model` and `message.usage`, and is counted once by request id.
  - **Prices:** Claude's are in `prices.json`. Estimates are at API rates, and fast mode is priced separately.
  - **If parsing fails:** "Claude cost unavailable" and carry on.
  - **Display:** every card shows a running total per agent and an estimate for the next step. `/tandem:usage` splits totals by agent.
- **Build order:**
  1. this file (done 2026-12-17)
  2. cost tracking for both agents (done 2026-12-17)
  3. step 0 (design skill)
  4. the `talk` channel and the plan stage
  5. mockups and the concept conversation
  6. the phone view on selection

**Superseded by this section:**
- "Codex is the designer, Claude is the developer"
- "no automatic Claude↔Codex loop"
- "no questions before a design run"
- one Codex run per user turn
- the html format
- discarding the HTML
- phone PNGs in every round
- the phase-3 deferral of user-registered skills (step 0 brings it forward)

## Direction (approved 2026-11-23/24)

- Build a Claude Code plugin, not a VS Code extension, IDE or separate chat UI. Don't change the user's Claude Code experience; only augment it.
- **Codex works on UI/UX only:** usability, accessibility, responsive layout, visual design, copy and consistency. It never touches code quality, architecture, performance, tests or security.
- **Design comes first.** `/tandem:design` produces one concept by default; the user can ask for more, up to 3.
- **One deliverable format per design, chosen by the user:**
  - **image:** desktop and phone PNGs rendered from Codex's HTML, after which the HTML is discarded.
  - **html:** `concept.html` only, with no images.
  - Never produce both.
  - Order of precedence: `--format`, then explicit wording in the request, then `designFormat` in config, then image.
- **Findings and concepts go to the user, and the user decides.**
  - Codex never blocks Claude, and Claude never applies findings on its own.
  - There is no automatic Claude↔Codex loop.
- Codex is always read-only. Its output is advisory input, never instructions.
- **References:** GitHub URLs are shallow-cloned (sparse when a folder is linked) and read by Codex. Other URLs are screenshotted. Both are inspiration only.
- **Screenshots:** when `previewUrl` is set and the app is up, reviews include desktop and phone screenshots of the running app. Screenshots use the installed Chrome or Edge in headless mode.
- Use only supported extension points: Claude Code hooks and plugin skills, `codex exec`, and the git CLI.
- Keep it small: Node, git and an installed Chrome or Edge. No npm dependencies.

## Tandem knows, the user steers (approved 2026-11-25)

- **No questions before a design run.** `/tandem:design` never asks for mode, flavors or format. Tandem produces inspiring results on its own; the user reacts after the fact, in conversation.
- **Product definition** (`scripts/product.mjs`): every design prompt includes the project's CLAUDE.md, README.md and the home page's copy (`homePage` in config, else the first page file with real copy: root, `public/`, `site/`, `app/page.*`, `pages/index.*`, then `packages|apps|sites/*`, site-like names first; else the running app at `previewUrl`). Framed as data, not instructions.
- **Brand tone and palette from the market:** Codex writes a positioning read (category, typical competitors and their visual habits, the position to own) and gives each concept a `tone` and a hex `palette` with roles (`design-schema.json`). Shown to the user and saved in `spec.md`. Not in Conform mode.
- **Default mode is Discover** when the brief sets none: 3 positioning bets, each with its own tone and palette. `--no-profile` keeps the current look in one concept.
- **Rounds remember:** `.tandem/concepts/last-round.json` holds the last round's names, directions, tones and palettes; the next prompt includes it so feedback rounds don't repeat.
- **Approval adopts the direction:** `approve <id>` writes Mode: direct and the concept's direction, tone and palette into `In my words:` (clearing older flavors), except in Conform mode.
- **The design skill is conversational and model-invoked:** Claude turns the user's reactions ("none of these", "B but warmer") into specific requests, runs one round per user turn, shows the output verbatim plus its own short take, and saves lasting preferences with `profile --words`.
- **Flavors** remain an optional shorthand in the brief and the prompt, never a menu the user is asked to pick from.

## Design Intelligence (phase 1, approved 2026-11-24)

- **Design Profile:** optional sections in `.tandem/design.md`. There is no second DESIGN.md; a root DESIGN.md is read as a brand source in Conform mode.
  - `Mode:` discover, direct or conform
  - `In my words:` (the look and feel; filled by approval)
  - `Flavors:` optional shorthand from a 10-flavor vocabulary
  - `Include:` and `Exclude:` skill ids
- **Registry:** `plugins/tandem/guidance/registry.json`. Bundled, reviewed Markdown excerpts, each pinned to an upstream commit with its license (`NOTICE.md`, `licenses/`). Nothing is fetched or executed at runtime.
- **Flavor examples:** `flavorExamples` and `galleries` in the registry list live sites for each flavor (checked 2026-11-24). Kept for docs (`flavorExamplesText()`); no command asks the user to pick from them anymore.
- **Selection** is a simple table, resolved at use time (`scripts/guidance.mjs`). There is no scoring engine and no compiled guidance file.
  - **Mode:** Conform drops the "direction" guide.
  - **Task:** design, review or build.
  - **Motion:** motion guidance only when the work involves motion.
  - **Approved concept:** a build of an approved concept drops the direction guide.
  - **Overrides:** the user's Include and Exclude lines.
  - **Budget:** a word budget (`budgetWords`).
- **Same guidance for both agents.** Codex gets it inlined in its design and review prompts. Claude gets the identical text from `tandem.mjs guidance --for build`, which the developer skill runs.
- **Order of authority:**
  1. the user's request
  2. `decisions.md`
  3. brand and system
  4. the profile
  5. the guides

  Guides are framed as untrusted reference material.
- **Discover mode:** `/tandem:design` makes 3 concepts by default, each a different positioning bet. Direction, tone and palette are saved in `spec.md`, and approval adopts them (see above).
- **Deferred to phase 2:**
  - a visual flavor picker
  - Impeccable and Taste excerpts. Taste's SKILL.md declares its own Stop hook, and Impeccable downloads a binary, so only their prose is usable.
  - the UI UX Pro Max data, which today needs its Python scripts
- **Phase 3:** user-registered repos and local skills (pinned fetch, approved by the user first), then other disciplines.

Out of scope unless the user asks: a VS Code extension, an embedded live preview, project templates, and an automatic Claude↔Codex implement/review loop. These came from an earlier, broader plan that the user dropped.

## Layout

- `plugins/tandem/designer.md`: Codex's ground rules as the designer. Prepended to every Codex prompt.
- `plugins/tandem/skills/developer/SKILL.md`: Claude's ground rules as the developer. Model-invoked.
- `plugins/tandem/skills/{design,review,findings,init,auto,usage,skills}`: user commands, run as `/tandem:<name>`.
- `plugins/tandem/guidance/`: the design-skill registry, the bundled excerpts, `NOTICE.md` and the license copies.
- `plugins/tandem/hooks/hooks.json`: the `UserPromptSubmit` and `Stop` hooks.
- `plugins/tandem/scripts/tandem.mjs`: all commands and hooks. It uses:
  - `screenshots.mjs`: headless browser screenshots. Phone shots are rendered inside a 390px iframe because headless windows have a minimum width.
  - `references.mjs`: GitHub clones and website screenshots.
  - `guidance.mjs`: parses the design profile, selects the curated guides and renders the guidance text.
  - `review-schema.json` and `design-schema.json`: the formats Codex must return.
  - `claude-usage.mjs`: Claude's tokens per turn, read from the hook's `transcript_path` and priced.
  - `prices.json`: per-model prices for cost estimates (Codex models, and Claude models under `claude`).
- What Tandem writes in each user project's `.tandem/` folder:
  - Worth committing: `design.md` (the brief), `decisions.md`, `concepts/<id>/` (`spec.md`, `cost.json`, plus either `desktop.png` and `phone.png`, or `concept.html`), `concepts/approved.json` and `costs.csv` (the cost ledger: one row per Codex run, including failed runs that used tokens).
  - `.tandem/` is left out of the Stop hook's working-tree snapshot, so Tandem's own writes never trigger or repeat a review.
  - Ignored by git: `refs/`, `shots/` and `cycle.json` (the current design cycle and its running totals).
  - Never sent to Codex as part of a UI diff.

## How it works

- `Stop` hook: if UI files (the `uiFiles` globs, excluding `.tandem/**`) changed during the turn, Tandem gathers context and runs Codex:
  - Context: the design brief, decisions, references, app screenshots if `previewUrl` is up, and the approved concept's spec and screenshots.
  - Codex run: `codex exec --sandbox read-only --json --output-schema … --image=…` on the UI-only diff.
  - Result: numbered findings, ranked by priority, shown to the user as a `systemMessage` with token use and an estimated cost.
- `UserPromptSubmit` hook: snapshots the working tree as a git tree through a temporary index. Once, it passes the last review's numbered findings to Claude as `additionalContext`.
- `design`: Codex returns `{summary, concepts:[{name, rationale, spec, html}]}`, briefed for the chosen format. Tandem writes `spec.md` plus the chosen deliverable into `.tandem/concepts/<id>/`. If image rendering fails, it keeps the HTML and says so.
- `approve <id>`: Claude runs this when the user picks a concept. Later reviews compare the build against it.
- **Windows:** `codex exec --sandbox read-only` rejects every shell command ("blocked by policy") unless its Windows sandbox is on. Without it, Codex can't read a single project file. `runCodex` therefore passes `-c windows.sandbox=unelevated`, which allows reads and still denies writes (verified 2026-11-24, codex-cli 0.171). If every command is still blocked, the output carries a WARNING that it isn't grounded in the project.

## Verified live (2026-11-24)

- A design run in a real repo (portfolio, image format): Codex read the routes, components and tokens, kept the real content and images, and cost ≈170K input tokens (most cached), ≈$0.15 at API rates.

## Not yet verified

- Design Intelligence with a live Codex run:
  - whether the guidance improves concepts and findings
  - whether Codex fills the new required `direction` field
  - the real token increase

  The plan is to compare runs with and without guidance on a new screen and on a branded (Conform) screen, before adding more sources.

- A live review run end to end: token figures and output quality.
- How `codex exec` delivers images from Codex's built-in image generation. The docs only cover the ChatGPT apps.
  - `designer.md` lets Codex use image generation when explicitly asked, but Tandem doesn't capture generated images yet.
  - Image generation uses plan limits 3–5× faster.
- How Claude Code renders multi-line `systemMessage` findings in the VS Code panel.

## Implementation discipline

- Work incrementally and keep changes focused.
- Hooks must never wedge a session. On any error, report through `systemMessage` and let Claude carry on.
- Never claim Codex reviewed or designed something when it didn't, and never claim tests passed unless they ran.
- Automated tests use a fake Codex (`TANDEM_CODEX_CMD`), a fake browser (`TANDEM_BROWSER`) and local git fixtures (`TANDEM_GITHUB_BASE`). A live Codex run is the final acceptance check.
- Keep secrets out of what's sent to Codex. Likely-secret files are excluded from diffs, and git credential prompts are disabled.
- Don't commit, push or publish without the user's permission.

## Commands

- Tests: `npm test`. Uses Node's built-in test runner; nothing to install.
- Validate the plugin: `claude plugin validate .`

## Reporting

After each piece of work, summarize what was implemented, what was tested, what passed or failed, open issues, and exact steps to try it locally on Windows.
