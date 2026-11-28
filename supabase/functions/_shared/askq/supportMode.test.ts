import { describe, expect, it } from 'vitest';
import {
  SUPPORT_HANDOFF_MESSAGE,
  buildSupportModePrompt,
  getSupportEscalationForQuestion,
  getSupportModeTools,
  parseSupportAnswer,
} from './supportMode.ts';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { isPaymentOrRefundQuestion } from './supportPaymentPolicy.ts';
import type { ToolDefinition } from './types.ts';

const tools: ToolDefinition[] = [
  {
    name: 'get_entry_results',
    description: '',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
];

describe('AskQ support mode', () => {
  // MYK9-2505 (owner, 2026-11-28, option 1): no money question is pre-checked by wording. Every
  // one reaches the guides model, which quotes the guides or hands off; a dispute and a policy
  // question both go there.
  it.each([
    'Does Stripe need my full Social Security number?',
    'When do we get paid, and does myK9Show take a cut?',
    'A dog was pulled. How do I refund the exhibitor?',
    'Is the service fee refunded on a $45 entry?',
    'What if I need a refund?',
    "What does 'Card Declined' mean?",
    'Where is my refund for Heartland?',
    'Why was I charged twice?',
    'Please refund my entry for Heartland',
    'I was charged twice. Could you help?',
    'When will I get my money back?',
  ])('sends the money question to the guides model: %s', question => {
    expect(getSupportEscalationForQuestion(question)).toBeNull();
  });

  it('keeps the money keyword check that support triage uses', () => {
    expect(isPaymentOrRefundQuestion('Can you refund my Stripe payment?')).toBe(true);
    expect(isPaymentOrRefundQuestion('Where are my payouts?')).toBe(true);
    expect(isPaymentOrRefundQuestion('How do I time a two-area search?')).toBe(false);
  });

  it("tells the guides model to hand off a question about one person's own money", () => {
    const prompt = buildSupportModePrompt('base prompt', ASKQ_GUIDES);
    expect(prompt).toContain("one person's own charge, payout or refund");
    expect(prompt).toContain('hand off; never answer it');
  });

  it('disables live data tools in support mode because guides are bundled in the prompt', () => {
    expect(getSupportModeTools(tools)).toEqual([]);
  });

  it('injects the one-person money handoff rule, without a blanket payments ban, into the server prompt', () => {
    const prompt = buildSupportModePrompt('base prompt', ASKQ_GUIDES);

    expect(prompt).not.toContain('Never answer questions about payments');
    expect(prompt).toContain("one person's own charge, payout or refund");
    expect(prompt).toContain('hand off; never answer it');
    expect(prompt).toContain('verified user-guide context');
    expect(prompt).toContain('SUPPORT_ANSWER');
    expect(prompt).toContain('SUPPORT_HANDOFF');
    expect(prompt).toContain('SUPPORT_QUOTE [<guide id>]:');
    // MYK9-1679: the multi-area passage is over the maximum, so the model must know to split it.
    expect(prompt).toContain('between 8 and 120 words each');
    expect(prompt).toContain('split it into separate quote lines');
    expect(prompt).toContain('1 to 3 lines');
    expect(prompt).toContain('Write no explanation of your own');
  });

  it('lists every guide id in the prompt', () => {
    const prompt = buildSupportModePrompt('base prompt', ASKQ_GUIDES);
    for (const guide of ASKQ_GUIDES) expect(prompt).toContain(guide.id);
  });

  // Questions the guides do not answer reach the model, which hands off; quotes decide acceptance.
  it('lets ordinary app-help questions through to the model', () => {
    for (const question of [
      'how do I time a two-area search?',
      'How do I change my time zone?',
      "How do I search for another user's email?",
      'How do I remove show access for a member?',
    ]) {
      expect(getSupportEscalationForQuestion(question)).toBeNull();
    }
  });

  it('escalates destructive questions before the model unless they target access, entries or members', () => {
    for (const question of [
      'Can I delete my account?',
      'How do I delete my dog profile?',
      'How do I remove a dog?',
    ]) {
      expect(getSupportEscalationForQuestion(question)).toMatchObject({
        escalate: true,
        reason: 'low_confidence',
      });
    }
  });

  it('still escalates a destructive money question by its destructive wording', () => {
    expect(getSupportEscalationForQuestion('Delete my card and refund me')).toMatchObject({
      escalate: true,
      reason: 'low_confidence',
    });
  });

  it('accepts a verified answer and shows only the quoted passage', () => {
    const quote = "Before you tap Save, check that every area's field has a time.";
    const parsed = parseSupportAnswer(
      `SUPPORT_ANSWER\nTime each area, then record the area time.\nSUPPORT_QUOTE [judge-steward-quickstart]: "${quote}"`,
      ASKQ_GUIDES
    );
    expect(parsed.escalation).toBeNull();
    expect(parsed.answerText).toBe(`From the Ringside Quickstart:\n“${quote}”`);
    expect(parsed.guideSources).toEqual([
      expect.objectContaining({ id: 'judge-steward-quickstart', quote, content: quote }),
    ]);
  });

  it('escalates handoffs, unquoted answers and plain text with the low-confidence payload', () => {
    for (const text of [
      `SUPPORT_HANDOFF\n${SUPPORT_HANDOFF_MESSAGE}`,
      'SUPPORT_ANSWER\nOpen Entries Management.',
      'Open Entries Management.',
      '',
    ]) {
      expect(parseSupportAnswer(text, ASKQ_GUIDES)).toMatchObject({
        escalation: { escalate: true, reason: 'low_confidence' },
        guideSources: [],
      });
    }
  });

  it('records why it escalated, for the log only', () => {
    expect(
      parseSupportAnswer(`SUPPORT_HANDOFF\n${SUPPORT_HANDOFF_MESSAGE}`, ASKQ_GUIDES)
    ).toMatchObject({
      escalationCause: 'handoff',
    });
    expect(
      parseSupportAnswer('SUPPORT_ANSWER\nOpen Entries Management.', ASKQ_GUIDES)
    ).toMatchObject({
      escalationCause: 'quote_rejected',
      escalation: { reason: 'low_confidence' },
    });
  });
});
