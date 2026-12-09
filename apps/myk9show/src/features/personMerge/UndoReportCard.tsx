/**
 * After an undo (MYK9-2886): what the admin still has to check by hand on this person's page.
 * Read from the merge's stored report, so it survives a refresh, a reload or a later visit; it
 * shows for 30 days after the undo, to site admins, and only when something is left to check.
 */
import { Undo2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { formatShortDate } from '@/lib/format/dates';
import { addedSinceLine, leftInPlaceLine } from './undoMergeLines';
import { useUndoReportOf } from './useUndoMerge';

interface UndoReportCardProps {
  personId: string;
  personName: string;
}

export function UndoReportCard({ personId, personName }: UndoReportCardProps) {
  const report = useUndoReportOf(personId, true).data;
  if (!report) return null;

  return (
    <Card className="myk9-subtle-card-border space-y-4 rounded-2xl p-6" data-testid="undo-report">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Undo2 className="h-5 w-5" aria-hidden />
        Check after undoing the merge
      </h2>
      <p className="text-sm text-muted-foreground">
        The merge into {report.keptName} was undone on {formatShortDate(report.undoneAt)}. These
        stayed with {report.keptName}. Move any that belong to {personName} by hand.
      </p>
      {report.leftInPlace.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-medium">Changed after the merge</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {report.leftInPlace.map((item, index) => (
              <li key={index}>{leftInPlaceLine(item)}</li>
            ))}
          </ul>
        </section>
      )}
      {report.addedSince.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-medium">Added to {report.keptName} after the merge</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {report.addedSince.map((item, index) => (
              <li key={index}>{addedSinceLine(item)}</li>
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}
