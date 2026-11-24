// Headless Chrome/Edge screenshots. No dependencies: uses a browser already installed on the machine.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const VIEWPORTS = {
  desktop: { width: 1440, height: 1000 },
  phone: { width: 390, height: 844 },
};

const CANDIDATES = {
  win32: [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
};

const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;

// Returns a shell command prefix for the browser, or null. TANDEM_BROWSER may be a full command string.
export function findBrowser() {
  if (process.env.TANDEM_BROWSER) return process.env.TANDEM_BROWSER;
  const found = (CANDIDATES[process.platform] || CANDIDATES.linux).find((p) => fs.existsSync(p));
  return found ? q(found) : null;
}

export function toUrl(target) {
  return /^[a-z]+:\/\//i.test(target) ? target : pathToFileURL(path.resolve(target)).href;
}

// Screenshot one URL or local file at one viewport. Returns { ok, path } or { ok:false, error }.
export function screenshot(target, outPng, { width, height }) {
  const browser = findBrowser();
  if (!browser) return { ok: false, error: 'No Chrome or Edge found (set TANDEM_BROWSER to its path).' };
  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  fs.rmSync(outPng, { force: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-browser-'));
  // Headless windows have a minimum width (~500px), so narrow viewports would lay out too wide and get
  // cropped. Render narrow viewports inside an iframe of exactly that size instead.
  let url = toUrl(target);
  if (width < 600) {
    const wrapper = path.join(profile, 'frame.html');
    fs.writeFileSync(
      wrapper,
      `<!doctype html><html><body style="margin:0;overflow:hidden"><iframe src="${url.replace(/"/g, '&quot;')}" ` +
        `style="border:0;display:block;width:${width}px;height:${height}px"></iframe></body></html>`
    );
    url = toUrl(wrapper);
  }
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--virtual-time-budget=5000',
    `--screenshot=${path.resolve(outPng)}`,
    url,
  ];
  const r = spawnSync(`${browser} ${args.map(q).join(' ')}`, { shell: true, timeout: 60_000, windowsHide: true, encoding: 'utf8' });
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {
    /* the browser may still hold a lock briefly */
  }
  if (fs.existsSync(outPng) && fs.statSync(outPng).size > 0) return { ok: true, path: outPng };
  const why = r.error ? r.error.message : (r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-1)[0] || `exit ${r.status}`;
  return { ok: false, error: `Screenshot of ${target} failed: ${why}` };
}

// Desktop + phone screenshots. Returns [{ label, path }] for the ones that worked, plus errors.
export function captureSet(target, dir, prefix) {
  const shots = [];
  const errors = [];
  for (const [label, vp] of Object.entries(VIEWPORTS)) {
    const r = screenshot(target, path.join(dir, `${prefix}${label}.png`), vp);
    if (r.ok) shots.push({ label, path: r.path });
    else errors.push(r.error);
  }
  return { shots, errors: [...new Set(errors)] };
}

export async function isUp(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2500), redirect: 'manual' });
    return true;
  } catch {
    return false;
  }
}
