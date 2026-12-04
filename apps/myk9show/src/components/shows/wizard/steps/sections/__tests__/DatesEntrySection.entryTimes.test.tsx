/**
 * MYK9-2679 (plan docs/plan-entry-window-times.md section 8, writers from the picker through
 * persistence): the entry period picker hands the wizard the picked calendar day and the typed
 * `HH:MM`, and the online create sends exactly those. Never a converted `Date`: a 5:00 PM close
 * in Los Angeles during daylight time is midnight UTC the next day, and `Date` turns a
 * spring-forward 2:30 AM into 3:30 AM.
 */
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DateRange } from 'react-day-picker';
import { render } from '@/test/utils/testUtils';
import type { ShowDraft } from '@/store/wizardStore';
import { DatesEntrySection } from '../DatesEntrySection';
import { buildCreateShowPayload } from '@/pages/secretary/ShowCreationWizard/buildCreateShowPayload';
import type { WizardShowData } from '@/pages/secretary/ShowCreationWizard/showCreationWizardTransformers';
import { createWizardTrialView } from '@/utils/wizardTrialNames';

vi.mock('@/components/ui/calendar', () => ({
  Calendar: ({ onSelect }: { onSelect?: (range: DateRange | undefined) => void }) => (
    <div>
      <button
        type="button"
        onClick={() => onSelect?.({ from: new Date(2026, 5, 1), to: new Date(2026, 6, 10) })}
      >
        Pick June 1 to July 10
      </button>
      <button
        type="button"
        onClick={() => onSelect?.({ from: new Date(2026, 1, 20), to: new Date(2026, 2, 8) })}
      >
        Pick February 20 to March 8
      </button>
    </div>
  ),
}));

const originalTimezone = process.env.TZ;

const draft: WizardShowData = {
  name: 'Summer Scent Work',
  organization: 'AKC',
  startDate: '2026-07-18',
  endDate: '2026-07-19',
  location: 'Pasadena, CA',
  clubId: 'aaaaaaaa-0000-4000-8000-000000000001',
  entryOpenDate: '',
  entryCloseDate: '',
  preEntryFee: 30,
  dayOfShowFee: 35,
  startingArmbandNumber: 100,
  officials: { secretary: ['sec-uuid'], chairman: [], steward: [] },
  judgeIds: [],
  acceptCheckPayments: false,
  acceptCashPayments: false,
  style: 'monogram',
};

/** Pick a range and type the times in the entry period picker; returns the draft it produces. */
async function pickEntryWindow(range: RegExp, opens: string, closes: string) {
  const user = userEvent.setup();
  let show = { ...draft } as unknown as ShowDraft;
  // The wizard re-renders the section from its store after every update; so does this harness.
  function Harness() {
    const [current, setCurrent] = useState(show);
    const onUpdate = (patch: Partial<ShowDraft>) => {
      show = { ...show, ...patch };
      setCurrent(show);
    };
    return <DatesEntrySection show={current} dateRangeValid entryDatesValid onUpdate={onUpdate} />;
  }
  render(<Harness />);
  await user.click(screen.getByRole('button', { name: /^entry period/i }));
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: range }));
  for (const [label, text] of [
    ['Opens time', opens],
    ['Closes time', closes],
  ] as const) {
    const field = within(dialog).getByLabelText(label);
    await user.clear(field);
    await user.type(field, text);
  }
  await user.click(within(dialog).getByRole('button', { name: 'Done' }));
  return show as unknown as WizardShowData;
}

function rpcShow(show: WizardShowData) {
  const trialView = createWizardTrialView([], []);
  return buildCreateShowPayload(show, [], {}, new Map(), 'draft', trialView);
}

describe('entry period writer (MYK9-2679)', () => {
  beforeEach(() => {
    process.env.TZ = 'America/Los_Angeles';
  });

  afterEach(() => {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  });

  it('stores the picked day and 17:00 for a 5:00 PM close in Los Angeles daylight time', async () => {
    // The trap: as an instant, July 10 5:00 PM PDT is the next UTC day.
    expect(new Date(2026, 6, 10, 17).toISOString()).toBe('2026-07-11T00:00:00.000Z');

    const show = await pickEntryWindow(/june 1 to july 10/i, '9:15 AM', '5:00 PM');
    expect(show).toMatchObject({
      entryOpenDate: '2026-06-01',
      entryOpenTime: '09:15',
      entryCloseDate: '2026-07-10',
      entryCloseTime: '17:00',
    });

    const { rpcInput, localEntities } = rpcShow(show);
    expect(rpcInput.p_show).toMatchObject({
      entry_open_date: '2026-06-01',
      entry_open_time: '09:15',
      entry_close_date: '2026-07-10',
      entry_close_time: '17:00',
    });
    expect(localEntities.show).toMatchObject({
      entryCloseDate: '2026-07-10',
      entryCloseTime: '17:00',
    });
  });

  it('stores 02:30 as typed for a 2:30 AM close on the spring-forward day', async () => {
    // The trap: `Date` has no 2:30 AM on 2026-03-08 in Los Angeles and moves it to 3:30 AM.
    expect(new Date(2026, 2, 8, 2, 30).getHours()).toBe(3);

    const show = await pickEntryWindow(/february 20 to march 8/i, '8:00 AM', '2:30 AM');
    const { rpcInput } = rpcShow(show);
    expect(rpcInput.p_show).toMatchObject({
      entry_close_date: '2026-03-08',
      entry_close_time: '02:30',
    });
  });

  it('sends the whole-day defaults the server stores when a draft holds no time', () => {
    const { rpcInput, localEntities } = rpcShow({
      ...draft,
      entryOpenDate: '2026-06-01',
      entryCloseDate: '2026-07-10',
    });
    expect(rpcInput.p_show).toMatchObject({ entry_open_time: '00:00', entry_close_time: '23:59' });
    expect(localEntities.show).toMatchObject({ entryOpenTime: '00:00', entryCloseTime: '23:59' });
  });
});
