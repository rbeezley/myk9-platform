// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { blockIdFor, pickReply } from './guideBlockTestHelpers.ts';
import { getGuideBlocks } from './guideBlocks.ts';
import { scopeGuidesToRole } from './guideScope.ts';
import { verifySupportAnswerBlocks } from './supportBlocks.ts';
import { parseSupportAnswer } from './supportMode.ts';

const exhibitor = scopeGuidesToRole(ASKQ_GUIDES, false);
const staff = scopeGuidesToRole(ASKQ_GUIDES, true);
const STEP = blockIdFor('exhibitor-guide', 'Go to My Dogs in the navigation.\n2. Open Actions');
const FEE = blockIdFor('exhibitor-guide', 'Any refund returns the entry fee only.');
const SECRETARY = getGuideBlocks(ASKQ_GUIDES.find(g => g.id === 'secretary-guide')!)[3].id;
const quickstart = ASKQ_GUIDES.find(g => g.id === 'judge-steward-quickstart')!;
const quickIds = getGuideBlocks(quickstart)
  .slice(0, 8)
  .map(b => b.id);

describe('verifySupportAnswerBlocks', () => {
  it('prints the picked blocks verbatim, in the model order, grouped under the guide', () => {
    const parsed = parseSupportAnswer(pickReply(FEE, STEP), exhibitor);
    expect(parsed.escalation).toBeNull();
    expect(parsed.answerText).toMatch(
      /^From the Exhibitor Guide:\n\nAny refund returns the entry fee only\./
    );
    expect(parsed.answerText).toContain(
      '1. Go to My Dogs in the navigation.\n2. Open Actions at the top of the page and choose Add dog.'
    );
    expect(parsed.guideSources.map(s => s.id)).toEqual(['exhibitor-guide', 'exhibitor-guide']);
    expect(parsed.guideSources[0].content).toBe(parsed.guideSources[0].quote);
  });

  it('starts a new "From the" group when the guide changes', () => {
    const parsed = parseSupportAnswer(pickReply(STEP, quickIds[1], FEE), exhibitor);
    expect(parsed.answerText.match(/^From the .*:$/gm)).toEqual([
      'From the Exhibitor Guide:',
      'From the Ringside Quickstart:',
      'From the Exhibitor Guide:',
    ]);
  });

  it('drops unknown ids and repeats, and logs them', () => {
    const parsed = parseSupportAnswer(
      pickReply(STEP, 'exhibitor-guide#99999', STEP, 'nope'),
      exhibitor
    );
    expect(parsed.guideSources).toHaveLength(1);
    expect(parsed.blockNotes).toEqual(['support_block_unknown']);
  });

  it('prints a secretary-guide block for a staff caller and drops it for an exhibitor', () => {
    const forStaff = parseSupportAnswer(pickReply(SECRETARY), staff);
    expect(forStaff.guideSources.map(s => s.id)).toEqual(['secretary-guide']);

    const forExhibitor = parseSupportAnswer(pickReply(SECRETARY), exhibitor);
    expect(forExhibitor.escalation).not.toBeNull();
    expect(forExhibitor.guideSources).toEqual([]);
    expect(forExhibitor.answerText).not.toContain(forStaff.guideSources[0].quote);
    expect(forExhibitor.blockNotes).toEqual(['support_block_unknown']);

    const mixed = parseSupportAnswer(pickReply(SECRETARY, STEP), exhibitor);
    expect(mixed.guideSources.map(s => s.id)).toEqual(['exhibitor-guide']);
    expect(mixed.answerText).not.toContain(forStaff.guideSources[0].quote);
  });

  it('keeps the first 6 picks and logs the cut', () => {
    const parsed = parseSupportAnswer(pickReply(...quickIds), exhibitor);
    expect(parsed.guideSources).toHaveLength(6);
    expect(parsed.guideSources.map(s => s.quote)).toEqual(
      getGuideBlocks(quickstart)
        .slice(0, 6)
        .map(b => b.display)
    );
    expect(parsed.blockNotes).toEqual(['support_block_truncated']);
  });

  it('hands off when no valid id remains', () => {
    for (const reply of [
      pickReply(),
      pickReply('nope#1'),
      'SUPPORT_ANSWER\nOpen Entries Management.',
    ]) {
      expect(verifySupportAnswerBlocks(reply, exhibitor)).toMatchObject({
        ok: false,
        reason: 'handoff',
      });
    }
  });

  it('hands off on SUPPORT_HANDOFF, plain text and an empty reply', () => {
    for (const reply of [
      'SUPPORT_HANDOFF\nI need to get a person to help with that.',
      'Hello',
      '',
    ]) {
      expect(parseSupportAnswer(reply, exhibitor)).toMatchObject({
        escalation: { escalate: true, reason: 'low_confidence' },
        escalationCause: 'handoff',
        guideSources: [],
      });
    }
  });

  it('never prints prose the model wrote outside the pick lines', () => {
    const parsed = parseSupportAnswer(
      `SUPPORT_ANSWER Here you go.\nYou can always get a full refund.\nSUPPORT_BLOCK [${STEP}]\nThanks!`,
      exhibitor
    );
    expect(parsed.answerText).not.toMatch(/full refund|Here you go|Thanks/);
    expect(parsed.guideSources).toHaveLength(1);
  });

  it('reads pick lines the model decorates', () => {
    const parsed = parseSupportAnswer(
      `**SUPPORT_ANSWER**\n- SUPPORT_BLOCK: [${STEP}]\n\`SUPPORT_BLOCK [${FEE}]\``,
      exhibitor
    );
    expect(parsed.guideSources).toHaveLength(2);
  });

  it('accepts several ids on one pick line, and drops trailing punctuation from an id', () => {
    const [a, b, c] = quickIds;
    for (const line of [
      `SUPPORT_BLOCK [${a}, ${b}]`,
      `SUPPORT_BLOCK [${a}] [${b}]`,
      `SUPPORT_BLOCK ${a}, ${b}.`,
    ]) {
      const parsed = parseSupportAnswer(`SUPPORT_ANSWER\n${line}`, exhibitor);
      expect(parsed.guideSources.map(s => s.quote)).toEqual(
        getGuideBlocks(quickstart)
          .filter(blk => [a, b].includes(blk.id))
          .map(blk => blk.display)
      );
      expect(parsed.blockNotes).toEqual([]);
    }
    const punctuated = parseSupportAnswer(`SUPPORT_ANSWER\nSUPPORT_BLOCK [${c}].`, exhibitor);
    expect(punctuated.guideSources).toHaveLength(1);
  });
});
