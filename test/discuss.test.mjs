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

const REPLY = (over = {}) =>
  JSON.stringify({
    message: 'I would pick Postgres: the data is relational.',
    status: 'continue',
    position: 'Use Postgres.',
    disagreements: ['Claude prefers SQLite for simplicity.'],
    questionsForUser: [],
    ...over,
  });

const CHECK = (over = {}) => JSON.stringify({ outcome: 'agreement', positionAccurate: true, corrections: [], note: '', ...over });
const DRAFT = 'Recommendation: Postgres (Codex), one container (Claude).';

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
      FAKE_CODEX_REVIEW: REPLY(),
      ...extra,
    },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const discuss = (sub, message = '', extra = {}, more = []) => run(['discuss', sub, ...more], { input: message, extra });
const sendCard = (over = {}, draft = DRAFT) => discuss('card', draft, { FAKE_CODEX_REVIEW: CHECK(over) });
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

// ------------------------------------------------------------------ the conversation

const BRIEF = 'Which database for the job queue? One box, about 1K jobs a day.';
const PROPOSAL = 'SEALED-CLAUDE-PROPOSAL: SQLite, because it is one file and enough for 1K jobs a day.';
// Start a discussion and capture both independent proposals (round trip 1).
const open = (extra = {}, more = []) => {
  discuss('start', BRIEF, {}, more);
  return discuss('propose', PROPOSAL, extra);
};

