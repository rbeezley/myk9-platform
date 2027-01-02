import { act, screen } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DogSelectionStep } from '@/components/shows/RegistrationWorkflow/DogSelectionStep';
import { SLOW_LOADING_DELAY_MS } from '@/components/shows/wizard/components/SlowLoadingNotice';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { render } from '@/test/utils/testUtils';

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: vi.fn() }));

describe('DogSelectionStep slow loading (MYK9-3919)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('explains a long load and asks the exhibitor not to refresh', () => {
    vi.useFakeTimers();
    vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs: [], isLoading: true }));
    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} />);

    expect(screen.queryByText(/still loading/)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(SLOW_LOADING_DELAY_MS));

    expect(
      screen.getByText(
        "Lots of people are entering right now. Your dogs are still loading, so please don't refresh."
      )
    ).toBeInTheDocument();
  });
});
