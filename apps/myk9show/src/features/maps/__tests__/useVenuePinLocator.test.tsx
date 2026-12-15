/** MYK9-3066: reusing a saved venue clears a stale locate failure and re-centers on its pin. */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const { mockGeocode } = vi.hoisted(() => ({ mockGeocode: vi.fn() }));
vi.mock('../geocode', () => ({ geocodeAddress: mockGeocode }));

import { useVenuePinLocator } from '../useVenuePinLocator';

function setup() {
  return renderHook(() =>
    useVenuePinLocator({ address: 'Nowhere', value: null, onChange: vi.fn() })
  );
}

describe('useVenuePinLocator.showExistingPin', () => {
  it('clears a failure notice and flies to a pinned venue', async () => {
    mockGeocode.mockResolvedValue({ status: 'not_found' });
    const { result } = setup();
    await act(() => result.current.locate());
    expect(result.current.notice).toMatchObject({ kind: 'not_found' });

    act(() => result.current.showExistingPin({ lat: 39, lng: -95 }));

    expect(result.current.notice).toBeNull();
    expect(result.current.flyTarget).toMatchObject({ lat: 39, lng: -95 });
  });

  it('clears the notice for a pinless venue without moving the map', async () => {
    mockGeocode.mockResolvedValue({ status: 'not_found' });
    const { result } = setup();
    await act(() => result.current.locate());

    act(() => result.current.showExistingPin(null));

    expect(result.current.notice).toBeNull();
    expect(result.current.flyTarget).toBeNull();
  });
});
