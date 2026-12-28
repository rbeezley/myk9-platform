/** The random-draw show's own settings: when the draw period ends (MYK9-3091), and when and where the draw is held (MYK9-3071). */
import { DrawPeriodField } from './DrawPeriodField';
import { DrawHeldField } from './DrawHeldField';
import type { WaitListSettings } from './useWaitListSwitch';
import type { DraftEntryWindow } from './WaitListSettingsCard';

export function DrawSettingsFields({
  showId,
  data,
  draftWindow,
}: {
  showId: string;
  data: Pick<WaitListSettings, 'drawPeriod' | 'drawHeld'> & {
    config: Pick<WaitListSettings['config'], 'entryCloseDate' | 'entryCloseTime'>;
  };
  draftWindow?: DraftEntryWindow | undefined;
}) {
  // Dates changed on the same page are the ones this draw period will be saved against.
  const stored = {
    ...data.drawPeriod,
    entryOpenDate: draftWindow?.entryOpenDate ?? data.drawPeriod.entryOpenDate,
    entryOpenTime: draftWindow?.entryOpenTime ?? data.drawPeriod.entryOpenTime,
  };
  return (
    <>
      <DrawPeriodField
        key={`${data.drawPeriod.closeDate}-${data.drawPeriod.closeTime}`}
        showId={showId}
        stored={stored}
        entryCloseDate={draftWindow?.entryCloseDate ?? data.config.entryCloseDate ?? null}
        entryCloseTime={draftWindow?.entryCloseTime ?? data.config.entryCloseTime ?? null}
      />
      <DrawHeldField
        key={`${data.drawHeld.on}-${data.drawHeld.time}-${data.drawHeld.place}`}
        showId={showId}
        stored={data.drawHeld}
      />
    </>
  );
}
