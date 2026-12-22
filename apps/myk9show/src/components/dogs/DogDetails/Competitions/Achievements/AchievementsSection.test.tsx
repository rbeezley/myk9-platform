import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AchievementsSection from './AchievementsSection';

vi.mock('@/hooks/queries/useAchievementsDatabase', () => ({
  useAchievements: () => ({ data: [], isLoading: false }),
  useCreateAchievement: () => ({ mutate: vi.fn() }),
  useUpdateAchievement: () => ({ mutate: vi.fn() }),
  useDeleteAchievement: () => ({ mutate: vi.fn() }),
}));
vi.mock('./AddAchievementDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div role="dialog">add form</div> : null),
}));

describe('AchievementsSection', () => {
  // The first achievement is added from the empty state, which used to return
  // before the dialog, so the button did nothing for a new dog.
  it('opens the add dialog on a dog with no achievements yet', () => {
    render(<AchievementsSection dogId="dog-1" addDialogOpen setAddDialogOpen={vi.fn()} />);
    expect(screen.getByText('No achievements yet.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
