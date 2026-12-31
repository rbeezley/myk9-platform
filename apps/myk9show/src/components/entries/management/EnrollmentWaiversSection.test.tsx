import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { onlineManager } from '@tanstack/react-query';
import { ACCEPTED_TEXT_OFFLINE, EnrollmentWaiversSection } from './EnrollmentWaiversSection';

const rpc = vi.hoisted(() => vi.fn());
// MYK9-3832: the entry agreement beside the waivers has its own test.
vi.mock('./EnrollmentAgreementOnFile', () => ({ EnrollmentAgreementOnFile: () => null }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc,
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));

const acceptance = {
  acceptance_id: 'a1',
  dog_id: 'd1',
  waiver_id: 'w1',
  waiver_version_id: 'v3',
  title: 'Release of liability',
  version: 3,
  current_version: 4,
  method: 'online',
  signer_person_id: 'p1',
  signer_name: 'Jane Smith',
  signed_name: 'Jane Smith',
  recorded_by_name: 'Jane Smith',
  accepted_at: '2026-12-13T01:41:00Z',
};

const dogs = [
  { dogId: 'd1', dogName: 'Biscuit' },
  { dogId: 'd2', dogName: 'Rex' },
];

describe('EnrollmentWaiversSection', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockImplementation(async (name: string) => {
      if (name === 'get_show_waiver_acceptances') return { data: [acceptance], error: null };
      if (name === 'get_show_waivers')
        return {
          data: [
            {
              waiver_id: 'w1',
              version_id: 'v4',
              version: 4,
              title: 'Release of liability',
              body: 'v4',
            },
          ],
          error: null,
        };
      return {
        data: { title: 'Release of liability', version: 3, body: 'Version three text.' },
        error: null,
      };
    });
  });

  it('shows what is on file, what is missing, and the exact accepted text', async () => {
    render(<EnrollmentWaiversSection showId="show-1" dogs={dogs} />);
    expect(await screen.findByText(/Covers Biscuit\./)).toBeInTheDocument();
    expect(screen.getByText('Not on file for Rex.')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'View the Release of liability text accepted for Biscuit',
      })
    );
    expect(await screen.findByText('Version three text.')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('get_waiver_acceptance_text', { p_acceptance_id: 'a1' });
    expect(
      screen.getByText(
        'The club has changed this waiver since. The current text is version 4. This is the text that was accepted.'
      )
    ).toBeInTheDocument();
  });

  it('offline, an accepted text not read yet says it needs a connection, not "Loading"', async () => {
    render(<EnrollmentWaiversSection showId="show-1" dogs={dogs} />);
    const view = await screen.findByRole('button', {
      name: 'View the Release of liability text accepted for Biscuit',
    });
    onlineManager.setOnline(false);
    try {
      await userEvent.click(view);
      expect(await screen.findByText(ACCEPTED_TEXT_OFFLINE)).toBeInTheDocument();
      expect(screen.queryByText('Loading the accepted text.')).not.toBeInTheDocument();
      expect(rpc).not.toHaveBeenCalledWith('get_waiver_acceptance_text', expect.anything());
    } finally {
      onlineManager.setOnline(true);
    }
    // Back online, the read resumes on its own.
    expect(await screen.findByText('Version three text.')).toBeInTheDocument();
  });

  it('shows nothing to anyone but the secretary', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'no' } });
    const { container } = render(<EnrollmentWaiversSection showId="show-1" dogs={dogs} />);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('get_show_waiver_acceptances', {
        p_show_id: 'show-1',
        p_dog_ids: ['d1', 'd2'],
      })
    );
    expect(container).toBeEmptyDOMElement();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('shows nothing at a show with no club waivers', async () => {
    rpc.mockImplementation(async () => ({ data: [], error: null }));
    const { container } = render(<EnrollmentWaiversSection showId="show-1" dogs={dogs} />);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('get_show_waivers', { p_show_id: 'show-1' })
    );
    expect(container).toBeEmptyDOMElement();
  });
});
