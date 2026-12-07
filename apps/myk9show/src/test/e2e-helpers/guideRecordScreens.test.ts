import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXPECTED_SCREENS } from './guideRecordScreens';

describe('screens the rendered-text record must hold', () => {
  const record = JSON.parse(
    readFileSync(resolve(__dirname, '../../../../../docs/user-guides/rendered-text.json'), 'utf8')
  ) as { screens: { role: string; screen: string }[] };
  const key = (s: { role: string; screen: string }) => `${s.role} | ${s.screen}`;

  it('lists each screen once', () => {
    const keys = EXPECTED_SCREENS.map(key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('matches the committed record exactly', () => {
    expect(record.screens.map(key).sort()).toEqual(EXPECTED_SCREENS.map(key).sort());
  });
});
