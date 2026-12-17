#!/usr/bin/env node
// Tandem: Codex is the designer, Claude is the developer, the user decides.
//  - /tandem:design: Codex proposes a design concept (spec + HTML mockup + screenshots) for the user to approve.
//  - When Claude finishes a turn that changed UI files, Codex reviews the UI/UX (against the approved
//    concept and screenshots of the running app, when available) and the findings are shown to the user.
//    Claude acts only on what the user picks.
//
// Subcommands:
//   hook-prompt   UserPromptSubmit hook: snapshot the repo; hand Claude the last review's findings as context.
//   hook-stop     Stop hook: if UI files changed this turn, run a Codex UI/UX review and show it to the user.
//   design        Ask Codex for a design concept (request on stdin or as arguments). Used by /tandem:design.
//   approve <id>  Mark a design concept as approved (Claude runs this when the user picks one).
//   review        Manual UI/UX review of all uncommitted UI changes (used by /tandem:review).
//   findings      Print the most recent review again (used by /tandem:findings).
//   init          Create .tandem/design.md (project design brief) if missing.
//   auto on|off|status   Toggle automatic review for the current project.
//   usage         Token spend totals per agent (today / 7 days / 30 days / all time).
//   cycle [status|new|end]   The current design cycle and what it has cost so far, per agent.
//   skills        Show the design profile and which curated design guidance each agent gets, and why.
//   guidance [--for design|review|build]   Print that guidance (Claude reads it before building UI).
//
// No dependencies beyond Node, git and an installed Chrome/Edge. Codex runs via `codex exec`, read-only.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureSet, isUp } from './screenshots.mjs';
import { prepareReferences } from './references.mjs';
import { FLAVOR_NAMES, guidanceFor, loadRegistry, MODES, normalizeFlavors, parseProfile, skillsReport, TASKS } from './guidance.mjs';
import { productGlimpse, productSection, readProductDefinition } from './product.mjs';
import { readClaudeUsage, summarizeClaudeUsage, transcriptSize } from './claude-usage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(HERE, 'review-schema.json');
const DESIGN_SCHEMA_PATH = path.join(HERE, 'design-schema.json');
const DESIGNER_PATH = path.join(HERE, '..', 'designer.md');
const PRICES_PATH = path.join(HERE, 'prices.json');
const MAX_DIFF_CHARS = 150_000;
const CODEX_TIMEOUT_MS = Number(process.env.TANDEM_CODEX_TIMEOUT_MS) || 9 * 60 * 1000; // hook timeout is 600s
const MAX_RECENT_PROMPTS = 3;
const MAX_SHOWN_FINDINGS = 40;

// Which changed files count as UI. Override with "uiFiles" in .tandem/config.json
// (e.g. add "src/views/**/*.js" for a vanilla-JS app that renders UI from .js files).
const DEFAULT_UI_FILES = [
  '**/*.html', '**/*.htm', '**/*.css', '**/*.scss', '**/*.sass', '**/*.less', '**/*.styl',
  '**/*.jsx', '**/*.tsx', '**/*.vue', '**/*.svelte', '**/*.astro', '**/*.mdx', '**/*.svg',
  '**/*.ejs', '**/*.hbs', '**/*.handlebars', '**/*.njk', '**/*.liquid', '**/*.twig', '**/*.pug',
  '**/*.erb', '**/*.cshtml', '**/*.razor', '**/*.xaml',
  '**/tailwind.config.*', '**/theme.*', '**/tokens.*',
];
const DEFAULT_CONFIG = { autoReview: true, model: '', priceModel: '', previewUrl: '', designFormat: '', uiFiles: DEFAULT_UI_FILES };
const DESIGN_FORMATS = ['image', 'html'];

// Never put likely-secret files into the diff sent to Codex.
const SECRET_EXCLUDES = [
  '**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/*.p12', '**/*.pfx',
  '**/id_rsa*', '**/id_ed25519*', '**/.npmrc', '**/credentials.json', '**/secrets.*',
  '.tandem/**', // Tandem's own concepts, brief and caches are not part of the app's UI
].map((g) => `:(exclude,glob)${g}`);

// ---------------------------------------------------------------- git

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function git(args, { cwd, env } = {}) {
  const r = spawnSync('git', args, {
    cwd,
    env: env || process.env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
  });
  return { ok: r.status === 0, out: r.stdout || '', err: r.stderr || '' };
}

function repoRoot(cwd) {
  const r = git(['rev-parse', '--show-toplevel'], { cwd });
  return r.ok ? r.out.trim() : null;
}

// Snapshot the working tree (tracked + untracked, honoring .gitignore) as a git tree object, using a
// throwaway index so the user's real index, staging area and files are never touched.
function snapshot(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const gp = git(['rev-parse', '--git-path', 'index'], { cwd: root });
  if (!gp.ok) return null;
  const realIndex = path.resolve(root, gp.out.trim());
  const tmpIndex = path.join(os.tmpdir(), `tandem-index-${process.pid}-${Date.now()}`);
  try {
    if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, tmpIndex);
    const env = { ...process.env, GIT_INDEX_FILE: tmpIndex };
    // .tandem/ is left out: Tandem writes there itself (the cost ledger, concepts), and those writes must
    // not look like a new state, or the same UI change would be reviewed (and paid for) again.
    if (!git(['add', '-A', '--', '.', ':(exclude).tandem'], { cwd: root, env }).ok) return null;
    const wt = git(['write-tree'], { cwd: root, env });
    if (!wt.ok) return null;
    return { root, tree: wt.out.trim() };
  } finally {
    fs.rmSync(tmpIndex, { force: true });
  }
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

function headTree(root) {
  const r = git(['rev-parse', 'HEAD^{tree}'], { cwd: root });
  return r.ok ? r.out.trim() : EMPTY_TREE;
}

// Diff between two trees, limited to UI files and never including secret-looking files.
function diffTrees(root, a, b, uiFiles) {
  const base = ['-c', 'core.quotepath=off', 'diff', '--no-color', '--no-ext-diff', '-M', a, b];
  const spec = ['--', ...uiFiles.map((g) => `:(glob)${g}`), ...SECRET_EXCLUDES];
  const stat = git([...base, '--stat', ...spec], { cwd: root }).out.trim();
  let patch = git([...base, ...spec], { cwd: root }).out;
  let truncated = false;
  if (patch.length > MAX_DIFF_CHARS) {
    patch = patch.slice(0, MAX_DIFF_CHARS);
    truncated = true;
  }
  return { stat, patch, truncated };
}

// ------------------------------------------------------------ config/state

function configPath(root) {
  return path.join(root, '.tandem', 'config.json');
}

function loadConfig(root) {
  let cfg = { ...DEFAULT_CONFIG };
  try {
    cfg = { ...cfg, ...JSON.parse(fs.readFileSync(configPath(root), 'utf8')) };
  } catch {
    /* defaults */
  }
  if (!Array.isArray(cfg.uiFiles) || !cfg.uiFiles.length) cfg.uiFiles = DEFAULT_UI_FILES;
  if (process.env.TANDEM_AUTO_REVIEW === '0') cfg.autoReview = false;
  if (process.env.TANDEM_MODEL) cfg.model = process.env.TANDEM_MODEL;
  return cfg;
}

function dataDir() {
  const d = process.env.CLAUDE_PLUGIN_DATA || path.join(os.tmpdir(), 'tandem');
  fs.mkdirSync(path.join(d, 'sessions'), { recursive: true });
  return d;
}

function statePath(sessionId) {
  const safe = String(sessionId || 'default').replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(dataDir(), 'sessions', `${safe}.json`);
}

function readState(sessionId) {
  try {
    return JSON.parse(fs.readFileSync(statePath(sessionId), 'utf8'));
  } catch {
    return null;
  }
}

function writeState(sessionId, state) {
  fs.writeFileSync(statePath(sessionId), JSON.stringify(state, null, 2));
}

function readText(file, max = 20000) {
  try {
    const t = fs.readFileSync(file, 'utf8').trim();
    return t ? t.slice(0, max) : null;
  } catch {
    return null;
  }
}

const tandemPath = (root, ...p) => path.join(root, '.tandem', ...p);
const readDecisions = (root) => readText(tandemPath(root, 'decisions.md'));
const readBrief = (root) => readText(tandemPath(root, 'design.md'));
const readDesignerBrief = () => readText(DESIGNER_PATH, 40000) || '';

// .tandem/ holds the user's brief, decisions and concepts (worth committing) plus caches (ignored).
function ensureTandemDir(root) {
  fs.mkdirSync(tandemPath(root), { recursive: true });
  const gi = tandemPath(root, '.gitignore');
  if (!fs.existsSync(gi)) {
    fs.writeFileSync(gi, '# Tandem caches and local state: reference repos, app screenshots, the current design cycle\nrefs/\nshots/\ncycle.json\n');
  } else if (!/^cycle\.json\s*$/m.test(fs.readFileSync(gi, 'utf8'))) {
    fs.appendFileSync(gi, 'cycle.json\n');
  }
}

function readApproved(root) {
  try {
    const a = JSON.parse(fs.readFileSync(tandemPath(root, 'concepts', 'approved.json'), 'utf8'));
    const dir = tandemPath(root, 'concepts', a.id);
    if (!fs.existsSync(dir)) return null;
    const shots = ['desktop', 'phone'].map((l) => path.join(dir, `${l}.png`)).filter((p) => fs.existsSync(p));
    const html = path.join(dir, 'concept.html');
    return { id: a.id, dir, spec: readText(path.join(dir, 'spec.md'), 20000), shots, html: fs.existsSync(html) ? html : null };
  } catch {
    return null;
  }
}

