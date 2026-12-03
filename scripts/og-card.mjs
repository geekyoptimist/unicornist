// Rebuild public/og.png from a screenshot of the live game (open /?demo, wait for the board).
// Tuned for a 1440x900 capture. Needs Chrome, and puppeteer-core resolvable from this process
// (npm install --no-save puppeteer-core). pngquant is used when it is on PATH.
//
//   node scripts/og-card.mjs screenshot.png public/og.png
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch {
  console.error('Rebuild needs puppeteer-core: npm install --no-save puppeteer-core');
  process.exit(1);
}

const [shotArg, outArg] = process.argv.slice(2);
if (!shotArg || !outArg) {
  console.error('Usage: node scripts/og-card.mjs <screenshot.png> <out.png>');
  process.exit(1);
}
const shot = path.resolve(shotArg);
const out = path.resolve(outArg);
const buf = fs.readFileSync(shot);
const shotW = buf.readUInt32BE(16);
const shotH = buf.readUInt32BE(20);
// Crop tuned on a 1440x900 ?demo capture: zoom into the board, keep the log panel out of frame.
const sx = shotW / 1440;
const sy = shotH / 900;
const displayW = Math.round(1680 * sx);
const displayH = Math.round(1050 * sy);
const marginLeft = Math.round(-560 * sx);
const marginTop = Math.round(-150 * sy);
const font = pathToFileURL(path.resolve('server/fonts/BricolageGrotesque.ttf')).href;
const shotUrl = pathToFileURL(shot).href;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<style>
  @font-face { font-family: Bricolage; src: url('${font}'); font-weight: 100 900; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 630px; overflow: hidden; background: #1d1640; }
  .card { width: 1200px; height: 630px; display: flex; background: #fff; font-family: Bricolage, sans-serif; color: #1d1640; }
  .side { width: 500px; height: 630px; padding: 34px 32px 26px; display: flex; flex-direction: column; background: linear-gradient(165deg, #f4edff 0%, #fff 48%, #fff4ea 100%); border-right: 4px solid #1d1640; }
  .brand { display: flex; align-items: center; gap: 12px; font-size: 42px; font-weight: 800; letter-spacing: -0.03em; line-height: 1; }
  .horn { width: 34px; height: 34px; }
  h1 { margin-top: 22px; font-size: 46px; line-height: 1.05; font-weight: 800; letter-spacing: -0.03em; }
  .sub { margin-top: 10px; font-size: 28px; line-height: 1.15; font-weight: 800; }
  .bots { margin-top: 22px; display: grid; gap: 8px; }
  .bot { display: flex; align-items: center; gap: 10px; font-size: 22px; font-weight: 800; }
  .bot span.co { font-weight: 600; opacity: 0.7; font-size: 16px; margin-left: 4px; }
  .badge { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; font-size: 15px; font-weight: 800; border: 3px solid #1d1640; flex: none; }
  .res { margin-top: auto; display: flex; flex-wrap: wrap; gap: 6px; }
  .pill { font-size: 16px; font-weight: 800; padding: 5px 9px; border-radius: 999px; border: 2px solid #1d1640; }
  .fine { margin-top: 10px; font-size: 14px; font-weight: 700; opacity: 0.7; }
  .frame { width: 700px; height: 630px; overflow: hidden; background: #7ec8e3; }
  .shot { width: ${displayW}px; height: ${displayH}px; max-width: none; margin-left: ${marginLeft}px; margin-top: ${marginTop}px; }
</style></head>
<body>
  <div class="card">
    <div class="side">
      <div class="brand">
        <svg class="horn" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 56 18v28L32 60 8 46V18z" fill="#FF5FA2" stroke="#1D1640" stroke-width="4" stroke-linejoin="round"/><path d="M32 14 38 40H26z" fill="#FFD84D" stroke="#1D1640" stroke-width="3" stroke-linejoin="round"/></svg>
        Unicornist
      </div>
      <h1>Catan for startups.</h1>
      <p class="sub">Race founder bots to a \$1B IPO.</p>
      <div class="bots">
        <div class="bot"><i class="badge" style="background:#1d1640;color:#fff">SJ</i> Steve Jobs <span class="co">Apple</span></div>
        <div class="bot"><i class="badge" style="background:#f97316;color:#1d1640">JB</i> Jeff Bezos <span class="co">Amazon</span></div>
        <div class="bot"><i class="badge" style="background:#2563eb;color:#fff">MZ</i> Mark Zuckerberg <span class="co">Facebook</span></div>
        <div class="bot"><i class="badge" style="background:#e11d48;color:#fff">SB</i> Sara Blakely <span class="co">Spanx</span></div>
      </div>
      <div class="res">
        <span class="pill" style="background:#c8553d;color:#fff">Code</span>
        <span class="pill" style="background:#2e7d32;color:#fff">Talent</span>
        <span class="pill" style="background:#9ccc4a;color:#1d1640">Users</span>
        <span class="pill" style="background:#f2b830;color:#1d1640">Cash</span>
        <span class="pill" style="background:#8a9ba8;color:#1d1640">IP</span>
      </div>
      <p class="fine">Free. No sign-up. Parody, not affiliated.</p>
    </div>
    <div class="frame"><img class="shot" src="${shotUrl}" alt="" /></div>
  </div>
</body></html>`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uni-og-'));
const htmlPath = path.join(dir, 'card.html');
const rawPath = path.join(dir, 'card.png');
fs.writeFileSync(htmlPath, html);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle0' });
await page.screenshot({ path: rawPath, clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();

fs.mkdirSync(path.dirname(out), { recursive: true });
const quant = spawnSync('pngquant', ['--quality=65-85', '--speed', '1', '--force', '-o', out, rawPath], { stdio: 'inherit' });
if (quant.status !== 0) fs.copyFileSync(rawPath, out);
const done = fs.readFileSync(out);
console.log(`${out} ${done.readUInt32BE(16)}x${done.readUInt32BE(20)} ${done.length} bytes`);
