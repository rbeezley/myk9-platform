// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { REGISTRATION_ENTRIES_SELECT, mapRegistrationEntries } from './registrationEntries';

describe('registration email entries', () => {
  it('selects the armband column that exists on entries', () => {
    expect(REGISTRATION_ENTRIES_SELECT).toContain('armband,');
    expect(REGISTRATION_ENTRIES_SELECT).not.toContain('armband_number');
  });

  it('maps the selected entry armband into the email row', () => {
    expect(
      mapRegistrationEntries([
        {
          armband: '142',
          dog: { call_name: 'Cooper' },
          class: { name: 'Excellent' },
        },
      ])
    ).toEqual([{ dogName: 'Cooper', className: 'Excellent', armband: '142', judgeName: null }]);
  });

  it("names each class's confirmed judge", () => {
    expect(
      mapRegistrationEntries(
        [
          {
            armband: null,
            class_id: 'c1',
            dog: { call_name: 'Cooper' },
            class: { name: 'Novice' },
          },
        ],
        new Map([['c1', 'Dana Whitlock']])
      )
    ).toEqual([
      { dogName: 'Cooper', className: 'Novice', armband: undefined, judgeName: 'Dana Whitlock' },
    ]);
  });

  // MYK9-2506: a dog removed from the form is not on its receipt, so its owner is not emailed.
  it('reads only live entries for the receipt', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const read = source.slice(
      source.indexOf(".from('entries')"),
      source.indexOf('await entriesQuery')
    );
    expect(read).toContain(".eq('registration_id', registrationId)");
    expect(read).toContain(".is('deleted_at', null)");
  });

  // A failed read or a form with no live dogs never sends an empty receipt as a success.
  it('refuses a receipt when the entries read fails or finds no live entry', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const after = source.slice(source.indexOf('await entriesQuery'));
    expect(after).toMatch(
      /if \(entriesError\) \{\s*\/\/[^\n]*\n\s*await markFailed\(\);\s*throw new HttpError\(500/
    );
    expect(after).toMatch(/if \(entries\.length === 0\) throw new HttpError\(400/);
  });
});