// Everything Codex should see besides the diff: references, the running app, the approved concept.
async function gatherDesignContext(root, cfg, extraTexts = []) {
  const notes = [];
  const brief = readBrief(root);
  let refs = { repos: [], images: [], errors: [] };
  const refText = [brief, ...extraTexts].filter(Boolean).join('\n');
  if (/https?:\/\//.test(refText)) {
    ensureTandemDir(root);
    refs = prepareReferences([refText], {
      refsDir: tandemPath(root, 'refs'),
      shotsDir: tandemPath(root, 'shots'),
      exclude: [cfg.previewUrl],
    });
    notes.push(...refs.errors);
  }
  let appShots = [];
  if (cfg.previewUrl) {
    if (await isUp(cfg.previewUrl)) {
      ensureTandemDir(root);
      const r = captureSet(cfg.previewUrl, tandemPath(root, 'shots'), 'app-');
      appShots = r.shots;
      notes.push(...r.errors);
    } else {
      notes.push(`App not running at ${cfg.previewUrl}, so there are no app screenshots.`);
    }
  }
  return { brief, refs, appShots, approved: readApproved(root), notes };
}

function contextSections(ctx) {
  const parts = [];
  // The template's <!-- hints --> and examples are for the user, not content: Codex sees only what the user wrote.
  const brief = String(ctx.brief || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim();
  parts.push('## Project design brief (from the user)\n' + (brief || 'None yet.'));
  if (ctx.refs.repos.length) {
    parts.push(
      '## Reference repositories (local read-only copies; read their components, styles and tokens for inspiration)\n' +
        ctx.refs.repos.map((r) => `- ${r.url}\n  local copy: ${r.dir}${r.note ? `\n  user note: ${r.note}` : ''}`).join('\n')
    );
  }
  const images = [];
  if (ctx.appShots.length) images.push(...ctx.appShots.map((s) => `- running app, ${s.label}: ${path.basename(s.path)}`));
  if (ctx.approved?.shots.length) images.push(...ctx.approved.shots.map((p) => `- approved concept "${ctx.approved.id}", ${path.basename(p, '.png')}: ${path.basename(p)}`));
  if (ctx.refs.images.length) images.push(...ctx.refs.images.map((r) => `- reference website ${r.url}${r.note ? ` (user note: ${r.note})` : ''}: ${path.basename(r.path)}`));
  if (images.length) parts.push('## Attached images, in order\n' + images.join('\n'));
  if (ctx.approved?.spec) {
    parts.push(
      `## Approved design concept "${ctx.approved.id}" (spec)\n` +
        ctx.approved.spec +
        (ctx.approved.html ? `\n\nThe approved HTML mockup is at ${ctx.approved.html}. Read it to see the intended design.` : '')
    );
  }
  return parts;
}

function contextImages(ctx) {
  return [...ctx.appShots.map((s) => s.path), ...(ctx.approved?.shots || []), ...ctx.refs.images.map((r) => r.path)];
}

// ------------------------------------------------------------------- codex

// Design profile and curated guidance for this run. Resolved at use time from .tandem/design.md and the
// bundled registry, so Codex and Claude (via `tandem.mjs guidance`) always get the same text.
function guidanceSection(guidance) {
  return guidance?.text ? '# Design profile and curated guidance\n' + guidance.text : null;
}

function buildReviewPrompt({ requests, claudeReport, decisions, alreadyShown, diff, focus, ctx, guidance }) {
  const parts = [readDesignerBrief()];
  const g = guidanceSection(guidance);
  if (g) parts.push(g);
  parts.push(
    '# Your task now: UI/UX review\n' +
      "Claude just changed the UI. Review the user interface and user experience it produces, and report findings " +
      'to the user, who decides what Claude should change. You may read any file you need to understand how the ' +
      'UI renders, but do not modify anything.'
  );
  if (requests?.length) {
    parts.push('## What the user asked Claude for (most recent last)\n' + requests.map((r) => `- ${r}`).join('\n'));
  }
  if (focus) parts.push('## Review focus requested by the user\n' + focus);
  if (claudeReport) parts.push("## Claude's own summary of what it did (verify it against the files)\n" + claudeReport);
  parts.push(
    '## Design decisions the user has already made (respect these; do not argue against them)\n' +
      (decisions || 'None recorded.')
  );
  if (ctx) parts.push(...contextSections(ctx));
  if (alreadyShown?.length) {
    parts.push(
      '## Findings already shown to the user earlier in this session\n' +
        alreadyShown.map((t) => `- ${t}`).join('\n') +
        '\nDo not repeat these. The user has seen them and decided. Raise one again only if these changes made it clearly worse.'
    );
  }
  parts.push(
    '## UI changes to review (only UI files are shown)\n' +
      (diff.stat ? '```\n' + diff.stat + '\n```\n' : '') +
      '```diff\n' + diff.patch + '\n```' +
      (diff.truncated ? '\n(Diff truncated for length; read the changed files directly for the rest.)' : '') +
      '\n(Files that look like secrets, such as .env and *.key, are deliberately left out. Do not open them.)'
  );
  parts.push(
    [
      '## How to review',
      '- If screenshots of the running app are attached, judge what actually rendered. Otherwise picture it from the markup, styles and components.',
      '- If an approved design concept is attached, check that the build matches it. Call out meaningful deviations; ignore pixel-level differences.',
      '- First: does the UI deliver what the user asked for? Then look at:',
      '  - usability: clear hierarchy, obvious primary action, feedback, and empty, loading and error states',
      '  - accessibility: contrast, semantic elements, labels, focus order and visibility, keyboard use, alt text, touch-target size',
      '  - responsive: phone, tablet and desktop layouts, overflow, wrapping',
      '  - visual: spacing, alignment, typography, color, visual balance',
      '  - copy: labels, wording, tone, clarity',
      "  - consistency: with the rest of the app's existing UI patterns and design tokens",
      '- Never comment on code structure, naming, refactoring, performance, tests, security or architecture, even if you notice problems.',
      '- priority "high" is for: UI that is visibly broken or unusable, a serious accessibility barrier, a UI requirement from the request that is not met, or a major deviation from the approved concept. "medium" is for clear improvements. "low" is for polish and taste.',
      '- If curated design guidance is included above, you may name the guideline a finding comes from in its "detail". Every finding still needs a concrete effect on users; skip guideline gaps users would never notice.',
      '- Explain the user-facing benefit of each suggestion. Put concrete evidence (file, element, what the user would see) in "detail", and the main file in "file".',
      '- Keep it short: at most the 6 findings that matter most. An empty list is fine if the UI is good.',
    ].join('\n')
  );
  return parts.join('\n\n');
}

const FORMAT_BRIEF = {
  image:
    'Deliverable format: IMAGE. The user chose images. Tandem will render your HTML to static PNG screenshots at desktop ' +
    '(1440px) and phone (390px) widths, and the user and Claude will see ONLY those images, not the HTML. Treat the HTML as ' +
    'a static design comp: polished, with the key content in the first screen, and no interactivity needed. If you need to ' +
    'show several states, lay them out side by side or stacked so they appear in the images.',
  html:
    'Deliverable format: HTML MOCKUP. The user chose an HTML mockup. They will open it in a browser and click around; ' +
    'no screenshots will be taken. Make it a lightweight interactive prototype: working hover and focus states, and small ' +
    'inline scripts are fine where they show key interactions (tabs, toggles, open and close, form validation states). ' +
    'Make it responsive so it works when they resize the window.',
};

// Discover mode: each concept is a different positioning bet, with its own tone and palette.
function discoverSection(profile, count) {
  const reg = loadRegistry();
  const vocab = FLAVOR_NAMES().map((f) => `- ${f}: ${reg.flavors[f]}`).join('\n');
  const own = [...(profile.words ? [`"${profile.words}"`] : []), ...profile.flavors];
  return [
    '## Explore different directions (Discover mode)',
    count > 1
      ? `Give each of the ${count} concepts a clearly different positioning bet (for example "the calm, trustworthy utility" vs "the confident challenger"), ` +
        'each with its own brand tone and palette, so the user can compare and choose. Vary hierarchy, density and composition as well as color. ' +
        'Three takes on one palette, or three palettes on one layout, fail this.'
      : 'Make the concept take one clear, nameable positioning and aesthetic direction.',
    own.length
      ? `The user's direction so far: ${own.join('; ')}. Every concept must honor it and anything it rules out; vary how you interpret it.`
      : 'The user has not described a direction. Derive it yourself from the product definition and the market read below. Do not ask the user.',
    'Optional shorthand for naming a direction (not a menu to pick from; a direction can be none of these):\n' + vocab,
  ].join('\n');
}

// Brand tone and palette come from the product and the market it competes in, not from a default.
function brandSection() {
  return [
    '## Brand tone and palette: decide them from the product and its market',
    '- First, form a short positioning read: the product\'s category; the alternatives its users compare it with (name typical competitors or kinds of competitor from your own knowledge; you have no web access); the visual habits that category shares (colors, type, layouts that make its products look alike); and the position this product should own to be noticed and trusted by its audience.',
    '- From that read, choose each concept\'s brand tone (its voice and feel, in a phrase) and a palette that expresses it. Give the palette as named hex values with roles: background, surface, text, muted text, primary action, accent, and success/error where the UI needs them. Add dark-theme values when the product has a dark theme. Body text and actions must meet WCAG AA contrast.',
    '- Avoid the category\'s clichés. A palette that could belong to any competitor fails. Keep the existing palette only when the brief or request says to, or when the request is a small change that is not about the look.',
    '- The positioning read is internal reasoning for the user. Never put competitor names into the product\'s own copy unless the product definition already does.',
    '- If the user described the look and feel (in the request, the brief or recorded decisions), that wins: use the market read to sharpen it, never to override it.',
  ].join('\n');
}

// The previous design round, so another round moves on instead of repeating what the user already saw.
function lastRoundSection(root) {
  try {
    const last = JSON.parse(fs.readFileSync(tandemPath(root, 'concepts', 'last-round.json'), 'utf8'));
    if (!Array.isArray(last.concepts) || !last.concepts.length) return '';
    return [
      '## The previous design round (already shown to the user)',
      `Request: ${last.request}`,
      ...last.concepts.map((c) => `- ${c.name}: ${c.direction || ''}${c.tone ? `; tone: ${c.tone}` : ''}${c.palette ? `; palette: ${c.palette}` : ''}`),
      'If the new request is feedback on these (for example "none of these", "B but warmer"), follow it. Do not repeat a direction or palette from this round unless the user asks to keep it.',
    ].join('\n');
  } catch {
    return '';
  }
}

const paletteLine = (palette) =>
  (Array.isArray(palette) ? palette : [])
    .filter((p) => p && p.hex)
    .map((p) => `${oneLine(p.name)} ${String(p.hex).trim()}${p.role ? ` (${oneLine(p.role)})` : ''}`)
    .join(' · ');

// "Drastically improve", "redesign", "from scratch": the user wants a new structure, not a restyle.
const REDESIGN_RE =
  /\b(drastic(?:ally)?|radical(?:ly)?|redesign\w*|re-design\w*|from scratch|overhaul\w*|reimagin\w*|re-imagin\w*|rethink\w*|start over|completely new|totally new|brand[- ]new)\b/i;

function redesignSection() {
  return [
    '## The user asked for a redesign: the current layout is NOT a constraint',
    '- Keep the real content (copy, entries, links, images) and the brand assets (logo, brand colors, fonts) unless the design mode or flavors call for a new look.',
    '- Do not keep the current structure: rethink the section order, layout, grid, hierarchy, composition and navigation from first principles for this content and audience.',
    '- A result that a visitor would recognize as the current page with a bigger headline or new colors fails this request. Be bold.',
    '- In the rationale, say in one sentence what changed structurally compared to the current page.',
  ].join('\n');
}

function buildDesignPrompt({ request, count, format, decisions, ctx, guidance, product, lastRound }) {
  const parts = [readDesignerBrief()];
  const p = productSection(product);
  if (p) parts.push(p);
  const g = guidanceSection(guidance);
  if (g) parts.push(g);
  if (guidance?.profile.mode !== 'conform') parts.push(brandSection());
  if (guidance?.profile.mode === 'discover') parts.push(discoverSection(guidance.profile, count));
  if (lastRound) parts.push(lastRound);
  parts.push(
    '# Your task now: design concept\n' +
      `Design ${count === 1 ? 'one concept' : `${count} distinct alternative concepts`} for the request below. ` +
      'Claude will build whichever one the user approves, in this repository\'s real stack. You are in a read-only sandbox. ' +
      'Return the concept(s) as structured output; do not write files.'
  );
  parts.push(
    [
      '## Ground yourself in the current product first (before designing anything)',
      '- Find and read the page(s) the request is about: the route or entry file, the components it renders, the styles and design tokens, and the data or content files behind it. Look at screenshots of the running app if attached.',
      '- Keep the real content: names, headings, copy, project or product entries, links, images. Restyle and restructure it freely, but do not invent sample content where real content exists. Add new copy only where the design needs it, and mark it as proposed in the spec.',
      guidance?.profile.mode === 'conform'
        ? '- Keep the existing brand and tokens (palette, type, logo). A request for something "more visually interesting" is a redesign of the real page, not a new site.'
        : '- Keep the logo and the real content. Palette and type follow the brand tone you chose above; keep the existing ones only when the request or brief says so, or when the request is a small change that is not about the look. A request for something "more visually interesting" is a redesign of the real page, not a new site.',
      '- To show the project\'s real images in your HTML, reference them by relative path. The HTML is saved at .tandem/concepts/<id>/concept.html, so the repo file public/img/a.png is ../../../public/img/a.png. No other network or absolute paths.',
      '- In the summary, name the files you based the design on. If you could not read the project, say so plainly at the start of the summary.',
    ].join('\n')
  );
  parts.push('## Design request from the user\n' + request);
  if (REDESIGN_RE.test(request)) parts.push(redesignSection());
  parts.push('## ' + FORMAT_BRIEF[format]);
  parts.push('## Design decisions the user has already made (respect these)\n' + (decisions || 'None recorded.'));
  parts.push(...contextSections(ctx));
  parts.push(
    [
      '## What to return for each concept',
      '- name: a short, descriptive name (e.g. "Split view with sticky summary").',
      '- rationale: 2-4 sentences on why this design serves the user and the request, and its main tradeoff.',
      '- direction: the concept\'s positioning and aesthetic direction in a few words (e.g. "the calm, trustworthy utility; warm minimal").',
      '- tone: the brand tone in one phrase (e.g. "plain-spoken and quietly confident").',
      '- palette: the concept\'s colors as {name, hex, role}, 4-8 entries (e.g. {"name":"Ink","hex":"#14161A","role":"text"}). Use exactly these colors in the html.',
      '- spec: a buildable Markdown design spec for Claude. Cover layout and hierarchy, components, all relevant states ' +
        '(empty, loading, error, success), responsive behavior (phone and desktop), interactions, accessibility notes, ' +
        'exact copy, and design tokens (colors, spacing, type, radius). Reuse existing tokens and components by name where they exist.',
      '- html: one complete, self-contained HTML document, following the mockup rules above and the deliverable format.',
      count > 1 ? '- Make the alternatives meaningfully different approaches, not color swaps.' : '',
      '- summary: one or two sentences introducing the concept(s) to the user.',
      guidance?.profile.mode === 'conform'
        ? '- positioning: one sentence on how the existing brand positions the product.'
        : '- positioning: your market read for the user in 2-3 plain sentences: the category, how its competitors tend to look, and the position these concepts take.',
    ].filter(Boolean).join('\n')
  );
  return parts.join('\n\n');
}

function quoteArg(s) {
  return `"${String(s).replace(/"/g, '\\"')}"`;
}

// Runs `codex exec` read-only with a JSON output schema and optional images.
// Resolves { ok, data, usage } (data = parsed JSON) or { ok:false, error, usage }.
function runCodex({ root, prompt, model, schemaPath = SCHEMA_PATH, images = [] }) {
  return new Promise((resolve) => {
    const outFile = path.join(os.tmpdir(), `tandem-review-${process.pid}-${Date.now()}.json`);
    const codexCmd = process.env.TANDEM_CODEX_CMD || 'codex';
    const args = [
      'exec',
      '--sandbox', 'read-only',
      '--ephemeral',
      '--skip-git-repo-check',
      '--color', 'never',
      '--json', // JSONL events on stdout, including token usage
      '-C', root,
      '--output-schema', schemaPath,
      '-o', outFile,
    ];
    // On Windows, `codex exec` rejects every shell command ("blocked by policy") unless its Windows sandbox
    // is on, so Codex couldn't read a single project file. The unelevated sandbox allows reads and still
    // denies writes. (A bare TOML word is taken as a literal string, so no quotes are needed on the command line.)
    if (process.platform === 'win32') args.push('-c', 'windows.sandbox=unelevated');
    if (model) args.push('-m', model);
    // `--image=<path>` (one value each) so the variadic -i flag can't swallow the trailing "-".
    for (const img of images) args.push(`--image=${img}`);
    args.push('-'); // prompt on stdin
    // shell:true so `codex` resolves to codex.cmd on Windows. Only fixed flags and paths are on the
    // command line; the prompt (which contains user and agent text) goes through stdin.
    const cmdline = `${codexCmd} ${args.map(quoteArg).join(' ')}`;
    const child = spawn(cmdline, { cwd: root, shell: true, windowsHide: true });
    let stderr = '';
    let stdout = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fs.rmSync(outFile, { force: true });
      resolve(result);
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish({ ok: false, error: `Codex timed out after ${Math.round(CODEX_TIMEOUT_MS / 1000)}s`, usage: null });
    }, CODEX_TIMEOUT_MS);
    child.stdout.on('data', (d) => {
      stdout += d;
      if (stdout.length > 8_000_000) stdout = stdout.slice(-8_000_000);
    });
    child.stderr.on('data', (d) => {
      stderr += d;
      if (stderr.length > 20000) stderr = stderr.slice(-20000);
    });
    child.on('error', (e) => finish({ ok: false, error: `Could not start Codex: ${e.message}`, usage: null }));
    child.on('close', (code) => {
      const { usage, lastMessage, commandsOk } = parseCodexEvents(stdout);
      // Codex's sandbox refused its commands and none succeeded: it worked from the prompt alone.
      const readBlocked = !commandsOk && /blocked by policy|exec_command failed/i.test(stderr + stdout);
      let raw = '';
      try {
        raw = fs.readFileSync(outFile, 'utf8');
      } catch {
        /* missing */
      }
      if (!raw.trim()) raw = lastMessage; // fall back to the final agent message in the event stream
      if (code !== 0 || !raw.trim()) {
        return finish({ ok: false, error: summarizeCodexError(stderr + '\n' + stdout.slice(-4000), code), usage, readBlocked });
      }
      try {
        finish({ ok: true, data: JSON.parse(raw), usage, readBlocked });
      } catch (e) {
        finish({ ok: false, error: `Codex returned unreadable output (${e.message})`, usage });
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
}

function killTree(child) {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    /* ignore */
  }
}

function summarizeCodexError(output, code) {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const errLine = [...lines].reverse().find((l) => /error/i.test(l)) || lines[lines.length - 1] || '';
  let msg = errLine.replace(/^\S+Z\s+ERROR\s+\S+:\s*/, '').replace(/^ERROR:\s*/, '');
  if (/refresh|sign in|log ?in|unauthori[sz]ed|401/i.test(output)) {
    msg = 'Codex is not signed in (or the sign-in expired). Run `codex login` in a terminal.';
  } else if (/not recognized|command not found|ENOENT/i.test(output)) {
    msg = 'Codex CLI not found. Install it with `npm i -g @openai/codex`.';
  }
  if (msg.length > 300) msg = msg.slice(0, 300) + '…';
  return `Codex exited with code ${code}${msg ? `: ${msg}` : ''}`;
}

const PRIORITIES = ['high', 'medium', 'low'];

function normalizeReview(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.findings)) throw new Error('missing findings');
  const findings = r.findings
    .filter((f) => f && typeof f.title === 'string')
    .map((f) => ({
      priority: PRIORITIES.includes(f.priority) ? f.priority : 'medium',
      category: String(f.category || 'usability'),
      title: f.title,
      detail: String(f.detail || ''),
      file: String(f.file || ''),
      recommendation: String(f.recommendation || ''),
    }))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
  return { summary: String(r.summary || ''), findings };
}

// Turns runCodex's raw result into { ok, review } using the review schema.
function asReview(result) {
  if (!result.ok) return result;
  try {
    return { ...result, review: normalizeReview(result.data) };
  } catch (e) {
    return { ok: false, error: `Codex returned an unreadable review (${e.message})`, usage: result.usage };
  }
}

// ------------------------------------------------------------- token usage

// Sums usage from `codex exec --json` turn.completed events. As in the OpenAI API, cached input is a
// subset of input tokens and reasoning tokens are a subset of output tokens.
function parseCodexEvents(stdout) {
  const usage = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };
  let sawUsage = false;
  let lastMessage = '';
  let commandsOk = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === 'turn.completed' && ev.usage) {
      sawUsage = true;
      usage.input += Number(ev.usage.input_tokens) || 0;
      usage.cachedInput += Number(ev.usage.cached_input_tokens) || 0;
      usage.output += Number(ev.usage.output_tokens) || 0;
      usage.reasoning += Number(ev.usage.reasoning_output_tokens) || 0;
    } else if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && typeof ev.item.text === 'string') {
      lastMessage = ev.item.text;
    } else if (ev.type === 'item.completed' && ev.item?.type === 'command_execution' && ev.item.exit_code === 0) {
      commandsOk++;
    }
  }
  return { usage: sawUsage ? usage : null, lastMessage, commandsOk };
}

