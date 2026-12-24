import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('tests under api/', () => {
  // Vercel deploys every file under api/ as a public function unless its name starts with "_".
  it('are named so Vercel does not deploy them', () => {
    const deployedTests = readdirSync(resolve(__dirname, '../../../api'), { recursive: true })
      .map(String)
      .filter(file => /\.(test|spec)\.[tj]sx?$/.test(file))
      .filter(file => !file.split(/[\\/]/).some(part => part.startsWith('_')));

    expect(deployedTests).toEqual([]);
  });
});
