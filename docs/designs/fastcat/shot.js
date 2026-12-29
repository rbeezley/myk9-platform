const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch();
  const shoot = async (name, width, height) => {
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await p.goto('file://' + path.join(dir, name + '.html'));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(dir, name + '.png') });
    await p.close();
  };
  await shoot('tablet', 1180, 820);
  await shoot('phone-list', 390, 844);
  await shoot('phone-entry', 390, 844);
  const ph = await b.newPage({ viewport: { width: 828, height: 884 }, deviceScaleFactor: 2 });
  const img = n => 'data:image/png;base64,' + require('fs').readFileSync(path.join(dir, n + '.png')).toString('base64');
  await ph.setContent(`<body style="margin:0;background:#d9d3c7;display:flex;gap:16px;padding:16px"><img width=390 src="${img('phone-list')}"><img width=390 height=844 src="${img('phone-entry')}">`);
  await ph.screenshot({ path: path.join(dir, 'phone.png'), clip: { x: 0, y: 0, width: 828, height: 876 } });
  await b.close();
})();
