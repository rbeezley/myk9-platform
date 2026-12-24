import { useEffect, useMemo, useRef, useState } from 'react';
import { getUserById } from '@/services/database/users';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import type { User } from '@/types/user-types';

const SLOW_READ_MS = 400;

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
  const savedAt = person?.updatedAt?.getTime();
  const [loaded, setLoaded] = useState<{
    id: string;
    address: StoredAddress;
    savedAt: number | undefined;
  } | null>(null);
  const savedAtRef = useRef(savedAt);
  useEffect(() => {
    savedAtRef.current = savedAt;
  }, [savedAt]);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Cleared on reopening, not on closing, so the closing panel keeps its values.
    if (open) setLoaded(null);
  }

  useEffect(() => {
    if (!open || !id) return;
    let cancelled = false;
    let loadingToast: string | number | undefined;
    // The panel is not on screen yet, so a slow read has to say something.
    const slow = setTimeout(() => {
      loadingToast = notifications.loading('Opening this person...');
    }, SLOW_READ_MS);
    const settle = () => {
      clearTimeout(slow);
      if (loadingToast !== undefined) notifications.dismissById(loadingToast);
    };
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
        if (!cancelled) {
          notifications.warning(
            "Couldn't load the stored address. Leave those boxes blank to keep it."
          );
        }
      }
      if (cancelled) return;
      settle();
      setLoaded({ id, address, savedAt: savedAtRef.current });
    };
    void load();
    return () => {
      cancelled = true;
      settle();
    };
  }, [open, id]);

  const current = loaded && loaded.id === id ? loaded : null;
  // A closing panel whose person was just saved shows the saved row, not the address read earlier.
  const overlay = current && (open || current.savedAt === savedAt) ? current.address : null;
  const merged = useMemo(
    () => (person && overlay ? { ...person, ...overlay } : person),
    [person, overlay]
  );
  return { person: merged, ready: open && !!current };
}
