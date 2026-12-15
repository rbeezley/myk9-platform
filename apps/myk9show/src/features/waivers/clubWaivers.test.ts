import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));

import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  allWaiversAccepted,
  fetchShowWaivers,
  namesForWaiver,
  recordOwnWaiverAcceptances,
  waiverAcceptanceKey,
  waiverChangedMessage,
  WAIVER_RECORD_FAILED_MESSAGE,
  type ShowWaiver,
} from './clubWaivers';

const grounds: ShowWaiver = {
  waiverId: 'w-1',
  versionId: 'v-3',
  version: 3,
  title: 'Facility and grounds rules',
  body: 'Keep dogs leashed.',
};
const liability: ShowWaiver = {
  waiverId: 'w-2',
  versionId: 'v-7',
  version: 1,
  title: 'Liability release',
  body: 'I release the club.',
};

describe('club waiver ticks (MYK9-3064)', () => {
  it('a tick covers exactly the version and the dogs it named, in any order', () => {
    const ticked = new Set([waiverAcceptanceKey('v-3', ['dog-b', 'dog-a'])]);
    expect(allWaiversAccepted([grounds], ['dog-a', 'dog-b'], ticked)).toBe(true);
    // Adding a dog clears it: she has not accepted for the new dog.
    expect(allWaiversAccepted([grounds], ['dog-a', 'dog-b', 'dog-c'], ticked)).toBe(false);
    // A new version clears it: she has not read it.
    expect(allWaiversAccepted([{ ...grounds, versionId: 'v-4' }], ['dog-a', 'dog-b'], ticked)).toBe(
      false
    );
  });

  it('every waiver needs its own tick', () => {
    const ticked = new Set([waiverAcceptanceKey('v-3', ['dog-a'])]);
    expect(allWaiversAccepted([grounds, liability], ['dog-a'], ticked)).toBe(false);
  });

  it('names the dogs one box covers', () => {
    expect(namesForWaiver(['Biscuit'])).toBe('Biscuit');
    expect(namesForWaiver(['Biscuit', 'Pepper'])).toBe('Biscuit and Pepper');
    expect(namesForWaiver(['Biscuit', ' ', 'Pepper', 'Rex'])).toBe('Biscuit, Pepper and Rex');
    expect(namesForWaiver([])).toBe('your dog');
  });
});

describe('fetchShowWaivers', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('maps the current versions the show requires', async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          waiver_id: 'w-1',
          version_id: 'v-3',
          version: 3,
          title: grounds.title,
          body: grounds.body,
        },
      ],
      error: null,
    });
    await expect(fetchShowWaivers('show-1')).resolves.toEqual([grounds]);
    expect(mockRpc).toHaveBeenCalledWith('get_show_waivers', { p_show_id: 'show-1' });
  });

  it('throws on a failed read, never answers "no waivers"', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await expect(fetchShowWaivers('show-1')).rejects.toEqual({ message: 'offline' });
  });
});

describe('recordOwnWaiverAcceptances', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('records the versions she read for every dog in the entry, online', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await recordOwnWaiverAcceptances({
      showId: 'show-1',
      dogIds: ['dog-a', 'dog-b'],
      waivers: [grounds, liability],
    });
    expect(mockRpc).toHaveBeenCalledWith('record_waiver_acceptances', {
      p_show_id: 'show-1',
      p_dog_ids: ['dog-a', 'dog-b'],
      p_waiver_version_ids: ['v-3', 'v-7'],
      p_method: 'online',
    });
  });

  it('records nothing when the show asks for no waiver', async () => {
    await recordOwnWaiverAcceptances({ showId: 'show-1', dogIds: ['dog-a'], waivers: [] });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a waiver changed since she read it: reload, and say so in her words', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: '55000', hint: 'waiver_changed', message: 'stale' },
    });
    const onChanged = vi.fn();
    const attempt = recordOwnWaiverAcceptances({
      showId: 'show-1',
      dogIds: ['dog-a'],
      waivers: [grounds],
      onChanged,
    });
    await expect(attempt).rejects.toBeInstanceOf(PlainEntryError);
    await expect(attempt).rejects.toThrow(waiverChangedMessage([grounds.title]));
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('any other failure stops the entry with a plain sentence', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockRpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } });
    await expect(
      recordOwnWaiverAcceptances({ showId: 'show-1', dogIds: ['dog-a'], waivers: [grounds] })
    ).rejects.toThrow(WAIVER_RECORD_FAILED_MESSAGE);
  });
});
