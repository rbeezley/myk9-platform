import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { ShowAccessCodesCard } from './ShowAccessCodesCard';

const SHOW_ID = '63165809-e025-25c6-6cf9-979f63165809';

vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <svg data-testid="qr-code" data-value={value} />,
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

type Row = {
  role: 'admin' | 'judge' | 'steward' | 'exhibitor';
  passcode: string;
  recoverable: boolean;
  person_id: string | null;
  judge_display_name: string | null;
};

const row = (
  role: Row['role'],
  passcode: string,
  person_id: string | null = null,
  judge_display_name: string | null = null
): Row => ({ role, passcode, recoverable: true, person_id, judge_display_name });

const FIRST_READ: Row[] = [
  row('admin', 'a1111'),
  row('judge', 'j1111', 'p-ada', 'Ada Lovelace'),
  row('judge', 'j2222', 'p-grace', 'Grace Hopper'),
  row('steward', 's3333'),
  row('exhibitor', 'e4444'),
];

const AFTER_REGENERATE: Row[] = [
  row('admin', 'a9999'),
  row('judge', 'j7777', 'p-ada', 'Ada Lovelace'),
  row('judge', 'j8888', 'p-grace', 'Grace Hopper'),
  row('steward', 's7777'),
  row('exhibitor', 'e6666'),
];

function mockRpc(handlers: Record<string, () => unknown>) {
  mockSupabase.rpc.mockImplementation(((fn: string) =>
    Promise.resolve(
      handlers[fn]?.() ?? { data: null, error: null }
    )) as unknown as typeof mockSupabase.rpc);
}

