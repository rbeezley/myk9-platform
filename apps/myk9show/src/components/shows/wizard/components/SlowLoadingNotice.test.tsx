import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { SLOW_LOADING_DELAY_MS } from './SlowLoadingNotice';
import { WizardNavigation } from './WizardNavigation';

const MESSAGE = "Still working on your entry. Please don't refresh or press Back.";

function navigation(isLoading: boolean) {
  return (
    <WizardNavigation
      currentStep={2}
      totalSteps={4}
      canGoBack
      canGoNext
      onBack={() => {}}
      onNext={() => {}}
      isLoading={isLoading}
      slowLoadingMessage={MESSAGE}
    />
  );
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('slow loading message on the wizard buttons (MYK9-3919)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays quiet until loading has run long enough', () => {
    render(navigation(true));
    wait(SLOW_LOADING_DELAY_MS - 1);
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();

    wait(1);
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
  });

  it('goes away when loading ends, and waits again on the next load', () => {
    const { rerender } = render(navigation(true));
    wait(SLOW_LOADING_DELAY_MS);

    rerender(navigation(false));
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();

    rerender(navigation(true));
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it('says nothing when the button is not loading', () => {
    render(navigation(false));
    wait(SLOW_LOADING_DELAY_MS * 2);
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });
});
