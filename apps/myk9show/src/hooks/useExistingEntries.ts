import { useEffect, useMemo, useState } from 'react';
import { useShowRegistrationStore } from '@/store/showRegistrationStore';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import {
  classReEntryReason,
  HOLDS_CLASS_REASON,
  getClassReEntryBlock,
  strongestClassReEntryBlock,
  type BlockingReEntry,
  type ClassReEntryBlock,
} from '@/services/entryDisplay/classReEntry';
import {
  readAllEntryPages,
  type KeysetPageQuery,
} from '@/services/database/entries/entryPagedRead';
import { entryHoldsDogInClass } from '@/utils/changeClassTargets';
import {
  isWholeAnswer,
  readDeviceEntries,
  type DeviceEntries,
  type ExistingEntryRow,
} from './existingEntriesDeviceRead';

interface ExistingEntry {
  dogId: string;
  classId: string;
  registrationId: string;
  status: string;
  entryStatus?: string;
  paymentStatus?: string;
  /** The handler stored on the filed entry (empty means the owner). */
  handlerId?: string;
  handler?: string;
}

const liveRows = (saved: DeviceEntries) => saved.rows.filter(row => !row.deleted);

export function useExistingEntries(showId: string) {
  const allRegistrations = useShowRegistrationStore(state => state.registrations);
  const [savedEntries, setSavedEntries] = useState<ExistingEntry[]>([]);
  // Ended rows (withdrawn, pulled, ...) by `dogId:classId`. They do not count as
  // "already entered", but the same rule that removes them from the cart keeps
  // the class step from offering them again (MYK9-982).
  const [endedBlocks, setEndedBlocks] = useState<Map<string, BlockingReEntry>>(() => new Map());
  // `dogId:classId` pairs the server's one-entry-per-class rule still counts (completed and moved
  // rows included), which staff cannot add over either (MYK9-3726).
  const [heldPairs, setHeldPairs] = useState<ReadonlySet<string>>(() => new Set<string>());
  // Neither copy could give a whole answer: the steps say so instead of showing "not entered".
  const [unverified, setUnverified] = useState(false);

  useEffect(() => {
    let isActive = true;

    const applyRows = (all: readonly ExistingEntryRow[]) => {
      const rows = all.filter(entry => entry.dog_id && entry.class_id);
      setHeldPairs(
        new Set(rows.filter(entryHoldsDogInClass).map(row => `${row.dog_id}:${row.class_id}`))
      );
      const endedByPair = new Map<string, ClassReEntryBlock[]>();
      for (const entry of rows) {
        const block = getClassReEntryBlock(entry.entry_status, entry.check_in_status);
        if (block === 'entered') continue;
        const key = `${entry.dog_id}:${entry.class_id}`;
        endedByPair.set(key, [...(endedByPair.get(key) ?? []), block]);
      }
      setEndedBlocks(
        new Map(
          [...endedByPair].flatMap(([key, blocks]) => {
            const strongest = strongestClassReEntryBlock(blocks);
            return strongest ? [[key, strongest] as const] : [];
          })
        )
      );

      setSavedEntries(
        rows
          .filter(
            entry => getClassReEntryBlock(entry.entry_status, entry.check_in_status) === 'entered'
          )
          .map(entry => ({
            dogId: entry.dog_id!,
            classId: entry.class_id!,
            registrationId: entry.registration_id ?? entry.id,
            status: entry.entry_status ?? 'submitted',
            ...(entry.entry_status !== null && { entryStatus: entry.entry_status }),
            ...(entry.payment_status !== null && { paymentStatus: entry.payment_status }),
            ...(entry.handler_id && { handlerId: entry.handler_id }),
            ...(entry.handler && { handler: entry.handler }),
          }))
      );
    };

    const loadEntries = async () => {
      if (!showId) {
        applyRows([]);
        setUnverified(false);
        return;
      }

      // The saved copy answers first: with no connection the server read fails or hangs.
      let answered = false;
      const device = readDeviceEntries(showId);
      void device.then(saved => {
        if (!isActive || answered) return;
        applyRows(liveRows(saved));
        // A hanging server read must not leave a part copy looking checked.
        setUnverified(!isWholeAnswer(saved, false));
      });

      let data: ExistingEntryRow[] | null = null;
      let error: unknown = null;
      try {
        // Paged: one response stops at `max_rows`, which would reopen classes past it.
        data = (await readAllEntryPages(
          () =>
            supabase
              .from('entries')
              .select(
                'id, dog_id, class_id, registration_id, entry_status, check_in_status, payment_status, handler_id, handler'
              )
              .eq('show_id', showId)
              .is('deleted_at', null) as unknown as KeysetPageQuery,
          'readExistingEntries'
        )) as unknown as ExistingEntryRow[];
      } catch (caught) {
        error = caught;
      }
      answered = true;
      const saved = await device;
      if (!isActive) return;

      if (!data) {
        logger.warn(
          'Error loading existing entries for class selection',
          'registration',
          { showId },
          error as Error
        );
        applyRows(liveRows(saved));
        setUnverified(!isWholeAnswer(saved, false));
        return;
      }

      // An entry not sent yet is missing from (or stale in) the server's answer.
      const byId = new Map(data.map(row => [row.id, row]));
      for (const row of saved.rows) {
        if (!row.unsent) continue;
        if (row.deleted) byId.delete(row.id);
        else byId.set(row.id, row);
      }
      applyRows([...byId.values()]);
      setUnverified(!isWholeAnswer(saved, true));
    };

    void loadEntries();

    return () => {
      isActive = false;
    };
  }, [showId]);

  const existingEntries = useMemo(() => {
    const registrations = allRegistrations.filter(r => r.showId === showId);
    const entries: ExistingEntry[] = [];

    registrations.forEach(registration => {
      if (registration.status === 'cancelled') return;
      if (getClassReEntryBlock(registration.entryStatus ?? registration.status) !== 'entered') {
        return;
      }

      registration.entries?.forEach(entry => {
        entry.classes?.forEach(classEntry => {
          entries.push({
            dogId: entry.dogId,
            classId: classEntry.classId,
            registrationId: registration.id,
            status: registration.status,
            ...(registration.entryStatus !== undefined && {
              entryStatus: registration.entryStatus,
            }),
          });
        });
      });
    });

    const keys = new Set(entries.map(entry => `${entry.dogId}:${entry.classId}`));
    for (const entry of savedEntries) {
      const key = `${entry.dogId}:${entry.classId}`;
      if (!keys.has(key)) {
        entries.push(entry);
        keys.add(key);
      }
    }

    return entries;
  }, [showId, allRegistrations, savedEntries]);

  const checkIfDogEnteredInClass = (dogId: string, classId: string): boolean => {
    return existingEntries.some(entry => entry.dogId === dogId && entry.classId === classId);
  };

  const getExistingEntry = (dogId: string, classId: string): ExistingEntry | undefined => {
    return existingEntries.find(entry => entry.dogId === dogId && entry.classId === classId);
  };

  /**
   * Why this dog cannot be entered in this class online, when it has an ended
   * row there and no live one. `null` means selectable as far as this rule goes.
   */
  const getReEntryBlockReason = (dogId: string, classId: string): string | null => {
    if (checkIfDogEnteredInClass(dogId, classId)) return null;
    const block = endedBlocks.get(`${dogId}:${classId}`);
    return block ? classReEntryReason(block) : null;
  };

  /** For show staff, who may re-add a withdrawn dog: only a row that still holds the class. */
  const getStaffBlockReason = (dogId: string, classId: string): string | null => {
    if (checkIfDogEnteredInClass(dogId, classId)) return null;
    return heldPairs.has(`${dogId}:${classId}`) ? HOLDS_CLASS_REASON : null;
  };

  const getEntriesForDog = (dogId: string): ExistingEntry[] => {
    return existingEntries.filter(entry => entry.dogId === dogId);
  };

  return {
    existingEntries,
    checkIfDogEnteredInClass,
    getExistingEntry,
    getEntriesForDog,
    getReEntryBlockReason,
    getStaffBlockReason,
    unverified,
  };
}
