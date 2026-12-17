// Claude's token use for one turn, read from the session transcript that Claude Code passes to hooks
// (`transcript_path`). Each response carries `message.model` and `message.usage`; Claude Code writes one
// transcript entry per content block, so a response is counted once, by message id.
//
// The transcript format is not a documented interface. Everything here is defensive: anything unreadable
// returns null, and the caller reports "Claude cost unavailable" instead of failing.

import fs from 'node:fs';

// Byte size of the transcript now. The prompt hook stores it so the Stop hook reads only this turn.
export function transcriptSize(file) {
  if (!file) return null;
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
}

// Strip a context-window tag ("[1m]") or a date suffix so ids match prices.json.
export function normalizeModel(model) {
  return String(model || '')
    .replace(/\[.*\]$/, '')
    .replace(/-\d{8}$/, '')
    .trim();
}

// Sums Claude's usage in the transcript from byte `from` to the end, grouped by model and speed.
// Returns { responses, groups: [{ model, fast, input, cacheWrite5m, cacheWrite1h, cacheRead, output }] },
// or null if the transcript can't be read.
export function readClaudeUsage(file, from = 0) {
  let text;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const start = Math.min(Math.max(0, Number(from) || 0), size);
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      text = buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
  const seen = new Set();
  const groups = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = e.message;
    const u = msg?.usage;
    if (e.type !== 'assistant' || !u || typeof u !== 'object') continue;
    const key = msg.id || e.requestId || e.uuid;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const model = normalizeModel(msg.model);
    const fast = u.speed === 'fast';
    const gk = `${model}|${fast}`;
    if (!groups.has(gk)) groups.set(gk, { model, fast, input: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 });
    const g = groups.get(gk);
    const n = (v) => Number(v) || 0;
    g.input += n(u.input_tokens);
    g.cacheRead += n(u.cache_read_input_tokens);
    g.output += n(u.output_tokens);
    if (u.cache_creation && typeof u.cache_creation === 'object') {
      g.cacheWrite5m += n(u.cache_creation.ephemeral_5m_input_tokens);
      g.cacheWrite1h += n(u.cache_creation.ephemeral_1h_input_tokens);
    } else {
      g.cacheWrite5m += n(u.cache_creation_input_tokens);
    }
  }
  return { responses: seen.size, groups: [...groups.values()] };
}

// Estimated USD at API rates for one group, or null if the model has no price.
// Cache writes cost 1.25x (5 min) or 2x (1 h) the input rate. Fast mode scales every input-side rate
// by fast/standard input and uses the fast output rate; with no fast price the estimate is unknown.
function groupCost(g, claudePrices) {
  const p = claudePrices?.models?.[g.model];
  if (!p) return null;
  let scale = 1;
  let outRate = p.output;
  if (g.fast) {
    if (!p.fast) return null;
    scale = p.fast.input / p.input;
    outRate = p.fast.output;
  }
  const write5m = p.cacheWrite5m ?? p.input * 1.25;
  const write1h = p.cacheWrite1h ?? p.input * 2;
  const read = p.cacheRead ?? p.input * 0.1;
  return (
    (g.input * p.input + g.cacheWrite5m * write5m + g.cacheWrite1h * write1h + g.cacheRead * read) * scale + g.output * outRate
  ) / 1e6;
}

// Collapses a readClaudeUsage() result into Tandem's usage shape ({input, cachedInput, output, reasoning},
// where cachedInput is a subset of input, as for Codex) plus a cost and the models seen.
export function summarizeClaudeUsage(read, claudePrices) {
  if (!read || !read.groups.length) return null;
  const usage = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };
  let cost = 0;
  let costKnown = true;
  for (const g of read.groups) {
    usage.input += g.input + g.cacheWrite5m + g.cacheWrite1h + g.cacheRead;
    usage.cachedInput += g.cacheRead;
    usage.output += g.output;
    const c = groupCost(g, claudePrices);
    if (c == null) costKnown = false;
    else cost += c;
  }
  const models = [...new Set(read.groups.map((g) => g.model + (g.fast ? ' (fast)' : '')))];
  return { usage, cost: costKnown ? cost : null, models, responses: read.responses };
}