function loadPrices() {
  try {
    return JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8'));
  } catch {
    return { default: '', models: {} };
  }
}

// Estimated USD at API rates, or null if no price is known for the model.
// The prices.json entry a run is priced as.
function pricedAs(cfg) {
  return cfg.priceModel || cfg.model || loadPrices().default || '';
}

function estimateCost(usage, cfg) {
  if (!usage) return null;
  const prices = loadPrices();
  const name = pricedAs(cfg);
  const p = prices.models?.[name];
  if (!p) return null;
  const uncached = Math.max(0, usage.input - usage.cachedInput);
  return (uncached * p.input + usage.cachedInput * p.cachedInput + usage.output * p.output) / 1e6;
}

function addUsage(a, b) {
  if (!b) return a;
  const base = a || { input: 0, cachedInput: 0, output: 0, reasoning: 0 };
  return {
    input: base.input + b.input,
    cachedInput: base.cachedInput + b.cachedInput,
    output: base.output + b.output,
    reasoning: base.reasoning + b.reasoning,
  };
}

function fmtTokens(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

function fmtCost(c) {
  if (c == null) return 'cost unknown (no price for this model)';
  return `≈$${c < 0.01 ? c.toFixed(3) : c.toFixed(2)} at API rates`;
}

function fmtUsage(usage, cost) {
  if (!usage) return 'token usage not reported';
  return `${fmtTokens(usage.input)} in (${fmtTokens(usage.cachedInput)} cached) + ${fmtTokens(usage.output)} out · ${fmtCost(cost)}`;
}

function logUsage(entry) {
  try {
    fs.appendFileSync(path.join(dataDir(), 'usage.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch {
    /* best effort */
  }
}

// Per-project cost ledger in .tandem/costs.csv (opens in a spreadsheet): one row per Codex run, and one per
// Claude turn inside a design cycle. 'agent' and 'cycle' were added later, at the end, so older ledgers keep
// working: their header is upgraded in place and their old rows just leave those fields blank.
const LEDGER_FILE = 'costs.csv';
const LEDGER_COLUMNS = [
  'date', 'run', 'status', 'outputs', 'model', 'priced_as',
  'input_tokens', 'cached_input_tokens', 'output_tokens', 'est_cost_usd', 'request', 'agent', 'cycle',
];
const AGENTS = ['codex', 'claude'];

function csvField(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const fmtUsd = (cost) => (cost == null ? '' : cost.toFixed(4));

// Writes the header to a new ledger, or upgrades an older ledger's header to the current columns.
function ensureLedgerHeader(file) {
  const header = LEDGER_COLUMNS.join(',');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, header + '\n');
    return;
  }
  const text = fs.readFileSync(file, 'utf8');
  const nl = text.indexOf('\n');
  const first = (nl < 0 ? text : text.slice(0, nl)).replace(/\r$/, '');
  if (first !== header && header.startsWith(first + ',')) fs.writeFileSync(file, header + (nl < 0 ? '\n' : text.slice(nl)));
}

// Records one run (a Codex run, or a Claude turn in a design cycle) in the global usage log, the project's
// ledger and, when it belongs to a design cycle, that cycle's running totals. Never throws.
function recordRun({ root, kind, session, ok, usage, cost, cfg, outputs = [], request = '', agent = 'codex', cycle = '', model = '', priced = '', status = '' }) {
  logUsage({ kind, agent, session, root, ok, usage, costUsd: cost, cycle: cycle || undefined });
  if (!root || (!ok && !usage && !status)) return; // nothing spent, nothing to record
  try {
    ensureTandemDir(root);
    const file = tandemPath(root, LEDGER_FILE);
    const row = {
      date: new Date().toISOString(),
      run: kind,
      status: status || (ok ? 'ok' : 'failed'),
      outputs: outputs.join(' '),
      model: model || cfg.model || 'codex default',
      priced_as: priced || pricedAs(cfg),
      input_tokens: usage?.input ?? '',
      cached_input_tokens: usage?.cachedInput ?? '',
      output_tokens: usage?.output ?? '',
      est_cost_usd: fmtUsd(cost),
      request: String(request).replace(/\s+/g, ' ').trim().slice(0, 200),
      agent,
      cycle,
    };
    ensureLedgerHeader(file);
    fs.appendFileSync(file, LEDGER_COLUMNS.map((c) => csvField(row[c])).join(',') + '\n');
  } catch {
    /* best effort: a ledger problem must never break a run */
  }
  if (cycle) addToCycle(root, cycle, agent, usage, cost, !!status);
}

// ---------------------------------------------------------------- design cycles
// A design cycle groups every step of one design, from the first /tandem:design run until the user approves
// a concept (or starts over), so each step can show what the design has cost so far, per agent.
// .tandem/cycle.json holds the current cycle and its running totals. It is local state, ignored by git;
// the ledger's 'cycle' column is the lasting record.

const CYCLE_FILE = 'cycle.json';

function readCycle(root) {
  try {
    const c = JSON.parse(fs.readFileSync(tandemPath(root, CYCLE_FILE), 'utf8'));
    return c && c.id && c.status === 'active' ? c : null;
  } catch {
    return null;
  }
}

function writeCycle(root, c) {
  try {
    ensureTandemDir(root);
    fs.writeFileSync(tandemPath(root, CYCLE_FILE), JSON.stringify(c, null, 2) + '\n');
  } catch {
    /* best effort */
  }
}

function emptyTotals() {
  return Object.fromEntries(AGENTS.map((a) => [a, { runs: 0, usage: null, cost: 0, costUnknown: false }]));
}

function startCycle(root) {
  const now = new Date();
  const id = 'c-' + now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const c = { id, status: 'active', startedAt: now.toISOString(), totals: emptyTotals() };
  writeCycle(root, c);
  return c;
}

function addToCycle(root, id, agent, usage, cost, unknown = false) {
  const c = readCycle(root);
  if (!c || c.id !== id) return;
  c.totals = { ...emptyTotals(), ...(c.totals || {}) };
  const t = c.totals[agent] || (c.totals[agent] = { runs: 0, usage: null, cost: 0, costUnknown: false });
  t.runs += 1;
  t.usage = addUsage(t.usage, usage);
  if ((usage || unknown) && cost == null) t.costUnknown = true;
  t.cost += cost || 0;
  writeCycle(root, c);
}

function endCycle(root) {
  const c = readCycle(root);
  if (!c) return null;
  c.status = 'closed';
  c.endedAt = new Date().toISOString();
  writeCycle(root, c);
  return c;
}

const fmtUsdShort = (c) => (c < 0.01 ? `$${c.toFixed(3)}` : `$${c.toFixed(2)}`);

// "Codex $0.17 · Claude $0.06 · total $0.23". Claude's share covers turns that have ended; the current
// turn is added when it ends.
function cycleTotalsLine(c) {
  if (!c) return '';
  const t = { ...emptyTotals(), ...(c.totals || {}) };
  const part = (a, label) => {
    const x = t[a];
    if (!x.runs) return `${label} $0.00`;
    return `${label} ${fmtUsdShort(x.cost)}${x.costUnknown ? ' + unpriced' : ''}`;
  };
  const total = AGENTS.reduce((s, a) => s + (t[a].cost || 0), 0);
  const unknown = AGENTS.some((a) => t[a].costUnknown);
  return `${part('codex', 'Codex')} · ${part('claude', 'Claude')} · total ${fmtUsdShort(total)}${unknown ? ' + unpriced' : ''}`;
}

function cycleCommand(argv) {
  const root = repoRoot(process.cwd()) || process.cwd();
  const sub = (argv[0] || 'status').toLowerCase();
  if (sub === 'new') {
    const prev = endCycle(root);
    const c = startCycle(root);
    return {
      text: `Tandem: started design cycle ${c.id}.` + (prev ? ` Closed ${prev.id} (${cycleTotalsLine(prev)}).` : ''),
      code: 0,
    };
  }
  if (sub === 'end') {
    const c = endCycle(root);
    return { text: c ? `Tandem: closed design cycle ${c.id}: ${cycleTotalsLine(c)}.` : 'Tandem: no design cycle is active.', code: 0 };
  }
  if (sub === 'status') {
    const c = readCycle(root);
    return {
      text: c
        ? `Tandem: design cycle ${c.id} (since ${c.startedAt.slice(0, 16).replace('T', ' ')} UTC). So far: ${cycleTotalsLine(c)}. Estimated at API rates.`
        : 'Tandem: no design cycle is active. One starts with the next /tandem:design run.',
      code: 0,
    };
  }
  return { text: 'usage: tandem.mjs cycle [status|new|end]', code: 2 };
}

// Claude's tokens for the turn that just ended, recorded when a design cycle is active. Claude's work
// outside design cycles (building, reviews, unrelated tasks) is not charged to a design.
function recordClaudeTurn(input, state) {
  const file = input.transcript_path || state.transcriptPath;
  if (!file || !state.root) return;
  const from = state.transcriptOffset ?? null;
  const size = transcriptSize(file);
  state.transcriptPath = file;
  state.transcriptOffset = size; // a second Stop in the same turn must not count these tokens again
  const cycle = readCycle(state.root);
  if (!cycle || from == null || size == null || size <= from) return;
  const cfg = loadConfig(state.root);
  const read = readClaudeUsage(file, from);
  if (read && !read.groups.length) return; // no Claude responses this turn (e.g. interrupted)
  const summary = summarizeClaudeUsage(read, loadPrices().claude);
  if (!summary) {
    recordRun({
      root: state.root, kind: 'claude-turn', agent: 'claude', cycle: cycle.id, session: input.session_id, ok: false,
      usage: null, cost: null, cfg, model: 'Claude cost unavailable', priced: '', status: 'unavailable',
      request: state.recentPrompts?.[state.recentPrompts.length - 1] || '',
    });
    return;
  }
  const models = summary.models.join(' + ');
  recordRun({
    root: state.root, kind: 'claude-turn', agent: 'claude', cycle: cycle.id, session: input.session_id, ok: true,
    usage: summary.usage, cost: summary.cost, cfg, model: models, priced: models,
    request: state.recentPrompts?.[state.recentPrompts.length - 1] || '',
  });
}

// ---------------------------------------------------------------- formatting

function formatFinding(f, i) {
  const loc = f.file ? ` (${f.file})` : '';
  let s = `${i + 1}. [${f.priority} · ${f.category}] ${f.title}${loc}`;
  if (f.detail) s += `\n   ${f.detail.replace(/\n/g, '\n   ')}`;
  if (f.recommendation) s += `\n   → ${f.recommendation.replace(/\n/g, '\n   ')}`;
  return s;
}

// The review as shown to the user.
function formatForUser(review, spend) {
  const n = review.findings.length;
  if (!n) {
    return `Tandem: Codex reviewed the UI/UX and has no suggestions.${review.summary ? ` ${review.summary}` : ''}\n${spend}`;
  }
  const high = review.findings.filter((f) => f.priority === 'high').length;
  let s = `Tandem: Codex UI/UX review: ${n} suggestion${n === 1 ? '' : 's'}${high ? ` (${high} high priority)` : ''}\n`;
  if (review.summary) s += `${review.summary}\n`;
  s += '\n' + review.findings.map(formatFinding).join('\n') + '\n';
  s += '\nYou decide. Tell Claude what you want, e.g. "apply 1 and 3", "do all the high ones" or "skip". ';
  s += 'Claude sees these findings with your next message.\n';
  return s + spend;
}

// The same findings as context for Claude on the user's next message.
function formatForClaude(review) {
  return [
    'Tandem context: after your previous turn, Codex (OpenAI) independently reviewed the UI/UX of your changes,',
    'and the user was shown the numbered findings below. The user decides what to act on.',
    "Do not apply any of these unless the user's message asks you to (for example \"apply 2\" or \"do the high-priority ones\").",
    'If the user refers to findings by number, these are the numbers they mean. If the user records a design decision,',
    'you may add it to .tandem/decisions.md (date, decision, rationale) so future Codex reviews respect it.',
    'Follow the tandem:developer skill ground rules.',
    '',
    ...(review.summary ? [`Codex summary: ${review.summary}`, ''] : []),
    review.findings.map(formatFinding).join('\n'),
  ].join('\n');
}

function rememberShown(state, review) {
  const titles = review.findings.map((f) => f.title);
  state.shownFindings = [...(state.shownFindings || []), ...titles].slice(-MAX_SHOWN_FINDINGS);
  state.lastReview = review.findings.length ? review : null;
  state.lastReviewDelivered = false;
}

function saveLastReview(review, extra) {
  try {
    fs.writeFileSync(
      path.join(dataDir(), 'last-review.json'),
      JSON.stringify({ at: new Date().toISOString(), ...extra, review }, null, 2)
    );
  } catch {
    /* best effort */
  }
}

// ---------------------------------------------------------------- commands

async function hookPrompt(input) {
  const cwd = input.cwd || process.cwd();
  const snap = snapshot(cwd);
  if (!snap) return null; // not a git repo: Tandem stays out of the way
  const prev = readState(input.session_id) || {};
  const prompt = String(input.prompt || '').trim();
  const isTandemCommand = /^\/tandem:/i.test(prompt);
  let recent = prev.recentPrompts || [];
  if (prompt && !isTandemCommand) recent = [...recent, prompt.slice(0, 4000)].slice(-MAX_RECENT_PROMPTS);

  // Hand Claude the findings the user was just shown, once, so "apply 2" makes sense to it.
  let context = null;
  if (prev.lastReview && !prev.lastReviewDelivered) context = formatForClaude(prev.lastReview);

  writeState(input.session_id, {
    ...prev,
    root: snap.root,
    baseTree: snap.tree,
    recentPrompts: recent,
    lastReviewedTree: null,
    lastReviewDelivered: true,
    // Where this turn starts in the transcript, so the Stop hook can count Claude's tokens for the turn.
    transcriptPath: input.transcript_path || prev.transcriptPath || null,
    transcriptOffset: transcriptSize(input.transcript_path),
  });
  if (!context) return null; // print nothing
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } };
}

