import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { loadExportColumns, resolveSavedColumns, saveExportColumns } from '@/utils/exportColumns';

interface ExportColumnsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stable id the last choice is remembered under, e.g. `entries`. */
  exportId: string;
  title: string;
  columns: readonly string[];
  /** Receives the chosen columns, in the export's original order. */
  onConfirm: (columns: string[]) => void;
  isProcessing?: boolean;
}

/** Asks which columns a CSV should contain before it downloads; remembers the answer. */
export const ExportColumnsDialog: React.FC<ExportColumnsDialogProps> = ({
  open,
  onOpenChange,
  exportId,
  title,
  columns,
  onConfirm,
  isProcessing = false,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ColumnsDialogBody
          exportId={exportId}
          title={title}
          columns={columns}
          onConfirm={onConfirm}
          onOpenChange={onOpenChange}
          isProcessing={isProcessing}
        />
      )}
    </Dialog>
  );
};

type BodyProps = Omit<ExportColumnsDialogProps, 'open'>;

// Mounted only while open, so the remembered choice is read fresh each time it opens.
const ColumnsDialogBody: React.FC<BodyProps> = ({
  exportId,
  title,
  columns,
  onConfirm,
  onOpenChange,
  isProcessing = false,
}) => {
  const [selected, setSelected] = useState<string[]>(() =>
    resolveSavedColumns(columns, loadExportColumns(exportId))
  );

  const toggle = (column: string, checked: boolean) =>
    setSelected(current => (checked ? [...current, column] : current.filter(c => c !== column)));

  const handleConfirm = () => {
    const chosen = columns.filter(column => selected.includes(column));
    if (chosen.length === 0) return;
    saveExportColumns(exportId, chosen);
    onConfirm(chosen);
    onOpenChange(false);
  };

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Choose the columns to include in the CSV.</DialogDescription>
      </DialogHeader>

      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setSelected([...columns])}>
          Select all
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setSelected([])}>
          Clear
        </Button>
      </div>

      <ul className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto py-1 sm:grid-cols-2">
        {columns.map((column, index) => {
          const id = `export-column-${exportId}-${index}`;
          return (
            <li key={column} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={selected.includes(column)}
                onCheckedChange={checked => toggle(column, checked)}
              />
              <label htmlFor={id} className="text-sm">
                {column}
              </label>
            </li>
          );
        })}
      </ul>

      {selected.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Pick at least one column.
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={handleConfirm}
          disabled={selected.length === 0 || isProcessing}
        >
          Download CSV
        </Button>
      </DialogFooter>
    </DialogContent>
  );
};
