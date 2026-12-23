import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import {
  fetchIncident,
  parseIncident,
  readSavedIncident,
  saveIncident,
  shouldWatchStatus,
} from '../incidentStatus';
import { useIncident } from '../useIncident';

const incident = { message: 'Slow lists', postedAt: '2027-03-06T14:14:00Z' };

describe('incident status', () => {
  afterEach(() => {
    saveIncident(null);
    vi.unstubAllGlobals();
  });

  it('tells posted, clear and unreadable apart', () => {
    expect(parseIncident({ incident })).toEqual(incident);
    expect(parseIncident({ incident: null })).toBeNull();
    expect(parseIncident({})).toBeUndefined();
    expect(parseIncident({ incident: { message: 'x', postedAt: 'soon' } })).toBeUndefined();
  });

  it('reads the published file past any cache', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ incident })));
    await expect(fetchIncident(fetchImpl)).resolves.toEqual(incident);
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/rbeezley\.github\.io\/myk9-platform\/status\.json\?t=\d+$/),
      { cache: 'no-store' }
    );
  });

  it('keeps the saved notice when the file cannot be read', async () => {
    saveIncident(incident);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline')))
    );
    const { result } = renderHook(() => useIncident(true));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(result.current).toEqual(incident);
    expect(readSavedIncident()).toEqual(incident);
  });

  it('clears the saved notice once the operator clears it', async () => {
    saveIncident(incident);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"incident":null}'))
    );
    const { result } = renderHook(() => useIncident(true));
    await waitFor(() => expect(result.current).toBeNull());
    expect(readSavedIncident()).toBeNull();
  });

  it('does not ask from local or test servers', () => {
    expect(shouldWatchStatus('localhost')).toBe(false);
    expect(shouldWatchStatus('127.0.0.1')).toBe(false);
    expect(shouldWatchStatus('myk9show.com')).toBe(true);
  });
});