async function hookStop(input) {
  const state = readState(input.session_id);
  if (!state?.root) return null;
  try {
    recordClaudeTurn(input, state);
  } catch {
    /* cost tracking must never stop a review */
  }
  writeState(input.session_id, state);
  const cfg = loadConfig(state.root);
  if (!cfg.autoReview) return null;
  const snap = snapshot(state.root);
  if (!snap) return null;
  if (snap.tree === state.baseTree) return null; // nothing changed this turn
  if (snap.tree === state.lastReviewedTree) return null; // already reviewed exactly this state

  const diff = diffTrees(state.root, state.baseTree, snap.tree, cfg.uiFiles);
  state.lastReviewedTree = snap.tree;
  if (!diff.patch.trim()) {
    writeState(input.session_id, state); // no UI files changed: nothing for Codex to review
    return null;
  }

  const ctx = await gatherDesignContext(state.root, cfg, state.recentPrompts);
  ctx.guidance = reviewGuidance(ctx, diff, state.recentPrompts);
  const prompt = buildReviewPrompt({
    requests: state.recentPrompts,
    claudeReport: String(input.last_assistant_message || '').slice(0, 8000),
    decisions: readDecisions(state.root),
    alreadyShown: state.shownFindings,
    diff,
    ctx,
    guidance: ctx.guidance,
  });
  const result = asReview(await runCodex({ root: state.root, prompt, model: cfg.model, images: contextImages(ctx) }));
  const cost = estimateCost(result.usage, cfg);
  recordRun({
    root: state.root, kind: 'review-auto', session: input.session_id, ok: result.ok, usage: result.usage, cost, cfg,
    request: state.recentPrompts?.[state.recentPrompts.length - 1] || '',
  });
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx) + readNote(result);

  if (!result.ok) {
    writeState(input.session_id, state);
    return { systemMessage: `Tandem: Codex UI review did not run. ${result.error}` + (result.usage ? ` ${spend}` : '') };
  }
  rememberShown(state, result.review);
  writeState(input.session_id, state);
  saveLastReview(result.review, { kind: 'auto', session: input.session_id, root: state.root });
  return { systemMessage: formatForUser(result.review, spend) };
}

