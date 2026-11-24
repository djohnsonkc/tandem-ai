// Stand-in for headless Chrome/Edge in tests: writes a tiny PNG to the --screenshot= path and
// logs the URL it was asked to capture (FAKE_BROWSER_LOG).
import fs from 'node:fs';

const shot = process.argv.find((a) => a.startsWith('--screenshot='))?.slice('--screenshot='.length);
const url = process.argv[process.argv.length - 1];
if (process.env.FAKE_BROWSER_LOG) fs.appendFileSync(process.env.FAKE_BROWSER_LOG, url + '\n');
if (process.env.FAKE_BROWSER_FAIL) process.exit(1);
// 1x1 transparent PNG
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
if (shot) fs.writeFileSync(shot, png);
