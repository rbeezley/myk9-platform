import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { render } from '@/test/utils/testUtils';
import AchievementsSection from './AchievementsSection';

// Real hooks and dialog; only the database calls are stubbed.
const db = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', async importOriginal => ({
  ...(await importOriginal<typeof import('sonner')>()),
  toast: { error: toastError },
}));
vi.mock('@/services/database/achievements', () => ({
  getAchievementsByDogId: () => Promise.resolve(db.rows),
  getAchievementById: vi.fn(),
  getAchievementSummary: vi.fn(),
  createAchievement: db.create,
  updateAchievement: db.update,
  deleteAchievement: db.remove,
}));
vi.mock('@/components/common/DatePickerField', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Date" value={value} onChange={e => onChange(e.target.value)} />
  ),
}));

function type(label: RegExp | string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function renderAdding(setAddDialogOpen = vi.fn()) {
  render(
    <AchievementsSection dogId="dog-1" canWrite addDialogOpen setAddDialogOpen={setAddDialogOpen} />
  );
  return setAddDialogOpen;
}

describe('AchievementsSection', () => {
  beforeEach(() => {
    db.rows = [];
    db.create.mockReset();
    db.update.mockReset();
    db.remove.mockReset();
    toastError.mockReset();
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  // The first achievement is added from the empty state, and the fields used to
  // be bound to '' so nothing typed could stay.
  it('adds a dog’s first achievement with what was typed', async () => {
    db.create.mockResolvedValue({ id: 'a1', dog_id: 'dog-1' });
    const setAddDialogOpen = renderAdding();
    await screen.findByText('No achievements yet.');
    type(/^Title/, 'Novice Jumper');
    type('Date', '2026-03-14');
    type(/^Description/, 'Third leg');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(setAddDialogOpen).toHaveBeenCalledWith(false));
    expect(db.create).toHaveBeenCalledWith(
      expect.objectContaining({
        dog_id: 'dog-1',
        title: 'Novice Jumper',
        date_earned: '2026-03-14',
        notes: 'Third leg',
      })
    );
  });

  it('keeps the form and what was typed when the save fails', async () => {
    db.create.mockRejectedValue(new Error('offline'));
    const setAddDialogOpen = renderAdding();
    await screen.findByText('No achievements yet.');
    type(/^Title/, 'Novice Jumper');
    type('Date', '2026-03-14');
    type(/^Description/, 'Third leg');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Novice Jumper');
    expect(setAddDialogOpen).not.toHaveBeenCalled();
  });

  // Paused instead of failed, the save would wait forever behind a locked dialog.
  it('says the save failed when offline rather than waiting', async () => {
    db.create.mockRejectedValue(new Error('offline'));
    renderAdding();
    await screen.findByText('No achievements yet.');
    onlineManager.setOnline(false);
    type(/^Title/, 'Novice Jumper');
    type('Date', '2026-03-14');
    type(/^Description/, 'Third leg');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
  });

  it('refuses a date in the future before saving', async () => {
    renderAdding();
    await screen.findByText('No achievements yet.');
    type(/^Title/, 'Novice Jumper');
    type('Date', '2999-01-01');
    type(/^Description/, 'Third leg');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('The date cannot be in the future')).toBeInTheDocument();
    expect(db.create).not.toHaveBeenCalled();
  });

  // Editing sends only the changed fields, which used to fail validation as an
  // incomplete new achievement.
  it('saves an edit', async () => {
    db.rows = [
      { id: 'a1', dog_id: 'dog-1', title: 'Old', date_earned: '2026-01-02', notes: 'First' },
    ];
    db.update.mockResolvedValue({ id: 'a1', dog_id: 'dog-1' });
    const { user } = render(
      <AchievementsSection
        dogId="dog-1"
        canWrite
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
      />
    );
    await screen.findByText('Old');
    await user.click(screen.getByRole('button', { name: /menu|more|actions|options/i }));
    await user.click(await screen.findByText('Edit'));
    type(/^Title/, 'New');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(db.update).toHaveBeenCalledWith({
        id: 'a1',
        title: 'New',
        date_earned: '2026-01-02',
        notes: 'First',
      })
    );
  });

  const saved = [
    { id: 'a1', dog_id: 'dog-1', title: 'Old', date_earned: '2026-01-02', notes: 'First' },
  ];

  async function openMenu(canWrite: boolean) {
    db.rows = saved;
    const { user } = render(
      <AchievementsSection
        dogId="dog-1"
        canWrite={canWrite}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
      />
    );
    await screen.findByText('Old');
    await user.click(screen.getByRole('button', { name: /menu|more|actions|options/i }));
    return user;
  }

  it('offers no edit or delete without write permission', async () => {
    await openMenu(false);
    expect(await screen.findByText('View Details')).toBeInTheDocument();
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('deletes, and says so when the delete fails', async () => {
    db.remove.mockRejectedValue(new Error('nothing was deleted'));
    const user = await openMenu(true);
    await user.click(await screen.findByText('Delete'));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(db.remove).toHaveBeenCalledWith('a1');
  });

  // Closing mid-save would drop what was typed before knowing whether it saved.
  it('locks the form and ignores Escape and close while a save is pending', async () => {
    db.create.mockReturnValue(new Promise(() => {}));
    const setAddDialogOpen = renderAdding();
    await screen.findByText('No achievements yet.');
    type(/^Title/, 'Novice Jumper');
    type('Date', '2026-03-14');
    type(/^Description/, 'Third leg');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByLabelText(/^Title/)).toBeDisabled());
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(setAddDialogOpen).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
