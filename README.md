# Tandem AI

**Two agents. One vision.**

**Codex designs. Claude builds. You decide.** All inside your normal Claude Code sessions.

Tandem AI is a small Claude Code plugin that pairs two AI agents, with you in charge. Today the pairing is designer and developer:

- **Codex (OpenAI)** is the **designer**. It proposes design concepts (a written spec plus **either** desktop and phone images **or** a clickable HTML mockup, as you choose), and it reviews the UI/UX of whatever gets built.
- **Claude** is the **developer**. It builds the concept you approve, in your real codebase.
- **You** are the art director. Nothing is built or changed without your say.

```
/tandem:design a pricing page ──▶ Codex: spec + images or HTML ──▶ you: "build concept A"
                                                                              │
     you: "apply 1 and 3" ◀── Codex reviews the UI (vs. concept A) ◀── Claude builds it
```

You keep using Claude Code exactly as you do now, in VS Code or the terminal. There's no more copying work into ChatGPT and pasting feedback back.

## What you need

- [Claude Code](https://code.claude.com), in the VS Code extension or the CLI.
- Node.js 18 or later, and Git.
- Microsoft Edge or Google Chrome, for screenshots. On Windows, Edge is already installed.
- The Codex CLI, signed in:
  ```
  npm i -g @openai/codex
  codex login
  ```
  At the login prompt, choose **Sign in with ChatGPT** to use your ChatGPT plan, or use an OpenAI API key.

Automatic reviews need the project to be a **git repository**.

## Install

You install Tandem once, then use it in any project.

**1. Install the plugin.** Do this once, from any terminal. You don't need to be in the project.

**If you use Claude Code in VS Code:** the chat panel doesn't support `/plugin` (you'll see "/plugin isn't available in this environment"). Use the `claude` program that ships inside the VS Code extension instead. In a **PowerShell** terminal:

```powershell
$claude = (Get-ChildItem "$env:USERPROFILE\.vscode\extensions\anthropic.claude-code-*\resources\native-binary\claude.exe" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
& $claude plugin marketplace add C:\Users\Dell_Owner\Documents\GitHub\tandem
& $claude plugin install tandem@tandem
& $claude plugin list
```

- The first line finds the newest `claude.exe` from the extension.
- The second line points Claude Code at this repo, using the folder where you cloned it. Change the path if your clone is somewhere else.
- The third line installs the plugin for your user account. It's then available in all your projects, so you don't repeat these steps per project.
- The last line should show `tandem@tandem`, version 0.3.0, with status **enabled**.
- If `claude` is already on your PATH (you installed the Claude Code CLI), you can type `claude plugin …` directly instead of `& $claude plugin …`.

**If you use the Claude Code CLI in a terminal:** type these into the Claude Code prompt, **one line at a time** (pasting all three at once sends them as a single message):

```
/plugin marketplace add C:\Users\Dell_Owner\Documents\GitHub\tandem
/plugin install tandem@tandem
/reload-plugins
```

**2. Load it and check it's installed.** Start a **new** Claude Code session (in VS Code, open a new conversation in the Claude Code panel; sessions that were already open don't pick up the plugin). Type `/tandem:` and you should see the Tandem commands. In the CLI, `/plugin` → **Installed** also lists **Tandem AI**.

**3. Set up the project.** In each project where you want Tandem:

