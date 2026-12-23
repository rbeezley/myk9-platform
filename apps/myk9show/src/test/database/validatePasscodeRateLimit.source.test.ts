import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../../../..');
const source = readFileSync(
  resolve(repoRoot, 'supabase/functions/validate-passcode/index.ts'),
  'utf8'
);

describe('validate-passcode rate-limit integration', () => {
  it('checks a passcode only through the limiting database call', () => {
    expect(source).toContain("from './signInGate.ts'");
    expect(source).toContain("rpc('attempt_passcode_sign_in'");
    expect(source).not.toContain("rpc('validate_passcode'");
  });

  it('does not log submitted passcode material', () => {
    // Neither interpolated nor passed as an argument.
    expect(source).not.toMatch(
      /console\.\w+\([^\n]*(?:\$\{|[(,]\s*)(?:body\.)?(?:passcode\w*|body\b)/
    );
  });
});
