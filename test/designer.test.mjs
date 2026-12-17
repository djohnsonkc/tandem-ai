// Designer flow: /tandem:design concepts, approval, design brief, references, app screenshots.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'tandem.mjs');
const FAKE = path.join(HERE, 'fake-codex.mjs');
const FAKE_BROWSER = path.join(HERE, 'fake-browser.mjs');

const REVIEW = JSON.stringify({
  summary: 'Fine.',
  findings: [{ priority: 'medium', category: 'visual', title: 'Spacing', detail: '', file: '', recommendation: '' }],
});
const DESIGN = (n = 1) =>
  JSON.stringify({
    summary: 'A calm pricing page.',
    concepts: Array.from({ length: n }, (_, i) => ({
      name: `Concept ${i}`,
      rationale: `Because ${i}.`,
      spec: `## Layout ${i}\nThree cards.`,
      html: `<!doctype html><html><body><h1>Pricing ${i}</h1></body></html>`,
    })),
  });

let base, repo, data, promptLog, browserLog;

function env(extra = {}) {
  return {
    ...process.env,
    CLAUDE_PLUGIN_DATA: data,
    TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"`,
    TANDEM_BROWSER: `"${process.execPath}" "${FAKE_BROWSER}"`,
    FAKE_BROWSER_LOG: browserLog,
    FAKE_CODEX_PROMPT_OUT: promptLog,
    FAKE_CODEX_REVIEW: REVIEW,
    ...extra,
  };
}

function run(sub, { input, args = [], extra } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, sub, ...args], {
    cwd: repo,
    input: input === undefined ? '' : typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: env(extra),
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null };
}

const design = (words, extra, format = 'image') =>
  run('design', { args: ['--no-profile', ...(format ? ['--format', format] : []), ...words.split(' ')], extra: { FAKE_CODEX_REVIEW: DESIGN(1), ...extra } });
const prompts = () => (fs.existsSync(promptLog) ? fs.readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const imagesOf = (call) => call.args.filter((a) => a.startsWith('--image=')).map((a) => a.slice('--image='.length));
const idOf = (out) => out.match(/\[id: ([\w.-]+)\]/)[1];
const write = (f, s) => {
  fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
  fs.writeFileSync(path.join(repo, f), s);
};
const S = { session_id: 'sess-d' };
const submit = (prompt) => run('hook-prompt', { input: { ...S, cwd: repo, prompt } });
const stop = (extra) => run('hook-stop', { input: { ...S, cwd: repo, last_assistant_message: 'Done.' }, extra });

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-design-'));
  repo = path.join(base, 'repo');
  data = path.join(base, 'data');
  promptLog = path.join(base, 'prompts.jsonl');
  browserLog = path.join(base, 'browser.log');
  fs.mkdirSync(repo);
  const g = (a) => spawnSync('git', a, { cwd: repo });
  g(['init', '-q']);
  write('index.html', '<h1>App</h1>\n');
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
});

// ------------------------------------------------------------------ design

test('image format: delivers desktop and phone images only (no HTML)', () => {
  const r = design('a pricing page');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Codex design concept \(image\) for: a pricing page/);
  const id = idOf(r.stdout);
  assert.match(id, /^\d{4}-\d\d-\d\d-a-pricing-page-a$/);
  const dir = path.join(repo, '.tandem', 'concepts', id);
  for (const f of ['spec.md', 'desktop.png', 'phone.png']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.ok(!fs.existsSync(path.join(dir, 'concept.html')), 'HTML discarded');
  assert.match(fs.readFileSync(path.join(dir, 'spec.md'), 'utf8'), /Three cards/);
  assert.match(r.stdout, /- Images: \.tandem\/concepts\/.+\/desktop\.png, .+\/phone\.png/);
  assert.doesNotMatch(r.stdout, /HTML mockup/);
  assert.match(r.stdout, /You decide/);
  assert.match(r.stdout, /Codex tokens:/);
  const [call] = prompts();
  assert.ok(call.args.some((a) => a.endsWith('design-schema.json')));
  assert.match(call.prompt, /Codex, the product designer/);
  assert.match(call.prompt, /Your task now: design concept/);
  assert.match(call.prompt, /Deliverable format: IMAGE/);
  assert.match(call.prompt, /one concept/);
  assert.match(fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8'), /refs\/\nshots\//);
});

test('html format: delivers the HTML mockup only (no images)', () => {
  const r = design('a pricing page', {}, 'html');
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /\(HTML mockup\)/);
  const dir = path.join(repo, '.tandem', 'concepts', idOf(r.stdout));
  assert.ok(fs.existsSync(path.join(dir, 'concept.html')));
  assert.ok(!fs.existsSync(path.join(dir, 'desktop.png')), 'no images');
  assert.match(r.stdout, /HTML mockup \(open in a browser\): \.tandem\/concepts\/.+\/concept\.html/);
  assert.match(prompts()[0].prompt, /Deliverable format: HTML MOCKUP/);
  assert.equal(fs.existsSync(browserLog), false, 'browser never launched');
});