// Says so plainly when Codex couldn't read the project, so nobody mistakes its output for a grounded one.
function readNote(result) {
  return result.readBlocked
    ? ' WARNING: Codex could not read any project files (its sandbox blocked every command), so this is not based on your actual code or content.'
    : '';
}

function reviewGuidance(ctx, diff, texts = []) {
  return guidanceFor(ctx.brief, { task: 'review', workText: [diff.patch, ...texts].join('\n'), approved: !!ctx.approved });
}

// One line telling the user what Codex looked at besides the diff, plus any problems gathering it.
function contextNote(ctx) {
  const saw = [];
  if (ctx.appShots.length) saw.push('app screenshots');
  if (ctx.approved) saw.push(`approved concept ${ctx.approved.id}`);
  if (ctx.refs.repos.length || ctx.refs.images.length) saw.push(`${ctx.refs.repos.length + ctx.refs.images.length} reference(s)`);
  const g = ctx.guidance;
  if (g?.profile.mode) saw.push(`${g.profile.mode} mode`);
  if (g?.sel.selected.length) saw.push(`design guidance (${g.sel.selected.map((s) => s.skill.id).join(', ')})`);
  let s = saw.length ? ` Codex also saw: ${saw.join(', ')}.` : '';
  if (ctx.notes.length) s += ` Note: ${ctx.notes.join(' ')}`;
  return s;
}