test('start records the brief and waits for Claude\'s sealed proposal; Codex is not called yet', () => {
  const r = discuss('start', BRIEF, {}, ['--topic', 'Pick a database']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /discussion d-\d{8}-\d{6} started: Pick a database/);
  assert.match(r.stdout, /write your own proposal now, before you see Codex's/);
  assert.equal(prompts().length, 0);
  assert.equal(state().status, 'proposing');
});

test('independent proposals: Codex proposes from the brief alone and never sees Claude\'s sealed proposal', () => {
  const r = open({}, ['--topic', 'Pick a database']);
  assert.equal(r.code, 0, r.stderr);
  const [call] = prompts();
  assert.match(call.prompt, /### The brief \(written by Claude for both of you; it holds no opinions\)\n\nWhich database for the job queue\?/);
  assert.doesNotMatch(call.prompt, /SEALED-CLAUDE-PROPOSAL/);
  assert.match(call.prompt, /This is the independent proposal\. Claude has already committed its own proposal/);
  assert.match(r.stdout, /round trip 1 of 3 · independent proposals are in/);
  assert.match(r.stdout, /Codex's independent proposal \(written without seeing yours\):\nI would pick Postgres/);
  assert.match(r.stdout, /Next: Both proposals are in\. Compare them honestly/);
  assert.equal(state().status, 'exchanging');
});

test("after the proposals, Codex sees both and is asked to critique Claude's", () => {
  open();
  discuss('reply', 'Postgres is sturdier, but one box makes SQLite enough.');
  const second = prompts()[1].prompt;
  assert.match(second, /### Claude's independent proposal \(sealed until both proposals were in\)\n\nSEALED-CLAUDE-PROPOSAL/);
  assert.match(second, /### Your independent proposal \(Codex\)\n\nI would pick Postgres/);
  assert.match(second, /### Claude\n\nPostgres is sturdier/);
  assert.match(second, /critique Claude's proposal as candidly as Claude critiques yours\. Credit the strongest ideas/);
  assert.match(second, /round trip 2 of 3/);
});

test('every Codex call is read-only, uses the partner rules and the reply schema', () => {
  open({}, ['--topic', 'Pick a database']);
  const [call] = prompts();
  assert.equal(call.args[call.args.indexOf('--sandbox') + 1], 'read-only');
  assert.match(call.args[call.args.indexOf('--output-schema') + 1], /discuss-schema\.json$/);
  assert.match(call.prompt, /You are Codex, Claude's discussion partner/);
  assert.match(call.prompt, /# Discussion: Pick a database/);
});

test('the topic defaults to the first line of the brief', () => {
  discuss('start', '# Naming the CLI\nShould it be "td" or "tandem"?');
  assert.equal(state().topic, 'Naming the CLI');
});

test('each reply shows position, disagreements, cost and what to do next', () => {
  open();
  const r = discuss('reply', 'two');
  assert.match(r.stdout, /Tandem discuss d-[\d-]+ · stage 1 · round trip 2 of 3 · Codex status: continue/);
  assert.match(r.stdout, /Codex:\nI would pick Postgres/);
  assert.match(r.stdout, /Codex's position: Use Postgres\./);
  assert.match(r.stdout, /Open disagreements:\n- Claude prefers SQLite/);
  assert.match(r.stdout, /Cost so far: Codex \$0\.10 · Claude \$0\.000 · total \$0\.10 \(this stage \$0\.10 of \$1\.00\)/);
  assert.match(r.stdout, /Next: Reply with `discuss reply`, or send your draft card with `discuss card`/);
});

test('the conversation is saved as a readable record, ignored by git by default', () => {
  open({}, ['--topic', 'Pick a database']);
  const md = conversation();
  assert.match(md, /^# Discussion: Pick a database/);
  assert.match(md, /## The brief\n\nWhich database/);
  assert.match(md, /### Claude's independent proposal \(sealed until both were in\)\n\nSEALED-CLAUDE-PROPOSAL/);
  assert.match(md, /### Codex's independent proposal\n\nI would pick Postgres[\s\S]*\*\*Position:\*\* Use Postgres\./);
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  for (const line of ['refs/', 'discussion.json', 'discussions/']) assert.match(gi, new RegExp(`^${line.replace('.', '\\.')}$`, 'm'));
});

test('keepDiscussions: true lets conversations be committed', () => {
  open();
  write('.tandem/config.json', JSON.stringify({ keepDiscussions: true }));
  discuss('reply', 'two');
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  assert.doesNotMatch(gi, /^discussions\/$/m);
  assert.match(gi, /^discussion\.json$/m);
});

// ------------------------------------------------------------------ states and the user's decision

test('commands are only accepted in the right state', () => {
  assert.match(discuss('reply', 'x').stdout, /no discussion is open/);
  discuss('start', BRIEF);
  assert.match(discuss('reply', 'x').stdout, /can't reply now\. The discussion is proposing/);
  assert.match(discuss('card').stdout, /can't present the card now/);
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/);
  discuss('propose', PROPOSAL);
  assert.match(discuss('propose', 'again').stdout, /can't propose now\. The discussion is exchanging/);
  assert.match(discuss('adjust', 'note').stdout, /can't adjust now/);
  assert.equal(prompts().length, 1);
});

test("Codex checks Claude's draft card before the user sees it", () => {
  open();
  const c = sendCard();
  assert.equal(c.code, 0, c.stderr);
  const call = prompts()[1];
  assert.match(call.args[call.args.indexOf('--output-schema') + 1], /card-check-schema\.json$/);
  assert.match(call.prompt, /## Claude's draft card for the user\n\nRecommendation: Postgres \(Codex\), one container \(Claude\)\./);
  assert.match(call.prompt, /Check this draft card before the user sees it/);
  assert.match(c.stdout, /Label for the card: Agreement/);
  assert.match(c.stdout, /Codex confirms its position is represented accurately/);
  assert.match(c.stdout, /You may call it a joint recommendation/);
  assert.match(c.stdout, /not permission to make consequential changes/);
  assert.equal(state().status, 'awaiting-user');
  assert.match(conversation(), /### Card\n\nRecommendation: Postgres[\s\S]*\*\*Codex's check:\*\* Agreement/);
});

test('when Codex disputes the card, its corrections are shown and it is not called joint', () => {
  open();
  const c = sendCard({ outcome: 'partial-agreement', positionAccurate: false, corrections: ['I recommended Postgres for its tooling, not for scale.'], note: 'Run a load test first.' });
  assert.match(c.stdout, /Label for the card: Partial agreement \(Codex disputes how its position is described\)/);
  assert.match(c.stdout, /NOT represented accurately\. Show its corrections on the card, word for word:\n- I recommended Postgres for its tooling, not for scale\./);
  assert.match(c.stdout, /Codex's note for the user: Run a load test first\./);
  assert.match(c.stdout, /Don't call it a joint recommendation/);
});

test('if Codex cannot check the card, it is labeled not verified by both', () => {
  open();
  const c = discuss('card', DRAFT, { FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.match(c.stdout, /Label for the card: Not verified by both/);
  assert.match(c.stdout, /Not verified by both: Codex's check failed \(Codex exited with code 1: boom\)/);
  assert.equal(state().status, 'awaiting-user');
});

test('at the cost limit the card is not sent to Codex and is labeled not verified', () => {
  write('.tandem/config.json', JSON.stringify({ maxStageCostUsd: 0.05 }));
  open(); // $0.052: at the limit
  const c = sendCard();
  assert.match(c.stdout, /Not verified by both: the cost limit was reached/);
  assert.equal(prompts().length, 1);
});

test('the card check does not use up a round trip', () => {
  open();
  discuss('reply', 'two');
  discuss('reply', 'three'); // 3 of 3
  assert.match(sendCard().stdout, /Label for the card: Agreement/);
  assert.equal(prompts().length, 4);
});

test('a card needs a draft', () => {
  open();
  assert.match(discuss('card').stdout, /give your draft card on stdin/);
  assert.equal(state().status, 'exchanging');
});

test('after the card nothing more goes to Codex until the user decides', () => {
  open();
  sendCard();
  assert.match(discuss('reply', 'more').stdout, /can't reply now\. The discussion is awaiting-user/);
  assert.match(discuss('status').stdout, /Waiting for the user's decision/);
  assert.equal(prompts().length, 2);
});

test('approval is only accepted after a card, and closes the discussion with its cost', () => {
  submit('discuss');
  open();
  append(response('t1'));
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/);
  sendCard();
  const e = discuss('end', '', {}, ['approved']);
  assert.match(e.stdout, /discussion d-[\d-]+ closed \(approved\)\. It cost Codex \$0\.10 · Claude \$0\.19 · total \$0\.29/);
  assert.match(conversation(), /_Card presented to the user\._[\s\S]*_Closed: approved \(Agreement\) by the user/);
  assert.match(discuss('status').stdout, /no discussion is open/);
  assert.equal(rowsOf('claude-turn').length, 1);
  append(response('after')); // building after approval is not charged to the discussion
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
});

test('the user can cancel (reject) at any point', () => {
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

test('adjust starts a new stage with fresh limits, and the user note reaches Codex verbatim', () => {
  open();
  discuss('reply', 'two');
  discuss('reply', 'three');
  sendCard();
  const a = discuss('adjust', 'Go with Postgres, but keep it to one container.');
  assert.match(a.stdout, /stage 2 of discussion d-[\d-]+ started/);
  assert.match(a.stdout, /Fresh limits: 3 round trips or \$1\.00/);
  assert.equal(state().status, 'exchanging');
  const r = discuss('reply', 'Taking the note: one container.');
  assert.match(r.stdout, /stage 2 · round trip 1 of 3/);
  assert.match(r.stdout, /this stage \$0\.05 of \$1\.00/);
  assert.match(prompts()[4].prompt, /### The user \(a note that starts stage 2\)\n\nGo with Postgres, but keep it to one container\./);
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/); // the old card no longer stands
});

test('starting a new discussion closes the open one as superseded', () => {
  open();
  const r = discuss('start', 'second brief');
  assert.match(r.stdout, /Closed the previous discussion d-[\d-]+ \(superseded\)/);
});

test('a discussion saved by the first lite version (status "active") carries on as exchanging', () => {
  open();
  const s = state();
  s.status = 'active';
  fs.writeFileSync(path.join(repo, '.tandem', 'discussion.json'), JSON.stringify(s));
  assert.match(discuss('reply', 'two').stdout, /round trip 2 of 3/);
});

// ------------------------------------------------------------------ limits

test('after 3 round trips nothing more is sent, and Claude is told to present the card', () => {
  open();
  discuss('reply', 'two');
  const third = discuss('reply', 'three');
  assert.match(third.stdout, /round trip 3 of 3/);
  assert.match(third.stdout, /Next: Limit reached \(3 of 3 round trips used in this stage\)\. Write your draft card and send it with `discuss card`/);
  assert.match(prompts()[2].prompt, /It is the last one/);
  assert.match(discuss('reply', 'four').stdout, /not sent\. Limit reached/);
  assert.equal(prompts().length, 3);
});

test('the stage cost limit stops the conversation', () => {
  write('.tandem/config.json', JSON.stringify({ maxStageCostUsd: 0.06 }));
  open(); // $0.052
  const second = discuss('reply', 'two'); // $0.104: over the limit after this reply
  assert.match(second.stdout, /Next: Limit reached \(this stage has cost \$0\.10, at or over its \$0\.06 limit\)/);
  assert.match(discuss('reply', 'three').stdout, /not sent/);
  assert.equal(prompts().length, 2);
});

test("Claude's tokens so far in the turn count toward the combined $1.00 limit", () => {
  submit('discuss the db');
  open(); // Codex $0.05
  for (let i = 0; i < 6; i++) append(response(`t${i}`)); // Claude 6 × $0.1864 = $1.12 so far this turn
  const r = discuss('reply', 'two');
  assert.match(r.stdout, /not sent\. Limit reached \(this stage has cost \$1\.17, at or over its \$1\.00 limit\)/);
  assert.match(r.stdout, /Codex \$0\.05 · Claude \$1\.12 · total \$1\.17/);
});

test("Claude's work earlier in the turn, before the discussion started, is not counted", () => {
  submit('look into the db, then discuss it with Codex');
  for (let i = 0; i < 6; i++) append(response(`pre${i}`)); // $1.12 of unrelated work
  const r = open();
  assert.match(r.stdout, /Claude \$0\.000/);
  assert.equal(prompts().length, 1);
});

test('agree and needs-user statuses send Claude to the card', () => {
  open();
  const agree = discuss('reply', 'two', { FAKE_CODEX_REVIEW: REPLY({ status: 'agree', disagreements: [] }) });
  assert.match(agree.stdout, /Next: Codex agrees\. If you agree too, write your draft card/);
  const needs = discuss('reply', 'three', { FAKE_CODEX_REVIEW: REPLY({ status: 'needs-user', questionsForUser: ['Is the data shared across teams?'] }) });
  assert.match(needs.stdout, /Questions for the user:\n- Is the data shared across teams\?/);
  assert.match(needs.stdout, /Next: Codex needs the user's input\. Write your draft card/);
});

// ------------------------------------------------------------------ failures and references

test('a Codex failure is reported, nothing is counted, and the proposal can be sent again', () => {
  discuss('start', BRIEF);
  const fail = discuss('propose', PROPOSAL, { FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.equal(fail.code, 1);
  assert.match(fail.stdout, /Codex did not reply\. Codex exited with code 1: boom/);
  assert.match(fail.stdout, /send it again with `discuss propose`/);
  assert.equal(state().status, 'proposing');
  assert.equal(state().roundTrips, 0);
  assert.equal(state().messages.length, 1);
  assert.match(discuss('propose', PROPOSAL).stdout, /independent proposals are in/);
});

test('a reply without a message is rejected as unusable', () => {
  const r = open({ FAKE_CODEX_REVIEW: '{"status":"agree"}' });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /unusable reply/);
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
  const r = discuss('propose', PROPOSAL);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(prompts()[0].prompt, /Reference folders cloned for this discussion[\s\S]*- https:\/\/github\.com\/acme\/design-skill \(.*my favorite skill.*\) → \.tandem\/refs\//);
  assert.ok(fs.existsSync(path.join(repo, state().refs[0].dir, 'SKILL.md')));
});

test('a warning says so when Codex could not read the project', () => {
  for (const mode of ['blocked', 'no-host']) {
    assert.match(open({ FAKE_CODEX_COMMANDS: mode }).stdout, /WARNING: Codex could not read any project files/, mode);
  }
  assert.doesNotMatch(open({ FAKE_CODEX_COMMANDS: 'ok' }).stdout, /WARNING/);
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
  assert.match(rows[1], new RegExp(`,discuss,ok,,codex default,gpt-6\\.2-sol,30000,20000,3000,0\\.0520,Pick a database,codex,${id}$`));
});

test('an older ledger from the full Tandem keeps its rows and gets the new columns', () => {
  const old = 'date,run,status,outputs,model,priced_as,input_tokens,cached_input_tokens,output_tokens,est_cost_usd,request';
  const oldRow = '2026-11-24T00:00:00.000Z,design,ok,x-a,codex default,gpt-6.2-sol,1,0,1,0.0001,old';
  write('.tandem/costs.csv', `${old}\n${oldRow}\n`);
  open();
  const rows = ledger();
  assert.equal(rows[0], `${old},agent,cycle`);
  assert.equal(rows[1], oldRow);
  assert.match(rows[2], /,discuss,ok,/);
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
