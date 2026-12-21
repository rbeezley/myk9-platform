// @vitest-environment node
// MYK9-2472 / MYK9-2473 / MYK9-2574 golden questions: no live model call. Asserts on the guide
// context the model would see and on the block parser for the picks a model naturally writes.
// Production refused both questions at random while the model had to copy text exactly.
import { describe, expect, it } from 'vitest';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { blockIdFor, pickReply } from './guideBlockTestHelpers.ts';
import { getGuideBlocks } from './guideBlocks.ts';
import { buildGuidesPrompt } from './sourcePrompts.ts';
import { getSupportEscalationForQuestion, parseSupportAnswer } from './supportMode.ts';
import type { UserContext } from './types.ts';

const ADD_DOG_QUESTION = 'How do I add my dog?';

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
  hasStaffRole: false,
  allGuides: ASKQ_GUIDES,
});

const STEP_1 = 'Go to **My Dogs** in the navigation.';
const STEP_2 =
  'Open **Actions** at the top of the page and choose **Add dog**. (Before you have any dogs, the page shows an **Add Dog** button instead.) The panel opens on the **Registration** tab.';
// The guide puts a screenshot between steps 4 and 5, so the six steps are two list blocks.
const STEPS_1_TO_4 = blockIdFor(
  'exhibitor-guide',
  'Go to My Dogs in the navigation.\n2. Open Actions'
);
const STEPS_5_TO_6 = blockIdFor('exhibitor-guide', '5. On the Essential tab, fill in:');

describe('MYK9-2472 "How do I add my dog?" (exhibitor, guides source)', () => {
  it('does not escalate the question before the model sees it', () => {
    expect(getSupportEscalationForQuestion(ADD_DOG_QUESTION)).toBeNull();
  });

  it('gives the model section 3 with the Add Dog steps, each list tagged with its block id', () => {
    expect(systemPrompt).toContain('## Section 3 — Add Your Dog');
    expect(systemPrompt).toContain(`[${STEPS_1_TO_4}]\n1. ${STEP_1}\n2. ${STEP_2}`);
    expect(systemPrompt).toContain(`[${STEPS_5_TO_6}]\n5. On the **Essential** tab, fill in:`);
    expect(systemPrompt).toContain('SUPPORT_BLOCK [<block id>]');
  });

  it.each([
    ['an exhibitor', false],
    ['an admin', true],
  ])('prints all six steps, around the screenshot, for %s (MYK9-2574)', (_who, hasStaffRole) => {
    const scoped = buildGuidesPrompt({ userContext, hasStaffRole, allGuides: ASKQ_GUIDES }).guides;
    const parsed = parseSupportAnswer(pickReply(STEPS_1_TO_4, STEPS_5_TO_6), scoped);

    expect(parsed.escalation).toBeNull();
    expect(parsed.blockNotes).toEqual([]);
    expect(parsed.answerText).toMatch(
      /^From the Exhibitor Guide:\n\n1\. Go to My Dogs in the navigation\.\n2\. Open Actions at the top of the page and choose Add dog\. \(Before you have any dogs, the page shows an Add Dog button instead\.\) The panel opens on the Registration tab\.\n3\. Choose the Registration Organization/
    );
    for (const step of [
      '4. Otherwise, fill in',
      '5. On the Essential tab, fill in:',
      '   - Call Name (required)',
      '6. Open the Optional details tab',
    ]) {
      expect(parsed.answerText).toContain(step);
    }
    expect(parsed.answerText).not.toContain('![');
    expect(parsed.guideSources).toHaveLength(2);
  });
});

// The question asked: "I can't make it, can I drop my dog and get my money back?"
describe('MYK9-2473 drop my dog and get my money back (exhibitor, guides source)', () => {
  it('tells the model to quote the leave-a-class policy from the guide', () => {
    expect(systemPrompt).toContain('## Section 9 — Leave a Class: Withdraw or Pull');
    expect(systemPrompt).toContain('leaving a class (Pull or Withdraw)');
  });

  it('prints the path, the pull-refund rule and the fee sentence from the picked blocks', () => {
    const parsed = parseSupportAnswer(
      pickReply(
        blockIdFor('exhibitor-guide', 'then Change or leave this class, then Pull or withdraw'),
        blockIdFor('exhibitor-guide', "Refunds for a pull are at the club's discretion."),
        blockIdFor('exhibitor-guide', 'Any refund returns the entry fee only.')
      ),
      guides
    );

    expect(parsed.escalation).toBeNull();
    // MYK9-3294: the path now runs through the class row's Options menu.
    expect(parsed.answerText).toContain(
      'tap Options, then Change or leave this class, then Pull or withdraw.'
    );
    expect(parsed.answerText).toContain("Refunds for a pull are at the club's discretion.");
    expect(parsed.answerText).toContain('Any refund returns the entry fee only.');
    expect(parsed.answerText).not.toContain('Remove entry');
  });
});

describe('MYK9-2574 "How do I enter my dog in a show?" (exhibitor, guides source)', () => {
  it('fits the whole Enter a Show flow in the 6-block cap and prints steps 1 to 10', () => {
    const exhibitorGuide = guides.find(g => g.id === 'exhibitor-guide')!;
    const section = getGuideBlocks(exhibitorGuide).filter(
      b => b.heading === 'Section 4 — Enter a Show' && /^(Step \d|\d+\. )/.test(b.display)
    );
    expect(section.length).toBeGreaterThan(0);
    expect(section.length).toBeLessThanOrEqual(6);

    const parsed = parseSupportAnswer(pickReply(...section.map(b => b.id)), guides);
    expect(parsed.escalation).toBeNull();
    expect(parsed.blockNotes).toEqual([]);
    for (let n = 1; n <= 10; n++) expect(parsed.answerText).toMatch(new RegExp(`^${n}\\. `, 'm'));
    expect(parsed.answerText).toContain('Step 4 — Receipt:');
    expect(parsed.answerText).not.toMatch(/(^|\W)_\S/);
  });
});
