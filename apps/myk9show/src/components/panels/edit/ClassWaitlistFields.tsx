import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FormField } from '@/components/common/FormField';
import { useShowStore } from '@/store/showStore';
import { classAllowsWaitlist } from '@/utils/classAllowsWaitlist';
import { useEditPanel } from './useEditPanel';
import { CLASS_FIELD_LABEL } from './classFormSlots';
import type { CapacityControl } from './ClassEditPanel.types';

interface ClassWaitlistFormData extends Record<string, unknown> {
  maxEntries?: number | null;
  /** null: the class follows the show's "Allow waitlists" (MYK9-1019). */
  allowsWaitlist?: boolean | null;
  editedCapacity?: CapacityControl[];
}

const onOff = (value: boolean) => (value ? 'On' : 'Off');

/**
 * The class's entry limit (`classes.max_entries`) and "Allow waitlist" switch
 * (`classes.allow_waitlist`) inside Edit class (MYK9-998). Shared by the full and the
 * simple form, because which one Edit class renders depends on the shape of the class it was
 * handed. The queue itself is managed from Entry Forms: Show tools, then Waitlist (MYK9-1583).
 *
 * MYK9-1019: the switch shows the class's effective setting. A class with no setting of its own
 * follows the show's "Allow waitlists" (set on the Waitlist list), and says so; flipping the switch makes
 * it this class's own exception, which "Use the show setting" clears again. The show's value
 * comes from the replicated show row, so this reads correctly offline.
 */
export function ClassWaitlistFields({
  showId,
  feeField,
}: {
  showId?: string | undefined;
  /** Edit class's one "Entries and fee" card puts the fee beside the limit (MYK9-2856). */
  feeField?: ReactNode;
}) {
  const { data, form } = useEditPanel<ClassWaitlistFormData>();
  const { shows } = useShowStore();
  const showAllowsWaitlist = shows.find(show => show.id === showId)?.allowsWaitlist;
  const followsShow = data.allowsWaitlist === null || data.allowsWaitlist === undefined;
  const effective = classAllowsWaitlist(data.allowsWaitlist, showAllowsWaitlist);
  const showState =
    showAllowsWaitlist === undefined ? null : `The show is set to ${onOff(showAllowsWaitlist)}.`;
  const maxEntriesError = form?.getError('maxEntries');
  // Only a control the user touched in this session is saved (see editedCapacityPatch).
  const markEdited = (control: CapacityControl) => {
    form?.setValue('editedCapacity', (previous: unknown) => {
      const edited = (previous as CapacityControl[] | undefined) ?? [];
      return edited.includes(control) ? edited : [...edited, control];
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{feeField ? 'Entries and fee' : 'Entry limit and waitlist'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className={feeField ? 'grid grid-cols-1 items-start gap-4 sm:grid-cols-2' : undefined}>
          <FormField
            label="Entry limit"
            fieldId="maxEntries"
            optional
            labelClassName={CLASS_FIELD_LABEL}
            error={maxEntriesError}
            hint="Blank means no limit. The judge's daily limit still applies."
          >
            <Input
              id="maxEntries"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={data.maxEntries ?? ''}
              onChange={e => {
                const raw = e.target.value.trim();
                form?.setValue('maxEntries', raw === '' ? null : Number(raw));
                markEdited('maxEntries');
              }}
              placeholder="No limit"
              aria-invalid={!!maxEntriesError}
            />
          </FormField>
          {feeField}
        </div>
        <div className="flex items-start gap-3">
          {/* As tall as the label beside it, so the two centre on one line. */}
          <div className="flex min-h-11 items-center">
            <Switch
              id="allowsWaitlist"
              aria-describedby="allowsWaitlist-source allowsWaitlist-help"
              checked={effective}
              onCheckedChange={checked => {
                form?.setValue('allowsWaitlist', checked);
                markEdited('allowsWaitlist');
              }}
            />
          </div>
          <div className="space-y-1">
            {/* The label is the switch's 44px target (docs/INTENT.md § Accessibility First). */}
            <Label
              htmlFor="allowsWaitlist"
              className={cn('flex min-h-11 items-center', CLASS_FIELD_LABEL)}
            >
              Allow waitlist
            </Label>
            <p className="text-sm text-muted-foreground" id="allowsWaitlist-help">
              When full, new entries wait in line. Manage the queue from Entry Forms: open Show
              tools, then Waitlist.
            </p>
            <p className="text-sm" id="allowsWaitlist-source">
              {followsShow
                ? showAllowsWaitlist === undefined
                  ? "Follows the show's Allow waitlists setting. Change it from Entry Forms: open Show tools, then Waitlist."
                  : `Follows show: ${onOff(showAllowsWaitlist)}.`
                : `Set for this class only. ${showState ?? ''}`.trim()}
            </p>
            {!followsShow && (
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => {
                  form?.setValue('allowsWaitlist', null);
                  markEdited('allowsWaitlist');
                }}
              >
                Use the show setting
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
