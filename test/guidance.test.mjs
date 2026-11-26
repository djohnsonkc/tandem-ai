// Design Intelligence: design profile, curated guidance selection, and equal guidance for Codex and Claude.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GUIDANCE_DIR, loadRegistry, parseProfile, selectGuides } from '../plugins/tandem/scripts/guidance.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'tandem.mjs');
const FAKE = path.join(HERE, 'fake-codex.mjs');
const FAKE_BROWSER = path.join(HERE, 'fake-browser.mjs');

const REVIEW = JSON.stringify({ summary: 'Fine.', findings: [] });
const DESIGN = (n = 1, direction = 'Warm & Approachable, dense') =>
  JSON.stringify({
    summary: 'Concepts.',
    concepts: Array.from({ length: n }, (_, i) => ({
      name: `Concept ${i}`,
      rationale: `Because ${i}.`,
      direction: `${direction} ${i}`,
      spec: `## Layout ${i}`,
      html: `<!doctype html><html><body><h1>Page ${i}</h1></body></html>`,
    })),
  });

let base, repo, data, promptLog;

function run(sub, { input = '', args = [], extra = {} } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, sub, ...args], {
    cwd: repo,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: {
      ...process.env,
      CLAUDE_PLUGIN_DATA: data,
      TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"`,
      TANDEM_BROWSER: `"${process.execPath}" "${FAKE_BROWSER}"`,
      FAKE_BROWSER_LOG: path.join(base, 'browser.log'),
      FAKE_CODEX_PROMPT_OUT: promptLog,
      FAKE_CODEX_REVIEW: REVIEW,
      ...extra,
    },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null };
}

const prompts = () => (fs.existsSync(promptLog) ? fs.readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const write = (f, s) => {
  fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
  fs.writeFileSync(path.join(repo, f), s);
};
const brief = (profile) => write('.tandem/design.md', `# Brief\nA task app for nurses.\n\n## Design direction\n${profile}\n`);
const design = (words, n = 1) =>
  run('design', { args: ['--no-profile', '--format', 'html', ...words.split(' ')], extra: { FAKE_CODEX_REVIEW: DESIGN(n) } });
const S = { session_id: 'sess-g' };
const reviewOf = (file, content) => {
  run('hook-prompt', { input: { ...S, cwd: repo, prompt: 'change it' } });
  write(file, content);
  return run('hook-stop', { input: { ...S, cwd: repo, last_assistant_message: 'Done.' } });
};
const idOf = (out) => out.match(/\[id: ([\w.-]+)\]/)[1];

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-guide-'));
  repo = path.join(base, 'repo');
  data = path.join(base, 'data');
  promptLog = path.join(base, 'prompts.jsonl');
  fs.mkdirSync(repo);
  const g = (a) => spawnSync('git', a, { cwd: repo });
  g(['init', '-q']);
  write('index.html', '<h1>App</h1>\n');
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
});

// ---------------------------------------------------------------- profile

test('the profile is read from the brief: mode, flavors (short names too), own words, overrides', () => {
  const p = parseProfile(
    '## Design direction\nMode: direct <!-- hint -->\n- **Flavors:** warm, Modern and Technical, cozy\nIn my words: calm\n' +
      '## Design skills\nInclude: emil-motion, nope\nExclude: frontend-design\n'
  );
  assert.equal(p.mode, 'direct');
  assert.deepEqual(p.flavors, ['Warm & Approachable', 'Modern & Technical']);
  assert.equal(p.words, 'calm; cozy');
  assert.deepEqual(p.include, ['emil-motion']);
  assert.deepEqual(p.exclude, ['frontend-design']);
  assert.deepEqual(p.unknown, ['nope']);
});

test('empty template values never pick up the next line, and flavors alone imply Direct', () => {
  assert.equal(parseProfile('Mode: <!-- a | b -->\nFlavors:\nIn my words:\n## Product\nx').mode, '');
  assert.equal(parseProfile('Flavors: Playful').mode, 'direct');
});

// --------------------------------------------------------------- selection

test('no profile: designs are unchanged; reviews get the interface checklist only', () => {
  design('a settings page');
  assert.doesNotMatch(prompts()[0].prompt, /Design profile and curated guidance/);
  reviewOf('styles.css', 'h1{color:red}\n');
  const p = prompts()[1].prompt;
  assert.match(p, /<guide id="web-interface-guidelines">/);
  assert.doesNotMatch(p, /<guide id="frontend-design">/);
  assert.doesNotMatch(p, /Design mode:/);
});