test('no format given: images by default, without asking', () => {
  const r = design('a pricing page', {}, null);
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /\(image\)/);
});

test('format can come from explicit wording in the request', () => {
  assert.match(design('a pricing page as an image', {}, null).stdout, /\(image\)/);
  assert.match(design('a pricing page as a clickable mockup', {}, null).stdout, /\(HTML mockup\)/);
  assert.match(design('a pricing page, html mockup please', {}, null).stdout, /\(HTML mockup\)/);
});

test('incidental words like "image upload" do not pick a format', () => {
  design('a profile page with an image upload and a prototype badge', {}, null);
  assert.match(prompts()[0].prompt, /Deliverable format: IMAGE/);
  assert.doesNotMatch(prompts()[0].prompt, /Deliverable format: HTML/);
});

test("each design run's cost is saved in its concept folder and the project ledger", () => {
  const r = design('a pricing page');
  const id = idOf(r.stdout);
  const cost = JSON.parse(fs.readFileSync(path.join(repo, '.tandem', 'concepts', id, 'cost.json'), 'utf8'));
  assert.equal(cost.run, 'design');
  assert.equal(cost.request, 'a pricing page');
  assert.deepEqual(cost.tokens, { input: 30000, cachedInput: 20000, output: 3000, reasoning: 1000 });
  assert.equal(cost.estCostUsd, 0.052);
  assert.deepEqual(cost.conceptsInRun, [id]);
  assert.match(cost.cycle, /^c-\d{8}-\d{6}$/);
  const rows = fs.readFileSync(path.join(repo, '.tandem', 'costs.csv'), 'utf8').trim().split(/\r?\n/);
  assert.equal(rows.length, 2);
  assert.match(rows[1], new RegExp(`,design,ok,${id},codex default,gpt-6\\.2-sol,30000,20000,3000,0\\.0520,a pricing page,codex,${cost.cycle}$`));
  assert.match(r.stdout, new RegExp(`This design so far \\(cycle ${cost.cycle}\\): Codex \\$0\\.05 · Claude \\$0\\.00 · total \\$0\\.05`));
});

test('a failed design run that used tokens is still in the ledger', () => {
  design('a page', { FAKE_CODEX_REVIEW: '{"summary":"x","concepts":[]}' });
  const rows = fs.readFileSync(path.join(repo, '.tandem', 'costs.csv'), 'utf8').trim().split(/\r?\n/);
  assert.match(rows[1], /,design,failed,,/);
});

test('design prompt grounds Codex in the current product and its real content', () => {
  design('a more visually interesting landing page');
  const { prompt } = prompts()[0];
  assert.match(prompt, /Ground yourself in the current product first/);
  assert.match(prompt, /Keep the real content/);
  assert.match(prompt, /\.\.\/\.\.\/\.\.\/public\//);
});

test('on Windows, Codex runs with its Windows sandbox on so it can read the project', { skip: process.platform !== 'win32' }, () => {
  design('a page');
  const { args } = prompts()[0];
  const i = args.indexOf('windows.sandbox=unelevated');
  assert.ok(i > 0 && args[i - 1] === '-c', args.join(' '));
  assert.ok(args.includes('read-only'));
});

test('if the sandbox blocked every command, the user is warned the design is not grounded', () => {
  const r = design('a page', { FAKE_CODEX_COMMANDS: 'blocked' });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /WARNING: Codex could not read any project files/);
  assert.doesNotMatch(design('a page', { FAKE_CODEX_COMMANDS: 'ok' }).stdout, /could not read/);
  assert.doesNotMatch(design('a page').stdout, /could not read/);
});

