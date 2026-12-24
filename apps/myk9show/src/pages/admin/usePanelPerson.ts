import { useEffect, useMemo, useState } from 'react';
import { getUserById } from '@/services/database/users';
import { logger } from '@/services/LoggingService';
import type { User } from '@/types/user-types';

type StoredAddress = Pick<User, 'address' | 'streetAddress' | 'city' | 'state' | 'zipCode'>;

/**
 * MYK9-3507: the roster RPC behind Admin → Users returns no address, so the Edit panel reads the
 * stored one before it opens. Read once per opening: a baseline that changed under the typist
 * would look like an edit of theirs. A failed read opens the panel with blank boxes, which a save
 * leaves alone. Online-only admin page, so this reads `people` directly.
 */
export function usePanelPerson(
  summaryTarget: User | null,
  selected: User | null,
  selectedOpen: boolean
): { person: User | null; ready: boolean } {
  const person = summaryTarget ?? selected;
  const open = !!summaryTarget || selectedOpen;
  const id = person?.id;
  const [loaded, setLoaded] = useState<{ id: string; address: StoredAddress } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Cleared on reopening, not on closing, so the closing panel keeps its values.
    if (open) setLoaded(null);
  }

  useEffect(() => {
    if (!open || !id) return;
    let cancelled = false;
    const load = async () => {
      let address: StoredAddress = {};
      try {
        const { data, error } = await getUserById(id);
        if (error) throw new Error(error.message);
        if (data) {
          address = {
            address: data.street_address ?? undefined,
            streetAddress: data.street_address ?? undefined,
            city: data.city ?? undefined,
            state: data.state ?? undefined,
            zipCode: data.zip_code ?? undefined,
          };
        }
      } catch (err) {
        logger.warn('Could not read the stored address', 'pages', { id, error: String(err) });
      }
      if (!cancelled) setLoaded({ id, address });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, id]);

  const address = loaded && loaded.id === id ? loaded.address : null;
  const merged = useMemo(
    () => (person && address ? { ...person, ...address } : person),
    [person, address]
  );
  return { person: merged, ready: open && !!address };
}
