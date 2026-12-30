import { useCallback, useRef, useState } from 'react';

/**
 * Whether the form holds an entry of the secretary's own that is not stored yet (MYK9-3833).
 * `edit` marks one; `settle` clears the mark once a write lands, unless something was entered
 * while it was on its way. Incoming changes never set or clear it.
 */
export function useUnsavedEdits() {
  const [edited, setEdited] = useState(false);
  const count = useRef(0);
  const edit = useCallback(() => {
    count.current += 1;
    setEdited(true);
  }, []);
  const settle = useCallback(async (write: () => void | Promise<boolean>) => {
    const sent = count.current;
    if ((await write()) !== false && count.current === sent) setEdited(false);
  }, []);
  return { edited, edit, settle };
}
