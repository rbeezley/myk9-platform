// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isValidQuestionTag, QUESTION_BANK } from './questionBank.ts';

const markdown = readFileSync(
  resolve(__dirname, '../../../../docs/support/question-bank.md'),
  'utf8'
);

/** Same reading rules as the table above the list: id, quoted question, "Target artifact" cell. */
function parseBank() {
  const entries: { id: string; question: string; targetArtifact: string }[] = [];
  let header: string[] = [];
  for (const line of markdown.split('\n')) {
    if (line.startsWith('| #')) {
      header = line
        .split('|')
        .slice(1, -1)
        .map(cell => cell.trim());
      continue;
    }
    const match = /^\| ([A-Z]{1,3}-\d{2,3}) /.exec(line);
    if (!match || match[1]!.startsWith('P-')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map(cell => cell.trim());
    const artifactIndex = header.indexOf('Target artifact');
    entries.push({
      id: cells[0]!,
      question: cells[1]!.replace(/^"|"$/g, ''),
      targetArtifact: artifactIndex >= 0 ? (cells[artifactIndex] ?? '') : '',
    });
  }
  return entries;
}

describe('question bank data', () => {
  it('matches docs/support/question-bank.md (edit both together)', () => {
    expect(QUESTION_BANK).toEqual(parseBank());
  });

  it('has unique ids and accepts only bank ids or new as a tag', () => {
    expect(new Set(QUESTION_BANK.map(entry => entry.id)).size).toBe(QUESTION_BANK.length);
    expect(isValidQuestionTag('S-01')).toBe(true);
    expect(isValidQuestionTag('new')).toBe(true);
    expect(isValidQuestionTag('P-01')).toBe(false);
    expect(isValidQuestionTag('anything')).toBe(false);
  });
});
