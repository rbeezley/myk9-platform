import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { isIsolatedTarget } from '../helpers/isolatedFixtures';
import { signInAsSecretary, signInAsExhibitor } from '../helpers/testUsers';

test.skip(!isIsolatedTarget(), 'isolated only');
test('trace cold', async ({ page }) => {
  test.setTimeout(120_000);
  const lines: string[] = [];
  const t0 = Date.now();
  page.on('request', r => {
    const u = r.url();
    if ((u.includes('/rest/v1/')) && r.method() !== 'OPTIONS') {
      const s = decodeURIComponent(u.split('/rest/v1/')[1]!);
      lines.push(`${Date.now() - t0}ms ${r.method()} ${s.slice(0, 70)} ... ${s.slice(-150)}`);
    }
  });
  if (process.env.TRACE_ROLE === 'exhibitor') await signInAsExhibitor(page, '/exhibitor/entries');
  else await signInAsSecretary(page, '/secretary/dashboard');
  await page.waitForTimeout(45_000);
  writeFileSync(process.env.TRACE_OUT ?? '/tmp/trace.txt', lines.join('\n'));
});
