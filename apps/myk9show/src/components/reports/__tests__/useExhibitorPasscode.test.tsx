import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import type React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';
import { useExhibitorPasscode } from '../useExhibitorPasscode';

vi.mock('@/components/secretary/fetchShowAccessCodes', () => ({ fetchShowAccessCodes: vi.fn() }));

const read = vi.mocked(fetchShowAccessCodes);

function renderPasscode(enabled = true) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(props => useExhibitorPasscode('show-1', props.enabled), {
    wrapper,
    initialProps: { enabled },
  });
}

const exhibitorRow = (passcode: string) => ({
  data: [{ role: 'exhibitor' as const, passcode, recoverable: true }],
  error: null,
});

describe('useExhibitorPasscode', () => {
  beforeEach(() => {
    read.mockReset();
  });

  it('returns the exhibitor row, not another role', async () => {
    read.mockResolvedValue({
      data: [
        { role: 'admin', passcode: 'a1111', recoverable: true },
        { role: 'exhibitor', passcode: 'eh2p9', recoverable: true },
      ],
      error: null,
    });
    const { result } = renderPasscode();
    await waitFor(() => expect(result.current.code).toBe('eh2p9'));
    expect(read).toHaveBeenCalledWith('show-1');
  });

  it('returns no code, and stops reading, when the read is refused', async () => {
    read.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    const { result } = renderPasscode();
    await waitFor(() => expect(result.current.readiness.hasData).toBe(true));
    expect(result.current.code).toBeUndefined();
    expect(result.current.isReading).toBe(false);
  });

  it('hands out no saved code while it reads again, so a changed code cannot print', async () => {
    read.mockResolvedValue(exhibitorRow('eold1'));
    const { result } = renderPasscode();
    await waitFor(() => expect(result.current.code).toBe('eold1'));

    read.mockReturnValue(new Promise(() => {}));
    act(() => {
      void result.current.refetch();
    });

    await waitFor(() => expect(result.current.isReading).toBe(true));
    expect(result.current.code).toBeUndefined();
    expect(result.current.isFirstRead).toBe(false);
  });

  it('hands out no saved code when the next read cannot start offline', async () => {
    read.mockResolvedValue(exhibitorRow('eold1'));
    const { result, rerender } = renderPasscode();
    await waitFor(() => expect(result.current.code).toBe('eold1'));

    rerender({ enabled: false });
    onlineManager.setOnline(false);
    try {
      rerender({ enabled: true });
      expect(result.current.code).toBeUndefined();
      expect(result.current.isReading).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('does not read when the printout carries no code', () => {
    const { result } = renderPasscode(false);
    expect(result.current.isReading).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});
