import { useMemo } from 'react';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useTrialStore } from '@/store/trialStore';
import type { ClashClassInfo } from './handlerClashes';

/** Class id to trial/element/level/section, from the class query and the trial store. */
export function useHandlerClassInfo(): Map<string, ClashClassInfo> {
  const { classes: queryClasses = [] } = useClassStoreCompat();
  const trialClasses = useTrialStore(s => s.trialClasses);
  return useMemo(() => {
    const map = new Map<string, ClashClassInfo>();
    for (const cls of queryClasses) {
      map.set(cls.id, {
        trialId: cls.trialId,
        element: cls.element,
        level: cls.level,
        section: cls.section,
        name: cls.className,
      });
    }
    for (const [trialId, list] of Object.entries(trialClasses || {})) {
      for (const cls of list) {
        map.set(cls.id, {
          trialId,
          element: cls.element,
          level: cls.level,
          section: cls.section,
          name: cls.name,
        });
      }
    }
    return map;
  }, [queryClasses, trialClasses]);
}
