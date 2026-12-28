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
const personnel = vi.fn();
const premiumEdited = { current: false };

const card = (
  label: string,
  save: () => Promise<unknown>,
  needsSaved?: StagedCard['needsSaved']
): StagedCard => ({
  label,
  problem: null,
  needsSaved,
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

function save(
  stagedCards: StagedCard[],
  formData: ShowEditFormData,
  personnelDirty = false,
  openedFormData = opened
) {
  const client = new QueryClient();
  const { result } = renderHook(
    () =>
      useShowEditSave({
        onSave,
        openedFormData,
        askPremiumChoice,
        premiumEditedRef: premiumEdited,
        stagedCards,
        personnelDirty,
        savePersonnelDraft: personnel,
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
  personnel.mockReset();
  personnel.mockResolvedValue(true);
  premiumEdited.current = false;
});

describe('useShowEditSave', () => {
  it('writes the cards and Personnel before a publish, so the premium reads them', async () => {
    personnel.mockImplementation(async () => {
      calls.push('officials');
      return true;
    });
    await save([card('Judges', writes('card'))], edited({ publishExperience: true }), true);
    expect(calls).toEqual(['card', 'officials', 'publish']);
  });

  it('saves and publishes nothing more when a card does not save', async () => {
    const broken = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(
      save([card('Draw period', broken)], edited({ publishExperience: true }))
    ).rejects.toThrow();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not publish when Personnel does not save', async () => {
    personnel.mockResolvedValue(false);
    await expect(save([], edited({ publishExperience: true }), true)).rejects.toThrow();
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each([
    ['entry dates', { entryCloseDate: '2027-04-01' }],
    ['location', { location: 'New hall' }],
  ] as const)(
    'writes nothing when a card needs the new %s saved first',
    async (needsSaved, change) => {
      const write = writes('card');
      await expect(save([card('A card', write, needsSaved)], edited(change))).rejects.toThrow();
      expect(write).not.toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
    }
  );

  it('does not count the same entry day in another form as a change', async () => {
    const write = writes('card');
    const stored = { ...opened, entryCloseDate: '2027-03-01T00:00:00+00:00' };
    await save(
      [card('Draw period', write, 'entry dates')],
      edited({ entryCloseDate: '2027-03-01' }),
      false,
      stored as ShowEditFormData
    );
    expect(write).toHaveBeenCalled();
  });

  it('asks about the premium before writing anything, and Keep editing writes nothing', async () => {
    premiumEdited.current = true;
    askPremiumChoice.mockResolvedValue('cancel');
    const write = writes('card');
    await expect(
      save(
        [card('Venue Wi-Fi', write)],
        edited({ generatedPremium: {} as ShowEditFormData['generatedPremium'] })
      )
    ).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
