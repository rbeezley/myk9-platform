import React, { useMemo } from 'react';
import { Users } from 'lucide-react';
import { FormField } from '@/components/common/FormField';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTrialEntries } from '@/hooks/queries/useTrialEntries';
import type { FormFieldInputProps } from '@/hooks/useFormValidation';
import { cn } from '@/lib/utils';
import { pluralize } from '@/utils/pluralize';
import { countSeatHoldingEntries } from '@/utils/waitlistCountSelectors';
import { PanelSection } from './sections/PanelSections';

interface TrialEntryLimitSectionProps {
  trialId: string;
  value: string;
  error: string | undefined;
  fieldProps: FormFieldInputProps;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/**
 * "Entry limit" in Edit Trial (MYK9-3672): the one place a trial's own limit is changed after
 * setup. The count is what the server counts toward it; it is left out until it is read.
 */
export const TrialEntryLimitSection: React.FC<TrialEntryLimitSectionProps> = ({
  trialId,
  value,
  error,
  fieldProps,
  onChange,
  onBlur,
}) => {
  const { data: entries } = useTrialEntries(trialId);
  const count = useMemo(
    () =>
      entries &&
      countSeatHoldingEntries(entries.map(entry => ({ entryStatus: entry.entry_status }))),
    [entries]
  );

  return (
    <PanelSection section="limit" aria-label="Entry limit">
      <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Entry limit
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <FormField
            label="Entry limit for this trial"
            fieldId="maxTotalEntries"
            optional
            error={error}
            hint="Blank means no limit. One dog in one class is one entry."
          >
            <Input
              id="maxTotalEntries"
              inputMode="numeric"
              autoComplete="off"
              value={value}
              onChange={event => onChange(event.target.value)}
              placeholder="No limit"
              className={cn('max-w-56', error && 'border-destructive')}
              {...fieldProps}
              onBlur={onBlur}
            />
          </FormField>
          <p className="text-sm text-muted-foreground">
            {count !== undefined && `${count} ${pluralize(count, 'entry', 'entries')} so far. `}
            The show, class and judge limits still apply.
          </p>
        </CardContent>
      </Card>
    </PanelSection>
  );
};
