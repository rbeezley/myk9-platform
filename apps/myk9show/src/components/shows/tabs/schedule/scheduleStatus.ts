import { getStatusDescriptor } from '@/components/status';
import { pastClassStatusLabel } from '@/utils/pastClassStatus';
import type { ClassInfo } from '../classInfo';

/** The words for a class's status, on screen and in the CSV export (MYK9-3464). */
export function scheduleStatusText(cls: ClassInfo): string {
  return pastClassStatusLabel(cls) ?? getStatusDescriptor('class', cls.status).label;
}
