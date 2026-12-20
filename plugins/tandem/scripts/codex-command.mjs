// Finds the Codex CLI and returns how to start it directly, without a shell: { file, args } or { error }.
// Nothing Tandem passes to Codex (folder names, the model from a project's config) can then run as a command.

import fs from 'node:fs';
import path from 'node:path';

const NOT_FOUND = 'Codex CLI not found. Install it with `npm i -g @openai/codex`.';
const WINDOWS = process.platform === 'win32';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return isFile(p);
  } catch {
    return false;
  }
}

// npm installs `codex` on Windows as codex.cmd, a batch file that only a shell can run. It names the Node
// entry point it starts, e.g. "%dp0%\node_modules\@openai\codex\bin\codex.js", so Tandem starts that instead.
function entryPointOf(shim) {
  const m = /"%(?:dp0%|~dp0)\\?([^"%]*@openai\\codex\\[^"%]+\.js)"/i.exec(fs.readFileSync(shim, 'utf8'));
  const entry = m && path.resolve(path.dirname(shim), m[1]);
  return entry && isFile(entry) ? entry : '';
}

function launch(file) {
  if (/\.[cm]?js$/i.test(file)) return { file: process.execPath, args: [file] };
  if (!WINDOWS || /\.exe$/i.test(file)) return { file, args: [] };
  let entry = '';
  try {
    if (/\.cmd$/i.test(file)) entry = entryPointOf(file);
  } catch (e) {
    return { error: `Tandem can't read ${file} to find Codex: ${e.message}` };
  }
  if (entry) return { file: process.execPath, args: [entry] };
  return {
    error: `Tandem can't start ${file} without a shell. Set TANDEM_CODEX_CMD to the full path of codex.exe, or of Codex's codex.js.`,
  };
}

// On Windows a command can be named without its extension.
const variants = (p) => (WINDOWS && !/\.(exe|cmd|bat|ps1|[cm]?js)$/i.test(p) ? [`${p}.exe`, `${p}.cmd`] : [p]);

export function resolveCodex(env = process.env) {
  // One path to an executable or a Node entry point, not a command line. Quotes around the whole path are fine.
  const custom = (env.TANDEM_CODEX_CMD || '').trim().replace(/^"([^"]*)"$/, '$1');
  if (custom) {
    const found = [...variants(path.resolve(custom)), path.resolve(custom)].find(isFile);
    return found
      ? launch(found)
      : { error: `TANDEM_CODEX_CMD is not a file: ${custom}. It takes the path of one executable or Node entry point, without arguments.` };
  }
  // Only absolute PATH folders count, so a `codex` inside the project is never picked up by accident.
  const dirs = (env.PATH || '').split(path.delimiter).map((d) => d.replace(/^"(.*)"$/, '$1')).filter((d) => path.isAbsolute(d));
  // The first match is the user's Codex. If it can't be started, say so rather than run a different one.
  const first = dirs.flatMap((d) => variants(path.join(d, 'codex'))).find(WINDOWS ? isFile : isExecutable);
  return first ? launch(first) : { error: NOT_FOUND };
}
