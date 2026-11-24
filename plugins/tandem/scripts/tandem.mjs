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
//   usage         Codex token spend totals (today / 7 days / 30 days / all time).
//
// No dependencies beyond Node, git and an installed Chrome/Edge. Codex runs via `codex exec`, read-only.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureSet, isUp } from './screenshots.mjs';
import { prepareReferences } from './references.mjs';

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
    if (!git(['add', '-A', '--', '.'], { cwd: root, env }).ok) return null;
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
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, '# Tandem caches: reference repos and app screenshots\nrefs/\nshots/\n');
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
  parts.push('## Project design brief (from the user)\n' + (ctx.brief || 'None yet.'));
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

function buildReviewPrompt({ requests, claudeReport, decisions, alreadyShown, diff, focus, ctx }) {
  const parts = [readDesignerBrief()];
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

function buildDesignPrompt({ request, count, format, decisions, ctx }) {
  const parts = [readDesignerBrief()];
  parts.push(
    '# Your task now: design concept\n' +
      `Design ${count === 1 ? 'one concept' : `${count} distinct alternative concepts`} for the request below. ` +
      'Claude will build whichever one the user approves, in this repository\'s real stack, so read the existing UI first ' +
      '(components, styles, tokens, and screenshots of the running app if attached) and design something that fits it, ' +
      'unless the user asks for a new direction. You are in a read-only sandbox. Return the concept(s) as structured output; ' +
      'do not write files.'
  );
  parts.push('## Design request from the user\n' + request);
  parts.push('## ' + FORMAT_BRIEF[format]);
  parts.push('## Design decisions the user has already made (respect these)\n' + (decisions || 'None recorded.'));
  parts.push(...contextSections(ctx));
  parts.push(
    [
      '## What to return for each concept',
      '- name: a short, descriptive name (e.g. "Split view with sticky summary").',
      '- rationale: 2-4 sentences on why this design serves the user and the request, and its main tradeoff.',
      '- spec: a buildable Markdown design spec for Claude. Cover layout and hierarchy, components, all relevant states ' +
        '(empty, loading, error, success), responsive behavior (phone and desktop), interactions, accessibility notes, ' +
        'exact copy, and design tokens (colors, spacing, type, radius). Reuse existing tokens and components by name where they exist.',
      '- html: one complete, self-contained HTML document, following the mockup rules above and the deliverable format.',
      count > 1 ? '- Make the alternatives meaningfully different approaches, not color swaps.' : '',
      '- summary: one or two sentences introducing the concept(s) to the user.',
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
      const { usage, lastMessage } = parseCodexEvents(stdout);
      let raw = '';
      try {
        raw = fs.readFileSync(outFile, 'utf8');
      } catch {
        /* missing */
      }
      if (!raw.trim()) raw = lastMessage; // fall back to the final agent message in the event stream
      if (code !== 0 || !raw.trim()) {
        return finish({ ok: false, error: summarizeCodexError(stderr + '\n' + stdout.slice(-4000), code), usage });
      }
      try {
        finish({ ok: true, data: JSON.parse(raw), usage });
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
    }
  }
  return { usage: sawUsage ? usage : null, lastMessage };
}

function loadPrices() {
  try {
    return JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8'));
  } catch {
    return { default: '', models: {} };
  }
}

// Estimated USD at API rates, or null if no price is known for the model.
function estimateCost(usage, cfg) {
  if (!usage) return null;
  const prices = loadPrices();
  const name = cfg.priceModel || cfg.model || prices.default;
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
  });
  if (!context) return null; // print nothing
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } };
}

async function hookStop(input) {
  const state = readState(input.session_id);
  if (!state?.root) return null;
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
  const prompt = buildReviewPrompt({
    requests: state.recentPrompts,
    claudeReport: String(input.last_assistant_message || '').slice(0, 8000),
    decisions: readDecisions(state.root),
    alreadyShown: state.shownFindings,
    diff,
    ctx,
  });
  const result = asReview(await runCodex({ root: state.root, prompt, model: cfg.model, images: contextImages(ctx) }));
  const cost = estimateCost(result.usage, cfg);
  logUsage({ kind: 'auto', session: input.session_id, root: state.root, ok: result.ok, usage: result.usage, costUsd: cost });
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx);

  if (!result.ok) {
    writeState(input.session_id, state);
    return { systemMessage: `Tandem: Codex UI review did not run. ${result.error}` + (result.usage ? ` ${spend}` : '') };
  }
  rememberShown(state, result.review);
  writeState(input.session_id, state);
  saveLastReview(result.review, { kind: 'auto', session: input.session_id, root: state.root });
  return { systemMessage: formatForUser(result.review, spend) };
}

