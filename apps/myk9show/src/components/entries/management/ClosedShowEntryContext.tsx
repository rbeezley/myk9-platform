import { createContext, useContext, type ReactNode } from 'react';

const ClosedShowEntryContext = createContext(false);

/**
 * Whether the show on Entry Forms is closed (MYK9-2622). The page reads the show's status once and
 * every entry control below asks `getClosedShowEntryBlock`, so no button threads a prop for it.
 * Absent (a surface that mounts these controls outside the page) reads as open.
 */
export function ClosedShowEntryProvider({
  isShowClosed,
  children,
}: {
  isShowClosed: boolean;
  children: ReactNode;
}) {
  return (
    <ClosedShowEntryContext.Provider value={isShowClosed}>
      {children}
    </ClosedShowEntryContext.Provider>
  );
}

export function useIsShowClosedForEntries(): boolean {
  return useContext(ClosedShowEntryContext);
}
