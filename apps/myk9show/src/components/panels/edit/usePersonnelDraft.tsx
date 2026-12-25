/**
 * MYK9-2642: the Personnel draft for one open Edit Show panel. It lives above the form (not in the
 * form data) so a part that fails to save can be kept while the parts that saved are dropped.
 */

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { refreshShowOfficials } from '@/lib/showOfficialsCache';
import { publishInfoQueryKey } from '@/features/premium/usePublishInfo';
import { COMMITTEE_QUERY_KEY } from '@/components/committee/useCommittee';
import { savePersonnel } from './savePersonnel';
import {
  EMPTY_PERSONNEL_DRAFT,
  isPersonnelDirty,
  type CommitteeDraft,
  type PersonnelDraft,
  type PersonnelErrors,
  type PersonnelField,
  type PersonnelPick,
  type AddressRole,
  type PersonnelRole,
} from './personnelDraft';

export interface PersonnelDraftApi {
  draft: PersonnelDraft;
  errors: PersonnelErrors;
  dirty: boolean;
  /** `pick` null puts the role back to what the server has. Replacing an official drops that role's address draft. */
  setPick: (role: PersonnelRole, pick: PersonnelPick | null) => void;
  /**
   * `text` null puts the address back to what the server has. `holderId` is the person the field
   * shows (the saved holder); Save names that person so a replaced official is not overwritten.
   */
  setAddress: (role: AddressRole, text: string | null, holderId?: string) => void;
  setCommittee: (committee: CommitteeDraft | null) => void;
  /** Writes the draft. Resolves true when every part saved. */
  save: () => Promise<boolean>;
}

const PersonnelDraftContext = createContext<PersonnelDraftApi | null>(null);

/** Unsaved Personnel edits, or false where there is no draft (a tab rendered on its own). */
export function useHasPersonnelDraft(): boolean {
  return useContext(PersonnelDraftContext)?.dirty ?? false;
}

export function usePersonnelDraft(): PersonnelDraftApi {
  const api = useContext(PersonnelDraftContext);
  if (!api) throw new Error('usePersonnelDraft must be used within PersonnelDraftProvider');
  return api;
}

/** The provider's value, for a host that also needs `dirty` and `save` beside the form. */
export function usePersonnelDraftState(showId: string): PersonnelDraftApi {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PersonnelDraft>(EMPTY_PERSONNEL_DRAFT);
  const [errors, setErrors] = useState<PersonnelErrors>({});
  const clearError = useCallback((field: PersonnelField) => {
    setErrors(prev => {
      if (!(field in prev)) return prev;
      const rest = { ...prev };
      delete rest[field];
      return rest;
    });
  }, []);

  const setPick = useCallback(
    (role: PersonnelRole, pick: PersonnelPick | null) => {
      setDraft(prev => {
        const picks = { ...prev.picks };
        delete picks[role];
        if (pick) picks[role] = pick;
        const addresses = { ...prev.addresses };
        const addressHolders = { ...prev.addressHolders };
        if (role !== 'steward') {
          delete addresses[role];
          delete addressHolders[role];
        }
        return { ...prev, picks, addresses, addressHolders };
      });
      clearError(role);
      if (role !== 'steward')
        clearError(role === 'chairman' ? 'chairmanAddress' : 'secretaryAddress');
    },
    [clearError]
  );

  const setAddress = useCallback(
    (role: AddressRole, text: string | null, holderId?: string) => {
      setDraft(prev => {
        const addresses = { ...prev.addresses };
        const addressHolders = { ...prev.addressHolders };
        delete addresses[role];
        delete addressHolders[role];
        if (text !== null) {
          addresses[role] = text;
          // Kept from the first keystroke: a pick has its own person, so only a saved holder counts.
          // A later keystroke after the officials refetched to someone else must not move it.
          const holder = prev.addressHolders[role] ?? holderId;
          if (holder) addressHolders[role] = holder;
        }
        return { ...prev, addresses, addressHolders };
      });
      clearError(role === 'chairman' ? 'chairmanAddress' : 'secretaryAddress');
    },
    [clearError]
  );

  const setCommittee = useCallback(
    (committee: CommitteeDraft | null) => {
      setDraft(prev => ({ ...prev, committee }));
      clearError('committee');
    },
    [clearError]
  );

  const save = useCallback(async () => {
    const result = await savePersonnel(showId, draft);
    setDraft(result.remaining);
    setErrors(result.errors);
    // Refetch on every outcome so a half-finished save shows the true state. The Chair and
    // Secretary print on the premium, so its publish info (the stale notice) goes with them.
    const refreshes: Promise<unknown>[] = [];
    if (result.wroteOfficials) {
      refreshes.push(
        // A save that reached nothing (offline) keeps the report's officials: they still hold.
        result.changedOfficials
          ? refreshShowOfficials(queryClient, showId)
          : queryClient.invalidateQueries({ queryKey: queryKeys.showOfficials(showId) }),
        queryClient.invalidateQueries({ queryKey: publishInfoQueryKey(showId) })
      );
    }
    if (result.wroteCommittee || result.committeeStale) {
      refreshes.push(
        queryClient.invalidateQueries({ queryKey: [COMMITTEE_QUERY_KEY] }),
        queryClient.invalidateQueries({ queryKey: ['public-show-committee'] })
      );
    }
    await Promise.all(refreshes);
    return Object.keys(result.errors).length === 0;
  }, [queryClient, showId, draft]);

  return useMemo(
    () => ({
      draft,
      errors,
      dirty: isPersonnelDirty(draft),
      setPick,
      setAddress,
      setCommittee,
      save,
    }),
    [draft, errors, setPick, setAddress, setCommittee, save]
  );
}

export function PersonnelDraftProvider({
  value,
  children,
}: {
  value: PersonnelDraftApi;
  children: ReactNode;
}) {
  return <PersonnelDraftContext.Provider value={value}>{children}</PersonnelDraftContext.Provider>;
}
