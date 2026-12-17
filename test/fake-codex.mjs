// Stand-in for `codex exec --json` used by tests. Controlled by environment variables:
//   FAKE_CODEX_REVIEW      JSON written to the -o file (the "review")
//   FAKE_CODEX_EXIT        exit code (default 0)
//   FAKE_CODEX_STDERR      text written to stderr
//   FAKE_CODEX_USAGE       JSON usage object for the turn.completed event ("none" to omit the event)
//   FAKE_CODEX_NO_OFILE    if set, don't write -o (review only appears in the event stream)
//   FAKE_CODEX_PROMPT_OUT  file to save the received prompt (stdin) and args into
//   FAKE_CODEX_COMMANDS    "blocked": every shell command is rejected by the sandbox; "ok": one command succeeds
import fs from 'node:fs';

const args = process.argv.slice(2);
const oIdx = args.indexOf('-o');
const outFile = oIdx >= 0 ? args[oIdx + 1] : null;
const prompt = fs.readFileSync(0, 'utf8');

if (process.env.FAKE_CODEX_PROMPT_OUT) {
  fs.appendFileSync(process.env.FAKE_CODEX_PROMPT_OUT, JSON.stringify({ args, prompt }) + '\n');
}
if (process.env.FAKE_CODEX_STDERR) process.stderr.write(process.env.FAKE_CODEX_STDERR);
const code = Number(process.env.FAKE_CODEX_EXIT || 0);
const review = process.env.FAKE_CODEX_REVIEW || '{"verdict":"approve","summary":"ok","findings":[]}';
const usage =
  process.env.FAKE_CODEX_USAGE ||
  '{"input_tokens":30000,"cached_input_tokens":20000,"output_tokens":3000,"reasoning_output_tokens":1000}';

const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
emit({ type: 'thread.started', thread_id: 'fake' });
emit({ type: 'turn.started' });
if (process.env.FAKE_CODEX_COMMANDS === 'no-host') {
  // Seen live with an incomplete Codex install (codex-cli 0.162): the shell tool's host is missing.
  emit({ type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Code Mode is unavailable because failed to spawn code-mode host' } });
  process.stderr.write('ERROR codex_core::tools::router: error=failed to spawn code-mode host C:\\x\\codex-code-mode-host.exe: The system cannot find the file specified. (os error 2)\n');
} else if (process.env.FAKE_CODEX_COMMANDS === 'blocked') {
  process.stderr.write('ERROR codex_core::tools::router: error=exec_command failed: CreateProcess { message: "Rejected(`powershell.exe -Command Get-ChildItem` rejected: blocked by policy)" }\n');
} else if (process.env.FAKE_CODEX_COMMANDS === 'ok') {
  emit({ type: 'item.completed', item: { id: 'cmd_1', type: 'command_execution', command: 'Get-ChildItem', aggregated_output: 'src', exit_code: 0, status: 'completed' } });
}
if (code === 0) emit({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: review } });
if (usage !== 'none') emit({ type: 'turn.completed', usage: JSON.parse(usage) });
if (code === 0 && outFile && !process.env.FAKE_CODEX_NO_OFILE) fs.writeFileSync(outFile, review);
process.exit(code);
