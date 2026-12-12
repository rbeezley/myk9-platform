import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * One choice on an `InlineChoiceCard` (MYK9-2829): a button that does something, or a link that
 * goes somewhere. A button is what answers the question in place; a link keeps the old way out.
 */
export type InlineChoice =
  | { id: string; label: string; onSelect: () => void; disabled?: boolean }
  | { id: string; label: string; href: string };

/**
 * Answers a Needs Attention item where it is shown, as a few choices instead of a link elsewhere.
 * The first choice is the recommended one and is the only filled button, so no badge says so.
 * Presentation only: what a choice does, and whether the question still stands, is the caller's.
 */
export function InlineChoiceCard({
  heading,
  detail,
  choices,
  onDismiss,
  dismissLabel = 'Not now',
  children,
  testId,
  quiet = false,
  fillFirst = true,
}: {
  heading: ReactNode;
  detail?: ReactNode;
  choices: readonly InlineChoice[];
  /** A quiet way to put the question away without answering it. */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Under the choices: the caller's own content, such as a list to tick from. */
  children?: ReactNode;
  testId?: string;
  /** A tinted block with a smaller heading instead of the outlined card, inside Show Desk. */
  quiet?: boolean;
  /** False when another action on the page is the one filled button (MYK9-2971): every choice is an outline. */
  fillFirst?: boolean;
}) {
  return (
    <section
      aria-label="Needs attention"
      data-testid={testId}
      className={cn(
        quiet
          ? 'space-y-2 rounded-lg bg-muted/40 px-4 py-3'
          : 'mb-3 space-y-3 rounded-xl border-2 border-primary/60 bg-primary/5 p-4'
      )}
    >
      <div>
        <p className={cn('font-semibold', quiet ? 'text-sm' : 'text-base')}>{heading}</p>
        {detail && <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {choices.map((choice, index) =>
          'href' in choice ? (
            <Link
              key={choice.id}
              to={choice.href}
              className={cn(
                buttonVariants({ variant: index === 0 && fillFirst ? 'default' : 'outline' }),
                'min-h-11 px-4'
              )}
            >
              {choice.label}
            </Link>
          ) : (
            <Button
              key={choice.id}
              type="button"
              variant={index === 0 && fillFirst ? 'default' : 'outline'}
              className="min-h-11 px-4"
              disabled={choice.disabled ?? false}
              onClick={choice.onSelect}
            >
              {choice.label}
            </Button>
          )
        )}
        {onDismiss && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 px-3 text-muted-foreground"
            onClick={onDismiss}
          >
            {dismissLabel}
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}