async function manualReview(argv) {
  const fi = argv.indexOf('--focus');
  const focus = fi >= 0 ? argv.slice(fi + 1).join(' ').trim() : '';
  const root = repoRoot(process.cwd());
  if (!root) return { text: 'Tandem: this folder is not inside a git repository, so there are no changes to review.', code: 1 };
  const snap = snapshot(root);
  if (!snap) return { text: 'Tandem: could not snapshot the working tree.', code: 1 };
  const cfg = loadConfig(root);
  const diff = diffTrees(root, headTree(root), snap.tree, cfg.uiFiles);
  if (!diff.patch.trim()) return { text: 'Tandem: there are no uncommitted UI changes to review.', code: 0 };
  const ctx = await gatherDesignContext(root, cfg, [focus]);
  ctx.guidance = reviewGuidance(ctx, diff, [focus]);
  const prompt = buildReviewPrompt({
    requests: [],
    claudeReport: '',
    decisions: readDecisions(root),
    alreadyShown: [],
    diff,
    focus: focus || 'Review the UI/UX of all uncommitted UI changes in this repository.',
    ctx,
    guidance: ctx.guidance,
  });
  const result = asReview(await runCodex({ root, prompt, model: cfg.model, images: contextImages(ctx) }));
  const cost = estimateCost(result.usage, cfg);
  recordRun({ root, kind: 'review-manual', ok: result.ok, usage: result.usage, cost, cfg, request: focus });
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx) + readNote(result);
  if (!result.ok) return { text: `Tandem: Codex UI review did not run. ${result.error}` + (result.usage ? `\n${spend}` : ''), code: 1 };
  saveLastReview(result.review, { kind: 'manual', root });
  return { text: formatForUser(result.review, spend), code: 0 };
}

// ------------------------------------------------------------------ design

const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').replace(/_/g, ' ').trim().slice(0, 120);

const slugify = (s) =>
  String(s).toLowerCase().replace(/https?:\/\/\S+/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'concept';

// The number of concepts the request asks for, or null if it doesn't say.
function parseCount(request) {
  const words = { one: 1, two: 2, three: 3, single: 1 };
  const m = request.match(
    /\b(\d|one|two|three|single)\s+(?:different\s+|distinct\s+)?(?:options?|concepts?|alternatives?|variations?|versions?|designs?|directions?)\b/i
  );
  if (!m) return null;
  const n = words[m[1].toLowerCase()] || Number(m[1]);
  return Math.min(Math.max(n, 1), 3);
}

// Only explicit phrasing counts, so "a profile page with an image upload" doesn't pick a format.
//   image: "as an image", "as images", "as a png", "as a picture", "image mockup", "image only", "static comp"
//   html:  "as html", "as an html mockup", "html mockup", "clickable mockup", "interactive prototype", "as a prototype"
function formatFromText(text) {
  const t = text.toLowerCase();
  const img =
    /\b(as|in)\s+(an?\s+)?(image|images|png|pngs|picture|pictures|static comp)\b/.test(t) ||
    /\bimage[- ](only|mockup|mockups|comp|comps)\b/.test(t) ||
    /\bstatic comp\b/.test(t);
  const html =
    /\b(as|in)\s+(an?\s+)?(html|clickable|interactive|prototype)\b/.test(t) ||
    /\bhtml[- ](only|mockup|mockups|prototype)\b/.test(t) ||
    /\b(clickable|interactive)\s+(mockup|mockups|prototype)\b/.test(t);
  if (img && !html) return 'image';
  if (html && !img) return 'html';
  return null;
}

const DISCOVER_COUNT = 3;
const DEFAULT_FORMAT = 'image';

async function design(argv) {
  const args = [...argv];
  let format = '';
  const fi = args.indexOf('--format');
  if (fi >= 0) [, format] = args.splice(fi, 2);
  // --no-profile: the user chose to skip the profile questions for this run (keeps the current look, one concept).
  const npi = args.indexOf('--no-profile');
  const skipProfile = npi >= 0;
  if (skipProfile) args.splice(npi, 1);
  const request = (args.join(' ').trim() || readStdin()).trim();
  if (!request) return { text: 'Tandem: tell Codex what to design, e.g. /tandem:design a pricing page with 3 tiers', code: 1 };
  const root = repoRoot(process.cwd()) || process.cwd();
  const cfg = loadConfig(root);
  // Tandem never asks before a design run: images unless the request or config says otherwise, and with no
  // profile set, Discover mode, where Codex derives the brand tone and palette from the product and its market.
  format = (format || formatFromText(request) || cfg.designFormat || DEFAULT_FORMAT).toLowerCase();
  if (!DESIGN_FORMATS.includes(format)) return { text: `Tandem: unknown format "${format}". Use image or html.`, code: 1 };
  ensureTandemDir(root);
  // Every step of one design is costed together, until the user approves a concept or starts a new cycle.
  const cycle = readCycle(root) || startCycle(root);
  const soFar = () => `This design so far (cycle ${cycle.id}): ${cycleTotalsLine(readCycle(root))}. Estimated at API rates.`;
  const ctx = await gatherDesignContext(root, cfg, [request]);
  ctx.approved = null; // a new design shouldn't be anchored to the previously approved concept
  // --no-profile: keep the current look this once (one concept, no default direction).
  ctx.guidance = guidanceFor(ctx.brief, { task: 'design', workText: request, defaultMode: skipProfile ? '' : 'discover' });
  const product = await readProductDefinition(root, cfg, { previewUp: !!cfg.previewUrl && (await isUp(cfg.previewUrl)) });
  ctx.product = product;
  // Discover mode explores 3 directions unless the request says how many.
  const discover = ctx.guidance.profile.mode === 'discover';
  const count = parseCount(request) ?? (discover ? DISCOVER_COUNT : 1);
  const prompt = buildDesignPrompt({
    request,
    count,
    format,
    decisions: readDecisions(root),
    ctx,
    guidance: ctx.guidance,
    product,
    lastRound: lastRoundSection(root),
  });
  const result = await runCodex({ root, prompt, model: cfg.model, schemaPath: DESIGN_SCHEMA_PATH, images: contextImages(ctx) });
  const cost = estimateCost(result.usage, cfg);
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx) + readNote(result);
  const record = (ok, outputs) => recordRun({ root, kind: 'design', ok, usage: result.usage, cost, cfg, outputs, request, cycle: cycle.id });
  if (!result.ok) {
    record(false, []);
    return { text: `Tandem: Codex design did not run. ${result.error}` + (result.usage ? `\n${spend}\n${soFar()}` : ''), code: 1 };
  }

  const concepts = (Array.isArray(result.data?.concepts) ? result.data.concepts : [])
    .filter((c) => c && typeof c.html === 'string' && c.html.trim())
    .slice(0, count);
  if (!concepts.length) {
    record(false, []);
    return { text: `Tandem: Codex returned no usable design concept.\n${spend}\n${soFar()}`, code: 1 };
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${stamp}-${slugify(request)}`;
  const kind = format === 'image' ? 'image' : 'HTML mockup';
  const out = [`Tandem: Codex design ${concepts.length === 1 ? 'concept' : 'concepts'} (${kind}) for: ${request}`];
  if (discover && parseCount(request) == null) {
    out.push(`Discover mode: ${count} different directions. Say "1 option" in the request for a single concept.`);
  }
  out.push(productGlimpse(product).split('\n')[0]);
  if (result.data.summary) out.push(String(result.data.summary));
  if (result.data.positioning) out.push(`Market read: ${String(result.data.positioning).trim()}`);
  const round = [];
  const ids = [];
  concepts.forEach((c, i) => {
    const letter = String.fromCharCode(65 + i);
    let id = `${base}-${letter.toLowerCase()}`;
    for (let n = 2; fs.existsSync(tandemPath(root, 'concepts', id)); n++) id = `${base}-${letter.toLowerCase()}${n}`;
    const dir = tandemPath(root, 'concepts', id);
    fs.mkdirSync(dir, { recursive: true });
    const direction = oneLine(c.direction);
    const tone = oneLine(c.tone);
    const palette = paletteLine(c.palette);
    fs.writeFileSync(
      path.join(dir, 'spec.md'),
      `# ${c.name || `Concept ${letter}`}\n\n_Request: ${request}_  \n_Format: ${kind}_` +
        (direction ? `  \n_Direction: ${direction}_` : '') +
        (tone ? `  \n_Tone: ${tone}_` : '') +
        (palette ? `  \n_Palette: ${palette}_` : '') +
        (result.data.positioning ? `\n\n## Market read\n\n${String(result.data.positioning).trim()}` : '') +
        `\n\n## Rationale\n\n${c.rationale || ''}\n\n## Spec\n\n${c.spec || ''}\n`
    );
    round.push({ name: c.name || `Concept ${letter}`, direction, tone, palette });
    const rel = (p) => path.relative(root, p).split(path.sep).join('/');
    const lines = [
      `\nConcept ${letter}: ${c.name || 'Untitled'}  [id: ${id}]`,
      direction ? `Direction: ${direction}` : '',
      tone ? `Tone: ${tone}` : '',
      palette ? `Palette: ${palette}` : '',
      c.rationale || '',
    ];
    const html = path.join(dir, 'concept.html');
    fs.writeFileSync(html, c.html);
    if (format === 'image') {
      // Render the comp to images, then discard the HTML: the user asked for images only.
      const shots = captureSet(html, dir, '');
      if (shots.shots.length) {
        fs.rmSync(html, { force: true });
        lines.push(`- Images: ${shots.shots.map((s) => rel(s.path)).join(', ')}`);
      } else {
        // Don't lose the design if rendering failed: keep the HTML and say so.
        lines.push(`- Images: could not be rendered (${shots.errors.join(' ')}). The design was kept as HTML instead: ${rel(html)}`);
      }
    } else {
      lines.push(`- HTML mockup (open in a browser): ${rel(html)}`);
    }
    lines.push(`- Spec: ${rel(path.join(dir, 'spec.md'))}`);
    ids.push(id);
    out.push(lines.filter(Boolean).join('\n'));
  });
  try {
    fs.writeFileSync(tandemPath(root, 'concepts', 'last-round.json'), JSON.stringify({ at: new Date().toISOString(), request, ids, concepts: round }, null, 2) + '\n');
  } catch {
    /* best effort */
  }
  out.push(
    `\nYou decide: e.g. "build concept ${ids.length > 1 ? 'B' : 'A'}", "A, but warmer and with B's palette", or "none of these, more premium". ` +
      'Feedback goes into the next round, and approving a concept makes its tone and palette the project\'s direction.'
  );
  out.push(spend);
  // The cost travels with the output: each concept folder gets the run's cost (shared if the run made several).
  const costFile = {
    at: new Date().toISOString(),
    run: 'design',
    cycle: cycle.id,
    request,
    model: cfg.model || 'codex default',
    pricedAs: pricedAs(cfg),
    tokens: result.usage,
    estCostUsd: cost == null ? null : Number(cost.toFixed(4)),
    conceptsInRun: ids,
    note:
      ids.length > 1
        ? `This is the cost of the whole design run, which produced ${ids.length} concepts. It is not split per concept.`
        : 'Estimated at API rates. With a ChatGPT plan, this counts against plan limits instead.',
  };
  for (const id of ids) {
    try {
      fs.writeFileSync(path.join(tandemPath(root, 'concepts', id), 'cost.json'), JSON.stringify(costFile, null, 2) + '\n');
    } catch {
      /* best effort */
    }
  }
  record(true, ids);
  out.push(soFar());
  return { text: out.join('\n'), code: 0 };
}

