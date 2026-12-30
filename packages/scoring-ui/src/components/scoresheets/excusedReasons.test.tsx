import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { ASCAScentDetectionLiveScoresheet } from './ASCA/ASCAScentDetectionLiveScoresheet';
import { UKCNoseworkLiveScoresheet } from './UKC/UKCNoseworkLiveScoresheet';
import { excusedReasonsFor, nqReasonButtonLabel, nqReasonsFor } from '../../utils/resultReasons';
import type { LiveScoresheetProps } from '../../types';
import type { ScoreData } from '../../types/scoreData';

// MYK9-2008: UKC and ASCA offer their own Excused reasons, start with none
// chosen and will not save an Excused until the judge picks one; a saved reason
// outside the list still shows as chosen.

function props(existingScore?: ScoreData): LiveScoresheetProps {
  return {
    entry: {
      id: '1',
      armband: 7,
      dogName: 'Rex',
      handlerName: 'Jane Smith',
      className: 'Class',
      element: 'Interior',
      level: 'Novice',
      ...(existingScore ? { existingScore } : {}),
    },
    classInfo: { element: 'Interior', level: 'Novice' },
    rules: {
      areaCount: 1,
      timerMode: 'single',
      maxTimeSeconds: 180,
      hideCount: 1,
      hidesKnown: true,
      distractionCount: 0,
    },
    onSubmit: vi.fn(),
    onBack: vi.fn(),
  };
}

const sheets: {
  name: string;
  Sheet: ComponentType<LiveScoresheetProps>;
  sport: 'UKC_NOSEWORK' | 'ASCA_SCENT_DETECTION';
  /** UKC picks a reason from a dropdown; ASCA from chips, as AKC does (MYK9-3806). */
  picker: 'select' | 'chips';
}[] = [
  {
    name: 'UKC Nosework',
    Sheet: UKCNoseworkLiveScoresheet,
    sport: 'UKC_NOSEWORK',
    picker: 'select',
  },
  {
    name: 'ASCA Scent Detection',
    Sheet: ASCAScentDetectionLiveScoresheet,
    sport: 'ASCA_SCENT_DETECTION',
    picker: 'chips',
  },
];

function savedScore(resultText: string, nonQualifyingReason: string): ScoreData {
  return {
    resultText,
    nonQualifyingReason,
    searchTime: '01:00.00',
    areas: {},
    areaTimes: ['01:00.00'],
    correctCount: 0,
    incorrectCount: 0,
    faultCount: 0,
    finishCallErrors: 0,
    points: 0,
  };
}

async function submit(onSubmit: LiveScoresheetProps['onSubmit']) {
  fireEvent.click(screen.getByTestId('submit-btn'));
  fireEvent.click(await screen.findByTestId('confirm-submit-btn'));
  await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  return (onSubmit as ReturnType<typeof vi.fn>).mock.calls[0][0];
}

type Picker = 'select' | 'chips';
type Kind = 'nq' | 'ex';

/** The reasons on screen, in order. */
function offered(picker: Picker, kind: Kind): string[] {
  if (picker === 'select') {
    return within(screen.getByTestId(`${kind}-reason-select`))
      .getAllByRole('option')
      .map(o => (o as HTMLOptionElement).value)
      .filter(Boolean);
  }
  return screen
    .getAllByRole('button')
    .filter(b => b.hasAttribute('aria-pressed'))
    .map(b => b.textContent ?? '');
}

/** The reason shown as chosen, or '' when none is. */
function chosen(picker: Picker, kind: Kind): string {
  if (picker === 'select') {
    return (screen.getByTestId(`${kind}-reason-select`) as HTMLSelectElement).value;
  }
  return screen.queryByRole('button', { pressed: true })?.textContent ?? '';
}

function pick(picker: Picker, kind: Kind, reason: string) {
  if (picker === 'select') {
    fireEvent.change(screen.getByTestId(`${kind}-reason-select`), { target: { value: reason } });
    return;
  }
  fireEvent.click(screen.getByRole('button', { name: reason }));
}

describe.each(sheets)('$name: Excused reasons', ({ Sheet, sport, picker }) => {
  it("offers the registry's own Excused reasons, with none chosen", () => {
    render(<Sheet {...props()} />);
    fireEvent.click(screen.getByTestId('result-EX'));
    expect(offered(picker, 'ex')).toEqual([...excusedReasonsFor(sport)]);
    expect(chosen(picker, 'ex')).toBe('');
    if (picker === 'select') {
      expect(screen.getByRole('option', { name: 'Choose a reason' })).toBeInTheDocument();
    }
  });

  it('will not save an Excused until the judge picks a reason', () => {
    const p = props();
    render(<Sheet {...p} />);
    fireEvent.click(screen.getByTestId('result-EX'));
    expect(screen.getByTestId('submit-btn')).toBeDisabled();
    pick(picker, 'ex', excusedReasonsFor(sport)[0]!);
    expect(screen.getByTestId('submit-btn')).toBeEnabled();
  });

  it('a saved Excused reason outside the list still shows and saves', async () => {
    const p = props(savedScore('EX', 'Excused'));
    render(<Sheet {...p} />);
    expect(chosen(picker, 'ex')).toBe('Excused');
    const data = await submit(p.onSubmit);
    expect([data.resultText, data.nonQualifyingReason]).toEqual(['EX', 'Excused']);
  });

  it('stores the reason the judge picks', async () => {
    const p = props();
    render(<Sheet {...p} />);
    fireEvent.click(screen.getByTestId('result-EX'));
    pick(picker, 'ex', 'Poor Sportsmanship');
    fireEvent.click(screen.getByTestId('result-EX'));
    const data = await submit(p.onSubmit);
    expect([data.resultText, data.nonQualifyingReason]).toEqual(['EX', 'Poor Sportsmanship']);
  });

  it("offers the registry's own NQ reasons, starting on Incorrect Call", () => {
    render(<Sheet {...props()} />);
    fireEvent.click(screen.getByTestId('result-NQ'));
    expect(offered(picker, 'nq')).toEqual(
      nqReasonsFor(sport).map(r => nqReasonButtonLabel(sport, r))
    );
    expect(chosen(picker, 'nq')).toBe('Incorrect Call');
  });

  // The button may be shorter than the reason; the saved words never are.
  it('saves the full NQ reason, whatever the button says', async () => {
    const p = props();
    render(<Sheet {...p} />);
    fireEvent.click(screen.getByTestId('result-NQ'));
    pick(picker, 'nq', picker === 'chips' ? 'No Point to Hide' : 'Missed Indication');
    const data = await submit(p.onSubmit);
    expect(data.nonQualifyingReason).toBe(
      picker === 'chips' ? "Couldn't Point to Hide" : 'Missed Indication'
    );
  });

  it('a saved NQ reason outside the list still shows as chosen', () => {
    render(<Sheet {...props(savedScore('NQ', 'Exceeded Max Time'))} />);
    expect(chosen(picker, 'nq')).toBe('Exceeded Max Time');
  });
});
