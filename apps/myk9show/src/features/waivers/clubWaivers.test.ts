import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));

import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  fetchShowWaivers,
  isSignedNameValid,
  joinTitles,
  namesForWaiver,
  normalizeSignedName,
  recordOwnWaiverAcceptances,
  signatureKey,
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

describe('club waiver signature (MYK9-3064)', () => {
  it('one signature covers exactly the versions and the dogs shown, in any order', () => {
    const key = signatureKey([grounds, liability], ['dog-b', 'dog-a']);
    expect(signatureKey([liability, grounds], ['dog-a', 'dog-b'])).toBe(key);
    // Adding a dog changes it: she has not signed for the new dog.
    expect(signatureKey([grounds, liability], ['dog-a', 'dog-b', 'dog-c'])).not.toBe(key);
    // A new version changes it: she has not read it.
    expect(
      signatureKey([{ ...grounds, versionId: 'v-4' }, liability], ['dog-a', 'dog-b'])
    ).not.toBe(key);
  });

  it('a signature is a name of 2 to 200 characters, spaces tidied as the server stores it', () => {
    expect(normalizeSignedName('  Pat    Owner ')).toBe('Pat Owner');
    expect(isSignedNameValid('Pat Owner')).toBe(true);
    expect(isSignedNameValid('  P ')).toBe(false);
    expect(isSignedNameValid('a'.repeat(201))).toBe(false);
  });

  it('names the waivers one signature accepts', () => {
    expect(joinTitles([grounds, liability])).toBe(
      'Facility and grounds rules and Liability release'
    );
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
      signedName: '  Pat   Owner ',
    });
    expect(mockRpc).toHaveBeenCalledWith('record_waiver_acceptances', {
      p_show_id: 'show-1',
      p_dog_ids: ['dog-a', 'dog-b'],
      p_waiver_version_ids: ['v-3', 'v-7'],
      p_method: 'online',
      p_signed_name: 'Pat Owner',
    });
  });

  it('records nothing when the show asks for no waiver', async () => {
    await recordOwnWaiverAcceptances({
      showId: 'show-1',
      dogIds: ['dog-a'],
      waivers: [],
      signedName: 'Pat Owner',
    });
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
      signedName: 'Pat Owner',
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
      recordOwnWaiverAcceptances({
        showId: 'show-1',
        dogIds: ['dog-a'],
        waivers: [grounds],
        signedName: 'Pat Owner',
      })
    ).rejects.toThrow(WAIVER_RECORD_FAILED_MESSAGE);
  });

  it('a missing or short name is refused in the server words', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: {
        code: '22023',
        hint: 'waiver_name_missing',
        message: 'Type your full name to accept the club waivers.',
      },
    });
    await expect(
      recordOwnWaiverAcceptances({
        showId: 'show-1',
        dogIds: ['dog-a'],
        waivers: [grounds],
        signedName: 'P',
      })
    ).rejects.toThrow('Type your full name to accept the club waivers.');
  });
});
