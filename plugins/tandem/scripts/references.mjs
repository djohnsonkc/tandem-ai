// Design references: GitHub repos are shallow-cloned (read-only, cached) so Codex can read their
// components and styles; other web pages are screenshotted so Codex can see them.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { screenshot, VIEWPORTS } from './screenshots.mjs';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_REFERENCES = 6;
const URL_RE = /https?:\/\/[^\s<>"'`)\]]+/g;
const GH_RE = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/;

// Pull reference URLs out of free text. Each URL keeps the rest of its line as the user's note.
export function extractReferences(text, { exclude = [] } = {}) {
  const seen = new Set();
  const refs = [];
  // HTML comments hold the brief template's examples and hints, never real references.
  const visible = String(text || '').replace(/<!--[\s\S]*?-->/g, '');
  for (const line of visible.split(/\r?\n/)) {
    for (const m of line.matchAll(URL_RE)) {
      const url = m[0].replace(/[.,;:!?]+$/, '');
      if (seen.has(url) || exclude.some((e) => e && url.startsWith(e))) continue;
      seen.add(url);
      const note = line.replace(m[0], '').replace(/^[\s*\->:–—]+|[\s:–—-]+$/g, '').trim();
      const gh = url.match(GH_RE);
      if (gh) {
        const [, owner, repo, kind, ref, sub] = gh;
        refs.push({ type: 'github', url, note, owner, repo, kind: kind || 'tree', ref: ref || '', subpath: (sub || '').replace(/\/+$/, '') });
      } else if (!/^https?:\/\/github\.com\//.test(url)) {
        refs.push({ type: 'web', url, note });
      }
    }
  }
  return refs.slice(0, MAX_REFERENCES);
}

function fresh(marker) {
  try {
    return Date.now() - fs.statSync(marker).mtimeMs < MAX_AGE_MS;
  } catch {
    return false;
  }
}

function git(args, cwd) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
    // Never hang on a credential prompt: private repos work only with credentials git already has.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
}

// Shallow, read-only clone of a GitHub repo (or just the linked folder). Cached for a day.
export function fetchGithub(ref, refsDir) {
  const key = `${ref.owner}__${ref.repo}__${ref.ref || 'default'}__` +
    crypto.createHash('sha1').update(ref.subpath || '/').digest('hex').slice(0, 8);
  const dest = path.join(refsDir, key.replace(/[^\w.-]/g, '_'));
  const folder = ref.kind === 'blob' ? path.posix.dirname(ref.subpath || '.') : ref.subpath || '.';
  const dir = folder === '.' ? dest : path.join(dest, ...folder.split('/'));
  const marker = path.join(dest, '.tandem-fetched');
  if (fresh(marker) && fs.existsSync(dir)) return { ok: true, dir };

  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(refsDir, { recursive: true });
  const base = process.env.TANDEM_GITHUB_BASE || 'https://github.com';
  const remote = `${base}/${ref.owner}/${ref.repo}${process.env.TANDEM_GITHUB_BASE ? '' : '.git'}`;
  const args = ['clone', '--depth', '1', '--quiet'];
  if (ref.ref) args.push('--branch', ref.ref);
  if (folder !== '.') args.push('--filter=blob:none', '--sparse');
  args.push(remote, dest);
  let r = git(args, refsDir);
  if (r.status !== 0) {
    fs.rmSync(dest, { recursive: true, force: true });
    const why = (r.stderr || r.error?.message || '').trim().split(/\r?\n/).slice(-1)[0];
    return { ok: false, error: `Could not fetch ${ref.url}: ${why || 'git clone failed'}` };
  }
  if (folder !== '.') {
    r = git(['sparse-checkout', 'set', folder], dest);
    if (r.status !== 0 || !fs.existsSync(dir)) {
      return { ok: false, error: `Fetched ${ref.owner}/${ref.repo} but the folder "${folder}" was not found.` };
    }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return { ok: true, dir };
}

// Screenshot a reference website (desktop only). Cached for a day.
export function fetchWeb(ref, shotsDir) {
  const out = path.join(shotsDir, `ref-${crypto.createHash('sha1').update(ref.url).digest('hex').slice(0, 10)}.png`);
  if (fresh(out)) return { ok: true, path: out };
  return screenshot(ref.url, out, VIEWPORTS.desktop);
}

// Resolve every reference found in the given texts.
export function prepareReferences(texts, { refsDir, shotsDir, exclude }) {
  const refs = extractReferences(texts.filter(Boolean).join('\n'), { exclude });
  const repos = [];
  const images = [];
  const errors = [];
  for (const ref of refs) {
    if (ref.type === 'github') {
      const r = fetchGithub(ref, refsDir);
      if (r.ok) repos.push({ ...ref, dir: r.dir });
      else errors.push(r.error);
    } else {
      const r = fetchWeb(ref, shotsDir);
      if (r.ok) images.push({ ...ref, path: r.path });
      else errors.push(r.error);
    }
  }
  return { repos, images, errors };
}
