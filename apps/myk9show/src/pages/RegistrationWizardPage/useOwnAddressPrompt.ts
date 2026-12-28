import { useEffect, useRef, useState } from 'react';

/**
 * MYK9-3676: Next on the Dogs step opens the address popup first when the
 * exhibitor's address is incomplete, then goes on once it is saved. Closing the
 * popup leaves them on the step.
 */
export function useOwnAddressPrompt({ asking, onNext }: { asking: boolean; onNext: () => void }) {
  const [open, setOpen] = useState(false);
  const saved = useRef(false);

  // Waits for the render that has the saved address, so Next sees it.
  useEffect(() => {
    if (!saved.current || asking) return;
    saved.current = false;
    onNext();
  });

  return {
    next: () => {
      if (asking) setOpen(true);
      else onNext();
    },
    dialog: {
      open,
      onClose: () => setOpen(false),
      onSaved: () => {
        saved.current = true;
        setOpen(false);
      },
    },
  };
}
