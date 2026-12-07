import { describe, expect, it } from 'vitest';
import { PALETTE_TASKS, opensExpectedPanel } from './guidePaletteTasks';

describe('palette tasks for the rendered-text walk', () => {
  it('lists each task once, each with a text check of its own', () => {
    const names = PALETTE_TASKS.map(t => t.task);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(PALETTE_TASKS.map(t => t.expects.source)).size).toBe(names.length);
  });

  it('passes a panel that shows its text and fails a page that stayed put', () => {
    const edit = PALETTE_TASKS.find(t => t.task === 'Edit show')!;
    expect(opensExpectedPanel(['Edit Show', 'Editing details for Heartland'], edit.expects)).toBe(
      true
    );
    expect(opensExpectedPanel(['Show Desk', 'Entry Forms', 'Actions'], edit.expects)).toBe(false);
  });
});