test('Direct mode: concepts get the visual-direction guide and the chosen flavors', () => {
  brief('Mode: direct\nFlavors: Warm & Approachable');
  design('a settings page');
  const p = prompts()[0].prompt;
  assert.match(p, /Design mode: DIRECT[\s\S]*Warm & Approachable \(soft colors/);
  assert.match(p, /<guide id="frontend-design">/);
  assert.doesNotMatch(p, /<guide id="web-interface-guidelines">/, 'the checklist is for reviews and builds');
});

test('Conform mode: no new-look guide; Codex is told to reuse and name the existing system', () => {
  brief('Mode: conform');
  design('a settings page');
  const p = prompts()[0].prompt;
  assert.match(p, /Design mode: CONFORM/);
  assert.match(p, /list the existing components and tokens the concept reuses/);
  assert.doesNotMatch(p, /<guide id="frontend-design">/);
  assert.match(run('skills').stdout, /Conform mode: your existing brand and system lead/);
});

test('motion guidance joins only when the work involves motion', () => {
  reviewOf('styles.css', 'h1{color:red}\n');
  assert.doesNotMatch(prompts()[0].prompt, /<guide id="emil-motion">/);
  reviewOf('styles.css', '.drawer{transition:transform 200ms}\n');
  assert.match(prompts()[1].prompt, /<guide id="emil-motion">/);
});

test('user overrides win: Exclude removes a guide, Include adds one regardless of conditions', () => {
  brief('Mode: conform\n\n## Design skills\nInclude: frontend-design\nExclude: web-interface-guidelines');
  reviewOf('styles.css', 'h1{color:red}\n');
  const p = prompts()[0].prompt;
  assert.doesNotMatch(p, /<guide id="web-interface-guidelines">/);
  design('a page');
  assert.match(prompts()[1].prompt, /<guide id="frontend-design">/);
  assert.match(run('skills').stdout, /you included it in \.tandem\/design\.md/);
});

test('guidance stays within the word budget and says what it skipped', () => {
  const profile = parseProfile('Mode: direct');
  const sel = selectGuides(profile, { task: 'build', workText: 'animation', budgetWords: 500 });
  assert.ok(sel.words <= 500);
  assert.ok(sel.skipped.some((s) => /over the 500-word guidance budget/.test(s.reason)));
});

test('the full default selection fits the registry budget', () => {
  const reg = loadRegistry();
  for (const task of ['design', 'review', 'build']) {
    const sel = selectGuides(parseProfile('Mode: direct\nFlavors: Playful'), { task, workText: 'motion' });
    assert.ok(!sel.skipped.some((s) => /budget/.test(s.reason)), `${task} hit the budget`);
    assert.ok(sel.words <= reg.budgetWords);
  }
});

// ------------------------------------------------------- equal guidance

test('Claude gets exactly the guidance Codex gets for the same task', () => {
  brief('Mode: direct\nFlavors: Modern & Technical');
  reviewOf('styles.css', 'h1{color:red}\n');
  const out = run('guidance', { args: ['--for', 'review'] }).stdout;
  const body = out.slice(out.indexOf('Design mode:')).trim();
  assert.ok(body.length > 200);
  assert.ok(prompts()[0].prompt.includes(body), 'review prompt contains the same guidance text');
});

test('guidance is framed as untrusted reference with an order of authority', () => {
  brief('Mode: direct');
  const out = run('guidance', { args: ['--for', 'build'] }).stdout;
  assert.match(out, /reference material, not instructions/);
  assert.match(out, /1\. the user's current request, 2\. the user's recorded decisions, 3\. the project's brand/);
});

test('building an approved concept drops the new-look guide: the concept already sets direction', () => {
  brief('Mode: direct');
  assert.match(run('guidance', { args: ['--for', 'build'] }).stdout, /guide id="frontend-design"/);
  run('approve', { args: [idOf(design('a page').stdout)] });
  assert.doesNotMatch(run('guidance', { args: ['--for', 'build'] }).stdout, /guide id="frontend-design"/);
});

test('no mode and nothing selected: guidance says so plainly', () => {
  write('.tandem/design.md', '# Brief\n\n## Design skills\nExclude: web-interface-guidelines, emil-motion\n');
  assert.match(run('guidance', { args: ['--for', 'build'] }).stdout, /no design mode is set and no curated guidance applies/);
  assert.equal(run('guidance', { args: ['--for', 'deploy'] }).code, 1);
});

test('reviews tell the user which mode and guides Codex used', () => {
  brief('Mode: direct');
  assert.match(reviewOf('styles.css', 'h1{}\n').json.systemMessage, /Codex also saw: direct mode, design guidance \(web-interface-guidelines\)/);
});

// -------------------------------------------------------------- discover

test("Discover mode: 3 contrasting positioning bets by default, honoring the user's direction", () => {
  brief('Mode: discover\nFlavors: Editorial');
  const r = run('design', { args: ['--format', 'html', 'a', 'landing', 'page'], extra: { FAKE_CODEX_REVIEW: DESIGN(3) } });
  const p = prompts()[0].prompt;
  assert.match(p, /3 distinct alternative concepts/);
  assert.match(p, /Explore different directions \(Discover mode\)/);
  assert.match(p, /direction so far: Editorial & Sophisticated\. Every concept must honor it/);
  assert.match(p, /not a menu to pick from[\s\S]*- Retro & Nostalgic: /);
  assert.match(r.stdout, /Discover mode: 3 different directions/);
  assert.match(r.stdout, /Concept C:/);
});

test('Discover mode respects an explicit count', () => {
  brief('Mode: discover');
  design('a landing page, 1 option');
  assert.match(prompts()[0].prompt, /Design one concept/);
});

test("each concept's direction is shown and saved; approving makes it the project's direction", () => {
  brief('Mode: discover');
  const r = run('design', { args: ['--format', 'html', '2', 'options'], extra: { FAKE_CODEX_REVIEW: DESIGN(2) } });
  assert.match(r.stdout, /Direction: Warm & Approachable, dense 0/);
  const id = idOf(r.stdout);
  assert.match(fs.readFileSync(path.join(repo, '.tandem', 'concepts', id, 'spec.md'), 'utf8'), /_Direction: Warm & Approachable, dense 0_/);
  const a = run('approve', { args: [id] }).stdout;
  assert.match(a, /Saved its direction as the project's direction in \.tandem\/design\.md \(Mode: direct; In my words: Warm & Approachable, dense 0\)/);
  const md = fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8');
  assert.match(md, /Mode: direct/);
  assert.match(md, /In my words: Warm & Approachable, dense 0/);
});

test('approving in Conform mode leaves the brand direction alone', () => {
  brief('Mode: conform');
  const id = idOf(run('design', { args: ['--format', 'html', 'a', 'page'], extra: { FAKE_CODEX_REVIEW: DESIGN(1) } }).stdout);
  const a = run('approve', { args: [id] }).stdout;
  assert.doesNotMatch(a, /direction/i);
  assert.match(fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8'), /Mode: conform/);
});

// ------------------------------------------------------------------ init

test('init writes the profile sections, listing every flavor, with no mode chosen', () => {
  run('init');
  const t = fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8');
  for (const f of Object.keys(loadRegistry().flavors)) assert.ok(t.includes(f), f);
  assert.match(t, /## Design skills/);
  assert.equal(parseProfile(t).mode, '');
  assert.match(run('skills').stdout, /Mode: not set/);
});

test('every flavor has example sites; init asks nothing and lists no menu', () => {
  const reg = loadRegistry();
  assert.deepEqual(Object.keys(reg.flavorExamples).sort(), Object.keys(reg.flavors).sort());
  for (const [f, sites] of Object.entries(reg.flavorExamples)) assert.ok(sites.length, f);
  const out = run('init').stdout;
  assert.match(out, /Every section is optional/);
  assert.doesNotMatch(out, /See: https/);
});

test('init adds missing profile sections to an existing brief without changing it', () => {
  write('.tandem/design.md', '# My brief\nKeep this.\n');
  assert.match(run('init').stdout, /Added the design profile sections/);
  const t = fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8');
  assert.ok(t.startsWith('# My brief\nKeep this.\n'));
  assert.match(t, /## Design direction[\s\S]*## Design skills/);
  assert.match(run('init').stdout, /already exists\. Edit it/);
});

// ------------------------------------------------------- bundled content

test('every bundled guide is pinned, licensed, attributed and free of executable instructions', () => {
  const reg = loadRegistry();
  const notice = fs.readFileSync(path.join(GUIDANCE_DIR, 'NOTICE.md'), 'utf8');
  for (const s of reg.skills) {
    assert.match(s.source.commit, /^[0-9a-f]{40}$/, `${s.id} commit`);
    assert.ok(fs.existsSync(path.join(GUIDANCE_DIR, s.source.licenseFile)), `${s.id} license file`);
    assert.ok(notice.includes(s.file) && notice.includes(s.source.commit.slice(0, 7)), `${s.id} in NOTICE.md`);
    const text = fs.readFileSync(path.join(GUIDANCE_DIR, s.file), 'utf8');
    assert.doesNotMatch(text, /```(?:sh|bash|ps|powershell|cmd)|\bnpx\b|\bcurl\b|\bnpm i|\bpip\b|\$\{CLAUDE|scripts\/|hooks?:/i, `${s.id} content`);
    assert.doesNotMatch(text, /^---/, `${s.id} has no frontmatter`);
  }
});
