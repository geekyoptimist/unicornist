// Dev playtest of the viral loops: home (daily card), autoplayed Daily game to game over, then the challenge link.
// Usage: node scripts/viral-test.cjs <base url, e.g. http://localhost:5199/> <out dir>
const { chromium } = require('playwright');

/** Drives seat 0 with the bot brain (dev hook) until the game-over screen shows. */
async function autoplay(page) {
  await page.evaluate(() => {
    const mem = window.__uniBot.newMemory();
    let last = -1;
    const tick = () => {
      if (document.querySelector('.gameover')) return;
      const u = window.__uni;
      if (u && u.G.stage !== 'lobby' && !u.ctx.gameover) {
        try {
          const a = window.__uniBot.botStep(u.G, u.ctx, u.me, mem);
          if (a) u.moves[a.move]?.(...a.args);
          else if (u.ctx.currentPlayer === u.me && u.G.stage === 'main') u.moves.endTurn?.();
        } catch (e) {}
      }
      setTimeout(tick, 250);
    };
    tick();
  });
  await page.waitForSelector('.gameover', { timeout: 540000 });
}
(async () => {
  const [base, out = '.'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ctx.addInitScript(() => localStorage.setItem('unicornist.speed', '4'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  await p.goto(`${base}`);
  await p.waitForTimeout(2500);
  await p.fill('input[placeholder="e.g. Ada"]', 'Geeky');
  await p.fill('input[placeholder="e.g. Rocketly"]', 'Rocketly');
  await p.screenshot({ path: `${out}/1-home.png`, fullPage: true });
  await p.click('text=Play today’s board');
  await autoplay(p);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}/2-gameover.png`, fullPage: true });
  const daily = await p.$eval('.go-daily pre', (e) => e.textContent).catch(() => null);
  console.log('DAILY TEXT:\n' + daily);
  await p.click('text=Challenge a friend');
  const link = await p.evaluate(() => navigator.clipboard.readText());
  console.log('LINK: ' + link);
  const intent = await p.$eval('a.btn.primary.big', (e) => e.getAttribute('href'));
  console.log('INTENT: ' + decodeURIComponent(intent));
  // A friend opens the challenge link
  const fctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await fctx.addInitScript(() => localStorage.setItem('unicornist.speed', '4'));
  const f = await fctx.newPage();
  f.on('pageerror', (e) => console.error('friend pageerror', e.message));
  await f.goto(link);
  await f.waitForTimeout(2500);
  await f.screenshot({ path: `${out}/3-challenge-phone.png`, fullPage: true });
  await f.click('text=Accept the challenge');
  await autoplay(f);
  await f.waitForTimeout(2500);
  await f.screenshot({ path: `${out}/4-challenge-gameover-phone.png`, fullPage: true });
  console.log('VS: ' + (await f.$eval('.go-vs', (e) => e.textContent).catch(() => 'none')));
  // Back home: trophies, streak
  await p.click('text=Play again');
  await p.waitForTimeout(2000);
  await p.screenshot({ path: `${out}/5-home-after.png`, fullPage: true });
  await b.close();
})();
