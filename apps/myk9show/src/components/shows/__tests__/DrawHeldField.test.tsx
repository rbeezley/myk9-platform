import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DrawHeldField, drawHeldProblem } from '../DrawHeldField';
import type { DrawHeldSettings } from '../useWaitListSwitch';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

const { mockUpdate, mockUpdateResult } = vi.hoisted(() => {
  const mockUpdateResult = vi.fn();
  const mockUpdate = vi.fn((_values: Record<string, unknown>) => ({
    eq: () => ({ select: () => mockUpdateResult() as Promise<unknown> }),
  }));
  return { mockUpdate, mockUpdateResult };
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ update: mockUpdate }),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

const empty: DrawHeldSettings = { on: null, time: null, place: null };

function renderField(stored: DrawHeldSettings = empty) {
  return render(
    <StagedCardsHarness>
      <DrawHeldField showId="show-1" stored={stored} />
    </StagedCardsHarness>
  );
}

const saveButton = () => screen.getByRole('button', { name: 'Save Changes' });

/** The panel leaves Save on and refuses the click, writing nothing. */
async function expectSaveRefused() {
  fireEvent.click(saveButton());
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  expect(mockUpdate).not.toHaveBeenCalled();
}

describe('drawHeldProblem (MYK9-3071)', () => {
  it('needs a day for a time and keeps the place within 200 characters', () => {
    expect(drawHeldProblem(null, null, '')).toBeNull();
    expect(drawHeldProblem('2027-03-02', '19:00', 'Club house')).toBeNull();
    expect(drawHeldProblem(null, '19:00', '')).toMatch(/day the draw is held/);
    expect(drawHeldProblem(null, null, 'x'.repeat(200))).toBeNull();
    expect(drawHeldProblem(null, null, 'x'.repeat(201))).toMatch(/200 characters/);
  });
});

describe('DrawHeldField (MYK9-3071)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateResult.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
  });

  it('keeps the time shut until a day is entered, and Save off until something changes', () => {
    renderField();
    expect(screen.getByLabelText('Draw time')).toBeDisabled();
    expect(saveButton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('When and where the draw is held'), {
      target: { value: '2027-03-02' },
    });
    expect(screen.getByLabelText('Draw time')).not.toBeDisabled();
    expect(saveButton()).not.toBeDisabled();
  });

  it('saves day, time and the trimmed place together with Save', async () => {
    renderField();
    fireEvent.change(screen.getByLabelText('When and where the draw is held'), {
      target: { value: '2027-03-02' },
    });
    fireEvent.change(screen.getByLabelText('Draw time'), { target: { value: '19:00' } });
    fireEvent.change(screen.getByLabelText('Draw place'), { target: { value: ' Club house ' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        draw_held_on: '2027-03-02',
        draw_held_time: '19:00',
        draw_held_place: 'Club house',
      })
    );
  });

  it('clearing the day clears the time with it and saves them as empty', async () => {
    renderField({ on: '2027-03-02', time: '19:00', place: 'Club house' });
    fireEvent.change(screen.getByLabelText('When and where the draw is held'), {
      target: { value: '' },
    });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        draw_held_on: null,
        draw_held_time: null,
        draw_held_place: 'Club house',
      })
    );
  });

  it('saves a blank place as null', async () => {
    renderField({ on: null, time: null, place: 'Club house' });
    fireEvent.change(screen.getByLabelText('Draw place'), { target: { value: '   ' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        draw_held_on: null,
        draw_held_time: null,
        draw_held_place: null,
      })
    );
  });

  it('refuses a place over 200 characters', async () => {
    renderField();
    fireEvent.change(screen.getByLabelText('Draw place'), { target: { value: 'x'.repeat(201) } });
    await expectSaveRefused();
    expect(screen.getByRole('alert')).toHaveTextContent(/200 characters/);
  });

  it('says so when the save fails, and when no row changed', async () => {
    mockUpdateResult.mockResolvedValue({ data: [], error: null });
    renderField();
    fireEvent.change(screen.getByLabelText('Draw place'), { target: { value: 'Club house' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Couldn't save the draw details/)).toBeInTheDocument();
  });

  it('keeps a half-typed time blocking Save after the day is edited (agy PR 5342)', async () => {
    renderField({ on: '2027-03-02', time: '19:00', place: null });
    const time = screen.getByLabelText('Draw time') as HTMLInputElement;
    const day = screen.getByLabelText('When and where the draw is held') as HTMLInputElement;
    // A half-typed time reads as empty with badInput.
    Object.defineProperty(time, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.change(time, { target: { value: '' } });
    await expectSaveRefused();
    // Editing the day (valid) must not clear the time's problem.
    fireEvent.change(day, { target: { value: '2027-03-03' } });
    await expectSaveRefused();
    expect(screen.getByRole('alert')).toHaveTextContent(/whole date and time/);
  });

  it('marks all three inputs invalid and described by the help text', () => {
    renderField();
    const place = screen.getByLabelText('Draw place');
    fireEvent.change(place, { target: { value: 'x'.repeat(201) } });
    for (const label of ['When and where the draw is held', 'Draw time', 'Draw place']) {
      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAttribute('aria-describedby', 'draw-held-help');
    }
  });
});
