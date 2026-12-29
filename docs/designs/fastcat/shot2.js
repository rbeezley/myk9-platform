const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch();
  for (const [n, w, h] of [['rollcall',1180,820],['rollcall-phone',390,844],['timer-warning',1180,820],['fix-list',1180,620]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await p.goto('file://' + path.join(dir, n + '.html'));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(dir, n + '.png') });
    await p.close();
  }
  await b.close();
})();
