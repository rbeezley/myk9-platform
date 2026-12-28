/**
 * Unit tests for the Phase 1b credential classifier.
 *
 * Assertion-first against the EXACT strings the field can emit — including a
 * trailing-space value and a zero-width-prefixed paste (the ui-id-shapes
 * convention: test the real input, not the canonical form). Zero-width inputs
 * are built via String.fromCharCode so the source stays plain ASCII.
 */

import { describe, it, expect } from 'vitest';
import {
  classifyCredential,
  describeCodeProblem,
  normalizeCredential,
  resolveLiveHint,
  resolveSignInHeading,
} from './SmartSignInPage.helpers';

const ZWSP = String.fromCharCode(0x200b); // zero-width space (common in pasted text)
const BOM = String.fromCharCode(0xfeff); // byte-order mark

describe('normalizeCredential', () => {
  it('strips edge whitespace + zero-width chars and lowercases', () => {
    expect(normalizeCredential('  Foo@Bar.com  ')).toBe('foo@bar.com');
    expect(normalizeCredential(`${ZWSP}eh2p9`)).toBe('eh2p9');
    expect(normalizeCredential(`aa260${BOM}`)).toBe('aa260');
  });

  it('preserves internal whitespace (so classify can reject it)', () => {
    expect(normalizeCredential(' a b ')).toBe('a b');
  });
});

describe('classifyCredential', () => {
  it('classifies emails by @ presence (no full RFC validation)', () => {
    expect(classifyCredential('jane@example.com')).toBe('email');
    expect(classifyCredential('  Jane@Example.com ')).toBe('email');
    expect(classifyCredential('not-an-email@')).toBe('email'); // @ is the branch signal only
  });

  it('classifies all five passcode prefixes (a/j/s/e + 4 chars)', () => {
    expect(classifyCredential('aa260')).toBe('passcode'); // admin
    expect(classifyCredential('j9f3b')).toBe('passcode'); // judge
    expect(classifyCredential('s1234')).toBe('passcode'); // steward
    expect(classifyCredential('eh2p9')).toBe('passcode'); // exhibitor
  });

  it('classifies a trailing-space passcode after normalization', () => {
    expect(classifyCredential('eh2p9 ')).toBe('passcode');
  });

  it('classifies a zero-width-prefixed pasted passcode', () => {
    expect(classifyCredential(`${ZWSP}eh2p9`)).toBe('passcode');
  });

  it('rejects the empty string', () => {
    expect(classifyCredential('')).toBe('invalid');
    expect(classifyCredential('   ')).toBe('invalid');
  });

  it('rejects internal whitespace / newlines (even with an @)', () => {
    expect(classifyCredential('foo bar')).toBe('invalid');
    expect(classifyCredential('a b@c.com')).toBe('invalid');
    expect(classifyCredential('aa\n260')).toBe('invalid');
  });

  it('rejects a 5-char string with a bad role prefix or non-alphanumeric body', () => {
    expect(classifyCredential('xa260')).toBe('invalid'); // x is not a role letter
    expect(classifyCredential('aa2!0')).toBe('invalid'); // body not [a-z0-9]
  });

  it('rejects wrong-length almost-passcodes', () => {
    expect(classifyCredential('aa26')).toBe('invalid'); // 4 chars
    expect(classifyCredential('aa2609')).toBe('invalid'); // 6 chars
  });
});

describe('resolveSignInHeading', () => {
  it('names the committed passcode step even in passcode-only mode', () => {
    // passcodeOnly's "Enter a show passcode" describes the step just left, so
    // the committed step has to win over it.
    expect(resolveSignInHeading({ kind: 'passcode', step: 'passcode', passcodeOnly: true })).toBe(
      'Join the show'
    );
    expect(resolveSignInHeading({ kind: 'passcode', step: 'passcode', passcodeOnly: false })).toBe(
      'Join the show'
    );
  });

  it('prefers the show-entry heading over the generic one', () => {
    expect(
      resolveSignInHeading({
        kind: 'invalid',
        step: 'input',
        passcodeOnly: false,
        entryShowName: 'Cedar Valley',
      })
    ).toBe('Sign in to enter Cedar Valley');
  });

  it('keeps account language as soon as the credential classifies as an email', () => {
    expect(resolveSignInHeading({ kind: 'email', step: 'input', passcodeOnly: false })).toBe(
      'Sign in to your account'
    );
    expect(resolveSignInHeading({ kind: 'invalid', step: 'input', passcodeOnly: false })).toBe(
      'Sign in'
    );
  });

  it('names who the code-only screen is talking to', () => {
    const codeOnly = { kind: 'invalid', step: 'input', passcodeOnly: true } as const;
    expect(resolveSignInHeading(codeOnly)).toBe('Helping at a show?');
    expect(resolveSignInHeading({ ...codeOnly, hasAccount: true })).toBe('Enter your code');
    expect(resolveSignInHeading({ ...codeOnly, replaced: true })).toBe('Enter your new code');
  });
});

describe('describeCodeProblem', () => {
  it('counts what was typed when the length is wrong', () => {
    expect(describeCodeProblem('s7k2')).toBe('Codes are 5 characters. You have typed 4.');
    expect(describeCodeProblem('s7k2mm')).toBe('Codes are 5 characters. You have typed 6.');
  });

  it('names the letters a code can start with when five characters cannot be one', () => {
    expect(describeCodeProblem('z7k2m')).toBe(
      'That doesn’t look like a show code. Codes are A, J, S or E followed by 4 letters or numbers.'
    );
  });

  it('is silent for an empty box and a well-formed code', () => {
    expect(describeCodeProblem('')).toBe('');
    expect(describeCodeProblem('S7K2M')).toBe('');
  });
});

describe('resolveLiveHint', () => {
  it('stays silent for values that classify as neither branch', () => {
    expect(resolveLiveHint('invalid')).toBe('');
  });

  it('names the branch a passcode would take', () => {
    expect(resolveLiveHint('passcode')).toBe("Looks like a show passcode. You'll be signed in");
  });

  it('stays silent for an email — the password field is already visible', () => {
    expect(resolveLiveHint('email')).toBe('');
  });
});
