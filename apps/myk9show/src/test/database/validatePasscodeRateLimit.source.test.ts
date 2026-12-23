import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../../../..');
const source = readFileSync(
  resolve(repoRoot, 'supabase/functions/validate-passcode/index.ts'),
  'utf8'
);

const CONSOLE_CALL = /console\.\w+\([\s\S]*?\);/g;

/** Whether a console call passes the code, ignoring the words in its message text. */
function logsTheCode(call: string) {
  const code = call
    .replace(/'[^'\n]*'|"[^"\n]*"/g, '')
    .replace(/`[^`]*`/g, text => (text.match(/\$\{[^}]*\}/g) ?? []).join(' '));
  return /\b(passcode\w*|body)\b/.test(code);
}

describe('validate-passcode rate-limit integration', () => {
  it('checks a passcode only through the limiting database call', () => {
    expect(source).toContain("from './signInGate.ts'");
    expect(source).toContain("rpc('attempt_passcode_sign_in'");
    expect(source).not.toContain("rpc('validate_passcode'");
  });

  it('does not log submitted passcode material', () => {
    expect(source.match(CONSOLE_CALL)?.length).toBeGreaterThan(0);
    expect((source.match(CONSOLE_CALL) ?? []).filter(logsTheCode)).toEqual([]);
  });

  it.each([
    'console.log(passcode);',
    'console.log(passcodePrefix);',
    'console.log(body.passcode);',
    "console.log('code', passcode);",
    'console.error(`[Auth] ${passcode.charAt(0)}`);',
    "console.log(\n  'body',\n  body\n);",
  ])('would catch %s', call => {
    expect((call.match(CONSOLE_CALL) ?? []).filter(logsTheCode)).toHaveLength(1);
  });
});