test('designFormat in config sets the project default; --format overrides it', () => {
  write('.tandem/config.json', JSON.stringify({ designFormat: 'html' }));
  assert.match(design('a page', {}, null).stdout, /\(HTML mockup\)/);
  assert.match(design('a page', {}, 'image').stdout, /\(image\)/);
});

test('image rendering failure keeps the design as HTML and says so', () => {
  const r = design('a page', { FAKE_BROWSER_FAIL: '1' });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /could not be rendered/);
  assert.ok(fs.existsSync(path.join(repo, '.tandem', 'concepts', idOf(r.stdout), 'concept.html')));
});

test('unknown format is rejected', () => {
  assert.equal(design('a page', {}, 'pdf').code, 1);
});

test('approved HTML concept: reviews point Codex at the mockup file', () => {
  const id = idOf(design('pricing', {}, 'html').stdout);
  run('approve', { args: [id] });
  submit('build it');
  write('pricing.html', '<h1>Pricing</h1>\n');
  stop();
  const call = prompts()[1];
  assert.match(call.prompt, /approved HTML mockup is at .+concept\.html/);
  assert.equal(imagesOf(call).length, 0);
});

test('"2 options" asks for two distinct concepts', () => {
  const r = run('design', { args: ['--no-profile', '--format', 'image', 'settings', 'page,', '2', 'options'], extra: { FAKE_CODEX_REVIEW: DESIGN(2) } });
  assert.match(prompts()[0].prompt, /2 distinct alternative concepts/);
  assert.match(r.stdout, /Concept A:[\s\S]*Concept B:/);
});

