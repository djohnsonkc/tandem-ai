// /tandem:discuss: the Claude ⇄ Codex conversation, its limits, the user's decision, and cost tracking for
// both agents (Codex runs, and Claude's tokens read from the session transcript).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeModel, readClaudeUsage, summarizeClaudeUsage } from '../plugins/tandem/scripts/claude-usage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'tandem.mjs');
const FAKE = path.join(HERE, 'fake-codex.mjs');
const PRICES = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'prices.json'), 'utf8'));

const EVAL = (over = {}) =>
  JSON.stringify({ evaluation: 'I would pick Postgres: the data is relational.', recommendation: 'Use Postgres.', questionsForUser: [], ...over });
const COMPARE = (over = {}) =>
  JSON.stringify({
    outcome: 'agreement',
    agreements: [],
    disagreements: [],
    corrections: [],
    recommendation: 'Use Postgres.',
    questionsForUser: [],
    anotherRound: '',
    ...over,
  });

let base, repo, data, transcript, promptLog;

function run(args, { input = '', extra = {} } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: {
      ...process.env,
      TANDEM_DATA_DIR: data,
      TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"`,
      FAKE_CODEX_PROMPT_OUT: promptLog,
      FAKE_CODEX_REVIEW: EVAL(),
      ...extra,
    },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const discuss = (sub, message = '', extra = {}, more = []) => run(['discuss', sub, ...more], { input: message, extra });
const prompts = () => (fs.existsSync(promptLog) ? fs.readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);

// One assistant response as Claude Code writes it: one transcript entry per content block, same usage on each.
function response(id, { model = 'claude-opus-5-5', input = 100, write5m = 0, write1h = 20000, read = 30000, output = 1000, speed, blocks = 2 } = {}) {
  const usage = {
    input_tokens: input,
    cache_creation_input_tokens: write5m + write1h,
    cache_read_input_tokens: read,
    output_tokens: output,
    cache_creation: { ephemeral_5m_input_tokens: write5m, ephemeral_1h_input_tokens: write1h },
    ...(speed ? { speed } : {}),
  };
  return Array.from({ length: blocks }, (_, i) =>
    JSON.stringify({ type: 'assistant', uuid: `${id}-${i}`, requestId: `req-${id}`, message: { id, model, usage, content: [] } })
  );
}
const userLine = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } });
const append = (...lines) => fs.appendFileSync(transcript, lines.flat().join('\n') + '\n');
const write = (f, s) => {
  fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
  fs.writeFileSync(path.join(repo, f), s);
};
const S = { session_id: 'sess-1' };
const submit = (prompt) => run(['hook-prompt'], { input: { ...S, cwd: repo, prompt, transcript_path: transcript } });
const stop = () => run(['hook-stop'], { input: { ...S, cwd: repo, transcript_path: transcript } });
const ledger = () => {
  const f = path.join(repo, '.tandem', 'costs.csv');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split(/\r?\n/) : [];
};
const rowsOf = (kind) => ledger().filter((r) => r.includes(`,${kind},`));
const state = () => JSON.parse(fs.readFileSync(path.join(repo, '.tandem', 'discussion.json'), 'utf8'));
const conversation = () => {
  const dir = path.join(repo, '.tandem', 'discussions');
  return fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8');
};

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-lite-'));
  repo = path.join(base, 'repo');
  data = path.join(base, 'data');
  transcript = path.join(base, 'transcript.jsonl');
  promptLog = path.join(base, 'prompts.jsonl');
  fs.mkdirSync(repo);
  const g = (a) => spawnSync('git', a, { cwd: repo });
  g(['init', '-q']);
  write('README.md', '# App\n');
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  fs.writeFileSync(transcript, userLine('earlier work') + '\n' + response('m-old').join('\n') + '\n');
});

// ------------------------------------------------------------------ a round

