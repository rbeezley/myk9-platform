// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ASKQ_GUIDES } from './documentAssets.ts';
import { getGuideBlocks, renderTaggedGuide, splitGuideIntoBlocks } from './guideBlocks.ts';
import type { AskQGuideAsset } from './documentContext.ts';

const guideOf = (content: string): AskQGuideAsset => ({
  id: 'g',
  title: 'G',
  audience: 'A',
  content,
});

describe('splitGuideIntoBlocks', () => {
  it('keeps a whole list, nested items and a blank line between items, as one block', () => {
    const blocks = splitGuideIntoBlocks(
      guideOf(
        [
          '## Steps',
          '',
          '1. First **bold** step.',
          '2. Second step:',
          '   - Nested [link](https://x.test)',
          '',
          '3. Third step',
          '   wraps here.',
          '',
          'After the list.',
        ].join('\n')
      )
    );
    expect(blocks.map(b => b.display)).toEqual([
      '1. First bold step.\n2. Second step:\n   - Nested link\n3. Third step wraps here.',
      'After the list.',
    ]);
    expect(blocks.map(b => b.id)).toEqual(['g#1', 'g#2']);
    expect(blocks[0].heading).toBe('Steps');
  });

  it('leaves out images, Watch lines, headings and rules, and a list stops at an image', () => {
    const blocks = splitGuideIntoBlocks(
      guideOf(
        [
          '# Title',
          '> **Watch:** [Video (1 min)](https://youtu.be/x)',
          '---',
          '1. One',
          '2. Two',
          '',
          '![Shot](../a.png)',
          '',
          '3. Three',
        ].join('\n')
      )
    );
    expect(blocks.map(b => b.display)).toEqual(['1. One\n2. Two', '3. Three']);
  });

  it('shows a blockquote as one block without its marker', () => {
    const [block] = splitGuideIntoBlocks(guideOf('> **Why?** Because.\n> It is the law.'));
    expect(block.display).toBe('Why? Because. It is the law.');
  });

  it('splits a table per body row into Header: cell pairs', () => {
    const blocks = splitGuideIntoBlocks(
      guideOf(
        ['| Status | Meaning |', '| --- | --- |', '| **A** | One |', '| B | Two |'].join('\n')
      )
    );
    expect(blocks.map(b => b.display)).toEqual([
      'Status: A · Meaning: One',
      'Status: B · Meaning: Two',
    ]);
  });

  it('strips single-delimiter emphasis at word boundaries and keeps in-word underscores', () => {
    const [block] = splitGuideIntoBlocks(
      guideOf('See _3 / 200 entries_ and *this* but keep snake_case_name and a*b*c.')
    );
    expect(block.display).toBe('See 3 / 200 entries and this but keep snake_case_name and a*b*c.');
  });

  it('joins a label line ending in a colon to the block after it, across a screenshot', () => {
    const blocks = splitGuideIntoBlocks(
      guideOf(
        ['_Step 4 — Receipt:_', '', '![Shot](../a.png)', '', '1. One', '2. Two', '', 'After.'].join(
          '\n'
        )
      )
    );
    expect(blocks.map(b => b.display)).toEqual(['Step 4 — Receipt:\n1. One\n2. Two', 'After.']);
    expect(blocks.map(b => b.id)).toEqual(['g#1', 'g#2']);
    expect([blocks[0].startLine, blocks[0].endLine]).toEqual([0, 5]);
  });

  it('is stable for the same input', () => {
    const guide = ASKQ_GUIDES[0];
    expect(splitGuideIntoBlocks(guide)).toEqual(splitGuideIntoBlocks({ ...guide }));
    expect(getGuideBlocks(guide)).toBe(getGuideBlocks(guide));
  });
});

describe('the real guides', () => {
  it('shows the exhibitor status table row for Pending review with no pipes or dashes', () => {
    const exhibitor = ASKQ_GUIDES.find(g => g.id === 'exhibitor-guide')!;
    const row = getGuideBlocks(exhibitor).find(b => b.display.startsWith('Status: Pending review'));
    expect(row?.display).toBe(
      'Status: Pending review · What it means: Received — awaiting secretary review'
    );
  });

  it.each(ASKQ_GUIDES.map(g => [g.id, g] as const))(
    '%s: every prose line is in exactly one block, and no block shows markdown syntax',
    (_id, guide) => {
      const lines = guide.content.split('\n');
      const blocks = getGuideBlocks(guide);
      const covered = (index: number) =>
        blocks.filter(b => index >= b.startLine && index <= b.endLine).length;
      lines.forEach((line, index) => {
        const isProse =
          line.trim() &&
          !/^\s{0,3}#{1,6}\s/.test(line) &&
          !/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) &&
          !/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) &&
          !/^\s*>\s*\*\*Watch:\*\*/.test(line) &&
          !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
        const isTableHeader =
          line.trimStart().startsWith('|') && /^\s*\|?\s*:?-{2,}/.test(lines[index + 1] ?? '');
        if (isProse && !isTableHeader)
          expect({ line, count: covered(index) }).toEqual({ line, count: 1 });
      });
      for (const block of blocks) {
        expect(block.display).not.toMatch(/\*\*|!\[|\]\(|^\s*\|/);
        expect(block.display).not.toMatch(/(^|[^\w])_[^_\s][^_]*_(?=$|[^\w])/);
        expect(block.display).not.toMatch(/(^|[^\w*])\*[^*\s][^*]*\*(?=$|[^\w*])/);
      }
    }
  );

  it('tags every block id once in the prompt form of a guide', () => {
    for (const guide of ASKQ_GUIDES) {
      const tagged = renderTaggedGuide(guide);
      for (const block of getGuideBlocks(guide)) {
        expect(tagged.split(`[${block.id}]`)).toHaveLength(2);
      }
    }
  });
});