test('design request can come from stdin', () => {
  const r = run('design', { input: 'a login screen', args: ['--no-profile', '--format', 'html'], extra: { FAKE_CODEX_REVIEW: DESIGN(1) } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(prompts()[0].prompt, /a login screen/);
});

test('empty design request is rejected without calling Codex', () => {
  assert.equal(run('design').code, 1);
  assert.equal(prompts().length, 0);
});

test('Codex failure during design is reported honestly', () => {
  const r = design('x', { FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: Your access token could not be refreshed.' });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /Codex design did not run/);
  assert.ok(!fs.existsSync(path.join(repo, '.tandem', 'concepts')));
});

test('concept files under .tandem never trigger a UI review', () => {
  submit('/tandem:design a page');
  design('a page');
  assert.equal(stop().stdout, '');
  assert.equal(prompts().length, 1, 'only the design call');
});

// --------------------------------------------------------------- approval

test('approved concept is compared against in later reviews', () => {
  const id = idOf(design('pricing').stdout);
  assert.match(run('approve', { args: [id] }).stdout, /is approved/);
  submit('build concept A');
  write('pricing.html', '<h1>Pricing</h1>\n');
  const msg = stop().json.systemMessage;
  assert.match(msg, new RegExp(`Codex also saw: approved concept ${id}`));
  const call = prompts()[1];
  assert.match(call.prompt, /Approved design concept/);
  assert.match(call.prompt, /Three cards/);
  assert.ok(imagesOf(call).some((p) => p.endsWith('desktop.png')));
  assert.match(run('approve', { args: ['--clear'] }).stdout, /cleared/);
});

test('unknown or unsafe concept ids are rejected', () => {
  assert.match(run('approve', { args: ['nope'] }).stdout, /no concept "nope"/);
  assert.equal(run('approve', { args: ['../../etc'] }).code, 1);
});

test('a new design is not anchored to the previously approved concept', () => {
  run('approve', { args: [idOf(design('first').stdout)] });
  design('second');
  assert.doesNotMatch(prompts()[1].prompt, /Approved design concept/);
});

// ------------------------------------------------------------------ brief

test('init creates the design brief once', () => {
  assert.match(run('init').stdout, /created \.tandem\/design\.md/);
  assert.match(fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8'), /## References/);
  assert.match(run('init').stdout, /already exists/);
});

test('design brief is given to Codex in designs and reviews', () => {
  write('.tandem/design.md', '# Brief\nCalm, dense dashboard for accountants.\n');
  design('a table');
  submit('restyle');
  write('styles.css', 'b{}\n');
  stop();
  assert.match(prompts()[0].prompt, /Calm, dense dashboard for accountants/);
  assert.match(prompts()[1].prompt, /Calm, dense dashboard for accountants/);
});

// ------------------------------------------------------------- references

function githubFixture() {
  const gh = path.join(base, 'gh');
  const src = path.join(gh, 'acme', 'ui');
  fs.mkdirSync(path.join(src, 'src', 'components'), { recursive: true });
  fs.writeFileSync(path.join(src, 'src', 'components', 'Button.css'), '.btn{border-radius:8px}\n');
  fs.writeFileSync(path.join(src, 'README.md'), 'readme\n');
  fs.mkdirSync(path.join(src, 'docs'));
  fs.writeFileSync(path.join(src, 'docs', 'big.md'), 'lots of docs\n');
  const g = (a) => spawnSync('git', a, { cwd: src });
  g(['init', '-q', '-b', 'main']);
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  return pathToFileURL(gh).href;
}

test('GitHub folder references are cloned (sparse, read-only) and given to Codex', () => {
  const TANDEM_GITHUB_BASE = githubFixture();
  write('.tandem/design.md', '## References\n- https://github.com/acme/ui/tree/main/src/components: button styling\n');
  const r = design('a form', { TANDEM_GITHUB_BASE });
  assert.equal(r.code, 0, r.stdout);
  const p = prompts()[0].prompt;
  assert.match(p, /Reference repositories/);
  assert.match(p, /https:\/\/github\.com\/acme\/ui\/tree\/main\/src\/components/);
  assert.match(p, /user note: button styling/);
  const local = p.match(/local copy: (.+)/)[1].trim();
  assert.ok(fs.existsSync(path.join(local, 'Button.css')), 'linked folder checked out');
  // Sparse checkout: only the linked folder (plus top-level files, which git always includes).
  assert.ok(!fs.existsSync(path.join(local, '..', '..', 'docs')), 'other folders not checked out');
  assert.ok(local.includes(path.join('.tandem', 'refs')), 'cached under .tandem/refs (gitignored)');
  assert.match(r.stdout, /Codex also saw: 1 reference/);
});

test('GitHub URL in the request itself is used as a reference', () => {
  const TANDEM_GITHUB_BASE = githubFixture();
  design('a form like https://github.com/acme/ui', { TANDEM_GITHUB_BASE });
  assert.match(prompts()[0].prompt, /local copy:/);
});

test('unreachable GitHub reference is reported and the design still runs', () => {
  write('.tandem/design.md', '- https://github.com/acme/missing\n');
  const r = design('x', { TANDEM_GITHUB_BASE: pathToFileURL(path.join(base, 'nowhere')).href });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Could not fetch https:\/\/github\.com\/acme\/missing/);
});

test('website references are screenshotted and attached as images', () => {
  write('.tandem/design.md', '- https://example.com: overall feel\n');
  design('x');
  const call = prompts()[0];
  assert.match(call.prompt, /reference website https:\/\/example\.com \(user note: overall feel\)/);
  assert.ok(imagesOf(call).some((p) => /ref-[0-9a-f]+\.png$/.test(p)));
  assert.match(fs.readFileSync(browserLog, 'utf8'), /https:\/\/example\.com/);
});

// -------------------------------------------------------- app screenshots

function startServer() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [
      '-e',
      "const s=require('http').createServer((q,r)=>r.end('<h1>app</h1>')).listen(0,'127.0.0.1',()=>console.log(s.address().port))",
    ]);
    child.stdout.once('data', (d) => resolve({ child, url: `http://127.0.0.1:${String(d).trim()}/` }));
  });
}

test('previewUrl up: reviews attach desktop and phone screenshots of the running app', async () => {
  const { child, url } = await startServer();
  try {
    write('.tandem/config.json', JSON.stringify({ previewUrl: url }));
    submit('restyle');
    write('styles.css', 'c{}\n');
    const msg = stop().json.systemMessage;
    assert.match(msg, /Codex also saw: app screenshots/);
    const imgs = imagesOf(prompts()[0]);
    assert.ok(imgs.some((p) => p.endsWith('app-desktop.png')));
    assert.ok(imgs.some((p) => p.endsWith('app-phone.png')));
    assert.match(prompts()[0].prompt, /running app, desktop/);
  } finally {
    child.kill();
  }
});

