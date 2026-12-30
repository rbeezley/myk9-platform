import { useCallback, useState } from 'react';
import { logger } from '@/services/LoggingService';
import { ScoreRefusedError } from '../scoreStamp';
import type { ScoringEntry } from '../types';

/**
 * A rejected write is said in plain words, naming the dog, and stays visible whichever dog is
 * on screen (MYK9-1246). A refusal is about the open form, and goes with it (MYK9-3786).
 */
export function useSaveError(entries: ScoringEntry[], onRefused: () => void) {
  const [saveError, setSaveError] = useState<{ text: string; refused: boolean } | null>(null);

  /** False when the write was rejected; the panel keeps what was typed for a retry. */
  const tryWrite = async (
    entryId: string,
    action: string,
    write: () => Promise<void>
  ): Promise<boolean> => {
    setSaveError(null);
    try {
      await write();
      return true;
    } catch (err) {
      logger.error(`${action}:`, 'pages', { entryId }, err as Error);
      const entry = entries.find(e => e.entryId === entryId);
      const dog = entry ? `${entry.armband} ${entry.callName}` : 'this dog';
      const refused = err instanceof ScoreRefusedError;
      if (refused) onRefused();
      const next = refused ? err.message : 'Please try again.';
      setSaveError({ text: `${action} for ${dog}. ${next}`, refused });
      return false;
    }
  };

  const dismiss = useCallback(() => setSaveError(null), []);
  const closeForm = useCallback(() => {
    setSaveError(current => (current?.refused ? null : current));
  }, []);

  return { saveError: saveError?.text ?? null, tryWrite, dismiss, closeForm };
}
