import { useCallback, useState } from 'react';
import { createSectionMemory, type SectionRequest } from './usePanelSections';

/**
 * The panel's side of a sectioned form (MYK9-3659): which section to open on, the jump a failed
 * Save asks for, and the remembered place. All of it starts over each time the panel opens,
 * because callers keep these panels mounted while closed.
 */
export function useSectionRequest<T extends string>(open: boolean, initial: T, top: T) {
  const start = () => ({
    request: (initial === top ? null : { section: initial }) as SectionRequest<T> | null,
    memory: createSectionMemory<T>(),
  });
  const [state, setState] = useState(start);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setState(start());
  }

  const jumpTo = useCallback((section: T, targetId?: string) => {
    setState(current => ({ ...current, request: { section, targetId } }));
  }, []);
  const handled = useCallback(() => {
    setState(current => ({ ...current, request: null }));
  }, []);

  return { request: state.request, memory: state.memory, jumpTo, handled };
}