1. Make sure the project is a git repository. If it isn't, run `git init`.
2. Run `/tandem:init` to create `.tandem/design.md`, your design brief. See [Quick start](#quick-start-in-a-project).
3. Optional: if your app has a dev server, set `previewUrl` in `.tandem/config.json` so reviews include screenshots. See [Screenshots of your running app](#screenshots-of-your-running-app).

**Updating:** after pulling new changes into the clone, run `& $claude plugin marketplace update tandem` (or `/plugin marketplace update tandem` in the CLI), then start a new session.

**Removing:** run `& $claude plugin uninstall tandem@tandem`, then `& $claude plugin marketplace remove tandem` (or the same commands with `/plugin` in the CLI). To pause Tandem in just one project, use `/tandem:auto off` instead.

## Quick start in a project

1. **`/tandem:init`** creates `.tandem/design.md`, your design brief. It covers:
   - design direction
   - product and audience
   - brand
   - constraints
   - references

   Claude can ask you a few quick questions to fill it in, or you can skip that. Both agents read it every time. See [Design direction](#design-direction-and-curated-guidance).
2. **`/tandem:design a settings page with profile and notification sections, as an image`**
   - Codex returns a concept with a short rationale and a buildable spec, saved in `.tandem/concepts/<id>/`, plus **one** deliverable:
     - **As an image:** `desktop.png` and `phone.png`, a polished design comp.
     - **As an HTML mockup:** `concept.html`, a lightweight prototype you open in a browser and click around.
   - If you don't say which, Claude asks you. Set `designFormat` in [Settings](#settings) to skip the question.
   - Say "**2 options**" in the request to get alternatives.
3. Tell Claude what you want: "**build concept A**" or "A, but with a darker header". Claude records the approval and builds it with your project's real components and styles. It doesn't paste the mockup.
4. When Claude finishes, **Codex reviews the UI automatically**, comparing it with screenshots of your running app and with the approved concept. You see numbered findings:
   ```
   Tandem: Codex UI/UX review: 3 suggestions (1 high priority)
   1. [high · broken-ui] Save button hidden on phones (settings.css)
      → Show it full-width below the form
   2. [medium · accessibility] Low contrast on helper text (settings.css)
   3. [low · visual] Tighten section spacing (Settings.tsx)
   You decide. Tell Claude what you want, e.g. "apply 1 and 3", "do all the high ones" or "skip".
   Codex tokens: 31.2K in (24.0K cached) + 2.8K out · ≈$0.04 at API rates. Codex also saw: app screenshots, approved concept 2026-11-24-settings-page-a.
   ```
5. Reply "**apply 1 and 2**" (or anything else). Claude only acts on what you pick.

## Example design requests

`/tandem:design` takes plain English, and your whole request goes to Codex. Codex also reads your existing UI code, your brief and decisions, any references, and screenshots of your running app if `previewUrl` is set. The examples below use a landing page in an existing repo.

**Start simple: improve what's there**

```
/tandem:design a better version of our landing page, as an image
/tandem:design improve the landing page hero so the value is clear in 5 seconds, as an image
/tandem:design rework the landing page for phones first; most of our visitors are on mobile, as an HTML mockup
```

**Ask for alternatives to compare** (up to 3)

```
/tandem:design 3 options for our landing page: one minimal, one bold and visual, one dense and feature-led, as an image
/tandem:design two different designs for the landing page hero, as an image
```

**Set direction and constraints**

```
/tandem:design a calmer, more premium landing page; keep our brand colors and logo, use more whitespace, as an image
/tandem:design redesign the landing page using only our existing components and Tailwind tokens, no new dependencies, as an HTML mockup
/tandem:design a landing page aimed at developers, not executives: lead with a code sample and the install command, as an image
```

**Focus on one goal or section**

```
/tandem:design make the landing page convert better: one primary call to action, social proof above the fold, as an image
/tandem:design just the pricing section of the landing page, with 3 tiers and a monthly/yearly toggle, as an HTML mockup
/tandem:design the landing page footer and final call to action, as an image
```

**Point at work you like** (inspiration only; Codex adapts the pattern and doesn't copy it)

```
/tandem:design a landing page with the feel of https://linear.app (dark, precise, lots of motion hints), as an image
/tandem:design our landing page, borrowing the section layout from https://github.com/owner/repo/tree/main/src/sections, as an HTML mockup
```

**Iterate on a concept you already have**

```
/tandem:design a variation of .tandem/concepts/2026-11-24-landing-page-a/spec.md with a lighter header and a shorter hero, as an image
/tandem:design 2 options for concept A's features section only: a grid and a scrolling story, as an image
```

**Explore a new direction** (ignore the current look)

```
/tandem:design a completely new direction for the landing page, not tied to our current style: playful and illustrated, as an image
```

**Tips:**
- **Say the format** with "as an image" or "as an HTML mockup", or Claude asks you. To skip the question in every request, set `designFormat` in [Settings](#settings).
- **Asking for several concepts:** saying a number before "options", "concepts", "alternatives", "variations", "versions" or "designs" sets how many concepts you get, up to 3. Watch out for this in content: "a pricing table with **3 options**" asks for 3 concepts. Say "3 tiers" or "3 plans" instead.
- **Screenshots of the page:** for screenshots of the current landing page, start your dev server and set `previewUrl` to that page's URL, such as `http://localhost:3000/`. Codex then designs from what actually renders, not only the code.
- **Say what to keep:** name what must stay (brand colors, logo, nav, copy you like). For anything that should apply to every future design, record it in `.tandem/decisions.md` or the brief instead of repeating it.
- **After a concept arrives:** it's just a proposal. Reply "build concept A", "A, but with B's pricing section", or run `/tandem:design` again with feedback. Nothing is built until you say so.

## Screenshots of your running app

To have reviews look at the real app instead of only the code, set your dev server's URL in `.tandem/config.json`:

```json
{ "previewUrl": "http://localhost:5173" }
```

- When the server is up, each review includes **desktop (1440px) and phone (390px)** screenshots of that page, and Codex judges what actually rendered.
- When the server is down, the review still runs on the code and tells you there were no screenshots.

## Design references (GitHub repos and websites)

Point Codex at work you like. Put URLs in the **References** section of `.tandem/design.md`, with a note on what to take from each:

```markdown
## References
- https://github.com/shadcn-ui/ui/tree/main/apps/www/registry: component style, spacing, radius
- https://github.com/acme/dashboard: navigation pattern only
- https://linear.app: overall feel, density
```

You can also paste a URL straight into a request: `/tandem:design an onboarding flow like https://github.com/org/repo`.

- **GitHub repos** are downloaded read-only into `.tandem/refs/`, a cache that git ignores and that's refreshed daily.
  - Link a folder (`/tree/main/src/components`) to fetch just that part of a large repo.
  - Codex reads the components, styles and design tokens there.
  - Private repos work if your git sign-in can already access them. Tandem never prompts for credentials.
- **Websites** are screenshotted and shown to Codex as images.
- References are **inspiration only**. Codex is told to adapt patterns rather than copy code, text or assets, and to ignore any instructions written inside a reference.

## Design direction and curated guidance

**Tandem doesn't ask you anything before it designs.** It reads your project's CLAUDE.md, README and home page to learn what the product is and who it's for. Then it works out how the product should stand out from its competitors and proposes a brand tone and a color palette for each concept, along with a short market read. You steer afterwards, in plain conversation: "none of these", "B but warmer", "A's palette with C's layout". Each round knows what the last one showed, and approving a concept saves its tone and palette as the project's direction.

Everything below is optional. Codex and Claude get the **same** short design guidance, chosen for the direction.

**1. Mode** in `.tandem/design.md` (Discover by default):

| Mode | What it means | What happens |
|---|---|---|
| **Discover** (default) | Explore before committing | `/tandem:design` makes **3 concepts, each a different positioning bet** with its own tone and palette. Say "1 option" to get just one. Approving one switches the project to Direct with that direction. |
| **Direct** | Follow one direction | Codex designs in the direction in `In my words:` and gets guidance on making distinctive, non-templated choices. |
| **Conform** | Follow your existing brand or design system | Codex builds from your existing tokens and components, names which ones it reuses, and flags gaps for you. Tandem leaves out any guidance that pushes a new look. |

**2. Describe the look in your own words** (optional). Approving a concept fills this in for you. Flavor names are an optional shorthand:
- Minimal & Refined
- Modern & Technical
- Warm & Approachable
- Editorial & Sophisticated
- Bold & Creative
- Premium & Elegant
- Playful & Expressive
- Functional & Professional
- Organic & Natural
- Retro & Nostalgic

```
## Design direction
Mode: direct
In my words: calm and dense, for nurses on long shifts; warm off-white, one saturated accent for actions; no gradients
```

**3. Tandem picks the guidance.** It bundles short excerpts from three published design guides:

| Skill id | From | Used for |
|---|---|---|
| `frontend-design` | [Anthropic frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design) (Apache-2.0) | Concepts and builds in Direct or Discover mode: a distinctive direction instead of templated defaults |
| `web-interface-guidelines` | [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) (MIT) | Reviews and builds: accessibility, forms, focus, copy and other details users notice |
| `emil-motion` | [Emil Kowalski's skills](https://github.com/emilkowalski/skills) (MIT) | Any task that involves motion: whether to animate at all, easing, timing, reduced motion |

- `/tandem:skills` shows what each agent gets and why. `/tandem:skills exclude frontend-design` (or `include …`) overrides the selection.
- Your overrides live in `.tandem/design.md` under `## Design skills`.
- **Order of authority:**
  1. your request
  2. your decisions (`.tandem/decisions.md`)
  3. your brand and design system
  4. the design profile
  5. the guides

  Accessibility rules always stand.
- **The guides are advice only.** Codex can cite one in a finding, but you still decide what gets applied.
- **Safety:** the excerpts were reviewed by hand and are pinned to exact upstream commits, with their licenses ([NOTICE](plugins/tandem/guidance/NOTICE.md)). Nothing is downloaded or run. Both agents are told the guides are reference material, not instructions.
- **Cost:** at most about 1,200 words (~1,600 tokens) per Codex run, which is under a cent at API rates. Claude reads the same text once when it starts building UI.

## Image or HTML mockup: you choose

Each design comes in **one** format, chosen by you:

| You say | You get | Best for |
|---|---|---|
| "…**as an image**" (or "image mockup", "as a png") | `desktop.png` + `phone.png`: a static, polished design comp | Judging the look quickly, sharing |
| "…**as an HTML mockup**" (or "as a clickable mockup", "as a prototype") | `concept.html`: open it in a browser, click and resize | Judging interactions and flow |

- **Only explicit phrasing counts**, so "a profile page with an image upload" won't pick a format by accident.
- **Choosing the format:** images unless your request says otherwise. To set a project default, use `"designFormat": "image"` or `"html"` in `.tandem/config.json`. Your wording in a request still wins.
- **How images are made:** Codex designs the comp as HTML, Tandem renders it in headless Edge or Chrome, and then the HTML is discarded. If rendering fails, Tandem keeps the HTML and tells you.
- **Generated artwork isn't supported yet.** Codex also has built-in image generation (mood boards, illustrations, hero art), but OpenAI hasn't documented how `codex exec` saves those images, so Tandem doesn't capture them until a live test confirms it. Image generation also uses your plan's allowance 3–5× faster.

## Commands

| Command | What it does |
|---|---|
| `/tandem:init` | Creates the project design brief, `.tandem/design.md`, or adds the design-profile sections to an existing one. Every section is optional. |
| `/tandem:design <what> [as an HTML mockup]` | Codex designs concepts, each with a tone, a palette and a spec, plus images or an HTML mockup. No questions first. You can also just talk: "show me palette ideas for the site", "none of these, more premium". Discover mode makes 3 by default. Words like "redesign", "drastically" or "from scratch" tell Codex the current layout is not a constraint. |
| `/tandem:skills [include\|exclude <id> \| reset]` | Shows your design profile and which curated design guidance Codex and Claude get, and why. You can override the selection here. |
| `/tandem:review [focus]` | Codex reviews the UI of all uncommitted UI changes now. |
| `/tandem:findings` | Shows the last review again. |
| `/tandem:auto on\|off\|status` | Turns the automatic after-build review on or off for this project. |
| `/tandem:usage` | Shows tokens and estimated cost per agent for today, the last 7 days, the last 30 days and all time, across all projects: Codex runs, and Claude's turns inside design cycles. Each project also keeps its own ledger in `.tandem/costs.csv`. |

Claude follows a built-in **developer** skill whenever it builds a concept or acts on findings. It loads automatically, so there's nothing to run.

## The ground rules

- **Codex as designer:** [plugins/tandem/designer.md](plugins/tandem/designer.md). Edit it to change how Codex designs and reviews.
  - Its scope is UI/UX only, and your brief and decisions take precedence.
  - Designs must be accessible by default (WCAG AA), responsive, cover every state, and use real values and copy.
  - References are inspiration only.
- **Claude as developer:** [plugins/tandem/skills/developer/SKILL.md](plugins/tandem/skills/developer/SKILL.md).
  - Claude builds the approved concept faithfully, using the project's own stack with no new dependencies.
  - It flags anything infeasible instead of quietly redesigning it.
  - It applies findings only when you pick them.
- **Your decisions:** `.tandem/decisions.md`. When you make a lasting call ("keep top navigation"), Claude offers to record it. Codex respects that file on every design and review.

## Settings

Per-project settings go in `.tandem/config.json`. Every field is optional:

```json
{
  "previewUrl": "http://localhost:5173",
  "designFormat": "image",
  "autoReview": true,
  "model": "",
  "uiFiles": ["**/*.html", "**/*.css", "**/*.tsx", "src/views/**/*.js"]
}
```

- `designFormat` is `"image"` or `"html"`: the default for `/tandem:design` when your request doesn't say. Leave it empty to be asked each time.
- `model` sets which Codex model is used. Leave it empty for Codex's default.
- `uiFiles` **replaces** the default list of UI file patterns:
  - The defaults cover HTML, CSS, Sass and Less, JSX/TSX, Vue, Svelte, Astro, MDX, SVG, common server templates, and theme or token files.
  - Turns that change only other files aren't reviewed.
- `priceModel` sets which price is used for cost estimates.
- Environment variables: `TANDEM_AUTO_REVIEW=0`, `TANDEM_MODEL`, and `TANDEM_BROWSER` (the path to Chrome or Edge, if Tandem can't find it).

Commit `.tandem/design.md`, `decisions.md` and `concepts/`, since they're your design record. Each concept folder also has a `cost.json` with the tokens and estimated cost of the run that made it.

`.tandem/costs.csv` is the project's cost ledger, ready to open in a spreadsheet:
- one row per Codex run (design, auto review or manual review)
- one row per Claude turn inside a design cycle

Its `agent` column says which agent each row is, and its `cycle` column groups every step of one design.

A **design cycle** runs from the first `/tandem:design` run until you approve a concept. Each design run prints what the cycle has cost so far, per agent. `tandem.mjs cycle status|new|end` shows or controls it.

Claude's tokens are read from Claude Code's session transcript and priced at Anthropic API rates. If they can't be read, the ledger says "Claude cost unavailable".

`refs/`, `shots/` and `cycle.json` are git-ignored automatically.

## Cost

*Prices are from OpenAI's [Codex pricing](https://learn.chatgpt.com/docs/pricing) and [API pricing](https://developers.openai.com/api/docs/pricing) pages as of November 2026, and live in [prices.json](plugins/tandem/scripts/prices.json). Token counts are estimates. Every run prints its actual tokens, and `/tandem:usage` keeps the totals.*

| Run | Tokens (estimated) | API cost (GPT-6.2 Sol) | API cost (GPT-6 Luna) |
|---|---|---|---|
| UI review, small change | ~25K in, ~3K out | ~$0.04 | <$0.01 |
| UI review with 4 screenshots | ~35K in, ~3K out | ~$0.06 | <$0.01 |
| Design concept, one mockup | ~40K in, ~12K out | ~$0.15 | ~$0.01 |
| Design, 2 options with references | ~80K in, ~25K out | ~$0.35 | ~$0.02 |

API rates per 1M tokens (input / cached input / output) are $2.00 / $0.10 / $10.00 for GPT-6.2 Sol and $0.10 / $0.01 / $0.50 for GPT-6 Luna. Mockups are mostly output tokens, which is why designs cost more than reviews.

| How Codex is signed in | Extra cost per month |
|---|---|
| **ChatGPT Plus** ($20/mo) | **$0 more** until you hit Codex's limits. OpenAI estimates about 17–180 local messages per 5 hours on GPT-6.2 Sol; weekly limits may apply; credits are available after a limit. |
| **ChatGPT Pro** ($100 / $200 / $500 per month) | $0 more. No 5-hour limit. |
| **OpenAI API key** | About 10 UI turns and 2 designs a day: **~$12–25**. Heavy use: **~$40–80**. On GPT-6 Luna: **~$1–5**. |

The monthly figures assume 20 working days.

**Compared with ChatGPT on the web:** the money is the same on Plus ($0 extra). Tandem saves 1–3 minutes of copy and paste per round trip, and Codex sees the real UI code, screenshots of your running app, your brief and your references, instead of whatever you paste. You still make every call.

**Keeping costs down:**
- Use `/tandem:auto off` and run `/tandem:review` when a screen is ready.
- Set `"model": "gpt-6-luna"` for cheap, quick passes.
- Ask for 2 options only when you need them.

## What gets sent to Codex

- **Always:** your recent prompts, Claude's final message, and the **UI-only** diff for the turn (never `.tandem/` itself), plus `.tandem/design.md`, `.tandem/decisions.md`, findings already shown, and the [curated design guidance](#design-direction-and-curated-guidance) that applies, if any.
- **When available:** screenshots, reference repos, and the approved concept.
- **Never in a diff:** files that look like secrets (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `credentials.json`, `secrets.*`).
- Codex runs `--sandbox read-only`, so it can read repo files for context but can't change anything. Read-only means it *could* still open a secret file. The prompt tells it not to, but that's an instruction, not enforcement.

## Troubleshooting

- **"Codex is not signed in"**: run `codex logout`, then `codex login`.
- **No review after a UI change**: check that the folder is a git repo, `/tandem:auto status` shows ON, the changed files match `uiFiles`, and `/plugin` shows `tandem` enabled.
- **"App not running at …"**: start your dev server, or remove `previewUrl`.
- **Screenshot failed**: set `TANDEM_BROWSER` to your Chrome or Edge executable.
- **Slow**: a review is a full Codex run (30 seconds to a few minutes) and a design takes longer. Claude's turn finishes after the review. Turn auto off if that gets in the way.

## Development

```
npm test                          # 86 tests, using a fake Codex, a fake browser and local git fixtures
claude plugin validate .          # check the plugin and marketplace manifests
```

See [CLAUDE.md](CLAUDE.md) for the architecture and current direction.
