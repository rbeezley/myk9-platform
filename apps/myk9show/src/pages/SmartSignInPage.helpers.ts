/**
 * SmartSignInPage helpers (Phase 1b) — pure credential classification.
 *
 * The single email-or-passcode field disambiguates client-side which branch a
 * keystroke belongs to. Kept pure + dependency-free of React so the rules are
 * unit-testable against the exact strings the field emits (per the
 * assertion-first / ui-id-shapes convention).
 *
 * The actual smart-input page (SmartSignInPage.tsx) + confirmation flow land in
 * the second 1b PR; this module is the foundation it builds on.
 */

import { parsePasscode, type UserRole as RingsideRole } from '@myk9/ringside';

export type CredentialKind = 'email' | 'passcode' | 'invalid';

/**
 * Plain-language ringside role for user-facing copy (the §2.2 confirmation).
 * INTENT: never show the raw enum — "could my mom use this?".
 */
export function humanizeRingsideRole(role: RingsideRole): string {
  switch (role) {
    case 'admin':
      return 'show admin';
    case 'judge':
      return 'judge';
    case 'steward':
      return 'gate steward';
    case 'exhibitor':
      return 'exhibitor';
  }
}

/**
 * Leading/trailing ASCII whitespace + zero-width chars (U+200B ZWSP, U+FEFF
 * BOM). Built from an escape string so no invisible characters live in source.
 */
const EDGE_JUNK = new RegExp('^[\\s\\u200B\\uFEFF]+|[\\s\\u200B\\uFEFF]+$', 'g');
const PASSCODE_SHAPE = /^[ajse][a-z0-9]{4}$/;

/**
 * Normalize a raw field value before classification: strip leading/trailing
 * whitespace and zero-width characters, then lowercase (passcodes are
 * lowercase; emails are case-insensitive). Internal whitespace is intentionally
 * preserved here so {@link classifyCredential} can reject it.
 */
export function normalizeCredential(raw: string): string {
  return raw.replace(EDGE_JUNK, '').toLowerCase();
}

/**
 * Classify a raw credential as an email branch, a passcode branch, or invalid.
 *
 * Order (first match wins), after normalization:
 *  1. empty / contains internal whitespace → `invalid`
 *  2. contains `@` → `email` (branch signal only — Supabase does real
 *     email validation; we never reject a shape that has an `@`)
 *  3. valid 5-char passcode shape + `parsePasscode().isValid` → `passcode`
 *  4. otherwise → `invalid`
 *
 * Discriminates on `parsePasscode(...).isValid`, never on its defaulted
 * `role` (bad input returns `{ role: 'exhibitor', isValid: false }`).
 */
export function classifyCredential(raw: string): CredentialKind {
  const normalized = normalizeCredential(raw);
  if (normalized === '') return 'invalid';
  if (/\s/.test(normalized)) return 'invalid';
  if (normalized.includes('@')) return 'email';
  if (!PASSCODE_SHAPE.test(normalized)) return 'invalid';
  return parsePasscode(normalized).isValid ? 'passcode' : 'invalid';
}

/** What the code-only screen says about a code that cannot be sent yet; empty when it can. */
export function describeCodeProblem(raw: string): string {
  const code = normalizeCredential(raw);
  if (code === '' || classifyCredential(code) === 'passcode') return '';
  if (code.length !== 5) return `Codes are 5 characters. You have typed ${code.length}.`;
  return 'That doesn’t look like a show code. Codes are A, J, S or E followed by 4 letters or numbers.';
}

export type SignInStep = 'input' | 'passcode';

/**
 * Card heading. The committed passcode step wins over every other case,
 * including `passcodeOnly` — once the branch is committed, "Enter a show
 * passcode" describes the step the user just left.
 *
 * Account language as soon as the credential classifies as an email is
 * Phase 5 of docs/plan-exhibitor-onboarding-remediation.md (Active), pinned
 * by SmartSignInPage.test.tsx — the email+password screen (MYK9-853) reads
 * `kind` instead of a since-removed password step, but the copy contract is
 * the same.
 */
export function resolveSignInHeading(args: {
  kind: CredentialKind;
  step: SignInStep;
  passcodeOnly: boolean;
  entryShowName?: string | undefined;
  /** MYK9-2547: she arrived from Add your club and returns to its form. */
  addYourClub?: boolean | undefined;
  /** An account session on the code-only screen is joining a show, not helping blind. */
  hasAccount?: boolean | undefined;
  /** Their last code stopped working (MYK9-3703). */
  replaced?: boolean | undefined;
}): string {
  const { kind, step, passcodeOnly, entryShowName, addYourClub, hasAccount, replaced } = args;
  if (step === 'passcode') return 'Join the show';
  if (addYourClub) return 'Sign in to add your club';
  if (entryShowName) return `Sign in to enter ${entryShowName}`;
  if (passcodeOnly) {
    if (replaced) return 'Enter your new code';
    return hasAccount ? 'Enter your code' : 'Helping at a show?';
  }
  return kind === 'email' ? 'Sign in to your account' : 'Sign in';
}

/**
 * Live disambiguation under the smart input. Empty while the value is invalid
 * or empty, so the reserved row never announces a guess about a half-typed
 * value. This is text in an already-reserved box — it is the ONLY thing allowed
 * to react to a per-keystroke classification, because it shifts no layout.
 *
 * The email case is silent (MYK9-853): the password field sits right below
 * the credential field from the start, so there is no "next step" left to
 * announce. The passcode case still has one — committing the branch — so it
 * keeps its hint.
 */
export function resolveLiveHint(kind: CredentialKind): string {
  if (kind === 'passcode') return "Looks like a show passcode. You'll be signed in";
  return '';
}

/** A validated code a signed-in account has yet to confirm. */
export type PendingPasscode = {
  showId: string;
  showName: string;
  role: RingsideRole;
  passcode: string;
  /** MYK9-3677: the signed-in account cannot work this show, so a staff code needs a sign-out. */
  needsSignOut: boolean;
};

/** MYK9-3705: the join button under a scanned code, until the judge is named. */
export const SCAN_GATE_LABEL = {
  open: 'Continue',
  wait: 'Checking…',
  retry: 'Try again',
  shut: 'Continue',
} as const;

export const INVALID_COPY =
  'That doesn’t look like an email or a show passcode. Passcodes are 5 characters and start with a letter. For example, aa260.';
export const EMPTY_PASSWORD_COPY = 'Enter your password to sign in.';
