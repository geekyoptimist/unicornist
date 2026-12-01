// Usage: node scripts/shot.cjs <url> <out.png> [waitMs] [w] [h]
const { chromium } = require('playwright');
(async () => {
  const [url, out, wait = '6000', w = '1400', h = '900'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  p.on('console', (m) => m.type() === 'error' && console.error('console', m.text()));
  await p.goto(url);
  await p.waitForTimeout(+wait);
  await p.screenshot({ path: out });
  await b.close();
})();
