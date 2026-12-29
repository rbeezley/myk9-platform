import { useRef, useState } from 'react';
import { logger } from '@/services/LoggingService';
import type { ScoringEntry } from '../types';

/**
 * The paper sheet's own writes. A rejected one is said out loud in plain words, naming the dog
 * (MYK9-1246). `writing` stays true from the write until the list has been read again, so an
 * open form does not take its own save for someone else's (MYK9-3761).
 */
export function usePaperWrites(entries: readonly ScoringEntry[]) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [revision, setRevision] = useState(0);
  const landed = useRef(false);

  const tryWrite = async (
    entryId: string,
    action: string,
    write: () => Promise<void>
  ): Promise<boolean> => {
    setSaveError(null);
    setWriting(true);
    try {
      await write();
      landed.current = true;
      return true;
    } catch (err) {
      setWriting(false);
      logger.error(`${action}:`, 'pages', { entryId }, err as Error);
      const entry = entries.find(e => e.entryId === entryId);
      const dog = entry ? `${entry.armband} ${entry.callName}` : 'this dog';
      setSaveError(`${action} for ${dog}. Please try again.`);
      return false;
    }
  };

  /** Call in the same tick the re-read list is shown (or has failed to be read). */
  const settle = () => {
    if (landed.current) setRevision(n => n + 1);
    landed.current = false;
    setWriting(false);
  };

  return { saveError, setSaveError, writing, revision, tryWrite, settle };
}
