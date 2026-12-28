import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { mapReplicatedEntryToDbRow } from './entryMappers';

describe('mapReplicatedEntryToDbRow correct finds (MYK9-3683)', () => {
  it('carries the finds count the ASCA Trial Roster prints, as the report read needs', () => {
    const row = mapReplicatedEntryToDbRow(fromPartial({ id: 'e1', total_correct_finds: 3 }));

    expect(row.total_correct_finds).toBe(3);
  });
});