test('previewUrl down: review still runs and the user is told why there are no screenshots', () => {
  write('.tandem/config.json', JSON.stringify({ previewUrl: 'http://127.0.0.1:9/' }));
  submit('restyle');
  write('styles.css', 'd{}\n');
  const msg = stop().json.systemMessage;
  assert.match(msg, /1 suggestion/);
  assert.match(msg, /App not running at http:\/\/127\.0\.0\.1:9\//);
  assert.equal(imagesOf(prompts()[0]).length, 0);
});

test('screenshot failure: review still runs and reports the problem', async () => {
  const { child, url } = await startServer();
  try {
    write('.tandem/config.json', JSON.stringify({ previewUrl: url }));
    submit('restyle');
    write('styles.css', 'e{}\n');
    const msg = stop({ FAKE_BROWSER_FAIL: '1' }).json.systemMessage;
    assert.match(msg, /1 suggestion/);
    assert.match(msg, /Screenshot of .* failed/);
  } finally {
    child.kill();
  }
});

test('previewUrl is not treated as a design reference', async () => {
  const { child, url } = await startServer();
  try {
    write('.tandem/config.json', JSON.stringify({ previewUrl: url }));
    design(`a page matching ${url}`);
    assert.doesNotMatch(prompts()[0].prompt, /reference website/);
  } finally {
    child.kill();
  }
});

// ------------------------------------------------- profile questions first

const gate = (words, extra) =>
  run('design', { args: ['--format', 'image', ...words.split(' ')], extra: { FAKE_CODEX_REVIEW: DESIGN(3), ...extra } });

test('empty profile: design runs right away in Discover, with Tandem choosing tone and palette', () => {
  run('init');
  const r = gate('drastically improve my landing page');
  assert.equal(r.code, 0, r.stdout);
  const p = prompts()[0].prompt;
  assert.match(p, /3 distinct alternative concepts/);
  assert.match(p, /DISCOVER \(Tandem's default\)/);
  assert.match(p, /Brand tone and palette: decide them from the product and its market/);
  assert.match(p, /has not described a direction\. Derive it yourself/);
  assert.equal(gate('a page').code, 0, 'no design.md at all also runs');
});

test('profile command saves the answers and keeps the hints', () => {
  run('init');
  const p = run('profile', { args: ['--mode', 'discover', '--flavors', 'Bold & Creative, modern, cozy and calm'] });
  assert.equal(p.code, 0, p.stdout + p.stderr);
  assert.match(p.stdout, /Mode: discover\. Flavors: Bold & Creative, Modern & Technical\. In my words: cozy and calm/);
  const md = fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8');
  assert.match(md, /^Mode: discover <!-- discover \(Tandem proposes/m);
  assert.match(md, /^Flavors: Bold & Creative, Modern & Technical <!--/m);
  assert.match(md, /^In my words: cozy and calm <!--/m);
  const r = gate('a landing page');
  assert.equal(r.code, 0, r.stdout);
  assert.match(prompts()[0].prompt, /direction so far: "cozy and calm"; Bold & Creative/);
});

test('Conform mode keeps the brand: no market-driven palette', () => {
  run('profile', { args: ['--mode', 'conform'] });
  assert.equal(gate('a page').code, 0);
  assert.doesNotMatch(prompts()[0].prompt, /Brand tone and palette: decide/);
  assert.match(prompts()[0].prompt, /Keep the existing brand and tokens/);
});

test('the product definition comes from CLAUDE.md, README.md and the home page copy', () => {
  write('CLAUDE.md', '# Acme\nA budgeting app for freelancers. Do not commit.\n');
  write('README.md', '# Acme\nTrack invoices and taxes in one place.\n');
  write(
    'packages/site/index.html',
    '<html><head><title>Acme: money, sorted</title><meta name="description" content="Budgeting for freelancers"><style>h1{}</style></head>' +
      '<body><h1>Money, sorted.</h1><p>' + 'Know what you can spend this month, after taxes. '.repeat(6) + '</p><script>var x=1</script></body></html>'
  );
  const r = gate('a landing page');
  const p = prompts()[0].prompt;
  assert.match(p, /What this product is \(from the project's own files\)/);
  assert.match(p, /\(CLAUDE\.md\)[\s\S]*budgeting app for freelancers/);
  assert.match(p, /\(README\.md\)[\s\S]*Track invoices/);
  assert.match(p, /Home page copy \(packages\/site\/index\.html\)[\s\S]*Title: Acme: money, sorted[\s\S]*Money, sorted\./);
  assert.doesNotMatch(p, /var x=1|h1\{\}/);
  assert.match(r.stdout, /Tandem read the product definition from: CLAUDE\.md, README\.md, packages\/site\/index\.html/);
});

test('an app shell index.html with no copy is skipped for a page with real copy', () => {
  write('index.html', '<html><body><div id="root"></div></body></html>');
  write('src/app/page.tsx', 'export default function Home() { return <main><h1>' + 'Ship faster with fewer meetings. '.repeat(8) + '</h1></main>; }');
  gate('a landing page');
  assert.match(prompts()[0].prompt, /Home page copy \(src\/app\/page\.tsx\)[\s\S]*Ship faster/);
});

test('market read, tone and palette are shown, saved, and fed to the next round', () => {
  const out = JSON.stringify({
    summary: 'Two takes.',
    positioning: 'Budget apps all look like banks.',
    concepts: [0, 1].map((i) => ({
      name: `Concept ${i}`,
      rationale: 'Because.',
      direction: `Bet ${i}`,
      tone: `Tone ${i}`,
      palette: [{ name: 'Ink', hex: '#111111', role: 'text' }, { name: 'Moss', hex: '#3A5F3A', role: 'primary action' }],
      spec: 'Spec.',
      html: '<!doctype html><html><body>x</body></html>',
    })),
  });
  const r = run('design', { args: ['--format', 'html', 'a', 'page,', '2', 'options'], extra: { FAKE_CODEX_REVIEW: out } });
  assert.match(r.stdout, /Market read: Budget apps all look like banks\./);
  assert.match(r.stdout, /Tone: Tone 0\nPalette: Ink #111111 \(text\) · Moss #3A5F3A \(primary action\)/);
  const id = idOf(r.stdout);
  const spec = fs.readFileSync(path.join(repo, '.tandem', 'concepts', id, 'spec.md'), 'utf8');
  assert.match(spec, /_Tone: Tone 0_/);
  assert.match(spec, /## Market read/);
  run('design', { args: ['--format', 'html', 'none', 'of', 'these'], extra: { FAKE_CODEX_REVIEW: out } });
  const p = prompts()[1].prompt;
  assert.match(p, /The previous design round[\s\S]*- Concept 1: Bet 1; tone: Tone 1; palette: Ink #111111/);
  assert.match(p, /Do not repeat a direction or palette from this round/);
  const a = run('approve', { args: [id] }).stdout;
  assert.match(a, /Saved its direction as the project's direction/);
  const md = fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8');
  assert.match(md, /^Mode: direct/m);
  assert.match(md, /^In my words: Bet 0; tone: Tone 0; palette: Ink #111111/m);
});

test('profile works without an existing brief and rejects unknown modes', () => {
  assert.equal(run('profile', { args: ['--mode', 'wild'] }).code, 1);
  assert.equal(run('profile', { args: ['--mode', 'direct', '--flavors', 'Retro'] }).code, 0);
  assert.match(fs.readFileSync(path.join(repo, '.tandem', 'design.md'), 'utf8'), /^Flavors: Retro & Nostalgic/m);
});

test('--no-profile skips the questions for one run', () => {
  const r = run('design', { args: ['--no-profile', '--format', 'image', 'a', 'page'], extra: { FAKE_CODEX_REVIEW: DESIGN(1) } });
  assert.equal(r.code, 0);
  assert.match(prompts()[0].prompt, /Design one concept/);
});

test('the brief template example references (inside <!-- -->) are never fetched', () => {
  run('init');
  run('profile', { args: ['--mode', 'discover'] });
  const r = gate('a page', { TANDEM_GITHUB_BASE: pathToFileURL(path.join(base, 'nowhere')).href });
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.stdout, /owner\/repo|Could not fetch/);
  assert.doesNotMatch(prompts()[0].prompt, /## Reference repositories|- reference website/);
  assert.doesNotMatch(prompts()[0].prompt, /owner\/repo|for dispatchers/, 'template hints are not sent to Codex');
});

test('redesign wording tells Codex the current layout is not a constraint', () => {
  design('drastically improve the layout of my landing page');
  assert.match(prompts()[0].prompt, /the current layout is NOT a constraint/);
  design('a settings page');
  assert.doesNotMatch(prompts()[1].prompt, /the current layout is NOT a constraint/);
});
