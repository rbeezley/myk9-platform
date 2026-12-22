/**
 * The read-only Requirements view a class row opens (MYK9-2137), for both rows that have one.
 *
 * @module MyEntriesPage/modules/ClassRowRequirementsDialog
 */

import { ClassRequirementsDialog } from '@/features/at-show/slots/RequirementsDialog';
import type { MyShowClass } from './groupEntriesByShow';

export function ClassRowRequirementsDialog({
  cls,
  onClose,
}: {
  cls: MyShowClass;
  onClose: () => void;
}) {
  if (!cls.classId) return null;
  return (
    <ClassRequirementsDialog
      isOpen
      onClose={onClose}
      showEntryCount={false}
      perAreaFromClass
      {...(cls.trialTimezone ? { timeZone: cls.trialTimezone } : {})}
      classData={{
        id: cls.classId,
        element: '',
        level: '',
        class_name: cls.name,
        entry_count: 0,
      }}
    />
  );
}
