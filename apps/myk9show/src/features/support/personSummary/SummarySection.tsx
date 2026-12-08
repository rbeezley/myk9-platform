import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface SummarySectionProps {
  title: string;
  /** The page that owns this data. The section is a summary; the page is the record. */
  link?: { href: string; label: string } | undefined;
  isPending: boolean;
  /** A failed read. A section that could not load says so; it never shows "none". */
  error: unknown;
  onRetry: () => void;
  /** A known fact that replaces the content (for example, no sign-in account). */
  notice?: string | undefined;
  children: ReactNode;
}

/** One card of the person summary: a title, its own link, and an honest loading or failure line. */
export function SummarySection({
  title,
  link,
  isPending,
  error,
  onRetry,
  notice,
  children,
}: SummarySectionProps) {
  let body: ReactNode = children;
  if (notice) {
    body = <p className="text-sm text-muted-foreground">{notice}</p>;
  } else if (error) {
    body = (
      <div role="alert" className="flex items-center justify-between gap-3 text-sm">
        <span className="text-destructive">
          Couldn&apos;t load {title.toLowerCase()}. This is not the same as having none.
        </span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  } else if (isPending) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Loading {title.toLowerCase()}…
      </p>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {link && (
          <Link to={link.href} className="text-sm font-medium text-primary hover:underline">
            {link.label}
          </Link>
        )}
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
