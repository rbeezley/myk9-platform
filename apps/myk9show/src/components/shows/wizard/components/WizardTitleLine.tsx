import { cn } from '@/lib/utils';

interface WizardTitleLineProps {
  title: string;
  showName?: string | undefined;
  subtitle?: string | undefined;
  /**
   * MYK9-3296: below `sm` the title is kept for assistive tech only and the show name is the
   * visible line, so the step's own content starts higher on a phone.
   */
  titleHiddenOnPhone?: boolean | undefined;
}

/**
 * One task title line: the title (the page h1, alone, so its accessible name stays the task) with
 * the show name beside it (wrapping under it on a phone, never cut off: MYK9-3176), and an optional subtitle below (MYK9-2990).
 */
export function WizardTitleLine({
  title,
  showName,
  subtitle,
  titleHiddenOnPhone = false,
}: WizardTitleLineProps) {
  // Without a show name yet, the title stays: the header must never be blank.
  const hideTitle = titleHiddenOnPhone && !!showName;
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h1
          className={cn(
            'shrink-0 text-base font-semibold text-foreground',
            hideTitle && 'max-sm:sr-only'
          )}
        >
          {title}
        </h1>
        {showName && (
          <p
            className={cn(
              'min-w-0 break-words text-sm font-normal text-muted-foreground',
              hideTitle && 'max-sm:font-semibold max-sm:text-foreground'
            )}
          >
            {showName}
          </p>
        )}
      </div>
      {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
    </>
  );
}
