import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** How long a load may run before it is worth explaining. */
export const SLOW_LOADING_DELAY_MS = 3000;

interface SlowLoadingNoticeProps {
  message: string;
  className?: string;
}

/**
 * INTENT: a long wait during entry opening must not look stuck, or people refresh and start it
 * over (MYK9-3919). Mount it only while loading: the delay restarts with each mount.
 */
export function SlowLoadingNotice({ message, className }: SlowLoadingNoticeProps) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  // Always in the tree, so a screen reader hears the text arrive.
  return (
    <p role="status" className={slow ? cn('text-sm text-foreground', className) : 'sr-only'}>
      {slow ? message : ''}
    </p>
  );
}
