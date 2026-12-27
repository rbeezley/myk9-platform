/**
 * The one record of drafts that have their own Save button (MYK9-3661). A card or field reports
 * its draft here, so whatever would close the surface around it can wait. Outside a provider
 * reporting does nothing, so a card works the same on any page.
 */
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';

type Report = (id: string, dirty: boolean) => void;

const ReportContext = createContext<Report>(() => {});
const UnsavedContext = createContext(false);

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
      <UnsavedContext.Provider value={ids.size > 0}>{children}</UnsavedContext.Provider>
    </ReportContext.Provider>
  );
}

/** Call from anything that holds a draft until its own Save button is pressed. */
export function useReportUnsavedField(dirty: boolean): void {
  const id = useId();
  const report = useContext(ReportContext);
  useEffect(() => {
    report(id, dirty);
    return () => report(id, false);
  }, [report, id, dirty]);
}

export function useHasUnsavedFields(): boolean {
  return useContext(UnsavedContext);
}
