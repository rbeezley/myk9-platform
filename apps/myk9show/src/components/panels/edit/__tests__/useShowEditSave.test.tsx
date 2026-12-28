/**
 * MYK9-3697: the order Edit show's one Save Changes writes in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useShowEditSave } from '../useShowEditSave';
import type { StagedCard } from '../stagedCards';
import type { ShowEditFormData } from '../ShowEditPanel.types';

const calls: string[] = [];
const onSave = vi.fn();
const askPremiumChoice = vi.fn();
const premiumEdited = { current: false };

const card = (label: string, save: () => Promise<unknown>, beforeShow = false): StagedCard => ({
  label,
  problem: null,
  beforeShow,
  node: () => null,
  target: () => null,
  save,
});
const writes = (name: string) =>
  vi.fn(async () => {
    calls.push(name);
  });

const opened = { name: 'Heartland', assignedJudges: [] } as unknown as ShowEditFormData;
const edited = (more: Partial<ShowEditFormData> = {}) =>
  ({ ...opened, name: 'Heartland Classic', ...more }) as ShowEditFormData;

function save(stagedCards: StagedCard[], formData: ShowEditFormData) {
  const client = new QueryClient();
  const { result } = renderHook(
    () =>
      useShowEditSave({
        onSave,
        openedFormData: opened,
        askPremiumChoice,
        premiumEditedRef: premiumEdited,
        stagedCards,
        personnelDirty: false,
        savePersonnelDraft: vi.fn(),
        showId: 'show-1',
        jumpToSection: vi.fn(),
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  );
  return act(() => result.current.handleSave(formData));
}

beforeEach(() => {
  calls.length = 0;
  onSave.mockReset();
  onSave.mockImplementation(async (data: { publishExperience?: boolean }) => {
    calls.push(data.publishExperience ? 'publish' : 'show');
  });
  askPremiumChoice.mockReset();
  premiumEdited.current = false;
});

describe('useShowEditSave', () => {
  it('writes the cards before the show, so a premium published with it reads them', async () => {
    await save([card('Judges', writes('card'))], edited({ publishExperience: true }));
    expect(calls).toEqual(['card', 'publish']);
  });

  it('writes a card refused at first again after the show, and only then publishes', async () => {
    const refusedOnce = vi
      .fn()
      .mockRejectedValueOnce(new Error('beyond entry close'))
      .mockImplementation(async () => {
        calls.push('card');
      });
    await save([card('Waitlist Settings', refusedOnce)], edited({ publishExperience: true }));
    expect(calls).toEqual(['show', 'card', 'publish']);
  });

  it('does not publish when a card still will not save', async () => {
    const broken = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(
      save([card('Draw period', broken)], edited({ publishExperience: true }))
    ).rejects.toThrow();
    expect(calls).toEqual(['show']);
  });

  it('asks about the premium before writing anything, and Keep editing writes nothing', async () => {
    premiumEdited.current = true;
    askPremiumChoice.mockResolvedValue('cancel');
    const dayOfOff = writes('day-of-off');
    await expect(
      save(
        [card('Day-of entries', dayOfOff, true)],
        edited({ generatedPremium: {} as ShowEditFormData['generatedPremium'] })
      )
    ).rejects.toThrow();
    expect(dayOfOff).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('leaves the show unsaved when a change that must land first does not', async () => {
    const broken = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(save([card('Day-of entries', broken, true)], edited())).rejects.toThrow();
    expect(onSave).not.toHaveBeenCalled();
  });
});