// One line telling the user what Codex looked at besides the diff, plus any problems gathering it.
function contextNote(ctx) {
  const saw = [];
  if (ctx.appShots.length) saw.push('app screenshots');
  if (ctx.approved) saw.push(`approved concept ${ctx.approved.id}`);
  if (ctx.refs.repos.length || ctx.refs.images.length) saw.push(`${ctx.refs.repos.length + ctx.refs.images.length} reference(s)`);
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
  const prompt = buildReviewPrompt({
    requests: [],
    claudeReport: '',
    decisions: readDecisions(root),
    alreadyShown: [],
    diff,
    focus: focus || 'Review the UI/UX of all uncommitted UI changes in this repository.',
    ctx,
  });
  const result = asReview(await runCodex({ root, prompt, model: cfg.model, images: contextImages(ctx) }));
  const cost = estimateCost(result.usage, cfg);
  logUsage({ kind: 'manual', root, ok: result.ok, usage: result.usage, costUsd: cost });
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx);
  if (!result.ok) return { text: `Tandem: Codex UI review did not run. ${result.error}` + (result.usage ? `\n${spend}` : ''), code: 1 };
  saveLastReview(result.review, { kind: 'manual', root });
  return { text: formatForUser(result.review, spend), code: 0 };
}

// ------------------------------------------------------------------ design

