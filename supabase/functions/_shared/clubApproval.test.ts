import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  assertClubApproved,
  assertReceiptAllowed,
  CLUB_NOT_APPROVED_MESSAGE,
} from './clubApproval.ts';

const functionsDir = resolve(__dirname, '..');

/** Every file where a signed-in person can have myK9Show mail someone about a show. */
const SHOW_MAIL_GATES = [
  'send-results/authz.ts',
  'send-email/authz.ts',
  'send-lifecycle-email/lifecycle-email-handler.ts',
  'send-registration-email/index.ts',
  'send-targeted-message/targeted-message-handler.ts',
  'send-judge-record/index.ts',
  'deliver-trial-packet/index.ts',
];

describe('club approval before show mail (MYK9-3435)', () => {
  it('passes an approved club', () => {
    expect(() => assertClubApproved({ authorized_at: '2026-01-01T00:00:00Z' })).not.toThrow();
  });

  it.each([{ authorized_at: null }, {}, null, undefined])('refuses %j', club => {
    expect(() => assertClubApproved(club)).toThrow(CLUB_NOT_APPROVED_MESSAGE);
  });

  it('always sends the registrant their own receipt, and the sweep its retry', () => {
    expect(() => assertReceiptAllowed({ isSweep: false, isOwner: true }, null)).not.toThrow();
    expect(() => assertReceiptAllowed({ isSweep: true, isOwner: false }, null)).not.toThrow();
  });

  it('holds a receipt staff send to someone else until the club is approved', () => {
    expect(() =>
      assertReceiptAllowed({ isSweep: false, isOwner: false }, { authorized_at: null })
    ).toThrow(CLUB_NOT_APPROVED_MESSAGE);
  });

  it.each(SHOW_MAIL_GATES)('%s asks', file => {
    const source = readFileSync(resolve(functionsDir, file), 'utf8');
    expect(source).toMatch(/assert(ClubApproved|ReceiptAllowed)\(/);
  });

  it('the packet show loader, which two of them use, reads the approval', () => {
    const source = readFileSync(
      resolve(functionsDir, '_shared/trialPacket/deliverStoredPacket.ts'),
      'utf8'
    );
    expect(source).toContain('clubs(authorized_at)');
  });
});
