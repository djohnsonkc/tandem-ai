import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'tandem.mjs');
const FAKE = path.join(HERE, 'fake-codex.mjs');
const FAKE_BROWSER = path.join(HERE, 'fake-browser.mjs');

const FINDINGS = JSON.stringify({
  summary: 'Solid layout; the mobile view hides the main action.',
  findings: [
    { priority: 'low', category: 'visual', title: 'Tighten header spacing', detail: '', file: 'index.html', recommendation: 'Use 16px' },
    { priority: 'high', category: 'broken-ui', title: 'Submit button hidden on phones', detail: '.submit{display:none} under 600px', file: 'styles.css', recommendation: 'Show it' },
    { priority: 'medium', category: 'accessibility', title: 'Low contrast on muted text', detail: '#aaa on white', file: 'styles.css', recommendation: 'Use #666' },
  ],
});
const NONE = JSON.stringify({ summary: 'Clean and consistent.', findings: [] });

let repo, data, promptLog, browserLog, base;

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

function run(sub, input, env = {}, extraArgs = []) {
  const r = spawnSync(process.execPath, [SCRIPT, sub, ...extraArgs], {
    cwd: repo,
    input: input ? JSON.stringify(input) : '',
    encoding: 'utf8',
    env: {
      ...process.env,
      CLAUDE_PLUGIN_DATA: data,
      TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"`,
      TANDEM_BROWSER: `"${process.execPath}" "${FAKE_BROWSER}"`,
      FAKE_BROWSER_LOG: browserLog,
      FAKE_CODEX_PROMPT_OUT: promptLog,
      FAKE_CODEX_REVIEW: FINDINGS,
      ...env,
    },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null };
}

const prompts = () => (fs.existsSync(promptLog) ? fs.readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const write = (f, s) => {
  fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
  fs.writeFileSync(path.join(repo, f), s);
};
const status = () => sh('git', ['status', '--porcelain']);

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-test-'));
  repo = path.join(base, 'repo');
  data = path.join(base, 'data');
  promptLog = path.join(base, 'prompts.jsonl');
  browserLog = path.join(base, 'browser.log');
  fs.mkdirSync(repo);
  sh('git', ['init', '-q']);
  sh('git', ['config', 'user.email', 't@example.com']);
  sh('git', ['config', 'user.name', 't']);
  sh('git', ['config', 'core.autocrlf', 'false']);
  write('index.html', '<h1>Tasks</h1>\n');
  write('styles.css', 'h1 { color: navy; }\n');
  write('server.js', 'console.log("api")\n');
  sh('git', ['add', '.']);
  sh('git', ['commit', '-qm', 'init']);
});

const S = { session_id: 'sess-1' };
const submit = (prompt, env) => run('hook-prompt', { ...S, cwd: repo, prompt, hook_event_name: 'UserPromptSubmit' }, env);
const stop = (env, extra = {}) =>
  run('hook-stop', { ...S, cwd: repo, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'I added a submit button.', ...extra }, env);

// ------------------------------------------------------------------ basics

test('prompt hook prints nothing and does not touch the index or working tree', () => {
  write('new.txt', 'untracked\n');
  const before = status();
  const r = submit('add a submit button');
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '');
  assert.equal(status(), before);
});

test('no file changes during the turn: no review', () => {
  submit('what does the header do?');
  assert.equal(stop().stdout, '');
  assert.equal(prompts().length, 0);
});

// ----------------------------------------------------------------- UI only

test('non-UI changes are never sent to Codex', () => {
  submit('add an API endpoint');
  write('server.js', 'console.log("api v2")\n');
  write('lib/db.ts', 'export const db = 1;\n');
  assert.equal(stop().stdout, '');
  assert.equal(prompts().length, 0);
});

test('only UI files appear in the diff when both kinds change', () => {
  submit('add a submit button and an endpoint');
  write('server.js', 'console.log("SECRET_BACKEND_LOGIC")\n');
  write('index.html', '<h1>Tasks</h1>\n<button class="submit">Save</button>\n');
  stop();
  const [call] = prompts();
  assert.match(call.prompt, /class="submit"/);
  assert.doesNotMatch(call.prompt, /SECRET_BACKEND_LOGIC/);
});

