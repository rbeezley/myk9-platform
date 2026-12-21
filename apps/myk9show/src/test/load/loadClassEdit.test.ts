import { describe, expect, it } from 'vitest';
import { CLASS_EDIT_STATUSES } from './loadClassEdit';

describe('CLASS_EDIT_STATUSES', () => {
  it('makes two different single-click changes and ends on In Progress', () => {
    expect(CLASS_EDIT_STATUSES).toEqual(['Setup', 'In Progress']);
  });

  it('never uses a status that opens a follow-up time dialog', () => {
    for (const status of CLASS_EDIT_STATUSES) {
      expect(['Briefing', 'Break', 'Start Time']).not.toContain(status);
    }
  });
});