describe('ShowAccessCodesCard per-judge rows (MYK9-1951)', () => {
  it('lists one row per judge, labelled with the judge name, beside the other roles', async () => {
    mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

    render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes />);

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('j1111')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('j2222')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('Steward')).toBeInTheDocument();
    expect(screen.getByText('Exhibitor')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Grace Hopper code' })).toBeInTheDocument();
  });

  it('says what replacing every code breaks, and points to one judge instead (MYK9-3703)', async () => {
    mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

    const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);
    await screen.findByText('j1111');
    await user.click(screen.getByRole('button', { name: /regenerate codes/i }));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Replace every code?');
    expect(dialog).toHaveTextContent('Printed sheets, slips and QR codes stop working.');
    expect(dialog).toHaveTextContent('Cancel and tap New code next to their name.');
  });

  it('re-reads the judge rows after regenerating, so judge codes never vanish', async () => {
    let regenerated = false;
    mockRpc({
      get_show_access_codes: () => ({
        data: regenerated ? AFTER_REGENERATE : FIRST_READ,
        error: null,
      }),
      regenerate_show_passcodes: () => {
        regenerated = true;
        return {
          data: [{ admin: 'a9999', judge: null, steward: 's7777', exhibitor: 'e6666' }],
          error: null,
        };
      },
    });

    const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);

    await screen.findByText('j1111');
    await user.click(screen.getByRole('button', { name: /regenerate codes/i }));
    await user.click(await screen.findByRole('button', { name: /^replace every code$/i }));

    expect(await screen.findByText('j7777')).toBeInTheDocument();
    expect(screen.getByText('j8888')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('a9999')).toBeInTheDocument();
    expect(screen.queryByText('j1111')).not.toBeInTheDocument();
    expect(screen.queryByText('a1111')).not.toBeInTheDocument();
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_show_access_codes', { p_show_id: SHOW_ID });
  });

  it('keeps the new non-judge codes and says so when the re-read after regenerating fails', async () => {
    let regenerated = false;
    mockRpc({
      get_show_access_codes: () =>
        regenerated
          ? { data: null, error: { message: 'offline' } }
          : { data: FIRST_READ, error: null },
      regenerate_show_passcodes: () => {
        regenerated = true;
        return {
          data: [{ admin: 'a9999', judge: null, steward: 's7777', exhibitor: 'e6666' }],
          error: null,
        };
      },
    });

    const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);

    await screen.findByText('j1111');
    await user.click(screen.getByRole('button', { name: /regenerate codes/i }));
    await user.click(await screen.findByRole('button', { name: /^replace every code$/i }));

    expect(await screen.findByText('a9999')).toBeInTheDocument();
    expect(screen.getByText('Judge codes could not be loaded')).toBeInTheDocument();
    expect(screen.queryByText('j1111')).not.toBeInTheDocument();
  });

  it('adds the judge rows to the codes a new show returned', async () => {
    mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

    render(
      <ShowAccessCodesCard
        showId={SHOW_ID}
        canLoadCodes
        canRegenerate
        passcodes={{ admin: 'a1111', judge: null, steward: 's3333', exhibitor: 'e4444' }}
      />
    );

    expect(screen.getByText('a1111')).toBeInTheDocument();
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('j2222')).toBeInTheDocument());
  });

  describe('New code for one judge', () => {
    it('calls regenerate_judge_passcode for that judge only and re-reads the rows', async () => {
      let replaced = false;
      mockRpc({
        get_show_access_codes: () => ({
          data: replaced
            ? [
                row('admin', 'a1111'),
                row('judge', 'j1111', 'p-ada', 'Ada Lovelace'),
                row('judge', 'j5555', 'p-grace', 'Grace Hopper'),
                row('steward', 's3333'),
                row('exhibitor', 'e4444'),
              ]
            : FIRST_READ,
          error: null,
        }),
        regenerate_judge_passcode: () => {
          replaced = true;
          return { data: 'j5555', error: null };
        },
      });

      const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);

      await screen.findByText('j2222');
      await user.click(screen.getByRole('button', { name: 'New code for Grace Hopper' }));
      expect(screen.getByText('New code for Grace Hopper?')).toBeInTheDocument();
      expect(screen.getByText(/Their old code stops working/)).toBeInTheDocument();
      expect(
        screen.getByText(
          /Grace Hopper will be asked for the new code\. Scores already on their phone are kept\./
        )
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^generate$/i }));

      expect(await screen.findByText('j5555')).toBeInTheDocument();
      expect(mockSupabase.rpc).toHaveBeenCalledWith('regenerate_judge_passcode', {
        p_show_id: SHOW_ID,
        p_person_id: 'p-grace',
      });
      expect(mockSupabase.rpc).not.toHaveBeenCalledWith('regenerate_show_passcodes', {
        p_show_id: SHOW_ID,
      });
      expect(screen.getByText('j1111')).toBeInTheDocument();
      expect(screen.getByText('a1111')).toBeInTheDocument();
      expect(screen.getByText('s3333')).toBeInTheDocument();
      expect(screen.getByText('e4444')).toBeInTheDocument();
      expect(screen.queryByText('j2222')).not.toBeInTheDocument();
    });

    it('calls nothing when the confirmation is cancelled', async () => {
      mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

      const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);

      await screen.findByText('j1111');
      await user.click(screen.getByRole('button', { name: 'New code for Ada Lovelace' }));
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));

      expect(mockSupabase.rpc).not.toHaveBeenCalledWith(
        'regenerate_judge_passcode',
        expect.anything()
      );
      expect(screen.getByText('j1111')).toBeInTheDocument();
    });

    it('offers New code on judge rows only, and not without regenerate permission', async () => {
      mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

      const { unmount } = render(
        <ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />
      );
      await screen.findByText('j1111');
      expect(screen.getAllByRole('button', { name: /^New code for / })).toHaveLength(2);
      unmount();

      render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes />);
      await screen.findByText('j1111');
      expect(screen.queryByRole('button', { name: /^New code for / })).not.toBeInTheDocument();
    });

    it('shows the failure on the card and keeps every code', async () => {
      mockRpc({
        get_show_access_codes: () => ({ data: FIRST_READ, error: null }),
        regenerate_judge_passcode: () => ({ data: null, error: { message: 'boom' } }),
      });

      const { user } = render(<ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate />);

      await screen.findByText('j1111');
      await user.click(screen.getByRole('button', { name: 'New code for Ada Lovelace' }));
      await user.click(screen.getByRole('button', { name: /^generate$/i }));

      expect(await screen.findByText('New code was not generated')).toBeInTheDocument();
      expect(screen.getByText('j1111')).toBeInTheDocument();
      expect(screen.getByText('j2222')).toBeInTheDocument();
    });
  });

  it("shows one judge's join QR code on the screen (MYK9-3705)", async () => {
    mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });

    const { user } = render(
      <ShowAccessCodesCard
        showId={SHOW_ID}
        showName="Spring Scent Work"
        canLoadCodes
        canRegenerate
      />
    );
    await screen.findByText('j1111');
    await user.click(screen.getByRole('button', { name: 'Show QR code for Grace Hopper' }));

    const dialog = await screen.findByRole('dialog', { name: 'Judge Grace Hopper' });
    expect(within(dialog).getByTestId('qr-code')).toHaveAttribute(
      'data-value',
      'https://myk9show.com/at-show#code=j2222'
    );
    expect(dialog).toHaveTextContent('Spring Scent Work. Point your camera here.');
    expect(dialog).toHaveTextContent('Lets whoever scans it score Grace Hopper');
    expect(dialog).not.toHaveTextContent('j1111');
  });

  it('offers Print code sheet only to a manager who can read the Admin code', async () => {
    mockRpc({ get_show_access_codes: () => ({ data: FIRST_READ, error: null }) });
    const { unmount } = render(
      <ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate showDate="2027-03-13" />
    );
    expect(await screen.findByRole('button', { name: 'Print code sheet' })).toBeInTheDocument();
    unmount();

    mockRpc({
      get_show_access_codes: () => ({
        data: FIRST_READ.filter(row => row.role !== 'admin'),
        error: null,
      }),
    });
    render(
      <ShowAccessCodesCard showId={SHOW_ID} canLoadCodes canRegenerate showDate="2027-03-13" />
    );
    await screen.findByText('j1111');
    expect(screen.queryByRole('button', { name: 'Print code sheet' })).not.toBeInTheDocument();
  });
});
