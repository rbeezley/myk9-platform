import { describe, expect, it } from 'vitest';
import { AKCScentWorkFormatter } from '@myk9/secretary';
import { SUBMISSION_EMAILS } from '../../../../../../supabase/functions/send-results/submissionEmails';

// MYK9-2095: the page showed results@akc.org while send-results emailed
// eresults@akc.org. The edge function cannot import the package, so this pins
// the address the secretary sees to the address the server sends to.
describe('AKC results address parity', () => {
  it('shows the address that send-results emails', () => {
    const key = `${AKCScentWorkFormatter.organization}:${AKCScentWorkFormatter.sportType}`;
    expect(SUBMISSION_EMAILS[key]).toBe('eresults@akc.org');
    expect(AKCScentWorkFormatter.submissionEmail).toBe(SUBMISSION_EMAILS[key]);
  });
});
