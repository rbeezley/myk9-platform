import { render } from '@/test/utils/testUtils';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JudgeOfflineLine } from '../JudgeOfflineLine';

const mockReadiness = vi.hoisted(() => vi.fn());
const mockOnline = vi.hoisted(() => vi.fn(() => true));

vi.mock('@/features/offline-readiness/useOfflineReadiness', () => ({
  useOfflineReadiness: () => mockReadiness(),
}));
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => mockOnline(),
}));

const notReady = (overrides: Record<string, unknown> = {}) => ({
  readiness: { ready: false, missing: ['entries'], asOf: null },
  priming: false,
  primeFailed: false,
  prime: vi.fn(),
  ...overrides,
});

const renderLine = () => render(<JudgeOfflineLine showId="show-1" classCount={2} dogCount={14} />);

describe('JudgeOfflineLine', () => {
  beforeEach(() => {
    mockOnline.mockReturnValue(true);
  });

  it('renders nothing while readiness is unknown', () => {
    mockReadiness.mockReturnValue(notReady({ readiness: null }));
    renderLine();
    expect(screen.queryByTestId('judge-offline-readiness')).not.toBeInTheDocument();
  });

  it('hides the save button when offline and not ready', () => {
    mockOnline.mockReturnValue(false);
    mockReadiness.mockReturnValue(notReady());
    renderLine();
    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(/you are offline/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('disables the button and says it is saving while priming', () => {
    mockReadiness.mockReturnValue(notReady({ priming: true }));
    renderLine();
    expect(screen.getByRole('button', { name: /saving to this device/i })).toBeDisabled();
  });

  it('offers Try again with the failure wording after a failed save', async () => {
    const prime = vi.fn();
    mockReadiness.mockReturnValue(notReady({ primeFailed: true, prime }));
    const { user } = renderLine();
    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(/couldn't save/i);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('shows no button when the device is ready', () => {
    mockReadiness.mockReturnValue(notReady({ readiness: { ready: true, missing: [], asOf: 1 } }));
    renderLine();
    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(
      'Ready for offline: 2 classes, 14 dogs saved'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