test('prompt tells Codex to review UI/UX only, not code', () => {
  submit('restyle the header');
  write('styles.css', 'h1 { color: teal; }\n');
  stop();
  const { prompt } = prompts()[0];
  assert.match(prompt, /Codex, the product designer/);
  assert.match(prompt, /Your task now: UI\/UX review/);
  assert.match(prompt, /accessibility/);
  assert.match(prompt, /Never comment on code structure/);
});

test('JSX/TSX components count as UI', () => {
  submit('add a card');
  write('src/Card.tsx', 'export const Card = () => <div className="card" />;\n');
  stop();
  assert.equal(prompts().length, 1);
  assert.match(prompts()[0].prompt, /Card\.tsx/);
});

test('uiFiles config can add patterns (e.g. vanilla JS views)', () => {
  write('.tandem/config.json', JSON.stringify({ uiFiles: ['**/*.html', 'src/views/**/*.js'] }));
  submit('render the list');
  write('src/views/list.js', 'el.innerHTML = "<ul></ul>";\n');
  stop();
  assert.equal(prompts().length, 1);
  assert.match(prompts()[0].prompt, /list\.js/);
});

// ------------------------------------------------- findings go to the user

test('findings are shown to the user, numbered by priority, and never block Claude', () => {
  submit('add a submit button');
  write('styles.css', '@media (max-width:600px){ .submit{display:none} }\n');
  const r = stop();
  assert.equal(r.code, 0);
  assert.equal(r.json.decision, undefined, 'must not block');
  assert.equal(r.json.reason, undefined);
  const msg = r.json.systemMessage;
  assert.match(msg, /3 suggestions \(1 high priority\)/);
  assert.match(msg, /1\. \[high · broken-ui\] Submit button hidden on phones/);
  assert.match(msg, /2\. \[medium · accessibility\]/);
  assert.match(msg, /3\. \[low · visual\]/);
  assert.match(msg, /You decide/);
  const [call] = prompts();
  assert.match(call.prompt, /add a submit button/);
  assert.match(call.prompt, /I added a submit button/);
  assert.ok(call.args.includes('read-only'));
  assert.ok(call.args.includes('--output-schema'));
  assert.ok(call.args.includes('--json'));
});

test('no findings: short note to the user', () => {
  submit('restyle');
  write('styles.css', 'h1 { color: teal; }\n');
  const r = stop({ FAKE_CODEX_REVIEW: NONE });
  assert.match(r.json.systemMessage, /no suggestions\. Clean and consistent\./);
});

