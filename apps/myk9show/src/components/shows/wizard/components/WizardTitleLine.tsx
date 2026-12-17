interface WizardTitleLineProps {
  title: string;
  showName?: string | undefined;
  subtitle?: string | undefined;
}

/**
 * One task title line: the title (the page h1, alone, so its accessible name stays the task) with
 * the show name beside it (wrapping under it on a phone, never cut off: MYK9-3176), and an optional subtitle below (MYK9-2990).
 */
export function WizardTitleLine({ title, showName, subtitle }: WizardTitleLineProps) {
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h1 className="shrink-0 text-base font-semibold text-foreground">{title}</h1>
        {showName && (
          <p className="min-w-0 break-words text-sm font-normal text-muted-foreground">
            {showName}
          </p>
        )}
      </div>
      {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
    </>
  );
}
