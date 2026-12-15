import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlainEntryError } from './entrySubmitErrorCopy';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import { submitEntryDrawRequests } from './submitEntryDrawRequests';

const selections = [
  {
    dogId: 'dog-1',
    trialId: 't1',
    selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }],
  },
  { dogId: 'dog-2', trialId: 't1', selectedClasses: [{ classId: 'c1' }] },
];

describe('submitEntryDrawRequests', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
  });

  it('files one request per dog and class, online, with the declared handler', async () => {
    const result = await submitEntryDrawRequests({
      exhibitorProfileId: 'ex-1',
      classSelections: selections,
      handlerAssignments: {
        'dog-1|c1': { handlerId: 'h-1', handlerName: 'Pat Lee', isOwner: false },
      },
    });
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc).toHaveBeenCalledWith('request_entry_draw', {
      p_class_id: 'c1',
      p_exhibitor_id: 'ex-1',
      p_dog_id: 'dog-1',
      p_handler_id: 'h-1',
      p_handler_name: 'Pat Lee',
      p_joined_via: 'online',
    });
    expect(rpc).toHaveBeenCalledWith('request_entry_draw', {
      p_class_id: 'c2',
      p_exhibitor_id: 'ex-1',
      p_dog_id: 'dog-1',
      p_joined_via: 'online',
    });
    expect(result.filedClassIds).toHaveLength(3);
  });

  it('files a desk-keyed mailed entry with no exhibitor (MYK9-3072)', async () => {
    await submitEntryDrawRequests({
      exhibitorProfileId: null,
      joinedVia: 'mail_in',
      classSelections: [selections[1]!],
      handlerAssignments: {},
    });
    expect(rpc).toHaveBeenCalledWith('request_entry_draw', {
      p_class_id: 'c1',
      p_exhibitor_id: null,
      p_dog_id: 'dog-2',
      p_joined_via: 'mail_in',
    });
  });

  it('refuses an online request with no exhibitor before calling the server', async () => {
    await expect(
      submitEntryDrawRequests({
        exhibitorProfileId: null,
        classSelections: selections,
        handlerAssignments: {},
      })
    ).rejects.toThrow(/exhibitor profile/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows the server sentence for a missing waiver', async () => {
    rpc.mockResolvedValueOnce({
      error: {
        code: '23514',
        message: "Accept the club's waivers for this show before entering: Release",
      },
    });
    await expect(
      submitEntryDrawRequests({
        exhibitorProfileId: null,
        joinedVia: 'mail_in',
        classSelections: selections,
        handlerAssignments: {},
      })
    ).rejects.toThrow(/waivers/);
  });

  it('shows the server sentence for an already-entered dog and stops', async () => {
    rpc.mockResolvedValueOnce({ error: null });
    rpc.mockResolvedValueOnce({
      error: { code: '23505', message: 'This dog already has an entry in this class' },
    });
    await expect(
      submitEntryDrawRequests({
        exhibitorProfileId: 'ex-1',
        classSelections: selections,
        handlerAssignments: {},
      })
    ).rejects.toBeInstanceOf(PlainEntryError);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('rethrows any other failure for the fixed sentence', async () => {
    rpc.mockResolvedValueOnce({
      error: { code: '42501', message: 'entry period has closed for show x' },
    });
    await expect(
      submitEntryDrawRequests({
        exhibitorProfileId: 'ex-1',
        classSelections: selections,
        handlerAssignments: {},
      })
    ).rejects.not.toBeInstanceOf(PlainEntryError);
  });
});
