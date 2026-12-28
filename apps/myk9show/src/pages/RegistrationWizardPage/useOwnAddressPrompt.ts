import { useEffect, useRef, useState } from 'react';

/**
 * MYK9-3676: Next on the Dogs step opens the address popup first when the
 * exhibitor's address is incomplete, then goes on once it is saved. Closing the
 * popup leaves them on the step.
 *
 * Only Next asks. A jump on the step bar (back to Dogs, another dog, forward
 * again) is left alone: the class step blocks AKC classes and opens this same
 * popup from "Fix address".
 */
export function useOwnAddressPrompt({ asking, onNext }: { asking: boolean; onNext: () => void }) {
  const [open, setOpen] = useState(false);
  const saved = useRef(false);
  // A popup closed during a slow save must not move them on when it lands.
  const showing = useRef(false);
  const show = (value: boolean) => {
    showing.current = value;
    setOpen(value);
  };

  // Waits for the render that has the saved address, so Next sees it.
  useEffect(() => {
    if (!saved.current || asking) return;
    saved.current = false;
    onNext();
  });

  return {
    next: () => {
      if (asking) show(true);
      else onNext();
    },
    dialog: {
      open,
      onClose: () => show(false),
      onSaved: () => {
        if (!showing.current) return;
        saved.current = true;
        show(false);
      },
    },
  };
}