function approve(argv) {
  const root = repoRoot(process.cwd()) || process.cwd();
  const id = (argv[0] || '').trim();
  const file = tandemPath(root, 'concepts', 'approved.json');
  if (id === '--clear') {
    fs.rmSync(file, { force: true });
    return { text: 'Tandem: cleared the approved concept. Reviews will no longer compare against one.', code: 0 };
  }
  if (!id || !/^[\w.-]+$/.test(id) || !fs.existsSync(tandemPath(root, 'concepts', id))) {
    return { text: `Tandem: no concept "${id}" in .tandem/concepts/.`, code: 1 };
  }
  fs.writeFileSync(file, JSON.stringify({ id, approvedAt: new Date().toISOString() }, null, 2) + '\n');
  let text = `Tandem: concept ${id} is approved. Codex reviews will compare the build against it.`;
  // Approving is the user's decision on direction: the concept's direction, tone and palette become the
  // project's direction (Direct mode), unless the project deliberately conforms to an existing brand.
  const spec = readText(tandemPath(root, 'concepts', id, 'spec.md')) || '';
  const meta = (k) => spec.match(new RegExp(`^_${k}: (.+?)_\\s*$`, 'm'))?.[1] || '';
  const direction = meta('Direction');
  const words = [direction, meta('Tone') && `tone: ${meta('Tone')}`, meta('Palette') && `palette: ${meta('Palette')}`].filter(Boolean).join('; ');
  if (words && parseProfile(readBrief(root)).mode !== 'conform') {
    profile(['--mode', 'direct', '--words', words, '--replace']);
    text +=
      `\nSaved its direction as the project's direction in .tandem/design.md (Mode: direct; In my words: ${words}). ` +
      'Later designs and reviews follow it. Edit that line, or set Mode: discover, to explore again.';
  }
  // Approval ends the design cycle: building is not charged to the design.
  const cycle = endCycle(root);
  if (cycle) text += `\nDesign cycle ${cycle.id} closed. It cost ${cycleTotalsLine(cycle)} (estimated at API rates; Claude's share excludes this turn).`;
  return { text, code: 0 };
}

// The Design Profile: optional sections Tandem reads to pick the design mode and curated guidance.
const PROFILE_DIRECTION = `## Design direction
All optional. Left empty, Tandem reads your CLAUDE.md, README and home page, works out how the product should stand out
in its market, and proposes the brand tone and palette itself. Approving a concept fills these in.
Mode: <!-- discover (Tandem proposes 3 directions; the default) | direct (follow the direction below) | conform (follow an existing brand or design system) -->
In my words: <!-- the look and feel, e.g. "calm and confident, like a well-made desk tool; warm off-white, one saturated accent for actions; no gradients" -->
Flavors: <!-- optional shorthand: ${'FLAVORS'} -->
`;

const PROFILE_SKILLS = `## Design skills
Tandem picks curated design guidance from the design direction above. Run /tandem:skills to see what it picked and why.
Include: <!-- skill ids to always use -->
Exclude: <!-- skill ids to never use -->
`;

const BRIEF_TEMPLATE = `# Design brief

Codex reads this before every design and review, and so does Claude. Keep it short and edit it any time.

${PROFILE_DIRECTION}
## Product and audience
<!-- Optional: Tandem already reads CLAUDE.md, README.md and the home page. Add only what they don't say. -->

## Brand and design system
<!-- Brand colors, fonts and logo rules, and where the design system lives (token files, a component library,
a DESIGN.md). In conform mode, both agents follow these first. -->

## Typography, color, layout and motion
<!-- Any direction you already have. Leave it empty to let the mode and flavors decide. -->

## Accessibility and interaction
<!-- For example: WCAG 2.2 AA, keyboard-first, respects reduced-motion settings, usable one-handed on phones. -->

## Constraints
<!-- For example: phones first, reuse the existing component library, no new UI dependencies. -->

## References
One per line, as a URL and a note on what to take from it. GitHub repos (a folder link works too) are read
as code. Websites are screenshotted.
<!--
- https://github.com/owner/repo/tree/main/src/components: card and form styling
- https://example.com: overall feel, generous whitespace
-->

${PROFILE_SKILLS}`;

const withFlavors = (s) => s.replace('FLAVORS', FLAVOR_NAMES().join(', '));

function init() {
  const root = repoRoot(process.cwd()) || process.cwd();
  return initBrief(root);
}

