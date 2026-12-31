// MYK9-3846: the nightly check's email says first that it is sent once.
import { describe, expect, it } from 'vitest';
import { differenceDigest, type DigestEntry } from './reconcileAlerts';

const entry: DigestEntry = {
  saved: true,
  difference: {
    kind: 'charge',
    problem: 'missing',
    id: 'ch_1',
    summary: 'A charge is missing from the app.',
    stripe: null,
    app: null,
  } as DigestEntry['difference'],
};

describe('differenceDigest', () => {
  it.each([[[entry]], [[entry, entry]]])('opens by saying no further email comes', entries => {
    const html = differenceDigest(entries, 'test')?.html ?? '';
    expect(html.startsWith('<p><strong>This is the only email about this.</strong>')).toBe(true);
    expect(html).toContain('href="https://myk9show.com/admin/health"');
  });

  it('does not promise that when an alert could not be saved', () => {
    const html = differenceDigest([entry, { ...entry, saved: false }], 'test')?.html;
    expect(html).not.toContain('only email');
  });
});
