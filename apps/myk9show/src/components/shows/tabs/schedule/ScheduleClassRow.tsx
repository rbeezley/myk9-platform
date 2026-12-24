import { Link } from 'react-router-dom';
import { StatusBadge, getStatusDescriptor } from '@/components/status';
import { getClassDetailHref } from '@/utils/classDetailHref';
import { pastClassStatusLabel } from '@/utils/pastClassStatus';
import type { ClassInfo } from '../classInfo';
import { shortDogNames } from './dogNames';
import { scheduleStatusText } from './scheduleStatus';

interface ScheduleClassRowProps {
  showId: string;
  cls: ClassInfo;
  title: string;
  /** Judge, ring, day: whatever no heading above the row already says. */
  details: (string | null | undefined)[];
  /** The viewer's dogs in this class. */
  dogNames: readonly string[];
  /** Off where no class in the list has a time, so there is no empty column. */
  showTime?: boolean;
}

export function ScheduleClassRow({
  showId,
  cls,
  title,
  details,
  dogNames,
  showTime = true,
}: ScheduleClassRowProps) {
  const entries =
    cls.entryCount == null
      ? 'Entries unavailable'
      : `${cls.entryCount} ${cls.entryCount === 1 ? 'entry' : 'entries'}`;
  const status =
    getStatusDescriptor('class', cls.status).shape === 'not-started'
      ? pastClassStatusLabel(cls)
      : scheduleStatusText(cls);
  const chips =
    dogNames.length > 0 ? shortDogNames(dogNames) : cls.userHasEntry ? ['My entry'] : [];

  return (
    <li>
      <Link
        to={getClassDetailHref(showId, cls.trialId, cls.id)}
        data-class-id={cls.id}
        className="flex min-h-11 items-start gap-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {showTime && (
          <span className="w-16 shrink-0 text-sm font-semibold tabular-nums">{cls.time}</span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="block text-sm text-muted-foreground">
            {[entries, ...details].filter(Boolean).join(' · ')}
          </span>
          {status && (
            <StatusBadge
              family="class"
              status={cls.status}
              label={status}
              className="mt-1 rounded px-2 py-0.5 text-xs font-medium"
              variant="outline"
            />
          )}
        </span>
        {chips.length > 0 && (
          <span className="flex max-w-[40%] flex-wrap justify-end gap-1">
            {chips.map(name => (
              <span
                key={name}
                className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
              >
                {name}
              </span>
            ))}
          </span>
        )}
      </Link>
    </li>
  );
}
