import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DrawPeriodField } from '../DrawPeriodField';
import { drawPeriodProblem } from '../drawPeriodProblem';
import type { DrawPeriodSettings } from '../useWaitListSwitch';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

const { mockUpdate, mockUpdateResult, mockDrawRun } = vi.hoisted(() => {
  const mockUpdateResult = vi.fn();
  const mockDrawRun = vi.fn();
  const mockUpdate = vi.fn(() => ({
    eq: () => ({ select: () => mockUpdateResult() as Promise<unknown> }),
  }));
  return { mockUpdate, mockUpdateResult, mockDrawRun };
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) =>
      table === 'draw_runs'
        ? {
            select: () => ({
              eq: () => ({ maybeSingle: () => mockDrawRun() as Promise<unknown> }),
            }),
          }
        : table === 'entry_draw_requests'
          ? {
              select: () => ({
                eq: () => ({ eq: () => Promise.resolve({ count: 0, error: null }) }),
              }),
            }
          : { update: mockUpdate },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

const stored: DrawPeriodSettings = {
  closeDate: null,
  closeTime: null,
  entryOpenDate: '2027-02-01',
  entryOpenTime: '08:00',
};

function renderField(overrides: Partial<DrawPeriodSettings> = {}) {
  return render(
    <StagedCardsHarness>
      <DrawPeriodField
        showId="show-1"
        stored={{ ...stored, ...overrides }}
        entryCloseDate="2027-03-01"
        entryCloseTime="17:00"
      />
    </StagedCardsHarness>
  );
}

describe('drawPeriodProblem (MYK9-3091)', () => {
  const window = {
    entryOpenDate: '2027-02-01',
    entryOpenTime: '08:00',
    entryCloseDate: '2027-03-01',
    entryCloseTime: '17:00',
  };

  it('accepts blank, a moment inside the window, and the entry close itself', () => {
    expect(drawPeriodProblem(null, null, window)).toBeNull();
    expect(drawPeriodProblem('2027-02-15', '17:00', window)).toBeNull();
    expect(drawPeriodProblem('2027-03-01', '17:00', window)).toBeNull();
  });

  it('refuses a moment after entries close, and one at or before entries open', () => {
    expect(drawPeriodProblem('2027-03-01', '17:01', window)).toMatch(/after entries close/);
    expect(drawPeriodProblem('2027-03-01', null, window)).toMatch(/after entries close/);
    expect(drawPeriodProblem('2027-02-01', '08:00', window)).toMatch(/after entries open/);
  });

  it('refuses a draw period under 7 days after entries open, and accepts exactly 7 (MYK9-3070)', () => {
    expect(drawPeriodProblem('2027-02-08', '07:59', window)).toMatch(/at least 7 days/);
    expect(drawPeriodProblem('2027-02-08', '08:00', window)).toBeNull();
  });
});

describe('DrawPeriodField (MYK9-3091)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateResult.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
    mockDrawRun.mockResolvedValue({ data: null, error: null });
  });

  const saveButton = () => screen.getByRole('button', { name: 'Save Changes' });

  /** The inputs stay shut until the server says the draw has not run. */
  const openDay = async () => {
    const day = screen.getByLabelText('Draw period ends');
    await waitFor(() => expect(day).not.toBeDisabled());
    return day;
  };

  it('typing the day saves nothing until Save Changes, so the time can be typed next (Codex PR 5303 r11)', async () => {
    renderField();
    const day = await openDay();
    expect(saveButton()).toBeDisabled();
    fireEvent.change(day, { target: { value: '2027-02-15' } });
    fireEvent.blur(day);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Draw period ending time')).not.toBeDisabled();
    expect(saveButton()).not.toBeDisabled();
  });

  it('saves the day and time with Save Changes', async () => {
    renderField();
    const day = await openDay();
    expect(screen.getByLabelText('Draw period ending time')).toBeDisabled();
    fireEvent.change(day, { target: { value: '2027-02-15' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        draw_close_date: '2027-02-15',
        draw_close_time: '23:59',
      })
    );

    const time = screen.getByLabelText('Draw period ending time');
    fireEvent.change(time, { target: { value: '17:00' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenLastCalledWith({
        draw_close_date: '2027-02-15',
        draw_close_time: '17:00',
      })
    );
  });

  it('a half-typed time is refused, not saved as the default closing time (Codex PR 5303)', async () => {
    renderField({ closeDate: '2027-02-15', closeTime: '17:00' });
    await openDay();
    const time = screen.getByLabelText('Draw period ending time');
    // jsdom has no partial time entry: the browser reports one as an empty value with badInput.
    Object.defineProperty(time, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.change(time, { target: { value: '' } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the whole time.');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('a half-typed time is not saved when the secretary then changes the day (Codex PR 5303 r6)', async () => {
    renderField({ closeDate: '2027-02-15', closeTime: '17:00' });
    const day = await openDay();
    const time = screen.getByLabelText('Draw period ending time');
    Object.defineProperty(time, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.change(time, { target: { value: '' } });
    // React restores the controlled old time, which clears the native badInput (Codex r7).
    delete (time as unknown as { validity?: unknown }).validity;
    expect(time).toHaveValue('17:00');
    fireEvent.change(day, { target: { value: '2027-02-16' } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the whole time.');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('clearing the day drops the time with it, half-typed edit included (Codex PR 5303 r8, r9)', async () => {
    renderField({ closeDate: '2027-02-15', closeTime: '17:00' });
    const day = await openDay();
    const time = screen.getByLabelText('Draw period ending time');
    Object.defineProperty(time, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.change(time, { target: { value: '' } });
    delete (time as unknown as { validity?: unknown }).validity;
    fireEvent.change(day, { target: { value: '' } });
    fireEvent.change(day, { target: { value: '2027-02-16' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        draw_close_date: '2027-02-16',
        draw_close_time: '23:59',
      })
    );
  });

  it('clearing the day saves no draw period end (it ends with entries)', async () => {
    renderField({ closeDate: '2027-02-15', closeTime: '17:00' });
    const day = await openDay();
    fireEvent.change(day, { target: { value: '' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({ draw_close_date: null, draw_close_time: null })
    );
    expect(screen.getByText(/Blank means the draw period ends when entries close/)).toBeVisible();
  });

  it('refuses a day after entries close and saves nothing', async () => {
    renderField();
    const day = await openDay();
    fireEvent.change(day, { target: { value: '2027-03-02' } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot end after entries close/);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('says so when the save changed no row', async () => {
    mockUpdateResult.mockResolvedValue({ data: [], error: null });
    renderField();
    const day = await openDay();
    fireEvent.change(day, { target: { value: '2027-02-15' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Couldn't save the draw period end/)).toBeVisible();
  });

  it('keeps the draw period end once the draw has run (Codex PR 5303 r1)', async () => {
    mockDrawRun.mockResolvedValue({
      data: {
        run_at: '2027-02-16T12:00:00Z',
        seed: 'seed',
        request_count: 0,
        drawn_in_count: 0,
        waitlisted_count: 0,
        void_count: 0,
        unplaced_count: 0,
      },
      error: null,
    });
    renderField({ closeDate: '2027-02-15', closeTime: '17:00' });
    expect(await screen.findByText(/The draw has run/)).toBeVisible();
    expect(screen.getByLabelText('Draw period ends')).toBeDisabled();
    expect(screen.getByLabelText('Draw period ending time')).toBeDisabled();
  });

  it('says why when the server refuses a change after the draw', async () => {
    mockUpdateResult.mockResolvedValue({ data: null, error: { code: '55000', message: 'locked' } });
    renderField();
    const day = await openDay();
    fireEvent.change(day, { target: { value: '2027-02-15' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(/can no longer change/)).toBeVisible();
  });
});