test("user's next message gives Claude the same numbered findings, once", () => {
  submit('add a submit button');
  write('styles.css', 'x{}\n');
  stop();
  const next = submit('apply 1');
  const ctx = next.json.hookSpecificOutput;
  assert.equal(ctx.hookEventName, 'UserPromptSubmit');
  assert.match(ctx.additionalContext, /1\. \[high · broken-ui\] Submit button hidden on phones/);
  assert.match(ctx.additionalContext, /Do not apply any of these unless the user's message asks/);
  assert.equal(submit('something else').stdout, '', 'delivered only once');
});

test('no findings: nothing injected into the next message', () => {
  submit('restyle');
  write('styles.css', 'y{}\n');
  stop({ FAKE_CODEX_REVIEW: NONE });
  assert.equal(submit('thanks').stdout, '');
});

test('findings already shown are passed to Codex so it does not repeat them', () => {
  submit('restyle');
  write('styles.css', 'a{}\n');
  stop();
  submit('skip those, add a footer');
  write('footer.html', '<footer></footer>\n');
  stop();
  assert.match(prompts()[1].prompt, /already shown to the user[\s\S]*Submit button hidden on phones/);
});

test("only this turn's changes are sent, including untracked files", () => {
  write('index.html', '<h1>Tasks</h1><!-- pre-existing edit -->\n');
  submit('add a footer');
  write('footer.html', '<footer>hi</footer>\n');
  stop();
  const [call] = prompts();
  assert.match(call.prompt, /footer\.html/);
  assert.doesNotMatch(call.prompt, /pre-existing edit/);
});

test('same state is not reviewed twice', () => {
  submit('restyle');
  write('styles.css', 'z{}\n');
  stop();
  assert.equal(stop().stdout, '');
  assert.equal(prompts().length, 1);
});

test('review is read from the event stream if -o is not written', () => {
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  assert.match(stop({ FAKE_CODEX_NO_OFILE: '1' }).json.systemMessage, /3 suggestions/);
});

test('/tandem: commands do not replace the remembered request', () => {
  submit('add a submit button');
  submit('/tandem:findings');
  write('a.css', 'x');
  stop();
  assert.match(prompts()[0].prompt, /add a submit button/);
  assert.doesNotMatch(prompts()[0].prompt, /\/tandem:findings/);
});

test('recorded design decisions are passed to Codex', () => {
  write('.tandem/decisions.md', '- 2026-11-23: Use top navigation for now.\n');
  submit('build nav');
  write('nav.html', '<nav></nav>\n');
  stop();
  assert.match(prompts()[0].prompt, /Use top navigation for now/);
});

// ------------------------------------------------------------------- spend

test('every review reports tokens and estimated cost', () => {
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  const msg = stop().json.systemMessage; // fake usage: 30K in (20K cached), 3K out
  assert.match(msg, /30\.0K in \(20\.0K cached\) \+ 3\.0K out/);
  // gpt-6.2-sol: 10K*$2 + 20K*$0.10 + 3K*$10 per 1M = $0.052
  assert.match(msg, /≈\$0\.05 at API rates/);
});

test('configured model prices the estimate', () => {
  write('.tandem/config.json', JSON.stringify({ model: 'gpt-6-luna' }));
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  assert.match(stop().json.systemMessage, /≈\$0\.003 at API rates/);
});

test('unknown model: tokens shown, cost marked unknown', () => {
  write('.tandem/config.json', JSON.stringify({ model: 'some-future-model' }));
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  assert.match(stop().json.systemMessage, /cost unknown/);
});

test('usage command totals the log', () => {
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  stop();
  run('review', null); // styles.css is still uncommitted, so this is a second review
  const out = run('usage', null).stdout;
  assert.match(out, /Codex \(designs and reviews\)\nToday\s+2 runs\s+60\.0K in/);
  assert.match(out, /All time\s+2 runs/);
  assert.match(out, /Claude \(turns inside Tandem design cycles\)\nToday\s+0 turns\s+-/);
});

test('every review run is added to the project cost ledger', () => {
  const ledger = path.join(repo, '.tandem', 'costs.csv');
  submit('restyle, the hero');
  write('styles.css', 'h1 { color: red; }\n');
  stop();
  run('review', null, {}, ['--focus', 'mobile']);
  const rows = fs.readFileSync(ledger, 'utf8').trim().split(/\r?\n/);
  assert.equal(rows[0], 'date,run,status,outputs,model,priced_as,input_tokens,cached_input_tokens,output_tokens,est_cost_usd,request,agent,cycle');
  assert.equal(rows.length, 3);
  assert.match(rows[1], /,review-auto,ok,,codex default,gpt-6\.2-sol,30000,20000,3000,0\.0520,"restyle, the hero",codex,$/);
  assert.match(rows[2], /,review-manual,ok,.*,mobile,codex,$/);
});

test("an older ledger's header is upgraded in place and its rows are kept", () => {
  const ledger = path.join(repo, '.tandem', 'costs.csv');
  const old = 'date,run,status,outputs,model,priced_as,input_tokens,cached_input_tokens,output_tokens,est_cost_usd,request';
  const oldRow = '2026-11-24T00:00:00.000Z,design,ok,x-a,codex default,gpt-6.2-sol,1,0,1,0.0001,old';
  write('.tandem/costs.csv', `${old}\n${oldRow}\n`);
  submit('restyle');
  write('styles.css', 'h1 { color: red; }\n');
  stop();
  const rows = fs.readFileSync(ledger, 'utf8').trim().split(/\r?\n/);
  assert.equal(rows[0], `${old},agent,cycle`);
  assert.equal(rows[1], oldRow);
  assert.match(rows[2], /,review-auto,ok,.*,codex,$/);
});

test('a failed run that spent nothing is not added to the ledger', () => {
  submit('change');
  write('a.css', 'x');
  stop({ FAKE_CODEX_EXIT: '1', FAKE_CODEX_USAGE: 'none', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.ok(!fs.existsSync(path.join(repo, '.tandem', 'costs.csv')));
});

test('usage with no history', () => {
  assert.match(run('usage', null).stdout, /no usage recorded yet/);
});

// --------------------------------------------------------- failure / safety

test('Codex failure is reported and never claims a review happened', () => {
  submit('change');
  write('a.css', 'x');
  const r = stop({ FAKE_CODEX_EXIT: '1', FAKE_CODEX_USAGE: 'none', FAKE_CODEX_STDERR: 'ERROR: Your access token could not be refreshed. Please log out and sign in again.' });
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /did not run/);
  assert.match(r.json.systemMessage, /codex login/);
  assert.equal(submit('next').stdout, '', 'nothing to hand Claude');
});

test('missing Codex binary is reported, not fatal', () => {
  submit('change');
  write('a.css', 'x');
  const r = stop({ TANDEM_CODEX_CMD: 'tandem-definitely-not-a-real-command' });
  assert.equal(r.code, 0);
  assert.match(r.json.systemMessage, /did not run/);
});

test('auto off disables the Stop hook; auto status/on/off', () => {
  assert.match(run('auto', null, {}, ['off']).stdout, /OFF/);
  assert.match(run('auto', null, {}, ['status']).stdout, /is OFF/);
  submit('change');
  write('a.css', 'x');
  assert.equal(stop().stdout, '');
  assert.equal(prompts().length, 0);
  assert.match(run('auto', null, {}, ['on']).stdout, /ON/);
});

test('secret-looking files are excluded from the diff', () => {
  submit('add config');
  write('.env', 'API_KEY=supersecret\n');
  write('app.css', 'body{}\n');
  stop();
  const [call] = prompts();
  assert.match(call.prompt, /app\.css/);
  assert.doesNotMatch(call.prompt, /supersecret/);
});

test('not a git repo: hooks are silent no-ops', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-nogit-'));
  const p = run('hook-prompt', { session_id: 'x', cwd: dir, prompt: 'hi' });
  const s = run('hook-stop', { session_id: 'x', cwd: dir });
  assert.equal(p.stdout + s.stdout, '');
  assert.equal(p.code + s.code, 0);
});

test('malformed hook input does not crash', () => {
  const r = spawnSync(process.execPath, [SCRIPT, 'hook-stop'], { cwd: repo, input: 'not json', encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_DATA: data } });
  assert.equal(r.status, 0);
});

// ------------------------------------------------------- manual + findings

test('manual review covers uncommitted UI changes and reports tokens', () => {
  write('styles.css', 'h1 { color: red; }\n');
  write('server.js', 'console.log("not ui")\n');
  const r = run('review', null, {}, ['--focus', 'the mobile layout']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /3 suggestions/);
  assert.match(r.stdout, /Codex tokens: 30\.0K in/);
  assert.match(prompts()[0].prompt, /the mobile layout/);
  assert.doesNotMatch(prompts()[0].prompt, /not ui/);
});

test('manual review with no UI changes does not call Codex', () => {
  write('server.js', 'console.log("not ui")\n');
  assert.match(run('review', null).stdout, /no uncommitted UI changes/);
  assert.equal(prompts().length, 0);
});

test('findings command re-shows the last review', () => {
  assert.match(run('findings', null).stdout, /no Codex review yet/);
  submit('restyle');
  write('styles.css', 'q{}\n');
  stop();
  assert.match(run('findings', null).stdout, /Submit button hidden on phones/);
});
