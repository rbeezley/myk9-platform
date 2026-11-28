// @vitest-environment node
// MYK9-2574 golden question: no live model call. The answer is the club-admin-guide "Why the SSN?"
// blockquote, picked by id and printed verbatim.
import { describe, expect, it } from 'vitest';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { blockIdFor, pickReply } from './guideBlockTestHelpers.ts';
import { buildGuidesPrompt } from './sourcePrompts.ts';
import { getSupportEscalationForQuestion, parseSupportAnswer } from './supportMode.ts';
import type { UserContext } from './types.ts';

const SSN_QUESTION = 'Does Stripe need my full Social Security number?';
const userContext: UserContext = {
  userId: 'user-1',
  displayName: 'Pat',
  dogs: [],
  showId: null,
  showName: null,
  showRegistries: [],
};
const SSN_BLOCK = blockIdFor('club-admin-guide', 'Why the SSN?');

describe('MYK9-2574 "Does Stripe need my full Social Security number?" (guides source)', () => {
  const admin = buildGuidesPrompt({ userContext, hasStaffRole: true, allGuides: ASKQ_GUIDES });

  it('does not escalate the question before the model sees it', () => {
    expect(getSupportEscalationForQuestion(SSN_QUESTION)).toBeNull();
  });

  it('shows the model the Why the SSN blockquote under its block id', () => {
    expect(admin.systemPrompt).toContain(`[${SSN_BLOCK}]\n> **Why the SSN?**`);
  });

  it('prints the blockquote word for word for an admin', () => {
    const parsed = parseSupportAnswer(pickReply(SSN_BLOCK), admin.guides);
    expect(parsed.escalation).toBeNull();
    expect(parsed.answerText).toBe(
      "From the Club Admin & Treasurer Guide:\n\nWhy the SSN? Stripe is required by law to verify the identity of the account representative. Stripe handles identity verification and usually starts with the last 4 digits. If it cannot verify the person that way, it may ask for more, such as the full number. Enter it only on Stripe's own pages."
    );
  });

  it('is not printed for an exhibitor, who is never shown the club admin guide', () => {
    const exhibitor = buildGuidesPrompt({
      userContext,
      hasStaffRole: false,
      allGuides: ASKQ_GUIDES,
    });
    expect(exhibitor.systemPrompt).not.toContain(SSN_BLOCK);
    expect(parseSupportAnswer(pickReply(SSN_BLOCK), exhibitor.guides)).toMatchObject({
      escalation: { escalate: true },
      guideSources: [],
    });
  });
});
