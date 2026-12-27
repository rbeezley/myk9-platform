/**
 * A card with its own Save must hold the links that close Edit show (MYK9-3661).
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { VenueWifiCard } from '@/components/secretary/VenueWifiCard';
import { DrawHeldField } from '@/components/shows/DrawHeldField';
import { UnsavedFieldsProvider } from '@/hooks/useUnsavedFields';
import { AssignJudgesToClasses } from '../JudgeClassAssignments';

const link = () => screen.getByRole('button', { name: 'Assign judges to classes' });

describe('a typed, unsaved card holds "Assign judges to classes"', () => {
  it.each([
    [
      'Wi-Fi',
      'Network Name',
      <VenueWifiCard key="wifi" showId="show-1" network="" password="" onSave={vi.fn()} />,
    ],
    [
      'draw details',
      'Draw place',
      <DrawHeldField key="held" showId="show-1" stored={{ on: null, time: null, place: null }} />,
    ],
  ])('%s', async (_name, label, card) => {
    const { user } = render(
      <UnsavedFieldsProvider>
        {card}
        <AssignJudgesToClasses onAssign={vi.fn()} />
      </UnsavedFieldsProvider>
    );
    expect(link()).toBeEnabled();

    await user.type(screen.getByLabelText(label), 'Clubhouse');

    expect(link()).toBeDisabled();
  });
});
