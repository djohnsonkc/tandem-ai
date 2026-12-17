// Cost tracking for both agents: Claude's tokens from the session transcript, design cycles and their
// running totals, and the per-agent ledger and usage report.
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
const FAKE_BROWSER = path.join(HERE, 'fake-browser.mjs');
const PRICES = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plugins', 'tandem', 'scripts', 'prices.json'), 'utf8'));

const DESIGN = JSON.stringify({
  summary: 'A calm pricing page.',
  concepts: [{ name: 'Calm', rationale: 'Because.', spec: '## Layout', html: '<!doctype html><html><body><h1>Pricing</h1></body></html>' }],
});

let base, repo, data, transcript;

function run(sub, { input, args = [], extra } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, sub, ...args], {
    cwd: repo,
    input: input === undefined ? '' : typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: {
      ...process.env,
      CLAUDE_PLUGIN_DATA: data,
      TANDEM_CODEX_CMD: `"${process.execPath}" "${FAKE}"`,
      TANDEM_BROWSER: `"${process.execPath}" "${FAKE_BROWSER}"`,
      FAKE_BROWSER_LOG: path.join(base, 'browser.log'),
      FAKE_CODEX_REVIEW: DESIGN,
      ...extra,
    },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null };
}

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
const S = { session_id: 'sess-c' };
const submit = (prompt) => run('hook-prompt', { input: { ...S, cwd: repo, prompt, transcript_path: transcript } });
const stop = () => run('hook-stop', { input: { ...S, cwd: repo, transcript_path: transcript, last_assistant_message: 'Done.' } });
const ledger = () => {
  const f = path.join(repo, '.tandem', 'costs.csv');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split(/\r?\n/) : [];
};
const claudeRows = () => ledger().filter((r) => r.includes(',claude-turn,'));

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-costs-'));
  repo = path.join(base, 'repo');
  data = path.join(base, 'data');
  transcript = path.join(base, 'transcript.jsonl');
  fs.mkdirSync(repo);
  const g = (a) => spawnSync('git', a, { cwd: repo });
  g(['init', '-q']);
  write('index.html', '<h1>App</h1>\n');
  g(['add', '.']);
  g(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  fs.writeFileSync(transcript, userLine('earlier work') + '\n' + response('m-old').join('\n') + '\n');
});

// ------------------------------------------------------------ transcript reading and pricing

test('each response is counted once, even though it spans several transcript entries', () => {
  const r = readClaudeUsage(transcript, 0);
  assert.equal(r.responses, 1);
  assert.equal(r.groups.length, 1);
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
  assert.deepEqual(s.models, ['claude-opus-5-5']);
});

test('5-minute cache writes cost 1.25x input; totals without a breakdown are priced as 5-minute writes', () => {
  fs.writeFileSync(
    transcript,
    JSON.stringify({ type: 'assistant', message: { id: 'a', model: 'claude-sonnet-5', usage: { input_tokens: 0, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 0, output_tokens: 0 } } }) + '\n'
  );
  // claude-sonnet-5: 1M * $2 * 1.25 = $2.50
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

// ------------------------------------------------------------ hooks, cycles and the ledger

test('outside a design cycle, Claude turns are not charged to a design', () => {
  submit('fix a typo');
  append(response('t1'));
  stop();
  assert.deepEqual(claudeRows(), []);
});

test("inside a design cycle, Claude's turn is recorded with its agent and cycle", () => {
  submit('design a pricing page');
  const d = run('design', { args: ['--no-profile', 'a pricing page'] });
  const cycle = d.stdout.match(/cycle (c-\d{8}-\d{6})/)[1];
  append(response('t1'));
  stop();
  const rows = claudeRows();
  assert.equal(rows.length, 1);
  assert.match(rows[0], new RegExp(`,claude-turn,ok,,claude-opus-5-5,claude-opus-5-5,50100,30000,1000,0\\.1864,design a pricing page,claude,${cycle}$`));
  assert.match(run('cycle').stdout, /So far: Codex \$0\.05 · Claude \$0\.19 · total \$0\.24/);
});

test('tokens from before the turn started are not counted', () => {
  run('cycle', { args: ['new'] });
  submit('next round');
  append(response('t2', { output: 5, write1h: 0, read: 0, input: 0 }));
  stop();
  const rows = claudeRows();
  assert.equal(rows.length, 1);
  assert.match(rows[0], /,claude-turn,ok,,claude-opus-5-5,claude-opus-5-5,0,0,5,/);
});

test('a second Stop in the same turn does not count the tokens again', () => {
  run('cycle', { args: ['new'] });
  submit('go');
  append(response('t3'));
  stop();
  stop();
  assert.equal(claudeRows().length, 1);
});

test('a turn with no Claude responses records nothing', () => {
  run('cycle', { args: ['new'] });
  submit('go');
  append(userLine('interrupted'));
  stop();
  assert.deepEqual(claudeRows(), []);
});

test('an unreadable transcript never breaks the Stop hook or invents numbers', () => {
  run('cycle', { args: ['new'] });
  submit('go');
  append(response('t4'));
  fs.rmSync(transcript);
  fs.mkdirSync(transcript); // replaced by a directory: it can't be read as a transcript
  const r = stop();
  assert.equal(r.code, 0);
  // Tandem may skip the turn or record "Claude cost unavailable", but never a priced row.
  for (const row of claudeRows()) assert.match(row, /,claude-turn,unavailable,,Claude cost unavailable,/);
});

test('approval closes the cycle, reports its cost, and later turns are not charged to it', () => {
  submit('design a pricing page');
  const d = run('design', { args: ['--no-profile', 'a pricing page'] });
  const id = d.stdout.match(/\[id: ([\w.-]+)\]/)[1];
  append(response('t5'));
  stop();
  submit('go with A');
  const a = run('approve', { args: [id] });
  assert.match(a.stdout, /Design cycle c-\d{8}-\d{6} closed\. It cost Codex \$0\.05 · Claude \$0\.19 · total \$0\.24/);
  append(response('t6'));
  stop();
  assert.equal(claudeRows().length, 1);
  assert.match(run('cycle').stdout, /no design cycle is active/);
});

test('cycle new closes the current cycle and starts another; refinements stay in the same cycle', () => {
  const first = run('design', { args: ['--no-profile', 'a page'] }).stdout.match(/cycle (c-[\d-]+)/)[1];
  const again = run('design', { args: ['--no-profile', 'a page, warmer'] }).stdout.match(/cycle (c-[\d-]+)\): Codex \$0\.10/);
  assert.ok(again, 'second run in the same cycle doubles the Codex total');
  assert.equal(again[1], first);
  const n = run('cycle', { args: ['new'] }).stdout;
  assert.match(n, new RegExp(`Closed ${first} \\(Codex \\$0\\.10`));
});

test('cycle state is ignored by git', () => {
  run('design', { args: ['--no-profile', 'a page'] });
  assert.match(fs.readFileSync(path.join(repo, '.tandem', '.gitignore'), 'utf8'), /^cycle\.json$/m);
});

test('usage splits Codex runs and Claude turns', () => {
  submit('design');
  run('design', { args: ['--no-profile', 'a page'] });
  append(response('t7'));
  stop();
  const out = run('usage').stdout;
  assert.match(out, /Codex \(designs and reviews\)\nToday\s+1 runs\s+30\.0K in/);
  assert.match(out, /Claude \(turns inside Tandem design cycles\)\nToday\s+1 turns\s+50\.1K in \(30\.0K cached\) \+ 1\.0K out · ≈\$0\.19/);
});
