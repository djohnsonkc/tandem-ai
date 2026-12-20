// /tandem:discuss: the Claude ⇄ Codex conversation, its limits, the user's decision, and cost tracking for
// both agents (Codex runs, and Claude's tokens read from the session transcript).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCodex } from '../plugins/tandem/scripts/codex-command.mjs';
import { normalizeModel, readClaudeUsage, summarizeClaudeUsage } from '../plugins/tandem/scripts/claude-usage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'tandem.mjs');
const FAKE = path.join(HERE, 'fake-codex.mjs');
const PRICES = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'prices.json'), 'utf8'));

const EVAL = (over = {}) =>
  JSON.stringify({ evaluation: 'I would pick Postgres: the data is relational.', recommendation: 'Use Postgres.', questionsForUser: [], ...over });

let base, repo, data, transcript, promptLog;

function run(args, { input = '', extra = {} } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: {
      ...process.env,
      TANDEM_DATA_DIR: data,
      TANDEM_CODEX_CMD: FAKE,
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
const open = (extra = {}, more = []) => discuss('start', BRIEF, extra, more);

test('start sends the brief to Codex, read-only, and returns its reply', () => {
  const r = open({}, ['--topic', 'Pick a database']);
  assert.equal(r.code, 0, r.stderr);
  const [call] = prompts();
  assert.equal(call.args[call.args.indexOf('--sandbox') + 1], 'read-only');
  assert.match(call.args[call.args.indexOf('--output-schema') + 1], /evaluation-schema\.json$/);
  assert.match(call.prompt, /You are Codex, Claude's partner in a Tandem discussion/);
  assert.match(call.prompt, /# Discussion: Pick a database/);
  assert.match(call.prompt, /### Round 1: Claude's brief\n\nWhich database/);
  assert.match(call.prompt, /Round 1: answer Claude's latest brief with your own evaluation/);
  assert.match(r.stdout, /Tandem discuss d-[\d-]+ · round 1 · Codex has replied/);
  assert.match(r.stdout, /Codex's evaluation:\nI would pick Postgres/);
  assert.match(r.stdout, /Codex's recommendation: Use Postgres\./);
  assert.match(r.stdout, /Cost: this round \$0\.05 so far \(Tandem pauses before a Codex call at \$1\.00\) · whole discussion \$0\.05 \(Codex \$0\.05 · Claude \$0\.000\)/);
  assert.match(r.stdout, /present one recommendation to the user/);
  assert.match(r.stdout, /Approving is not permission to make consequential changes/);
  assert.equal(state().status, 'awaiting-user');
});

test('a round makes exactly one Codex call, then waits for the user', () => {
  open();
  assert.match(discuss('retry').stdout, /can't retry now\. Waiting for the user's decision/);
  assert.match(discuss('status').stdout, /Waiting for the user's decision/);
  assert.equal(prompts().length, 1);
});

test("Codex's questions for the user are shown", () => {
  const r = open({ FAKE_CODEX_REVIEW: EVAL({ questionsForUser: ['Will other teams share the data?'] }) });
  assert.match(r.stdout, /Questions for the user:\n- Will other teams share the data\?/);
  assert.match(conversation(), /Questions for the user:\n- Will other teams share the data\?/);
});

test('the conversation is saved as a readable record, ignored by git by default', () => {
  open({}, ['--topic', 'Pick a database']);
  const md = conversation();
  assert.match(md, /^# Discussion: Pick a database/);
  assert.match(md, /## Round 1\n\n### Claude's brief\n\nWhich database/);
  assert.match(md, /### Codex's evaluation\n\nI would pick Postgres[\s\S]*\*\*Recommendation:\*\* Use Postgres\./);
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  for (const line of ['refs/', 'discussion.json', 'discussions/']) assert.match(gi, new RegExp(`^${line.replace('.', '\\.')}$`, 'm'));
});

test('keepDiscussions: true lets conversations be committed', () => {
  open();
  write('.tandem/config.json', JSON.stringify({ keepDiscussions: true }));
  discuss('round', 'again');
  const gi = fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8');
  assert.doesNotMatch(gi, /^discussions\/$/m);
  assert.match(gi, /^discussion\.json$/m);
});

test('the topic defaults to the first line of the brief', () => {
  discuss('start', '# Naming the CLI\nShould it be "td" or "tandem"?');
  assert.equal(state().topic, 'Naming the CLI');
});

// ------------------------------------------------------------------ the brief's character limit

test('a brief over 2,000 characters is refused without calling Codex; one at the limit is sent', () => {
  const over = discuss('start', 'x'.repeat(2001));
  assert.equal(over.code, 1);
  assert.match(over.stdout, /the brief is 2001 characters; the limit is 2000\. Codex was not called/);
  assert.equal(prompts().length, 0);
  assert.match(discuss('status').stdout, /no discussion is open/);
  assert.equal(discuss('start', 'x'.repeat(2000)).code, 0);
  assert.equal(prompts().length, 1);
});

test('a refused brief leaves the open discussion as it was', () => {
  open();
  const before = state();
  assert.equal(discuss('start', 'x'.repeat(2001)).code, 1);
  assert.equal(discuss('round', 'x'.repeat(2001)).code, 1);
  assert.equal(discuss('round', '').code, 1);
  assert.deepEqual(state(), before);
  assert.equal(prompts().length, 1);
});

test('maxBriefChars changes the limit; an invalid value falls back to the default', () => {
  write('.tandem/config.json', JSON.stringify({ maxBriefChars: 20 }));
  assert.match(open().stdout, /the limit is 20\./);
  write('.tandem/config.json', JSON.stringify({ maxBriefChars: 0 }));
  assert.match(discuss('start', 'x'.repeat(2001)).stdout, /the limit is 2000\./);
});

test("Codex is asked for a short reply (targetReplyChars), and a longer one is still shown in full", () => {
  const long = 'y'.repeat(2500);
  const r = open({ FAKE_CODEX_REVIEW: EVAL({ evaluation: long }) });
  assert.match(prompts()[0].prompt, /Aim for at most 2000 characters in your whole reply/);
  assert.ok(r.stdout.includes(long));
  write('.tandem/config.json', JSON.stringify({ targetReplyChars: 800 }));
  open();
  assert.match(prompts()[1].prompt, /Aim for at most 800 characters/);
});

// ------------------------------------------------------------------ asking again and the user's decision

test('asking again sends the new brief, with the earlier brief and reply', () => {
  open();
  const r = discuss('round', 'The user says: assume 3 app servers next year.');
  assert.match(r.stdout, /round 2 · Codex has replied/);
  assert.match(r.stdout, /this round \$0\.05 so far \(.* at \$1\.00\) · whole discussion \$0\.10 \(Codex \$0\.10/);
  const p = prompts()[1].prompt;
  assert.match(p, /### Round 1: Claude's brief\n\nWhich database/);
  assert.match(p, /### Round 1: Codex's evaluation\n\nI would pick Postgres[\s\S]*Recommendation: Use Postgres\./);
  assert.match(p, /### Round 2: Claude's brief\n\nThe user says: assume 3 app servers next year\./);
  assert.match(p, /Round 2: answer Claude's latest brief/);
  assert.match(conversation(), /## Round 2\n\n### Claude's brief\n\nThe user says/);
});

test('approval closes the discussion with its cost', () => {
  submit('discuss');
  open();
  append(response('t1'));
  const e = discuss('end', '', {}, ['approved']);
  assert.match(e.stdout, /discussion d-[\d-]+ closed \(approved\) after 1 round\. It cost \$0\.24 \(Codex \$0\.05 · Claude \$0\.19\)/);
  assert.match(conversation(), /_Closed: approved by the user after round 1/);
  assert.match(discuss('status').stdout, /no discussion is open/);
  assert.equal(rowsOf('claude-turn').length, 1);
  append(response('after')); // building after approval is not charged to the discussion
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
});

test('approval needs a reply from Codex in this round', () => {
  open();
  discuss('round', 'Look again.', { FAKE_CODEX_EXIT: '1' });
  assert.match(discuss('end', '', {}, ['approved']).stdout, /can't approve now/);
});

test('Claude weighing the reply is charged to the discussion; its later, unrelated turns are not', () => {
  submit('discuss');
  open();
  append(response('weighing')); // after Codex's reply, in the same turn
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
  submit('unrelated: fix a typo'); // the user moves on without deciding
  append(response('unrelated'));
  stop();
  assert.equal(rowsOf('claude-turn').length, 1);
  assert.match(discuss('status').stdout, /Claude \$0\.19\)/);
});

test('the user can reject (cancel) at any point', () => {
  open({ FAKE_CODEX_EXIT: '1' });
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

test('a discussion saved by 0.6.0 carries on in the matching state', () => {
  open();
  const old = (status, messages) => fs.writeFileSync(path.join(repo, '.tandem', 'discussion.json'), JSON.stringify({ ...state(), status, messages }));
  const brief = state().messages[0];
  old('evaluating', [brief]);
  assert.match(discuss('retry').stdout, /Codex has replied/);
  // 0.6.0's comparison messages from Codex have no text
  old('comparing', [brief, { role: 'codex', kind: 'comparison', outcome: 'agreement', round: 1 }]);
  assert.match(discuss('round', 'again').stdout, /round 2 · Codex has replied/);
});

// ------------------------------------------------------------------ the round's cost cap

// Round 2, in a turn where Claude has already spent $0.19.
const againAfterSpending = (cap) => {
  open();
  write('.tandem/config.json', JSON.stringify(cap));
  submit('ask again');
  append(response('t1'));
  return discuss('round', 'Look again.');
};

test("Claude's tokens so far in the turn count; at the cap, Tandem pauses and asks, with the cost so far", () => {
  const p = againAfterSpending({ maxRoundCostUsd: 0.1 });
  assert.equal(p.code, 0);
  assert.match(p.stdout, /paused before calling Codex\. The round's cost cap is reached \(this round has cost \$0\.19, at or over its \$0\.10 cap\)/);
  assert.match(p.stdout, /Ask the user: let Codex reply\? That raises this round's cap by \$0\.10, to \$0\.20/);
  assert.match(p.stdout, /`discuss retry --over-cap`/);
  assert.match(p.stdout, /does not forecast the next call[\s\S]*If no, Tandem skips this Codex call/);
  assert.equal(prompts().length, 1);
  assert.equal(state().status, 'asking');
  assert.match(discuss('retry').stdout, /paused before calling Codex/); // still paused without the user's yes
  assert.equal(prompts().length, 1);
});

test('--over-cap sends the saved brief, adds exactly one more cap, and a new round starts fresh', () => {
  againAfterSpending({ maxRoundCostUsd: 0.1 });
  const c = discuss('retry', '', {}, ['--over-cap']);
  assert.match(c.stdout, /round 2 · Codex has replied[\s\S]*a Codex call at \$0\.20\)/);
  assert.match(prompts()[1].prompt, /### Round 2: Claude's brief\n\nLook again\./);
  assert.match(conversation(), /The user let Codex reply; the round's cap is now \$0\.20/);
  stop();
  submit('ask again');
  assert.match(discuss('round', 'once more').stdout, /this round \$0\.05 so far \(.* at \$0\.10\)/);
});

test('failed calls count toward the cap, and Tandem pauses again after each allowance', () => {
  write('.tandem/config.json', JSON.stringify({ maxRoundCostUsd: 0.05 }));
  const fail = { FAKE_CODEX_EXIT: '1' }; // still reports $0.052 of usage
  open(fail);
  assert.match(discuss('retry').stdout, /paused before calling Codex/);
  assert.match(discuss('retry', '', fail, ['--over-cap']).stdout, /Codex did not reply/);
  assert.match(discuss('retry').stdout, /paused before calling Codex[\s\S]*to \$0\.15/);
  assert.equal(prompts().length, 2);
});

test('--over-cap below the cap changes nothing', () => {
  open({ FAKE_CODEX_EXIT: '1', FAKE_CODEX_USAGE: 'none' });
  assert.match(discuss('retry', '', {}, ['--over-cap']).stdout, /this round \$0\.05 so far \(.* at \$1\.00\)/);
});

test('the older maxStageCostUsd setting is still honored', () => {
  assert.match(againAfterSpending({ maxStageCostUsd: 0.05 }).stdout, /at or over its \$0\.05 cap/);
});

test("Claude's work earlier in the turn, before the discussion started, is not counted", () => {
  submit('look into the db, then discuss it with Codex');
  for (let i = 0; i < 6; i++) append(response(`pre${i}`)); // $1.12 of unrelated work
  const r = open();
  assert.match(r.stdout, /Claude \$0\.000/);
  assert.equal(prompts().length, 1);
});

// ------------------------------------------------------------------ failures and references

test('a Codex failure is reported, and the saved brief can be sent again', () => {
  const fail = open({ FAKE_CODEX_EXIT: '1', FAKE_CODEX_STDERR: 'ERROR: boom' });
  assert.equal(fail.code, 1);
  assert.match(fail.stdout, /Codex did not reply\. Codex exited with code 1: boom/);
  assert.match(fail.stdout, /send it again with `discuss retry`/);
  assert.equal(state().status, 'asking');
  assert.equal(state().messages.length, 1);
  assert.match(discuss('round', 'x').stdout, /can't start another round now/);
  assert.match(discuss('retry').stdout, /round 1 · Codex has replied/);
  assert.match(prompts()[1].prompt, /Which database for the job queue/);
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
  const r = discuss('start', 'Design a landing page. Apply https://github.com/acme/design-skill (my favorite skill)', { TANDEM_GITHUB_BASE: gh });
  assert.match(r.stdout, /References cloned for Codex: https:\/\/github\.com\/acme\/design-skill/);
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

// ------------------------------------------------------------------ starting Codex

const WINDOWS = process.platform === 'win32';

// Looks Codex up on PATH: the given folders, then the real PATH without any folder that holds a real Codex.
function onPath(...dirs) {
  const real = process.env.PATH.split(path.delimiter).filter((d) => !['codex', 'codex.exe', 'codex.cmd'].some((f) => fs.existsSync(path.join(d, f))));
  return { TANDEM_CODEX_CMD: '', PATH: [...dirs, ...real].join(path.delimiter) };
}

test('project config cannot run a command: every setting reaches Codex as one plain argument', () => {
  for (const model of ['x" & echo hi> INJECTED & rem "', '$(touch INJECTED)', '`touch INJECTED`', '"; touch INJECTED; "', '%PATH%']) {
    write('.tandem/config.json', JSON.stringify({ model }));
    const r = open();
    assert.match(r.stdout, /Codex has replied/);
    const { args } = prompts().at(-1);
    assert.equal(args[args.indexOf('-m') + 1], model);
    assert.ok(!fs.existsSync(path.join(repo, 'INJECTED')), model);
  }
});

test('Codex and the project can be in folders with spaces', () => {
  const tool = path.join(base, 'my tools', 'fake codex.mjs');
  fs.mkdirSync(path.dirname(tool));
  fs.copyFileSync(FAKE, tool);
  repo = path.join(base, 'my $HOME & project');
  fs.mkdirSync(repo);
  for (const cmd of [tool, `"${tool}"`]) {
    assert.match(open({ TANDEM_CODEX_CMD: cmd }).stdout, /Codex has replied/);
    const { args } = prompts().at(-1);
    assert.equal(args[args.indexOf('-C') + 1], repo);
  }
});

test('a native executable is started directly', () => {
  assert.deepEqual(resolveCodex({ TANDEM_CODEX_CMD: process.execPath }), { file: process.execPath, args: [] });
});

test("Windows: npm's codex.cmd is not run; the entry point it names is", { skip: !WINDOWS }, () => {
  const npm = path.join(base, 'npm global');
  const entry = path.join(npm, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.copyFileSync(FAKE, entry);
  fs.writeFileSync(path.join(npm, 'node_modules', '@openai', 'codex', 'package.json'), '{"type":"module"}');
  const ran = path.join(base, 'SHIM_RAN');
  const shim = path.join(npm, 'codex.cmd');
  fs.writeFileSync(
    shim,
    `@ECHO off\r\necho x> "${ran}"\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n`
  );
  for (const extra of [onPath(npm), { TANDEM_CODEX_CMD: shim }, { TANDEM_CODEX_CMD: path.join(npm, 'codex') }]) {
    assert.match(open(extra).stdout, /Codex has replied/);
  }
  assert.equal(prompts().length, 3);
  assert.ok(!fs.existsSync(ran));
});

test('Windows: a wrapper Tandem does not recognize gets a clear error, not a shell', { skip: !WINDOWS }, () => {
  const dir = path.join(base, 'bin');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'codex.cmd'), '@echo x> "%~dp0RAN"\r\n');
  assert.match(open(onPath(dir)).stdout, /can't start .*codex\.cmd without a shell\. Set TANDEM_CODEX_CMD/);
  assert.ok(!fs.existsSync(path.join(dir, 'RAN')));
});

// A folder whose codex.cmd looks like npm's and leads to the fake Codex.
function npmCodex(name) {
  const dir = path.join(base, name);
  const bin = path.join(dir, 'node_modules', '@openai', 'codex', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(FAKE, path.join(bin, 'codex.js'));
  fs.writeFileSync(path.join(bin, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(dir, 'codex.cmd'), '"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
  return dir;
}

test('Windows: an unrecognized codex earlier on PATH is reported, not skipped for a later one', { skip: !WINDOWS }, () => {
  const wrapper = path.join(base, 'wrapper');
  fs.mkdirSync(wrapper);
  fs.writeFileSync(path.join(wrapper, 'codex.cmd'), '@echo hi\r\n');
  const npm = npmCodex('npm');
  assert.match(open(onPath(wrapper, npm)).stdout, /can't start .*wrapper\\codex\.cmd without a shell/);
  assert.equal(prompts().length, 0);
  assert.match(open(onPath(npm, wrapper)).stdout, /Codex has replied/);
});

test('Windows: a codex.cmd that cannot be read gets a clear error', { skip: !WINDOWS }, () => {
  const npm = npmCodex('npm');
  const deny = spawnSync('icacls', [path.join(npm, 'codex.cmd'), '/deny', '*S-1-1-0:(RD)'], { encoding: 'utf8' });
  assert.equal(deny.status, 0, deny.stderr);
  assert.match(open(onPath(npm)).stdout, /can't read .*codex\.cmd to find Codex: /);
});

test('Windows: a git.exe inside the project is never run', { skip: !WINDOWS }, () => {
  const top = repo;
  repo = path.join(top, 'sub'); // Tandem starts here; only the real git can tell that the project is `top`
  fs.mkdirSync(repo);
  fs.copyFileSync(process.execPath, path.join(repo, 'git.exe'));
  assert.match(open({ NoDefaultCurrentDirectoryInExePath: undefined }).stdout, /Codex has replied/);
  assert.ok(fs.existsSync(path.join(top, '.tandem', 'discussion.json')));
  assert.ok(!fs.existsSync(path.join(repo, '.tandem')));
});

test('macOS and Linux: codex is found on PATH', { skip: WINDOWS }, () => {
  const dir = path.join(base, 'bin dir');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  assert.match(open(onPath(dir)).stdout, /Codex has replied/);
});

test('a codex inside the project is never used', () => {
  for (const f of ['codex', 'codex.exe', 'codex.cmd']) {
    write(f, 'x');
    fs.chmodSync(path.join(repo, f), 0o755);
  }
  assert.match(open(onPath('.', '')).stdout, /Codex CLI not found\. Install it/);
});

test('TANDEM_CODEX_CMD with arguments is refused with an explanation', () => {
  const r = open({ TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"` });
  assert.match(r.stdout, /TANDEM_CODEX_CMD is not a file: .*without arguments/);
  assert.equal(prompts().length, 0);
});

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

test("Claude's turn is recorded when it ends", () => {
  submit('discuss the db');
  open({}, ['--topic', 'Pick a database']);
  append(response('t1'));
  stop();
  const rows = rowsOf('claude-turn');
  assert.equal(rows.length, 1);
  assert.match(rows[0], new RegExp(`,claude-turn,ok,,claude-opus-5-5,claude-opus-5-5,50100,30000,1000,0\\.1864,Pick a database,claude,${state().id}$`));
  assert.match(discuss('status').stdout, /whole discussion \$0\.24 \(Codex \$0\.05 · Claude \$0\.19\)/);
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
