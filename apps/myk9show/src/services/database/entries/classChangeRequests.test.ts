/**
 * MYK9-1978: the two exhibitor RPCs are called with the parameter names the
 * migration defines (20261114201300), and a refusal's hint becomes a sentence.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../supabaseClient', () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));

import {
  cancelClassChange,
  classChangeReasonLabel,
  quoteClassChangeFees,
  quoteClassChangeFeesBatch,
  requestClassChange,
} from './classChangeRequests';
import {
  classChangeErrorMessage,
  CLASS_CHANGE_FALLBACK_MESSAGE,
  CLASS_CHANGE_TAKE_BACK_FALLBACK_MESSAGE,
} from './classChangeErrorMessage';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ data: 2, error: null });
});

describe('class change RPCs', () => {
  it('requests with the entry, the target class and the reason', async () => {
    await requestClassChange({
      entryId: 'entry-1',
      targetClassId: 'class-2',
      reason: 'wrong_section',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('request_own_entry_class_change', {
      p_entry_id: 'entry-1',
      p_target_class_id: 'class-2',
      p_reason: 'wrong_section',
    });
  });

  it('takes back with the entry id', async () => {
    await cancelClassChange('entry-1');
    expect(mocks.rpc).toHaveBeenCalledWith('cancel_own_entry_class_change', {
      p_entry_id: 'entry-1',
    });
  });

  it('hands the server error back instead of throwing', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '22023', hint: 'class_full' } });
    const { error } = await requestClassChange({
      entryId: 'e',
      targetClassId: 'c',
      reason: 'wrong_level',
    });
    expect(error).toEqual({ code: '22023', hint: 'class_full' });
  });
});

describe('copy', () => {
  it('names the three reasons in plain words and ignores unknown ones', () => {
    expect(classChangeReasonLabel('finished_level')).toBe('Finished this level');
    expect(classChangeReasonLabel('wrong_level')).toBe('Entered the wrong level');
    expect(classChangeReasonLabel('wrong_section')).toBe('Wrong section');
    expect(classChangeReasonLabel('something_else')).toBeNull();
    expect(classChangeReasonLabel(null)).toBeNull();
  });

  it('never shows raw server text', () => {
    expect(classChangeErrorMessage({ message: 'Entry 22eb47a9 blew up' })).toBe(
      CLASS_CHANGE_FALLBACK_MESSAGE
    );
    expect(classChangeErrorMessage(null)).toBe(CLASS_CHANGE_FALLBACK_MESSAGE);
  });

  it('says "take back", not "send", when a take back fails', () => {
    const message = classChangeErrorMessage(null, CLASS_CHANGE_TAKE_BACK_FALLBACK_MESSAGE);
    expect(message).toMatch(/take that request back/);
    expect(message).not.toMatch(/send/);
  });
});

describe('quoteClassChangeFees (MYK9-2571)', () => {
  it('calls the quote with the entry and the classes asked about', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    await quoteClassChangeFees('entry-1', ['class-2', 'class-3']);
    expect(mocks.rpc).toHaveBeenCalledWith('quote_class_change_fees', {
      p_entry_id: 'entry-1',
      p_to_class_ids: ['class-2', 'class-3'],
    });
  });

  it('reads each row, and an unpriced or 0 fee as unknown', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { to_class_id: 'class-2', from_fee: 30, to_fee: '45.00' },
        { to_class_id: 'class-3', from_fee: 30, to_fee: null },
        { to_class_id: 'class-4', from_fee: 0, to_fee: 25 },
      ],
      error: null,
    });
    expect(await quoteClassChangeFees('entry-1', ['class-2', 'class-3', 'class-4'])).toEqual({
      'class-2': { fromFee: 30, toFee: 45 },
      'class-3': { fromFee: 30, toFee: null },
      'class-4': { fromFee: null, toFee: 25 },
    });
  });

  it('throws on a failed quote, and asks nothing for no classes', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    await expect(quoteClassChangeFees('entry-1', ['class-2'])).rejects.toEqual({ code: '42501' });
    mocks.rpc.mockClear();
    expect(await quoteClassChangeFees('entry-1', [])).toEqual({});
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('quoteClassChangeFeesBatch (MYK9-2571)', () => {
  const PAIRS = [
    { entryId: 'entry-1', toClassId: 'class-2' },
    { entryId: 'entry-2', toClassId: 'class-3' },
  ];

  it('asks once, with the entries and classes as parallel arrays', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    await quoteClassChangeFeesBatch(PAIRS);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('quote_class_change_fees_batch', {
      p_entry_ids: ['entry-1', 'entry-2'],
      p_to_class_ids: ['class-2', 'class-3'],
    });
  });

  it('keys each row by entry and class, and reads an unpriced or 0 fee as unknown', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { entry_id: 'entry-1', to_class_id: 'class-2', from_fee: 30, to_fee: '45.00' },
        { entry_id: 'entry-2', to_class_id: 'class-3', from_fee: 0, to_fee: null },
      ],
      error: null,
    });
    expect(await quoteClassChangeFeesBatch(PAIRS)).toEqual({
      'entry-1:class-2': { fromFee: 30, toFee: 45 },
      'entry-2:class-3': { fromFee: null, toFee: null },
    });
  });

  it('splits more than 200 pairs into calls of at most 200 and keeps every answer', async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({
      entryId: `entry-${i}`,
      toClassId: `class-${i}`,
    }));
    mocks.rpc.mockImplementation(
      async (_name: string, args: { p_entry_ids: string[]; p_to_class_ids: string[] }) => ({
        data: args.p_entry_ids.map((entryId, i) => ({
          entry_id: entryId,
          to_class_id: args.p_to_class_ids[i],
          from_fee: 25,
          to_fee: 40,
        })),
        error: null,
      })
    );
    const quotes = await quoteClassChangeFeesBatch(many);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[0][1].p_entry_ids).toHaveLength(200);
    expect(mocks.rpc.mock.calls[1][1].p_entry_ids).toEqual(['entry-200']);
    expect(quotes['entry-0:class-0']).toEqual({ fromFee: 25, toFee: 40 });
    expect(quotes['entry-200:class-200']).toEqual({ fromFee: 25, toFee: 40 });
    expect(Object.keys(quotes)).toHaveLength(201);
  });

  it('throws on a failed quote, and asks nothing for no pairs', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '22023' } });
    await expect(quoteClassChangeFeesBatch(PAIRS)).rejects.toEqual({ code: '22023' });
    mocks.rpc.mockClear();
    expect(await quoteClassChangeFeesBatch([])).toEqual({});
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
