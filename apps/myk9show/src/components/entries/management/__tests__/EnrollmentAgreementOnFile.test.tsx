import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc,
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

import { EnrollmentAgreementOnFile } from '../EnrollmentAgreementOnFile';

const dogs = [
  { dogId: 'dog-1', dogName: 'Biscuit' },
  { dogId: 'dog-2', dogName: 'Juniper' },
];
const row = {
  acceptance_id: 'a-1',
  dog_id: 'dog-1',
  organization: 'UKC',
  agreement_text: 'The wording she accepted.',
  method: 'paper',
  signer_name: 'Pat Owner',
  recorded_by_name: 'Sam Secretary',
  accepted_at: '2026-12-30T12:00:00Z',
};

beforeEach(() => {
  rpc.mockReset();
});

describe('EnrollmentAgreementOnFile (MYK9-3832)', () => {
  it('shows who confirmed the paper form, the wording, and which dog has no record', async () => {
    rpc.mockResolvedValue({ data: [row], error: null });
    render(<EnrollmentAgreementOnFile showId="show-1" dogs={dogs} />);

    expect(await screen.findByText(/Signed paper form confirmed by Sam Secretary/)).toBeVisible();
    expect(screen.getByText('No record for Juniper.')).toBeVisible();
    expect(screen.queryByText(/Agreed online/)).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'View the entry agreement accepted for Biscuit' })
    );
    expect(await screen.findByText('The wording she accepted.')).toBeVisible();
    expect(rpc).toHaveBeenCalledWith('get_show_entry_agreements', {
      p_show_id: 'show-1',
      p_dog_ids: ['dog-1', 'dog-2'],
    });
  });

  it('shows nothing to someone who is not the secretary', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    render(<EnrollmentAgreementOnFile showId="show-1" dogs={dogs} />);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByText('Entry agreement')).not.toBeInTheDocument();
  });
});
