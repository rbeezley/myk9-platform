/**
 * ClassChangeSettingsCard
 *
 * The show's two switches for exhibitors asking to change class (MYK9-1929,
 * MYK9-2425; docs/plan-class-change-requests.md "Switches per show"). Both
 * default to allowed. The secretary's own Change class ignores both. Save
 * Changes writes each switch that moved, only its own column (`useClassChangeSwitch.ts`).
 * Rendered by the Edit show panel's Venue, rules & features tab, beside the other
 * entry rules.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useStagedCard } from '@/components/panels/edit/stagedCards';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import {
  classChangeSettingsQueryOptions,
  useClassChangeSwitch,
  type ClassChangeSettings,
  type ClassChangeSwitchName,
} from './useClassChangeSwitch';

const CHECKING = "Checking this show's setting.";

function SettingSwitch({
  id,
  label,
  help,
  checked,
  onChange,
  isError,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  isError: boolean;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3">
        <Switch
          id={id}
          aria-describedby={`${id}-help`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
        {/* The label is the switch's 44px target (docs/INTENT.md § Accessibility First). */}
        <Label htmlFor={id} className="flex min-h-11 items-center">
          {label}
        </Label>
      </div>
      <p className="text-sm text-muted-foreground" id={`${id}-help`}>
        {help}
      </p>
      {isError && (
        <p className="text-sm text-destructive" role="alert">
          Couldn't save that change. Check your connection and try again.
        </p>
      )}
    </div>
  );
}

export function ClassChangeSettingsCard({ showId }: { showId: string }) {
  const { data, isError, refetch, isFetching } = useQuery(classChangeSettingsQueryOptions(showId));
  const afterClose = useClassChangeSwitch(showId, 'afterClose');
  const sameDay = useClassChangeSwitch(showId, 'sameDay');
  const writers = { afterClose, sameDay };
  const [draft, setDraft] = useState<Partial<ClassChangeSettings>>({});
  // Both switches default to allowed.
  const value = (name: ClassChangeSwitchName) => draft[name] ?? data?.[name] ?? true;
  const moved = (['afterClose', 'sameDay'] as const).filter(
    name => draft[name] !== undefined && data !== undefined && draft[name] !== data[name]
  );
  const flip = (name: ClassChangeSwitchName) => (next: boolean) => {
    writers[name].reset();
    setDraft(current => ({ ...current, [name]: next }));
  };
  const { cardRef } = useStagedCard({
    dirty: moved.length > 0,
    label: 'Class changes',
    save: async () => {
      for (const name of moved) await writers[name].save(value(name));
      setDraft({});
    },
  });
  // Until this show's settings are read, the switches cannot say what the show allows.
  const unknown = data === undefined;
  // Show setup is online only: offline, a tap would show a policy the server is not enforcing.
  const isOnline = useIsOnline();

  if (unknown && isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Class changes</CardTitle>
          <CardDescription>
            Couldn't load this show's class change settings. Check your connection and try again.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card ref={cardRef}>
      <CardHeader>
        <CardTitle>Class changes</CardTitle>
        <CardDescription>
          Choose when exhibitors can ask to change a dog's class. Your own Change class always
          works, whatever these say.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!isOnline && (
          <p className="text-sm text-muted-foreground">
            Changing these settings needs a connection.
          </p>
        )}
        <SettingSwitch
          id="allow-class-changes-after-close"
          label="Allow class change requests after entries close"
          help={
            unknown
              ? CHECKING
              : value('afterClose')
                ? 'Exhibitors can ask to change class until the show is over. You approve each request.'
                : 'Once entries close, exhibitors cannot ask to change class. They are told to ask you.'
          }
          checked={value('afterClose')}
          onChange={flip('afterClose')}
          isError={afterClose.isError}
          disabled={unknown || !isOnline || afterClose.isPending}
        />
        <SettingSwitch
          id="allow-same-day-move-ups"
          label="Allow requests to move to another trial on the same day"
          help={
            unknown
              ? CHECKING
              : value('sameDay')
                ? 'Exhibitors can ask for a class in a different trial on the same day as their entry.'
                : 'Exhibitors cannot ask for a class in a different trial on the same day. A class in the same trial, or on another day, is still fine.'
          }
          checked={value('sameDay')}
          onChange={flip('sameDay')}
          isError={sameDay.isError}
          disabled={unknown || !isOnline || sameDay.isPending}
        />
      </CardContent>
    </Card>
  );
}
