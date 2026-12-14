/**
 * MYK9-2679 (plan docs/plan-entry-window-times.md section 8, writers): the entry-period picker
 * hands the wizard the day clicked and the time typed apart, and the create payload sends them as
 * picked. Run in America/Los_Angeles: a 5:00 PM close during daylight time is midnight UTC the
 * next day, and 2:30 AM on 2027-03-14 does not exist there (the clock jumps to 3:30).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { DatesEntrySection } from '@/components/shows/wizard/steps/sections/DatesEntrySection';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { buildCreateShowPayload } from '../buildCreateShowPayload';
import type { WizardShowData } from '../showCreationWizardTransformers';

const ORIGINAL_TZ = process.env.TZ;

function Harness() {
  const show = useWizardStore(state => state.show);
  return (
    <DatesEntrySection
      part="entry"
      show={show}
      dateRangeValid
      entryDatesValid
      onUpdate={patch => useWizardStore.getState().updateShowData(patch)}
    />
  );
}

/** Types `time` into the closing time box of the entry-period picker and presses Done. */
async function typeClosingTime(user: ReturnType<typeof render>['user'], time: string) {
  const field = screen.getByTestId('show-entry-period-field');
  await user.click(within(field).getByRole('button', { name: /entry period/i }));
  const closes = await screen.findByLabelText('Closes time');
  await user.clear(closes);
  await user.type(closes, time);
  await user.click(screen.getByRole('button', { name: 'Done' }));
}

function createPayload() {
  const show = useWizardStore.getState().show;
  const wizardShow: WizardShowData = {
    ...show,
    clubId: 'aaaaaaaa-0000-4000-8000-000000000001',
    startDate: '2027-04-10',
    endDate: '2027-04-10',
  };
  return buildCreateShowPayload(
    wizardShow,
    [],
    {},
    new Map(),
    'draft',
    createWizardTrialView([], [])
  ).rpcInput.p_show;
}

describe('the entry-period picker writes the day and time as picked (MYK9-2679)', () => {
  beforeEach(() => {
    process.env.TZ = 'America/Los_Angeles';
    useWizardStore.getState().resetWizard();
  });
  afterEach(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
    useWizardStore.getState().resetWizard();
  });

  it('a 5:00 PM close picked in Los Angeles during daylight time stores that day and 17:00', async () => {
    useWizardStore.getState().updateShowData({
      entryOpenDate: '2026-08-01',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-08-20',
      entryCloseTime: '23:59',
    });
    const { user } = render(<Harness />);

    await typeClosingTime(user, '5:00 PM');

    expect(useWizardStore.getState().show).toMatchObject({
      entryCloseDate: '2026-08-20',
      entryCloseTime: '17:00',
    });
    expect(createPayload()).toMatchObject({
      entry_open_date: '2026-08-01',
      entry_open_time: '08:00',
      entry_close_date: '2026-08-20',
      entry_close_time: '17:00',
    });
    expect(
      within(screen.getByTestId('show-entry-period-field')).getByRole('button', {
        name: /entry period/i,
      })
    ).toHaveTextContent('Aug 20, 2026 at 5:00 PM');
  });

  it('a 2:30 AM close on the spring-forward day stores 02:30 as typed, not 03:30', async () => {
    useWizardStore.getState().updateShowData({
      entryOpenDate: '2027-03-01',
      entryOpenTime: '08:00',
      entryCloseDate: '2027-03-14',
      entryCloseTime: '23:59',
    });
    const { user } = render(<Harness />);

    await typeClosingTime(user, '2:30 AM');

    expect(useWizardStore.getState().show).toMatchObject({
      entryCloseDate: '2027-03-14',
      entryCloseTime: '02:30',
    });
    expect(createPayload()).toMatchObject({
      entry_close_date: '2027-03-14',
      entry_close_time: '02:30',
    });
    // The picker reads the stored time back as typed.
    expect(
      within(screen.getByTestId('show-entry-period-field')).getByRole('button', {
        name: /entry period/i,
      })
    ).toHaveTextContent('Mar 14, 2027 at 2:30 AM');
  });

  it('a day clicked on the calendar keeps the typed time and the clicked day', async () => {
    useWizardStore.getState().updateShowData({
      entryOpenDate: '2026-08-01',
      entryOpenTime: '09:15',
      entryCloseDate: '2026-08-20',
      entryCloseTime: '17:00',
    });
    const { user } = render(<Harness />);
    const field = screen.getByTestId('show-entry-period-field');
    await user.click(within(field).getByRole('button', { name: /entry period/i }));
    // A click after the closing day moves the close there, at the closing time shown.
    await user.click(await screen.findByRole('button', { name: /August 25th, 2026/ }));

    expect(useWizardStore.getState().show).toMatchObject({
      entryOpenDate: '2026-08-01',
      entryOpenTime: '09:15',
      entryCloseDate: '2026-08-25',
      entryCloseTime: '17:00',
    });
  });

  it('a draft with no time sends null, which takes the column default', () => {
    useWizardStore.getState().updateShowData({
      entryOpenDate: '2026-08-01',
      entryCloseDate: '2026-08-20',
    });
    expect(createPayload()).toMatchObject({
      entry_open_date: '2026-08-01',
      entry_open_time: null,
      entry_close_date: '2026-08-20',
      entry_close_time: null,
    });
  });
});
