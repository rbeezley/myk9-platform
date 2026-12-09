// @vitest-environment node
// MYK9-2901 golden question: "How do I add a mail-in entry?" (secretary, guides source). No live
// model call: asserts the guide gives the model the steps as their own block, prints them as a
// numbered list, and that the prompt tells the model to lead with that block alone.
import { describe, expect, it } from 'vitest';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { blockIdFor, pickReply } from './guideBlockTestHelpers.ts';
import { buildGuidesPrompt } from './sourcePrompts.ts';
import { parseSupportAnswer } from './supportMode.ts';
import type { UserContext } from './types.ts';

const userContext: UserContext = {
  userId: 'user-1',
  displayName: 'Pat',
  dogs: [],
  showId: null,
  showName: null,
  showRegistries: [],
};

const { systemPrompt, guides } = buildGuidesPrompt({
  userContext,
  hasStaffRole: true,
  allGuides: ASKQ_GUIDES,
});

describe('MYK9-2901 "How do I add a mail-in entry?" (secretary, guides source)', () => {
  const stepsId = blockIdFor('secretary-guide', '1. Choose Actions → Add entry');

  it('tags the four steps as one block of their own', () => {
    expect(systemPrompt).toContain(`[${stepsId}]\n1. Choose **Actions → Add entry**`);
  });

  it('prints the numbered steps, and nothing about people, dogs or held entries', () => {
    const parsed = parseSupportAnswer(pickReply(stepsId), guides);

    expect(parsed.escalation).toBeNull();
    expect(parsed.answerText).toBe(
      [
        'From the Secretary Guide:',
        '',
        "1. Choose Actions → Add entry (Actions is in the top bar, on any page of the show). Or open the exhibitor's form on Entry Forms and choose Add entry for them from its ⋯ menu.",
        '2. Pick the dog (or create it).',
        '3. Choose classes.',
        '4. Record payment.',
        '5. Choose the button that saves the entry: Submit entry, or Join waitlist if every class you picked is full. With a payment method chosen, its label can name the payment instead, such as Submit & pay.',
        "6. Read each class's outcome on the confirmation screen before you tell the exhibitor they have a spot.",
      ].join('\n')
    );
    expect(parsed.answerText).not.toContain('Add Person');
    expect(parsed.answerText).not.toContain('registration number');
    expect(parsed.answerText).not.toContain('waitlist instead');
    expect(parsed.answerText).not.toContain('waitlist instead');
  });

  it('tells the model to lead with the answering block, not neighbouring sections', () => {
    expect(systemPrompt).toContain('Lead with the block that answers the question');
  });
});
