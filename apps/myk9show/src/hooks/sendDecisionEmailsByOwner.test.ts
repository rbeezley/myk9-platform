import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, toastError, toastSuccess } = vi.hoisted(() => ({
  invoke: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: toastError, success: toastSuccess, info: vi.fn() },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    functions: { invoke },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    }),
  },
}));
vi.mock('@/features/lifecycle-emails/exhibitorEmailRecipient', () => ({
  groupEntriesByEmailRecipient: () => [
    {
      email: 'olive@example.com',
      name: 'Olive',
      entries: [{ id: 'e1', dogName: 'Rex', classes: [], entryStatus: 'accepted' }],
    },
  ],
}));

import { sendDecisionEmailsByOwner } from './sendDecisionEmailsByOwner';

const args = {
  registrationId: 'r1',
  registrationEntries: [],
  showId: '',
  show: { name: 'Fall Trial', start_date: '2026-12-01' },
};

function refusal(code: string) {
  return {
    data: null,
    error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: new Response(JSON.stringify({ error: 'refused', code }), { status: 400 }),
    }),
  };
}

describe('sendDecisionEmailsByOwner (MYK9-2506)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tells the secretary to reload when the server says the page is out of date', async () => {
    invoke.mockResolvedValue(refusal('stale_request'));
    await sendDecisionEmailsByOwner(args);
    expect(toastError).toHaveBeenCalledWith(
      'Entry decision is saved, but no email went to olive@example.com: this page is out of date. Restart the app and send the email again.'
    );
  });

  it('keeps the plain message for any other failure', async () => {
    invoke.mockResolvedValue(refusal('several_owners'));
    await sendDecisionEmailsByOwner(args);
    expect(toastError).toHaveBeenCalledWith('Entry decision is saved. The email did not send yet.');
  });

  it('confirms a sent email', async () => {
    invoke.mockResolvedValue({ data: {}, error: null });
    await sendDecisionEmailsByOwner(args);
    expect(toastSuccess).toHaveBeenCalledWith('Decision email sent to olive@example.com');
  });
});
