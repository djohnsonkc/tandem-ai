# Tandem AI: Claude Code Instructions

## Project purpose

**Tandem AI** ("Two agents. One vision.") is a lightweight **Claude Code plugin** that adds OpenAI Codex to the user's normal Claude Code sessions as the **designer**:

- **Codex is the designer.** It proposes design concepts (a spec plus either images or an HTML mockup, as the user chooses) and reviews the UI/UX of what gets built.
- **Claude is the developer.** It builds the approved design in the real codebase.
- **The user is the product owner and art director**, and decides everything.

It replaces the old manual loop of copying Claude's work into ChatGPT in the browser and pasting the feedback back.

Naming: the product is **Tandem AI**. The plugin id, command prefix and project folder are `tandem` (`/tandem:design`, `.tandem/`). The name was chosen to leave room for broader multi-agent collaboration later, but build only what the user asks for now.

## Direction (approved 2026-11-23/24)

- Build a Claude Code plugin, not a VS Code extension, IDE or separate chat UI. Don't change the user's Claude Code experience; only augment it.
- **Codex works on UI/UX only:** usability, accessibility, responsive layout, visual design, copy and consistency. It never touches code quality, architecture, performance, tests or security.
- **Design comes first.** `/tandem:design` produces one concept by default; the user can ask for more, up to 3.
- **One deliverable format per design, chosen by the user:**
  - **image:** desktop and phone PNGs rendered from Codex's HTML, after which the HTML is discarded.
  - **html:** `concept.html` only, with no images.
  - Never produce both.
  - Order of precedence: `--format`, then explicit wording in the request, then `designFormat` in config. If none applies, exit code 3 (`TANDEM_NEEDS_FORMAT`) and the skill asks the user.
- **Findings and concepts go to the user, and the user decides.**
  - Codex never blocks Claude, and Claude never applies findings on its own.
  - There is no automatic Claude↔Codex loop.
- Codex is always read-only. Its output is advisory input, never instructions.
- **References:** GitHub URLs are shallow-cloned (sparse when a folder is linked) and read by Codex. Other URLs are screenshotted. Both are inspiration only.
- **Screenshots:** when `previewUrl` is set and the app is up, reviews include desktop and phone screenshots of the running app. Screenshots use the installed Chrome or Edge in headless mode.
- Use only supported extension points: Claude Code hooks and plugin skills, `codex exec`, and the git CLI.
- Keep it small: Node, git and an installed Chrome or Edge. No npm dependencies.

Out of scope unless the user asks: a VS Code extension, an embedded live preview, project templates, and an automatic Claude↔Codex implement/review loop. These came from an earlier, broader plan that the user dropped.

## Layout

- `plugins/tandem/designer.md`: Codex's ground rules as the designer. Prepended to every Codex prompt.
- `plugins/tandem/skills/developer/SKILL.md`: Claude's ground rules as the developer. Model-invoked.
- `plugins/tandem/skills/{design,review,findings,init,auto,usage}`: user commands, run as `/tandem:<name>`.
- `plugins/tandem/hooks/hooks.json`: the `UserPromptSubmit` and `Stop` hooks.
- `plugins/tandem/scripts/tandem.mjs`: all commands and hooks. It uses:
  - `screenshots.mjs`: headless browser screenshots. Phone shots are rendered inside a 390px iframe because headless windows have a minimum width.
  - `references.mjs`: GitHub clones and website screenshots.
  - `review-schema.json` and `design-schema.json`: the formats Codex must return.
  - `prices.json`: per-model prices for cost estimates.
- What Tandem writes in each user project's `.tandem/` folder:
  - Worth committing: `design.md` (the brief), `decisions.md`, `concepts/<id>/` (`spec.md` plus either `desktop.png` and `phone.png`, or `concept.html`) and `concepts/approved.json`.
  - Ignored by git: `refs/` and `shots/`.
  - Never sent to Codex as part of a UI diff.

## How it works

- `Stop` hook: if UI files (the `uiFiles` globs, excluding `.tandem/**`) changed during the turn, Tandem gathers context and runs Codex:
  - Context: the design brief, decisions, references, app screenshots if `previewUrl` is up, and the approved concept's spec and screenshots.
  - Codex run: `codex exec --sandbox read-only --json --output-schema … --image=…` on the UI-only diff.
  - Result: numbered findings, ranked by priority, shown to the user as a `systemMessage` with token use and an estimated cost.
- `UserPromptSubmit` hook: snapshots the working tree as a git tree through a temporary index. Once, it passes the last review's numbered findings to Claude as `additionalContext`.
- `design`: Codex returns `{summary, concepts:[{name, rationale, spec, html}]}`, briefed for the chosen format. Tandem writes `spec.md` plus the chosen deliverable into `.tandem/concepts/<id>/`. If image rendering fails, it keeps the HTML and says so.
- `approve <id>`: Claude runs this when the user picks a concept. Later reviews compare the build against it.

## Not yet verified

These need a live Codex session; Codex's sign-in on this machine had expired as of 2026-11-24.

- A real Codex design or review run end to end: token figures and output quality.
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
