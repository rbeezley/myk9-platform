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
}) {
  return (
    <section
      aria-label="Needs attention"
      data-testid={testId}
      className="mb-3 space-y-3 rounded-xl border-2 border-primary/60 bg-primary/5 p-4"
    >
      <div>
        <p className="text-base font-semibold">{heading}</p>
        {detail && <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {choices.map((choice, index) =>
          'href' in choice ? (
            <Link
              key={choice.id}
              to={choice.href}
              className={cn(
                buttonVariants({ variant: index === 0 ? 'default' : 'outline' }),
                'min-h-11 px-4'
              )}
            >
              {choice.label}
            </Link>
          ) : (
            <Button
              key={choice.id}
              type="button"
              variant={index === 0 ? 'default' : 'outline'}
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