const BRIEF = 'Which database for the job queue? One box, about 1K jobs a day.';
const MINE = 'SEALED-CLAUDE-EVALUATION: SQLite, because it is one file and enough for 1K jobs a day.';
const MY_COMPARISON = 'We both see a small workload. I favor SQLite for simplicity; Codex favors Postgres for growth.';
// Start a discussion and get both evaluations (Codex call 1).
const open = (extra = {}, more = []) => {
  discuss('start', BRIEF, {}, more);
  return discuss('evaluate', MINE, extra);
};
// Send Claude's comparison and get Codex's (Codex call 2).
const compareWith = (over = {}, extra = {}) => discuss('compare', MY_COMPARISON, { FAKE_CODEX_REVIEW: COMPARE(over), ...extra });

test("start records the brief and waits for Claude's sealed evaluation; Codex is not called yet", () => {
  const r = discuss('start', BRIEF, {}, ['--topic', 'Pick a database']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /discussion d-\d{8}-\d{6} started: Pick a database/);
  assert.match(r.stdout, /write your own evaluation now, before you see Codex's/);
  assert.equal(prompts().length, 0);
  assert.equal(state().status, 'evaluating');
});

test("independent evaluations: Codex evaluates from the brief and never sees Claude's sealed evaluation", () => {
  const r = open({}, ['--topic', 'Pick a database']);
  assert.equal(r.code, 0, r.stderr);
  const [call] = prompts();
  assert.equal(call.args[call.args.indexOf('--sandbox') + 1], 'read-only');
  assert.match(call.args[call.args.indexOf('--output-schema') + 1], /evaluation-schema\.json$/);
  assert.match(call.prompt, /You are Codex, Claude's peer in a Tandem discussion/);
  assert.match(call.prompt, /# Discussion: Pick a database/);
  assert.match(call.prompt, /### The brief \(written by Claude for both of you; it holds no opinions\)\n\nWhich database/);
  assert.doesNotMatch(call.prompt, /SEALED-CLAUDE-EVALUATION/);
  assert.match(call.prompt, /Round 1: give your own evaluation of the task\. Claude has sealed its own evaluation/);
  assert.match(r.stdout, /Tandem discuss d-[\d-]+ · round 1 · both evaluations are in/);
  assert.match(r.stdout, /Codex's evaluation \(written without seeing yours\):\nI would pick Postgres/);
  assert.match(r.stdout, /Codex's recommendation: Use Postgres\./);
  assert.match(r.stdout, /Cost: Codex \$0\.05 · Claude \$0\.000 · total \$0\.05 \(this round \$0\.05 of its \$1\.00 cap\)/);
  assert.match(r.stdout, /Next: compare the two evaluations honestly/);
  assert.equal(state().status, 'comparing');
});

test('the comparison: Codex sees both evaluations and Claude\'s comparison, and gives its own', () => {
  open();
  const c = compareWith({
    outcome: 'partial-agreement',
    agreements: ['The workload is small today.'],
    disagreements: [{ point: 'Which database', claude: 'SQLite for simplicity.', codex: 'Postgres for growth.' }],
    corrections: ['I favor Postgres for its tooling, not only for growth.'],
    questionsForUser: ['Will the data be shared across teams?'],
    anotherRound: 'Settle expected growth over 12 months.',
  });
  assert.equal(c.code, 0, c.stderr);
  const call = prompts()[1];
  assert.match(call.args[call.args.indexOf('--output-schema') + 1], /comparison-schema\.json$/);
  assert.match(call.prompt, /### Round 1: Claude's evaluation\n\nSEALED-CLAUDE-EVALUATION/);
  assert.match(call.prompt, /### Round 1: Codex's evaluation\n\nI would pick Postgres/);
  assert.match(call.prompt, /### Round 1: Claude's comparison\n\nWe both see a small workload/);
  assert.match(call.prompt, /Give your own comparison for the user/);
  assert.match(c.stdout, /round 1 · assessment ready/);
  assert.match(c.stdout, /Label: Partial agreement \(Codex's view/);
  assert.match(c.stdout, /Agreed \(Codex\):\n- The workload is small today\./);
  assert.match(c.stdout, /Disagreements \(Codex's wording\):\n- Which database\. Claude: SQLite for simplicity\. \/ Codex: Postgres for growth\./);
  assert.match(c.stdout, /Codex corrects your comparison\. Show these word for word:\n- I favor Postgres for its tooling/);
  assert.match(c.stdout, /Questions for the user:\n- Will the data be shared across teams\?/);
  assert.match(c.stdout, /Codex on another round: Settle expected growth over 12 months\./);
  assert.match(c.stdout, /Approving is not permission to make consequential changes/);
  assert.equal(state().status, 'awaiting-user');
});

test('a round makes exactly two Codex calls, then waits for the user', () => {
  open();
  compareWith();
  assert.equal(prompts().length, 2);
  assert.match(discuss('evaluate', 'more').stdout, /can't evaluate now\. The discussion is awaiting-user/);
  assert.match(discuss('compare', 'more').stdout, /can't compare now/);
  assert.match(discuss('status').stdout, /Waiting for the user's decision/);
  assert.equal(prompts().length, 2);
});

test('the conversation is saved as a readable record, ignored by git by default', () => {
  open({}, ['--topic', 'Pick a database']);
  compareWith();
  const md = conversation();
  assert.match(md, /^# Discussion: Pick a database/);
  assert.match(md, /## The brief\n\nWhich database/);
  assert.match(md, /## Round 1\n\n### Claude's evaluation \(sealed until both were in\)\n\nSEALED-CLAUDE-EVALUATION/);
  assert.match(md, /### Codex's evaluation\n\nI would pick Postgres[\s\S]*\*\*Recommendation:\*\* Use Postgres\./);
  assert.match(md, /### Claude's comparison\n\nWe both see[\s\S]*### Codex's comparison\n\nOutcome: Agreement/);
  assert.match(md, /_Assessment presented to the user\._/);
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  for (const line of ['refs/', 'discussion.json', 'discussions/']) assert.match(gi, new RegExp(`^${line.replace('.', '\\.')}$`, 'm'));
});

test('keepDiscussions: true lets conversations be committed', () => {
  discuss('start', BRIEF);
  write('.tandem/config.json', JSON.stringify({ keepDiscussions: true }));
  discuss('evaluate', MINE);
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  assert.doesNotMatch(gi, /^discussions\/$/m);
  assert.match(gi, /^discussion\.json$/m);
});

test('the topic defaults to the first line of the brief', () => {
  discuss('start', '# Naming the CLI\nShould it be "td" or "tandem"?');
  assert.equal(state().topic, 'Naming the CLI');
});

// ------------------------------------------------------------------ more rounds and the user's decision

test("another round starts from the user's feedback, verbatim, and both evaluate independently again", () => {
  open();
  compareWith();
  const r = discuss('round', 'Assume we will run 3 app servers next year.');
  assert.match(r.stdout, /round 2 of discussion d-[\d-]+ started with the user's feedback/);
  assert.equal(state().status, 'evaluating');
  const e = discuss('evaluate', 'ROUND-2-SEALED: Postgres now.');
  assert.match(e.stdout, /round 2 · both evaluations are in/);
  const p = prompts()[2].prompt;
  assert.match(p, /### The user's feedback \(starts round 2\)\n\nAssume we will run 3 app servers next year\./);
  assert.match(p, /### Round 1: Claude's evaluation\n\nSEALED-CLAUDE-EVALUATION/); // last round is visible
  assert.doesNotMatch(p, /ROUND-2-SEALED/); // this round's is sealed
  assert.match(p, /Round 2: give your own evaluation of the task\. This is a new round: take the user's feedback above into account\./);
  assert.match(e.stdout, /this round \$0\.05 of its \$1\.00 cap/);
});

test('approval needs an assessment, and closes the discussion with its cost', () => {
  submit('discuss');
  open();
  append(response('t1'));
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/);
  compareWith();
  const e = discuss('end', '', {}, ['approved']);
  assert.match(e.stdout, /discussion d-[\d-]+ closed \(approved\) after 1 round\. It cost Codex \$0\.10 · Claude \$0\.19 · total \$0\.29/);
  assert.match(conversation(), /_Closed: approved by the user after round 1/);
  assert.match(discuss('status').stdout, /no discussion is open/);
  assert.equal(rowsOf('claude-turn').length, 1);
  append(response('after')); // building after approval is not charged to the discussion
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
});

test("while the discussion waits for the user, Claude's other turns are not charged to it", () => {
  submit('discuss');
  open();
  append(response('t1'));
  compareWith(); // the assessment records this turn's Claude tokens
  assert.equal(rowsOf('claude-turn').length, 1);
  stop(); // the end of the assessment turn adds nothing new
  submit('unrelated: fix a typo'); // the user moves on without deciding
  append(response('unrelated'));
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
  assert.match(discuss('status').stdout, /Claude \$0\.19 ·/);
});

test('after another round, approval needs that round\'s assessment', () => {
  open();
  compareWith();
  discuss('round', 'Look again.');
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/);
});

test('the user can reject (cancel) at any point', () => {
  discuss('start', BRIEF);
  assert.match(discuss('end', '', {}, ['rejected']).stdout, /closed \(rejected\)/);
  open();
  assert.match(discuss('end', '', {}, ['rejected']).stdout, /closed \(rejected\)/);
  assert.equal(discuss('end', '', {}, ['maybe']).code, 1); // nothing open any more
});

test('end needs approved or rejected', () => {
  open();
  assert.equal(discuss('end', '', {}, ['maybe']).code, 2);
});

test('starting a new discussion closes the open one as superseded', () => {
  open();
  assert.match(discuss('start', 'second brief').stdout, /Closed the previous discussion d-[\d-]+ \(superseded\)/);
});

test('a discussion saved by an earlier version carries on in the matching state', () => {
  open();
  const s = state();
  s.status = 'exchanging';
  fs.writeFileSync(path.join(repo, '.tandem', 'discussion.json'), JSON.stringify(s));
  assert.match(compareWith().stdout, /assessment ready/);
});

// ------------------------------------------------------------------ the round's cost cap

test("Claude's tokens so far in the turn count toward the round's $1.00 cap", () => {
  submit('discuss the db');
  open(); // Codex $0.05
  for (let i = 0; i < 6; i++) append(response(`t${i}`)); // Claude 6 × $0.1864 = $1.12 so far this turn
  const c = compareWith();
  assert.match(c.stdout, /paused before Codex's comparison\. The round's cost cap is reached \(this round has cost \$1\.17, at or over its \$1\.00 cap\)/);
  assert.equal(prompts().length, 1); // the comparison call was not made
  assert.equal(state().status, 'comparing'); // nothing skipped: the discussion stays where it was
});

test('at the cap, Tandem pauses and asks whether Codex may finish, with the cost so far', () => {
  write('.tandem/config.json', JSON.stringify({ maxRoundCostUsd: 0.1 }));
  submit('discuss');
  discuss('start', BRIEF);
  append(response('t1')); // Claude $0.19 since the discussion started
  const p = discuss('evaluate', MINE);
  assert.match(p.stdout, /paused before Codex's evaluation\. The round's cost cap is reached/);
  assert.match(p.stdout, /Ask the user: let Codex finish its evaluation\? That raises this round's cap by \$0\.10, to \$0\.20/);
  assert.match(p.stdout, /`discuss evaluate --over-cap`/);
  assert.match(p.stdout, /If no, nothing more is spent/);
  assert.equal(prompts().length, 0);
  assert.equal(state().status, 'evaluating');
});

test('--over-cap lets Codex finish and adds exactly one more cap; then Tandem pauses again', () => {
  write('.tandem/config.json', JSON.stringify({ maxRoundCostUsd: 0.05 }));
  open(); // $0.052: at the cap
  assert.match(compareWith().stdout, /paused before Codex's comparison/);
  const c = discuss('compare', MY_COMPARISON, { FAKE_CODEX_REVIEW: COMPARE() }, ['--over-cap']);
  assert.match(c.stdout, /assessment ready/);
  assert.match(c.stdout, /this round \$0\.10 of its \$0\.10 cap/); // one extra $0.05, never an open tab
  assert.match(conversation(), /The user let Codex finish its comparison; the round's cap is now \$0\.10/);
  discuss('round', 'again'); // a new round starts with a fresh cap...
  assert.match(discuss('evaluate', 'x').stdout, /round 2 · both evaluations are in[\s\S]*this round \$0\.05 of its \$0\.05 cap/);
  assert.match(compareWith().stdout, /paused before Codex's comparison[\s\S]*to \$0\.10/); // ...and pauses again at it
});

test('--over-cap below the cap changes nothing', () => {
  discuss('start', BRIEF);
  const e = discuss('evaluate', MINE, {}, ['--over-cap']);
  assert.match(e.stdout, /this round \$0\.05 of its \$1\.00 cap/);
});

test('the older maxStageCostUsd setting is still honored', () => {
  write('.tandem/config.json', JSON.stringify({ maxStageCostUsd: 0.05 }));
  open();
  assert.match(compareWith().stdout, /paused before Codex's comparison\. The round's cost cap is reached \(this round has cost \$0\.05, at or over its \$0\.05 cap\)/);
});

test("Claude's work earlier in the turn, before the discussion started, is not counted", () => {
  submit('look into the db, then discuss it with Codex');
  for (let i = 0; i < 6; i++) append(response(`pre${i}`)); // $1.12 of unrelated work
  const r = open();
  assert.match(r.stdout, /Claude \$0\.000/);
  assert.equal(prompts().length, 1);
});

// ------------------------------------------------------------------ failures and references

test('a Codex failure is reported, nothing is counted, and the evaluation can be sent again', () => {
  discuss('start', BRIEF);
  const fail = discuss('evaluate', MINE, { FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.equal(fail.code, 1);
  assert.match(fail.stdout, /Codex did not evaluate\. Codex exited with code 1: boom/);
  assert.match(fail.stdout, /send it again with `discuss evaluate`/);
  assert.equal(state().status, 'evaluating');
  assert.equal(state().messages.length, 1);
  assert.match(discuss('evaluate', MINE).stdout, /both evaluations are in/);
});

test('a failed comparison can be sent again', () => {
  open();
  const fail = compareWith({}, { FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.equal(fail.code, 1);
  assert.match(fail.stdout, /Codex did not compare/);
  assert.equal(state().status, 'comparing');
  assert.match(compareWith().stdout, /assessment ready/);
});

test('an evaluation without text is rejected as unusable', () => {
  const r = open({ FAKE_CODEX_REVIEW: '{"recommendation":"x"}' });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /unusable evaluation/);
});

test('missing Codex sign-in is explained', () => {
  const r = open({ FAKE_CODEX_EXIT: '1', FAKE_CODEX_USAGE: 'none', FAKE_CODEX_STDERR: 'ERROR: 401 Unauthorized' });
  assert.match(r.stdout, /Run `codex login`/);
});

test('GitHub URLs in the brief are cloned for Codex to read', () => {
  const gh = path.join(base, 'gh');
  const src = path.join(gh, 'acme', 'design-skill');
  fs.mkdirSync(src, { recursive: true });
  const g = (a) => spawnSync('git', a, { cwd: src });
  g(['init', '-q']);
  fs.writeFileSync(path.join(src, 'SKILL.md'), '# Inspired\n');
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  const s = discuss('start', 'Design a landing page. Apply https://github.com/acme/design-skill (my favorite skill)', { TANDEM_GITHUB_BASE: gh });
  assert.match(s.stdout, /References cloned for Codex: https:\/\/github\.com\/acme\/design-skill/);
  const r = discuss('evaluate', MINE);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(prompts()[0].prompt, /Reference folders cloned for this discussion[\s\S]*- https:\/\/github\.com\/acme\/design-skill \(.*my favorite skill.*\) → \.tandem\/refs\//);
  assert.ok(fs.existsSync(path.join(repo, state().refs[0].dir, 'SKILL.md')));
});

test('cloning references never uses saved git credentials', async () => {
  // A credential helper with a saved password for example.com, in an isolated git config.
  const store = path.join(base, 'git-credentials');
  fs.writeFileSync(store, 'https://user:s3cret@example.com\n');
  const cfg = path.join(base, 'gitconfig');
  fs.writeFileSync(cfg, `[credential]\n\thelper = store --file=${store.replace(/\\/g, '/')}\n`);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const fill = (pre) => spawnSync('git', [...pre, 'credential', 'fill'], { input: 'protocol=https\nhost=example.com\n\n', encoding: 'utf8', env });
  assert.match(fill([]).stdout, /password=s3cret/); // without Tandem's override, git would use the saved password
  const { NO_CREDENTIALS } = await import('../plugins/tandem/scripts/references.mjs');
  assert.doesNotMatch(fill(NO_CREDENTIALS).stdout, /s3cret/); // with it, nothing saved is used
});

test('a warning says so when Codex could not read the project', () => {
  for (const mode of ['blocked', 'no-host']) {
    assert.match(open({ FAKE_CODEX_COMMANDS: mode }).stdout, /WARNING: Codex could not read any project files/, mode);
  }
  assert.doesNotMatch(open({ FAKE_CODEX_COMMANDS: 'ok' }).stdout, /WARNING/);
});

test('reasoningEffort and model settings are passed to Codex', () => {
  write('.tandem/config.json', JSON.stringify({ reasoningEffort: 'low', model: 'gpt-6-luna' }));
  open();
  const { args } = prompts()[0];
  assert.ok(args.includes('model_reasoning_effort=low'));
  assert.equal(args[args.indexOf('-m') + 1], 'gpt-6-luna');
});

// ------------------------------------------------------------------ costs and the ledger

test('every Codex reply is in the project ledger, with the topic, agent and discussion id', () => {
  open({}, ['--topic', 'Pick a database']);
  const id = state().id;
  const rows = ledger();
  assert.equal(rows[0], 'date,run,status,outputs,model,priced_as,input_tokens,cached_input_tokens,output_tokens,est_cost_usd,request,agent,cycle');
  assert.match(rows[1], new RegExp(`,evaluation,ok,,codex default,gpt-6\\.2-sol,30000,20000,3000,0\\.0520,Pick a database,codex,${id}$`));
});

test('an older ledger from the full Tandem keeps its rows and gets the new columns', () => {
  const old = 'date,run,status,outputs,model,priced_as,input_tokens,cached_input_tokens,output_tokens,est_cost_usd,request';
  const oldRow = '2026-11-24T00:00:00.000Z,design,ok,x-a,codex default,gpt-6.2-sol,1,0,1,0.0001,old';
  write('.tandem/costs.csv', `${old}\n${oldRow}\n`);
  open();
  const rows = ledger();
  assert.equal(rows[0], `${old},agent,cycle`);
  assert.equal(rows[1], oldRow);
  assert.match(rows[2], /,evaluation,ok,/);
});

test("while a discussion is open, Claude's turn is recorded when it ends", () => {
  submit('discuss the db');
  open({}, ['--topic', 'Pick a database']);
  append(response('t1'));
  stop();
  const rows = rowsOf('claude-turn');
  assert.equal(rows.length, 1);
  assert.match(rows[0], new RegExp(`,claude-turn,ok,,claude-opus-5-5,claude-opus-5-5,50100,30000,1000,0\\.1864,Pick a database,claude,${state().id}$`));
  assert.match(discuss('status').stdout, /Codex \$0\.05 · Claude \$0\.19 · total \$0\.24/);
});

test('outside a discussion, Claude turns are not recorded', () => {
  submit('fix a typo');
  append(response('t1'));
  stop();
  assert.deepEqual(rowsOf('claude-turn'), []);
});

test('a second Stop in the same turn does not count the tokens again', () => {
  submit('go');
  open();
  append(response('t1'));
  stop();
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
});

test('a turn with no Claude responses records nothing', () => {
  submit('go');
  open();
  append(userLine('interrupted'));
  stop();
  assert.deepEqual(rowsOf('claude-turn'), []);
});

test('hooks print nothing and never fail, even on bad input or outside a git repo', () => {
  const r = spawnSync(process.execPath, [SCRIPT, 'hook-stop'], { cwd: repo, input: 'not json', encoding: 'utf8', env: { ...process.env, TANDEM_DATA_DIR: data } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-nogit-'));
  for (const sub of ['hook-prompt', 'hook-stop']) {
    const h = spawnSync(process.execPath, [SCRIPT, sub], { cwd: plain, input: JSON.stringify({ ...S, cwd: plain, transcript_path: transcript }), encoding: 'utf8', env: { ...process.env, TANDEM_DATA_DIR: data } });
    assert.equal(h.status, 0);
    assert.equal(h.stdout, '');
  }
});

test('usage splits Codex replies and Claude turns', () => {
  submit('discuss');
  open();
  append(response('t1'));
  stop();
  const out = run(['usage']).stdout;
  assert.match(out, /Codex \(discussion replies\)\nToday\s+1 replies\s+30\.0K in/);
  assert.match(out, /Claude \(turns during discussions\)\nToday\s+1 turns\s+50\.1K in \(30\.0K cached\) \+ 1\.0K out · ≈\$0\.19/);
});

test('usage with no history', () => {
  assert.match(run(['usage']).stdout, /no usage recorded yet/);
});

// ------------------------------------------------------------------ transcript reading and pricing

test('each response is counted once, even though it spans several transcript entries', () => {
  const r = readClaudeUsage(transcript, 0);
  assert.equal(r.responses, 1);
  assert.deepEqual(r.groups[0], { model: 'claude-opus-5-5', fast: false, input: 100, cacheWrite5m: 0, cacheWrite1h: 20000, cacheRead: 30000, output: 1000 });
});

test('reading starts at the given byte offset', () => {
  const from = fs.statSync(transcript).size;
  append(response('m-new', { output: 7 }));
  const r = readClaudeUsage(transcript, from);
  assert.equal(r.responses, 1);
  assert.equal(r.groups[0].output, 7);
});

test('Claude pricing: input, 1h cache writes, cache reads and output at the model rates', () => {
  const s = summarizeClaudeUsage(readClaudeUsage(transcript, 0), PRICES.claude);
  // claude-opus-5-5: 100*$4 + 20000*$8 (1h write = 2x) + 30000*$0.20 + 1000*$20, per 1M = $0.1864
  assert.equal(s.cost.toFixed(4), '0.1864');
  assert.deepEqual(s.usage, { input: 50100, cachedInput: 30000, output: 1000, reasoning: 0 });
});

test('5-minute cache writes cost 1.25x input; totals without a breakdown are priced as 5-minute writes', () => {
  fs.writeFileSync(
    transcript,
    JSON.stringify({ type: 'assistant', message: { id: 'a', model: 'claude-sonnet-5', usage: { input_tokens: 0, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 0, output_tokens: 0 } } }) + '\n'
  );
  assert.equal(summarizeClaudeUsage(readClaudeUsage(transcript, 0), PRICES.claude).cost.toFixed(2), '2.50');
});

test('fast mode is priced at fast rates', () => {
  fs.writeFileSync(transcript, response('f', { speed: 'fast' }).join('\n') + '\n');
  // Input side doubles ($8 vs $4): 2 * $0.1664 = $0.3328; output at $40: $0.04. Total $0.3728.
  assert.equal(summarizeClaudeUsage(readClaudeUsage(transcript, 0), PRICES.claude).cost.toFixed(4), '0.3728');
});

test('an unpriced model leaves the cost unknown but keeps the tokens', () => {
  fs.writeFileSync(transcript, response('u', { model: 'claude-future-9' }).join('\n') + '\n');
  const s = summarizeClaudeUsage(readClaudeUsage(transcript, 0), PRICES.claude);
  assert.equal(s.cost, null);
  assert.equal(s.usage.output, 1000);
});

test('model ids are normalized: context tags and date suffixes are dropped', () => {
  assert.equal(normalizeModel('claude-opus-5-5[1m]'), 'claude-opus-5-5');
  assert.equal(normalizeModel('claude-haiku-4-5-20251001'), 'claude-haiku-4-5');
});

test('an unreadable transcript returns null; malformed lines are skipped', () => {
  assert.equal(readClaudeUsage(path.join(base, 'missing.jsonl'), 0), null);
  fs.writeFileSync(transcript, 'not json\n{broken\n' + response('ok').join('\n') + '\n');
  assert.equal(readClaudeUsage(transcript, 0).responses, 1);
});
