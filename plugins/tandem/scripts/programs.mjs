// Finds programs on PATH by full path. Windows can look in the current folder first when a program is started by
// name, so a cloned repository could supply its own git.exe or codex.exe. Always start programs by full path.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WINDOWS = process.platform === 'win32';

export function isFile(p) {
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

// The first match for any of these file names, or ''. Only absolute PATH folders count: "." could be the project.
export function findOnPath(names, env = process.env) {
  const dirs = (env.PATH || '').split(path.delimiter).map((d) => d.replace(/^"(.*)"$/, '$1')).filter((d) => path.isAbsolute(d));
  return dirs.flatMap((d) => names.map((n) => path.join(d, n))).find(WINDOWS ? isFile : isExecutable) || '';
}

// Without git on PATH, this names a file that doesn't exist, so the call fails as it would for a missing git.
const GIT = findOnPath([WINDOWS ? 'git.exe' : 'git']) || fileURLToPath(new URL('./git-not-found', import.meta.url));

export const runGit = (args, options) => spawnSync(GIT, args, { encoding: 'utf8', windowsHide: true, ...options });
