// apps/myk9show/src/pages/scoring/components/EntryPanel.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { EntryPanel } from './EntryPanel';
import { DEFAULT_SESSION_SETTINGS, digitsToSeconds } from '../paper-scoring-types';
import type { ScoringEntry } from '../types';

function makeEntry(overrides: Partial<ScoringEntry> = {}): ScoringEntry {
  return {
    id: 1,
    entryId: 'e1',
    classId: 'c1',
    dogId: 'd1',
    callName: 'Buddy',
    handler: 'Smith',
    breed: 'Lab',
    armband: 101,
    status: 'pending',
    inRing: false,
    isScored: false,
    exhibitorOrder: 1,
    ...overrides,
  };
}

describe('EntryPanel', () => {
  it('shows dog name and armband', () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByText('Buddy')).toBeInTheDocument();
    expect(screen.getByText('101')).toBeInTheDocument();
  });

  it('shows Q NQ ABS EX result buttons', () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByRole('button', { name: /^Q$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^NQ$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^ABS$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^EX$/i })).toBeInTheDocument();
  });

  it('shows the selected result sublabel at full strength, not dimmed (axe contrast, MYK9-1503)', async () => {
    const user = userEvent.setup();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    const qButton = screen.getByRole('button', { name: /^Q$/i });
    const nqButton = screen.getByRole('button', { name: /^NQ$/i });
    expect(within(qButton).getByTestId('result-sublabel')).toHaveClass('opacity-80');
    await user.click(qButton);
    expect(within(qButton).getByTestId('result-sublabel')).not.toHaveClass('opacity-80');
    expect(within(nqButton).getByTestId('result-sublabel')).toHaveClass('opacity-80');
  });

  it('does not show time field before a result is selected', () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.queryByPlaceholderText(/time/i)).not.toBeInTheDocument();
  });

  it('reveals time field when Q is selected', async () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^Q$/i }));
    expect(screen.getByLabelText(/search time/i)).toBeInTheDocument();
  });

  it('does not reveal time field when NQ selected in q-only mode', async () => {
    const onSave = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={onSave}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^NQ$/i }));
    expect(screen.queryByLabelText(/search time/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/reason/i)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('reveals time field for NQ in all-runs mode', async () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={{ preFill: 'none', timeRecordMode: 'all-runs' }}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^NQ$/i }));
    expect(screen.getByLabelText(/search time/i)).toBeInTheDocument();
  });

  it('pre-fill: Q pre-highlighted with Save & Next visible', () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={{ preFill: 'Q', timeRecordMode: 'q-only' }}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByRole('button', { name: /^Q$/i })).toHaveAttribute('data-prefilled', 'true');
    expect(screen.getByRole('button', { name: /save & next/i })).toBeInTheDocument();
    // Time field shown because Q is pre-filled
    expect(screen.getByLabelText(/search time/i)).toBeInTheDocument();
  });

  it('pre-fill: NQ does not auto-save on open — shows Save buttons instead', () => {
    const onSave = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={{ preFill: 'NQ', timeRecordMode: 'q-only' }}
        onSave={onSave}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /save & next/i })).toBeInTheDocument();
  });

  it('requires a reason before saving NQ and passes it to onSave', async () => {
    const onSave = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={onSave}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /^NQ$/i }));
    expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText(/reason/i), 'Max Time');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(onSave).toHaveBeenCalledWith('NQ', '', 0, 'Max Time');
  });

  it('requires a reason before saving Excused and passes it to onSaveAndNext', async () => {
    const onSaveAndNext = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={onSaveAndNext}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /^EX$/i }));
    expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText(/reason/i), 'Handler Request');
    await userEvent.click(screen.getByRole('button', { name: /save & next/i }));

    expect(onSaveAndNext).toHaveBeenCalledWith('EX', '', 0, 'Handler Request');
  });

  it('requires a typed reason before saving a DQ, shows the registry rule, and passes the reason', async () => {
    const onSaveAndNext = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={onSaveAndNext}
        onClose={vi.fn()}
        isSaving={false}
        sportType="UKC_NOSEWORK"
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /^DQ$/i }));
    expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();
    expect(screen.getByTestId('dq-help').textContent).toContain(
      'bites or attempts to bite any person'
    );

    await userEvent.type(screen.getByLabelText(/disqualification reason/i), '   ');
    expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();

    await userEvent.type(screen.getByLabelText(/disqualification reason/i), 'Bit the handler');
    await userEvent.click(screen.getByRole('button', { name: /save & next/i }));

    expect(onSaveAndNext).toHaveBeenCalledWith('DQ', '', 0, 'Bit the handler');
  });

  it('reopens a saved DQ with DQ selected and its reason filled in', () => {
    render(
      <EntryPanel
        entry={makeEntry({
          isScored: true,
          result: {
            qualification: 'Disqualified',
            time: 0,
            faults: 0,
            reason: 'Bit the handler',
          },
        })}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByRole('button', { name: /^DQ$/i })).toHaveAttribute('data-selected', 'true');
    expect(screen.getByRole('button', { name: /^EX$/i })).not.toHaveAttribute('data-selected');
    expect(screen.getByLabelText(/disqualification reason/i)).toHaveValue('Bit the handler');
    expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
  });

  it('keeps Excused on its own preset reasons and out of the DQ reason box', async () => {
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /^EX$/i }));
    expect(screen.queryByTestId('dq-help')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /reason/i })).toBeInTheDocument();
  });

  it('opens an already-scored entry with its saved result ready to edit', () => {
    render(
      <EntryPanel
        entry={makeEntry({
          isScored: true,
          result: {
            qualification: 'Qualified',
            time: 83450,
            faults: 2,
          },
        })}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    expect(screen.getByRole('button', { name: /^Q$/i })).toHaveAttribute('data-selected', 'true');
    expect(screen.getByLabelText(/search time/i)).toHaveValue('12345');
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument();
  });

  it('opens an already-scored NQ entry with its saved reason ready to edit', () => {
    render(
      <EntryPanel
        entry={makeEntry({
          isScored: true,
          result: {
            qualification: 'Not Qualified',
            time: 0,
            faults: 0,
            reason: 'Incorrect Call',
          },
        })}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    expect(screen.getByRole('button', { name: /^NQ$/i })).toHaveAttribute('data-selected', 'true');
    expect(screen.getByLabelText(/reason/i)).toHaveValue('Incorrect Call');
    expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
  });

  it('clears an already-scored result after confirmation', async () => {
    const onClearResult = vi.fn();

    render(
      <EntryPanel
        entry={makeEntry({
          isScored: true,
          result: {
            qualification: 'Not Qualified',
            time: 0,
            faults: 0,
            reason: 'Incorrect Call',
          },
        })}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        onClearResult={onClearResult}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /clear result/i }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Clear the saved result for Buddy?')).toBeInTheDocument();
    expect(onClearResult).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: /clear result/i }));

    expect(onClearResult).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText(/reason/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
  });

  it('Save & Next calls onSaveAndNext with result, timeDigits, faults', async () => {
    const onSaveAndNext = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={vi.fn()}
        onSaveAndNext={onSaveAndNext}
        onClose={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^Q$/i }));
    await userEvent.click(screen.getByRole('button', { name: /save & next/i }));
    expect(onSaveAndNext).toHaveBeenCalledWith('Q', expect.any(String), 0, undefined);
  });

  it('hides Save & Next when no other dog is left to score (MYK9-2854)', async () => {
    const onSave = vi.fn();
    render(
      <EntryPanel
        entry={makeEntry()}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={onSave}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
        hasNext={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^Q$/i }));
    expect(screen.queryByRole('button', { name: /save & next/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(onSave).toHaveBeenCalledWith('Q', expect.any(String), 0, undefined);
  });

  describe('search time entry', () => {
    const renderQ = (props: Partial<React.ComponentProps<typeof EntryPanel>> = {}) => {
      const onSave = vi.fn();
      render(
        <EntryPanel
          entry={makeEntry()}
          settings={{ preFill: 'Q', timeRecordMode: 'q-only' }}
          onSave={onSave}
          onSaveAndNext={vi.fn()}
          onClose={vi.fn()}
          isSaving={false}
          {...props}
        />
      );
      return { onSave, input: screen.getByLabelText(/search time/i) as HTMLInputElement };
    };

    it('tells the person eight digits do not fit, and cannot save them as 52 minutes', async () => {
      const { onSave, input } = renderQ();
      await userEvent.type(input, '52105210');
      expect(screen.getByRole('alert')).toHaveTextContent(/too many digits/i);
      expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('shows what a typed 125 means before it is saved, and saves 1.25 seconds', async () => {
      const { onSave, input } = renderQ();
      await userEvent.type(input, '125');
      expect(screen.getByTestId('duration-preview')).toHaveTextContent('= 0:01.25');
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('Q', '0:01.25', 0, undefined);
      expect(digitsToSeconds('0:01.25')).toBe(1.25);
    });

    it('drops unreadable time text when the result changes and the field is hidden', async () => {
      const { onSave, input } = renderQ();
      await userEvent.type(input, '19945');
      await userEvent.click(screen.getByRole('button', { name: /^ABS$/i }));
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('ABS', '', 0, undefined);
    });

    it('flags 99 seconds and saves nothing until the person picks a reading', async () => {
      const { onSave, input } = renderQ();
      await userEvent.type(input, '19945');
      expect(screen.getByRole('alert')).toHaveTextContent('99 seconds is 2:39.45');
      expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
      await userEvent.click(screen.getByRole('button', { name: 'Use 2:39.45' }));
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('Q', '2:39.45', 0, undefined);
    });

    it('select-all then typing over a loaded 1:23.45 saves 1:30.00', async () => {
      const { onSave, input } = renderQ({
        entry: makeEntry({
          isScored: true,
          result: { time: 83450, faults: 0, qualification: 'Qualified' },
        }),
      });
      await userEvent.tripleClick(input);
      await userEvent.keyboard('13000');
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('Q', '1:30.00', 0, undefined);
      expect(digitsToSeconds('13000')).toBe(90);
    });

    // MYK9-3716: the server refuses these, so the desk must not show them as saved.
    const limit180 = { required: true, maxTimeSeconds: 180 };

    it('refuses a Q over the class time limit, as the ringside sheet does', async () => {
      const { onSave, input } = renderQ({ timeRule: limit180 });
      await userEvent.type(input, '30001');
      expect(screen.getByRole('alert')).toHaveTextContent(
        '3:00.01 is over the 3:00 limit. Fix the time, or choose NQ.'
      );
      expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('allows a Q at the limit', async () => {
      const { input } = renderQ({ timeRule: limit180 });
      await userEvent.type(input, '30000');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
    });

    it('refuses a Q with no time in a timed class', () => {
      renderQ({ timeRule: { required: true } });
      expect(screen.getByRole('alert')).toHaveTextContent('Add a time to save a Qualified');
      expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
    });

    it('leaves an untimed class alone', () => {
      renderQ({ timeRule: { required: false } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
    });

    it('lets an over-limit time be saved as NQ', async () => {
      const { onSave, input } = renderQ({ timeRule: limit180 });
      await userEvent.type(input, '30001');
      await userEvent.click(screen.getByRole('button', { name: /^NQ$/i }));
      await userEvent.selectOptions(screen.getByRole('combobox'), 'Max Time');
      expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('NQ', '3:00.01', 0, 'Max Time');
    });

    const ukc = { required: true, faultLimit: { max: 1, registry: 'UKC' } };

    it('refuses a Q over the fault limit, as the ringside sheet does', async () => {
      const { onSave, input } = renderQ({ timeRule: ukc });
      await userEvent.type(input, '10000');
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        '2 faults is over the UKC limit of 1. Remove a fault, or choose NQ.'
      );
      expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /save & next/i })).toBeDisabled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('saves those faults as NQ', async () => {
      const { onSave } = renderQ({ timeRule: ukc });
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      await userEvent.click(screen.getByRole('button', { name: /^NQ$/i }));
      await userEvent.selectOptions(screen.getByRole('combobox'), 'Incorrect Call');
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
      expect(onSave).toHaveBeenCalledWith('NQ', '', 2, 'Incorrect Call');
    });
  });

  // MYK9-3761: an open panel must not save its old values over a score that arrived since.
  describe('when the saved score changes while the panel is open', () => {
    const scored = (time: number) =>
      makeEntry({
        isScored: true,
        status: 'scored',
        result: { time, faults: 0, qualification: 'Qualified' },
      });
    const panel = (entry: ScoringEntry, onSave = vi.fn(), revision = 0, writing = false) => (
      <EntryPanel
        writes={{ revision, writing }}
        onClearResult={vi.fn()}
        entry={entry}
        settings={DEFAULT_SESSION_SETTINGS}
        onSave={onSave}
        onSaveAndNext={vi.fn()}
        onClose={vi.fn()}
        isSaving={false}
      />
    );

    it('shows the newer score when nothing was typed', () => {
      const { rerender } = render(panel(scored(20000)));
      rerender(panel(scored(30000)));
      expect(screen.getByRole('textbox')).toHaveValue('0:30.00');
      expect(screen.getByRole('status')).toHaveTextContent(/changed on another device/i);
    });

    it('holds Save until the person chooses, when something was typed', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      const { rerender } = render(panel(scored(20000), onSave));
      await user.click(screen.getByRole('button', { name: '+' }));
      rerender(panel(scored(30000), onSave));
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Keep what I typed' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSave).toHaveBeenCalledWith('Q', '0:20.00', 1, undefined);
    });

    it('can take the newer score over what was typed', async () => {
      const user = userEvent.setup();
      const { rerender } = render(panel(scored(20000)));
      await user.click(screen.getByRole('button', { name: '+' }));
      rerender(panel(scored(30000)));
      await user.click(screen.getByRole('button', { name: 'Show the newer score' }));
      expect(screen.getByRole('textbox')).toHaveValue('0:30.00');
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it('says nothing while the page writes, and takes the saved row when it lands', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      const { rerender } = render(panel(scored(20000), onSave));
      await user.click(screen.getByRole('button', { name: '+' }));
      rerender(panel(scored(30000), onSave, 0, true));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      rerender(panel(scored(30000), onSave, 1));
      expect(screen.getByRole('textbox')).toHaveValue('0:30.00');
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it('notices a correction that leaves result, time and faults alone', async () => {
      const user = userEvent.setup();
      const stamped = (scoreStamp: string) => ({ ...scored(20000), scoreStamp });
      const { rerender } = render(panel(stamped('one find')));
      await user.click(screen.getByRole('button', { name: '+' }));
      rerender(panel(stamped('two finds')));
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('cannot clear the newer score while the choice is open', async () => {
      const user = userEvent.setup();
      const { rerender } = render(panel(scored(20000)));
      await user.click(screen.getByRole('button', { name: '+' }));
      rerender(panel(scored(30000)));
      expect(screen.getByRole('button', { name: 'Clear result' })).toBeDisabled();
    });

    it('drops the refilled notice once the person edits', async () => {
      const user = userEvent.setup();
      const { rerender } = render(panel(scored(20000)));
      rerender(panel(scored(30000)));
      await user.click(screen.getByRole('button', { name: '+' }));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });
});
