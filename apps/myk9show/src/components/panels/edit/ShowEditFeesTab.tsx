/**
 * ShowEditFeesTab - Entry fees and limits tab for the show edit form
 */

import React from 'react';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { TabsContent } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { PaymentMethodsCheckboxGroup } from '@/components/common/PaymentMethodsCheckboxGroup';
import { DollarSign } from 'lucide-react';
import { FormField } from '@/components/common/FormField';
import type { FormValidation } from '@/hooks/useFormValidation';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { ownFeeClassesNote } from './classEntryFeeCopy';
import { PRE_ENTRY_ONLY_STATEMENT } from '@/features/_shared/dayOfFeeStatement';
import { isAkcNationalsEnabled } from '@/features/registries/akcNationals';
import { useShowClassOwnFees } from '@/components/classes/useShowClassOwnFees';

interface ShowEditFeesTabProps {
  data: ShowEditFormData;
  form?: FormValidation<ShowEditFormData> | undefined;
  handleCheckboxChange: (field: keyof ShowEditFormData) => (checked: boolean) => void;
}

export const ShowEditFeesTab: React.FC<ShowEditFeesTabProps> = ({
  data,
  form,
  handleCheckboxChange,
}) => {
  const preEntryFeeError = form?.getError('preEntryFee');
  const dayOfShowFeeError = form?.getError('dayOfShowFee');
  const acceptsDayOfError = form?.getError('acceptsDayOfEntries');
  const juniorHandlerFeeError = form?.getError('juniorHandlerFee');
  const maxEntriesPerDogError = form?.getError('maxEntriesPerDog');
  const maxTotalEntriesError = form?.getError('maxTotalEntries');
  const ownFeeCount = useShowClassOwnFees(data.id)?.size;
  // MYK9-2644: absent reads as on, the column default.
  const takesDayOfEntries = data.acceptsDayOfEntries !== false;

  const handleFeeChange = (field: keyof ShowEditFormData) => (value: number) => {
    form?.setValue(field, String(value));
    form?.touchField(field);
  };

  return (
    <TabsContent
      value="fees"
      className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
    >
      <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            Entry Fees
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-md">
            <FormField label="Pre-Entry Fee" fieldId="preEntryFee" error={preEntryFeeError}>
              <CurrencyInput
                id="preEntryFee"
                value={data.preEntryFee}
                onChange={handleFeeChange('preEntryFee')}
                placeholder="0.00"
                className={preEntryFeeError ? 'border-destructive' : ''}
                {...form?.getFieldProps('preEntryFee')}
              />
            </FormField>

            {takesDayOfEntries && (
              <FormField label="Day-of-Show Fee" fieldId="dayOfShowFee" error={dayOfShowFeeError}>
                <CurrencyInput
                  id="dayOfShowFee"
                  value={data.dayOfShowFee}
                  onChange={handleFeeChange('dayOfShowFee')}
                  placeholder="0.00"
                  className={dayOfShowFeeError ? 'border-destructive' : ''}
                  {...form?.getFieldProps('dayOfShowFee')}
                />
              </FormField>
            )}

            {data.organization !== 'ASCA' && (
              <FormField
                label="Junior Handler Fee"
                fieldId="juniorHandlerFee"
                error={juniorHandlerFeeError}
              >
                <CurrencyInput
                  id="juniorHandlerFee"
                  value={data.juniorHandlerFee ?? ''}
                  onChange={handleFeeChange('juniorHandlerFee')}
                  placeholder="Optional"
                  className={juniorHandlerFeeError ? 'border-destructive' : ''}
                  {...form?.getFieldProps('juniorHandlerFee')}
                />
              </FormField>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 max-w-md">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor="acceptsDayOfEntries" className="text-sm font-medium">
                We take day-of-show entries
              </Label>
              <p id="acceptsDayOfEntries-description" className="text-xs text-muted-foreground">
                {takesDayOfEntries
                  ? 'Turn this off if your club takes pre-entries only. Your premium and show page will say so.'
                  : PRE_ENTRY_ONLY_STATEMENT}
              </p>
            </div>
            <Switch
              id="acceptsDayOfEntries"
              aria-describedby="acceptsDayOfEntries-description"
              checked={takesDayOfEntries}
              onCheckedChange={checked => {
                handleCheckboxChange('acceptsDayOfEntries')(checked);
                // No day-of entries, no day-of fee; turning it back on starts empty.
                if (!checked) form?.setValue('dayOfShowFee', '');
              }}
            />
          </div>
          {acceptsDayOfError && (
            <p role="alert" className="text-sm text-destructive max-w-md">
              {acceptsDayOfError}
            </p>
          )}

          <p className="text-sm text-muted-foreground">
            These fees will be used as defaults for each class and can be adjusted per class as
            needed.
          </p>
          {ownFeeCount !== undefined && ownFeeCount > 0 && (
            <p className="text-sm text-muted-foreground">{ownFeeClassesNote(ownFeeCount)}</p>
          )}

          <div className="space-y-4">
            <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
              Armband Settings
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-md">
              <FormField label="Starting Armband Number" fieldId="startingArmbandNumber">
                <Input
                  id="startingArmbandNumber"
                  type="number"
                  value={data.startingArmbandNumber ?? 100}
                  onChange={e => {
                    const parsed = parseInt(e.target.value, 10);
                    form?.setValue(
                      'startingArmbandNumber',
                      isNaN(parsed) || parsed < 1 ? 100 : parsed
                    );
                    form?.touchField('startingArmbandNumber');
                  }}
                  onBlur={() => form?.touchField('startingArmbandNumber')}
                  min="1"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  First dog registered will receive this armband number
                </p>
              </FormField>
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
              Entry Limits (Optional)
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-md">
              <FormField
                label="Max Entries Per Dog"
                fieldId="maxEntriesPerDog"
                error={maxEntriesPerDogError}
              >
                <Input
                  id="maxEntriesPerDog"
                  type="number"
                  value={data.maxEntriesPerDog || ''}
                  {...form?.getFieldProps('maxEntriesPerDog')}
                  onChange={e => {
                    const value = e.target.value;
                    const parsed = value === '' ? undefined : Number(value);
                    form?.setValue(
                      'maxEntriesPerDog',
                      parsed === undefined || Number.isNaN(parsed) ? undefined : parsed
                    );
                    form?.touchField('maxEntriesPerDog');
                  }}
                  onBlur={() => form?.touchField('maxEntriesPerDog')}
                  placeholder="Unlimited"
                  min="1"
                />
              </FormField>

              <FormField
                label="Max Total Entries"
                fieldId="maxTotalEntries"
                error={maxTotalEntriesError}
              >
                <Input
                  id="maxTotalEntries"
                  type="number"
                  value={data.maxTotalEntries || ''}
                  {...form?.getFieldProps('maxTotalEntries')}
                  onChange={e => {
                    const value = e.target.value;
                    const parsed = value === '' ? undefined : Number(value);
                    form?.setValue(
                      'maxTotalEntries',
                      parsed === undefined || Number.isNaN(parsed) ? undefined : parsed
                    );
                    form?.touchField('maxTotalEntries');
                  }}
                  onBlur={() => form?.touchField('maxTotalEntries')}
                  placeholder="Unlimited"
                  min="1"
                />
              </FormField>
            </div>

            {isAkcNationalsEnabled() && (
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="isNationals"
                  checked={data.isNationals || false}
                  onCheckedChange={handleCheckboxChange('isNationals')}
                />
                <div className="space-y-0.5">
                  <Label htmlFor="isNationals" className="text-sm font-medium">
                    Nationals event
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Finalizes placements by points (Nationals) instead of faults (Regular).
                  </p>
                </div>
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-4">
            <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
              Payment Methods
            </h4>
            <PaymentMethodsCheckboxGroup
              acceptCheck={data.acceptCheckPayments ?? false}
              acceptCash={data.acceptCashPayments ?? false}
              onCheckChange={
                handleCheckboxChange('acceptCheckPayments') as (checked: boolean) => void
              }
              onCashChange={
                handleCheckboxChange('acceptCashPayments') as (checked: boolean) => void
              }
              idPrefix="edit-"
            />
          </div>
        </CardContent>
      </Card>
    </TabsContent>
  );
};