function initBrief(root) {
  ensureTandemDir(root);
  const brief = tandemPath(root, 'design.md');
  const rel = path.relative(root, brief).split(path.sep).join('/');
  if (fs.existsSync(brief)) {
    // Existing briefs keep working. Add the design-profile sections they lack, without touching anything else.
    const text = fs.readFileSync(brief, 'utf8');
    const add = [];
    if (!/^##\s+Design direction\b/im.test(text)) add.push(withFlavors(PROFILE_DIRECTION));
    if (!/^##\s+Design skills\b/im.test(text)) add.push(PROFILE_SKILLS);
    if (!add.length) return `Tandem: ${rel} already exists. Edit it to update the brief.`;
    fs.writeFileSync(brief, text.replace(/\s*$/, '\n\n') + add.join('\n'));
    return `Tandem: ${rel} already exists. Added the design profile sections (${add.length === 2 ? 'Design direction, Design skills' : add[0] === PROFILE_SKILLS ? 'Design skills' : 'Design direction'}) at the end; the rest is unchanged.`;
  }
  fs.writeFileSync(brief, withFlavors(BRIEF_TEMPLATE));
  return `Tandem: created ${rel}. Every section is optional: Tandem reads the product from CLAUDE.md, README.md and the home page, and proposes the direction itself.`;
}

// Set one profile line ("Mode:", "Flavors:", "In my words:") in place, keeping any <!-- hint --> after the value.
function setProfileLine(text, name, value) {
  const re = new RegExp(`^([ \\t>*_-]*\\**${name}\\**[ \\t]*:\\**)([^\\r\\n]*)$`, 'im');
  const m = text.match(re);
  if (!m) return null;
  const i = m[2].indexOf('<!--');
  const hint = i >= 0 ? ' ' + m[2].slice(i) : '';
  return text.replace(re, () => `${m[1]} ${value}${hint}`);
}

// Save the user's answers to the profile questions into .tandem/design.md. Only what is passed changes.
//   profile --mode discover|direct|conform [--flavors "Bold & Creative, Modern"] [--words "calm and dense"]
function profile(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (['mode', 'flavors', 'words'].includes(k)) opts[k] = String(argv[++i] ?? '').trim();
    if (k === 'replace') opts.replace = true; // the words replace the whole direction, clearing older flavors
  }
  const mode = (opts.mode || '').toLowerCase();
  if (opts.mode !== undefined && !MODES.includes(mode)) {
    return { text: `Tandem: unknown mode "${opts.mode}". Use ${MODES.join(', ')}.`, code: 1 };
  }
  if (!mode && opts.flavors === undefined && opts.words === undefined) {
    return { text: 'usage: tandem.mjs profile --mode discover|direct|conform [--flavors "names"] [--words "text"]', code: 1 };
  }
  init(); // creates the brief, or adds a missing Design direction section
  const root = repoRoot(process.cwd()) || process.cwd();
  const file = tandemPath(root, 'design.md');
  let text = fs.readFileSync(file, 'utf8');
  const { flavors, custom } = normalizeFlavors(opts.flavors || '');
  const words = [opts.words, ...custom].filter(Boolean).join('; ');
  const set = (name, value) => {
    let next = setProfileLine(text, name, value);
    if (next == null) {
      // Older or hand-written briefs may lack the line: add it right under the Design direction heading.
      const label = name.replace(/s\?$/, 's');
      next = text.replace(/^(##\s+Design direction[^\r\n]*)$/im, `$1\n${label}: ${value}`);
      if (next === text) throw new Error(`no "${label}:" line in .tandem/design.md`);
    }
    text = next;
  };
  if (mode) set('Mode', mode);
  if (opts.replace) {
    const cleared = setProfileLine(text, 'Flavors?', '');
    if (cleared != null) text = cleared;
  }
  if (flavors.length) set('Flavors?', flavors.join(', '));
  if (words) set('In my words', words);
  fs.writeFileSync(file, text);
  const p = parseProfile(text);
  const saved = [`Mode: ${p.mode || 'not set'}`, `Flavors: ${p.flavors.join(', ') || 'none'}`];
  if (p.words) saved.push(`In my words: ${p.words}`);
  return { text: `Tandem: saved the design profile in .tandem/design.md. ${saved.join('. ')}.`, code: 0 };
}

function readApprovedId(root) {
  try {
    return JSON.parse(fs.readFileSync(tandemPath(root, 'concepts', 'approved.json'), 'utf8')).id || null;
  } catch {
    return null;
  }
}

// The same guidance Codex gets, printed for Claude (the developer skill runs `guidance --for build`).
function guidanceCommand(argv) {
  const fi = argv.indexOf('--for');
  const task = fi >= 0 ? String(argv[fi + 1] || '').toLowerCase() : 'build';
  if (!TASKS.includes(task)) return { text: `Tandem: unknown task "${task}". Use ${TASKS.join(', ')}.`, code: 1 };
  const root = repoRoot(process.cwd()) || process.cwd();
  const approved = task === 'build' && !!readApprovedId(root);
  const about = argv.filter((a, i) => i !== fi && i !== fi + 1).join(' ');
  const g = guidanceFor(readBrief(root), { task, workText: about, approved });
  if (!g.text) {
    return {
      text: 'Tandem: no design mode is set and no curated guidance applies. Follow .tandem/design.md, .tandem/decisions.md and the existing UI.',
      code: 0,
    };
  }
  const picked = g.sel.selected.map((s) => s.skill.id).join(', ') || 'none';
  return {
    text:
      `Tandem design guidance for ${task} (mode: ${g.profile.mode || 'not set'}; guides: ${picked}). Codex gets the same guidance when it designs and reviews.\n\n` +
      g.text,
    code: 0,
  };
}

function skills() {
  const root = repoRoot(process.cwd()) || process.cwd();
  const brief = readBrief(root);
  return skillsReport(brief, { approved: !!readApprovedId(root), briefExists: fs.existsSync(tandemPath(root, 'design.md')) });
}

function lastFindings() {
  try {
    const { at, review } = JSON.parse(fs.readFileSync(path.join(dataDir(), 'last-review.json'), 'utf8'));
    return `(from ${new Date(at).toLocaleString()})\n` + formatForUser(review, '').trim();
  } catch {
    return 'Tandem: no Codex review yet.';
  }
}

function auto(argv) {
  const root = repoRoot(process.cwd()) || process.cwd();
  const arg = (argv[0] || 'status').toLowerCase();
  if (arg === 'on' || arg === 'off') {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(configPath(root), 'utf8'));
    } catch {
      /* new file */
    }
    saved.autoReview = arg === 'on';
    fs.mkdirSync(path.dirname(configPath(root)), { recursive: true });
    fs.writeFileSync(configPath(root), JSON.stringify(saved, null, 2) + '\n');
    return `Tandem: automatic Codex UI review is now ${arg.toUpperCase()} for ${root}.`;
  }
  const cfg = loadConfig(root);
  return `Tandem: automatic Codex UI review is ${cfg.autoReview ? 'ON' : 'OFF'} for ${root}${cfg.model ? ` (model ${cfg.model})` : ''}.`;
}

// Totals from the usage log: today, last 7 days, last 30 days, all time.
function usageReport() {
  let lines = [];
  try {
    lines = fs.readFileSync(path.join(dataDir(), 'usage.jsonl'), 'utf8').split('\n').filter(Boolean);
  } catch {
    return 'Tandem: no usage recorded yet.';
  }
  const now = Date.now();
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const ranges = [
    ['Today', (t) => t >= startOfToday],
    ['Last 7 days', (t) => now - t <= 7 * 864e5],
    ['Last 30 days', (t) => now - t <= 30 * 864e5],
    ['All time', () => true],
  ];
  // One set of buckets per agent. Older log lines have no agent: they were all Codex runs.
  const byAgent = Object.fromEntries(
    AGENTS.map((a) => [a, ranges.map(([label, inRange]) => ({ label, inRange, runs: 0, usage: null, cost: 0, costUnknown: false }))])
  );
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const buckets = byAgent[e.agent || 'codex'];
    if (!buckets) continue;
    const t = Date.parse(e.at);
    for (const b of buckets) {
      if (!b.inRange(t)) continue;
      b.runs += 1;
      b.usage = addUsage(b.usage, e.usage);
      if (e.usage && e.costUsd == null) b.costUnknown = true;
      b.cost += e.costUsd || 0;
    }
  }
  const prices = loadPrices();
  const rows = (buckets, unit) =>
    buckets.map((b) => `${b.label.padEnd(13)} ${String(b.runs).padStart(4)} ${unit.padEnd(5)}  ${b.usage ? fmtUsage(b.usage, b.costUnknown ? null : b.cost) : '-'}`);
  return (
    'Tandem: usage\n\nCodex (designs and reviews)\n' +
    rows(byAgent.codex, 'runs').join('\n') +
    '\n\nClaude (turns inside Tandem design cycles)\n' +
    rows(byAgent.claude, 'turns').join('\n') +
    `\n\nCost is estimated at API rates (Codex prices as of ${prices.asOf || 'unknown'}, Claude prices as of ${prices.claude?.asOf || 'unknown'}). ` +
    "With a ChatGPT plan or a Claude subscription, runs use your plan's allowance and aren't billed per token. " +
    "Claude's work outside design cycles is not counted here."
  );
}

// -------------------------------------------------------------------- main

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'hook-prompt' || cmd === 'hook-stop') {
      let input = {};
      try {
        input = JSON.parse(readStdin() || '{}');
      } catch {
        /* treat as empty */
      }
      const out = cmd === 'hook-prompt' ? await hookPrompt(input) : await hookStop(input);
      if (out) process.stdout.write(JSON.stringify(out));
      return 0;
    }
    const withCode = {
      review: () => manualReview(rest),
      design: () => design(rest),
      approve: () => approve(rest),
      guidance: () => guidanceCommand(rest),
      profile: () => profile(rest),
      cycle: () => cycleCommand(rest),
    }[cmd];
    if (withCode) {
      const { text, code } = await withCode();
      process.stdout.write(text + '\n');
      return code;
    }
    const simple = { findings: lastFindings, usage: usageReport, auto: () => auto(rest), init, skills }[cmd];
    if (simple) {
      process.stdout.write(simple() + '\n');
      return 0;
    }
    process.stderr.write(
      'usage: tandem.mjs hook-prompt | hook-stop | design [--format image|html] [--no-profile] <request> | approve <id>|--clear | ' +
        'review [--focus text] | findings | init | profile --mode <mode> [--flavors names] [--words text] | ' +
        'auto [on|off|status] | usage | cycle [status|new|end] | skills | guidance [--for design|review|build] [about text]\n'
    );
    return 2;
  } catch (e) {
    // Hooks must never wedge the session. Report and let Claude carry on.
    if (cmd === 'hook-stop') {
      process.stdout.write(JSON.stringify({ systemMessage: `Tandem: internal error, UI review skipped: ${e.message}` }));
      return 0;
    }
    if (cmd === 'hook-prompt') return 0;
    process.stderr.write(`Tandem error: ${e.stack || e.message}\n`);
    return 1;
  }
}

main().then((code) => process.exit(code));