const slugify = (s) =>
  String(s).toLowerCase().replace(/https?:\/\/\S+/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'concept';

function parseCount(request) {
  const words = { one: 1, two: 2, three: 3 };
  const m = request.match(/\b(\d|one|two|three)\s+(?:different\s+)?(?:options|concepts|alternatives|variations|versions|designs)\b/i);
  if (!m) return 1;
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

// Exit code when the deliverable format is unknown: the /tandem:design skill asks the user, then reruns.
const NEEDS_FORMAT = 3;

async function design(argv) {
  const args = [...argv];
  let format = '';
  const fi = args.indexOf('--format');
  if (fi >= 0) [, format] = args.splice(fi, 2);
  const request = (args.join(' ').trim() || readStdin()).trim();
  if (!request) return { text: 'Tandem: tell Codex what to design, e.g. /tandem:design a pricing page with 3 tiers', code: 1 };
  const root = repoRoot(process.cwd()) || process.cwd();
  const cfg = loadConfig(root);
  format = (format || formatFromText(request) || cfg.designFormat || '').toLowerCase();
  if (!format) {
    return {
      text:
        'TANDEM_NEEDS_FORMAT: should Codex deliver this design as an IMAGE (desktop and phone PNGs) or as an HTML MOCKUP ' +
        '(a page you open in a browser and click around)? Rerun with --format image or --format html. ' +
        'Set "designFormat" in .tandem/config.json to stop being asked.',
      code: NEEDS_FORMAT,
    };
  }
  if (!DESIGN_FORMATS.includes(format)) return { text: `Tandem: unknown format "${format}". Use image or html.`, code: 1 };
  ensureTandemDir(root);
  const count = parseCount(request);
  const ctx = await gatherDesignContext(root, cfg, [request]);
  ctx.approved = null; // a new design shouldn't be anchored to the previously approved concept
  const prompt = buildDesignPrompt({ request, count, format, decisions: readDecisions(root), ctx });
  const result = await runCodex({ root, prompt, model: cfg.model, schemaPath: DESIGN_SCHEMA_PATH, images: contextImages(ctx) });
  const cost = estimateCost(result.usage, cfg);
  logUsage({ kind: 'design', root, ok: result.ok, usage: result.usage, costUsd: cost });
  const spend = `Codex tokens: ${fmtUsage(result.usage, cost)}.` + contextNote(ctx);
  if (!result.ok) return { text: `Tandem: Codex design did not run. ${result.error}` + (result.usage ? `\n${spend}` : ''), code: 1 };

  const concepts = (Array.isArray(result.data?.concepts) ? result.data.concepts : [])
    .filter((c) => c && typeof c.html === 'string' && c.html.trim())
    .slice(0, count);
  if (!concepts.length) return { text: `Tandem: Codex returned no usable design concept.\n${spend}`, code: 1 };

  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${stamp}-${slugify(request)}`;
  const kind = format === 'image' ? 'image' : 'HTML mockup';
  const out = [`Tandem: Codex design ${concepts.length === 1 ? 'concept' : 'concepts'} (${kind}) for: ${request}`];
  if (result.data.summary) out.push(String(result.data.summary));
  const ids = [];
  concepts.forEach((c, i) => {
    const letter = String.fromCharCode(65 + i);
    let id = `${base}-${letter.toLowerCase()}`;
    for (let n = 2; fs.existsSync(tandemPath(root, 'concepts', id)); n++) id = `${base}-${letter.toLowerCase()}${n}`;
    const dir = tandemPath(root, 'concepts', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'spec.md'),
      `# ${c.name || `Concept ${letter}`}\n\n_Request: ${request}_  \n_Format: ${kind}_\n\n## Rationale\n\n${c.rationale || ''}\n\n## Spec\n\n${c.spec || ''}\n`
    );
    const rel = (p) => path.relative(root, p).split(path.sep).join('/');
    const lines = [`\nConcept ${letter}: ${c.name || 'Untitled'}  [id: ${id}]`, c.rationale || ''];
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
  out.push(
    `\nYou decide: e.g. "build concept ${ids.length > 1 ? 'B' : 'A'}", "A, but with a darker header", or ask Codex for another round.`
  );
  out.push(spend);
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
  return { text: `Tandem: concept ${id} is approved. Codex reviews will compare the build against it.`, code: 0 };
}

const BRIEF_TEMPLATE = `# Design brief

Codex reads this before every design and review, and so does Claude. Keep it short and edit it any time.

## Product
What it is, who it's for, and the one thing users must be able to do easily.

## Look and feel
For example: calm, dense, playful, editorial. Brand colors and fonts if you have them.

## Constraints
For example: must work on phones first, WCAG AA, reuse the existing component library, no new UI dependencies.

## References
One per line, as a URL and a note on what to take from it. GitHub repos (a folder link works too) are read
as code. Websites are screenshotted.
<!--
- https://github.com/owner/repo/tree/main/src/components: card and form styling
- https://example.com: overall feel, generous whitespace
-->
`;

function init() {
  const root = repoRoot(process.cwd()) || process.cwd();
  ensureTandemDir(root);
  const brief = tandemPath(root, 'design.md');
  if (fs.existsSync(brief)) return `Tandem: ${path.relative(root, brief)} already exists. Edit it to update the brief.`;
  fs.writeFileSync(brief, BRIEF_TEMPLATE);
  return `Tandem: created ${path.relative(root, brief).split(path.sep).join('/')}. Fill it in (product, look and feel, constraints, references).`;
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
    return 'Tandem: no Codex reviews recorded yet.';
  }
  const now = Date.now();
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const buckets = [
    ['Today', (t) => t >= startOfToday],
    ['Last 7 days', (t) => now - t <= 7 * 864e5],
    ['Last 30 days', (t) => now - t <= 30 * 864e5],
    ['All time', () => true],
  ].map(([label, inRange]) => ({ label, inRange, reviews: 0, usage: null, cost: 0, costUnknown: false }));
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const t = Date.parse(e.at);
    for (const b of buckets) {
      if (!b.inRange(t)) continue;
      b.reviews += 1;
      b.usage = addUsage(b.usage, e.usage);
      if (e.usage && e.costUsd == null) b.costUnknown = true;
      b.cost += e.costUsd || 0;
    }
  }
  const prices = loadPrices();
  const rows = buckets.map(
    (b) => `${b.label.padEnd(13)} ${String(b.reviews).padStart(4)} reviews  ${b.usage ? fmtUsage(b.usage, b.costUnknown ? null : b.cost) : '-'}`
  );
  return (
    'Tandem: Codex review usage\n\n' +
    rows.join('\n') +
    `\n\nCost is estimated at API rates (prices as of ${prices.asOf || 'unknown'}). ` +
    "If Codex is signed in with ChatGPT, reviews use your plan's allowance and aren't billed per token."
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
    const withCode = { review: () => manualReview(rest), design: () => design(rest), approve: () => approve(rest) }[cmd];
    if (withCode) {
      const { text, code } = await withCode();
      process.stdout.write(text + '\n');
      return code;
    }
    const simple = { findings: lastFindings, usage: usageReport, auto: () => auto(rest), init }[cmd];
    if (simple) {
      process.stdout.write(simple() + '\n');
      return 0;
    }
    process.stderr.write(
      'usage: tandem.mjs hook-prompt | hook-stop | design <request> | approve <id>|--clear | review [--focus text] | findings | init | auto [on|off|status] | usage\n'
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
