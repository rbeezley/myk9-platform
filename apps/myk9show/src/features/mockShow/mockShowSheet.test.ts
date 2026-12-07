import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MOCK_SHOW_BEFORE_YOU_START,
  MOCK_SHOW_CLOSING_QUESTIONS,
  MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT,
  MOCK_SHOW_CLUB_REQUEST_STEPS,
  MOCK_SHOW_HOW_IT_WORKS,
  MOCK_SHOW_KEEP_OPEN,
  MOCK_SHOW_NOTE_PROMPTS,
  MOCK_SHOW_RULES,
  MOCK_SHOW_STAGES,
  MOCK_SHOW_TASKS,
  MOCK_SHOW_VIDEO,
} from './mockShowSheet';

const sheet = readFileSync(
  resolve(process.cwd(), '../../docs/operations/mock-show-test-sheet.md'),
  'utf8'
);

function section(heading: string): string {
  const start = sheet.indexOf(`\n## ${heading}`);
  expect(start, `sheet has "## ${heading}"`).toBeGreaterThanOrEqual(0);
  const next = sheet.indexOf('\n## ', start + 4);
  return sheet.slice(start + 1, next === -1 ? undefined : next);
}

const bullets = (text: string) =>
  text
    .split('\n')
    .filter(line => line.startsWith('- '))
    .map(line => line.slice(2));

const numbered = (text: string) =>
  text
    .split('\n')
    .filter(line => /^\d+\.\s/.test(line))
    .map(line => line.replace(/^\d+\.\s+/, ''));

/** The words under a heading that are neither a bullet, a list item, nor a heading. */
const paragraphs = (text: string) =>
  text
    .split('\n')
    .slice(1)
    .map(line => line.trim())
    .filter(line => line && !/^(- |\d+\.\s|#|Note box:)/.test(line));

const stepLine = (step: { id: string; text: string; shouldSee?: string }) =>
  `${step.id} ${step.text}${step.shouldSee ? ` _You should see_ ${step.shouldSee}` : ''}`;

describe('mock show script data matches docs/operations/mock-show-test-sheet.md', () => {
  it('has the same top line, three rules, intro, and lists before stage 1', () => {
    expect(sheet).toContain(`\n${MOCK_SHOW_KEEP_OPEN}\n`);
    expect(sheet).toContain(
      `\n${MOCK_SHOW_VIDEO.lead} [${MOCK_SHOW_VIDEO.label}](${MOCK_SHOW_VIDEO.href})\n`
    );
    expect(MOCK_SHOW_RULES).toHaveLength(3);
    expect([...MOCK_SHOW_RULES]).toEqual(numbered(section('Three rules')));
    expect([...MOCK_SHOW_HOW_IT_WORKS]).toEqual(bullets(section('How this works')));
    expect(MOCK_SHOW_BEFORE_YOU_START.map(step => step.text)).toEqual(
      bullets(section('Before you start'))
    );
  });

  it('has the same "Asking for your club" ticks and note prompt', () => {
    const club = section('Asking for your club');
    expect(MOCK_SHOW_CLUB_REQUEST_STEPS.map(step => step.text)).toEqual(bullets(club));
    expect(club).toContain(`Note box: ${MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT}`);
  });

  it('gives every tick a different, stable id', () => {
    const ids = [
      ...MOCK_SHOW_BEFORE_YOU_START,
      ...MOCK_SHOW_CLUB_REQUEST_STEPS,
      ...MOCK_SHOW_TASKS.flatMap(task => task.steps),
    ].map(step => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    MOCK_SHOW_TASKS.forEach(task =>
      task.steps.forEach((step, index) => expect(step.id).toBe(`${task.number}.${index + 1}`))
    );
    MOCK_SHOW_CLUB_REQUEST_STEPS.forEach((step, index) => expect(step.id).toBe(`0.${index + 1}`));
  });

  it('has tasks 1 to 12 in three stages, each with the same steps and "You should see" lines', () => {
    expect(MOCK_SHOW_TASKS.map(task => task.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(MOCK_SHOW_STAGES).toHaveLength(3);

    for (const stage of MOCK_SHOW_STAGES) {
      const body = section(stage.title);
      expect(paragraphs(body)).toEqual([stage.intro]);
      for (const task of stage.tasks) {
        const start = body.indexOf(`### Task ${task.number}. ${task.name}\n`);
        expect(start, `sheet has Task ${task.number}. ${task.name}`).toBeGreaterThanOrEqual(0);
        const end = body.indexOf('\n### ', start + 4);
        const taskText = body.slice(start, end === -1 ? undefined : end);
        expect(bullets(taskText)).toEqual(task.steps.map(stepLine));
      }
      const headings = body.split('\n').filter(line => line.startsWith('### '));
      expect(headings).toEqual(stage.tasks.map(task => `### Task ${task.number}. ${task.name}`));
    }
  });

  it('has the same three closing questions', () => {
    expect([...MOCK_SHOW_CLOSING_QUESTIONS]).toEqual(
      numbered(section('Three questions at the end'))
    );
  });

  it('has the same note prompts', () => {
    expect([...MOCK_SHOW_NOTE_PROMPTS]).toEqual(bullets(section('What to write down')));
  });

  it('has no placeholder text, and never says Richard creates the club', () => {
    expect(sheet).not.toMatch(/\(add your|TODO|TBD|\[[^\]]*here[^\]]*\]/i);
    expect(sheet).not.toMatch(/Richard (sets|creates|set|made|makes)[^.]*\bclub/i);
  });

  it('never mentions AKC, and tells the tester not to send to the registry', () => {
    const everyStep = [
      ...MOCK_SHOW_BEFORE_YOU_START,
      ...MOCK_SHOW_CLUB_REQUEST_STEPS,
      ...MOCK_SHOW_TASKS.flatMap(task => task.steps),
    ].map(stepLine);
    expect(JSON.stringify([MOCK_SHOW_RULES, everyStep])).not.toMatch(/AKC/);
    expect(MOCK_SHOW_RULES[2]).toBe(
      'Send nothing to the registry. Download or print the results file. Do not press Send.'
    );
    const registryStep = everyStep.filter(line => /registry/i.test(line));
    expect(registryStep).toHaveLength(1);
    expect(registryStep[0]).toContain('Do not send it.');
  });

  it('uses no em dashes, in the data or in the sheet', () => {
    const all = JSON.stringify([
      MOCK_SHOW_KEEP_OPEN,
      MOCK_SHOW_RULES,
      MOCK_SHOW_HOW_IT_WORKS,
      MOCK_SHOW_BEFORE_YOU_START,
      MOCK_SHOW_CLUB_REQUEST_STEPS,
      MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT,
      MOCK_SHOW_STAGES,
      MOCK_SHOW_CLOSING_QUESTIONS,
      MOCK_SHOW_NOTE_PROMPTS,
    ]);
    expect(all).not.toContain('—');
    expect(sheet).not.toContain('—');
  });
});
