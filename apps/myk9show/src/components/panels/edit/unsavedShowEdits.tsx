/**
 * What Edit show still holds unsaved, for the links that close the panel (MYK9-3661): closing it
 * that way skips the discard prompt, so they wait.
 */
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { EditPanelContext } from './useEditPanel';
import { useHasPersonnelDraft } from './usePersonnelDraft';

type Report = (id: string, dirty: boolean) => void;

const ReportContext = createContext<Report>(() => {});
const FieldsContext = createContext(false);

export function UnsavedFieldsProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const [report] = useState<Report>(() => (id: string, dirty: boolean) => {
    setIds(current => {
      if (current.has(id) === dirty) return current;
      const next = new Set(current);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  });
  return (
    <ReportContext.Provider value={report}>
      <FieldsContext.Provider value={ids.size > 0}>{children}</FieldsContext.Provider>
    </ReportContext.Provider>
  );
}

/** For a field with its own Save button, which neither the form nor the Officials draft holds. */
export function useReportUnsavedField(dirty: boolean): void {
  const id = useId();
  const report = useContext(ReportContext);
  useEffect(() => {
    report(id, dirty);
    return () => report(id, false);
  }, [report, id, dirty]);
}

/** True while the form, the Officials draft or a self-saving field holds an unsaved edit. */
export function useHasUnsavedShowEdits(): boolean {
  // Read the context directly (not useEditPanel) so a section still renders outside a wrapper.
  const formChanges = useContext(EditPanelContext)?.hasChanges ?? false;
  const personnelChanges = useHasPersonnelDraft();
  const fieldChanges = useContext(FieldsContext);
  return formChanges || personnelChanges || fieldChanges;
}
