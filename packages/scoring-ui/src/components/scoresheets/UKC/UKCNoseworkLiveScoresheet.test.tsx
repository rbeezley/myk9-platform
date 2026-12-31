import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { UKCNoseworkLiveScoresheet } from './UKCNoseworkLiveScoresheet';
import type { ScoresheetEntry, ScoresheetClassInfo, ResolvedClassRules } from '../../../types';

// Mock useStopwatch to avoid real timers in tests. `stopwatchState` lets a test
// put the clock mid-run, with the last painted `time` behind the exact value.
const stopwatchState = vi.hoisted(() => ({ isRunning: false, time: 0, exactMs: 0 }));
vi.mock('../../../hooks/useStopwatch', () => ({
  useStopwatch: () => ({
    time: stopwatchState.time,
    subscribeTime: () => () => undefined,
    getTimeMs: () => stopwatchState.time,
    isRunning: stopwatchState.isRunning,
    formatTime: (ms: number) => {
      const s = ms / 1000;
      return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
    },
    start: vi.fn(),
    pause: vi.fn(() => stopwatchState.exactMs),
    reset: vi.fn(),
    getRemainingTime: () => '3:00.00',
    getMaxTimeMs: () => 180000,
    getRemainingTimeMs: () => 180000,
    shouldShow30SecondWarning: () => false,
    isTimeExpired: () => false,
    getWarningMessage: () => null,
  }),
}));

vi.mock('../../../hooks/useElementTimer', () => ({
  useElementTimer: () => ({
    time: 0,
    subscribeTime: () => () => undefined,
    getTimeMs: () => 0,
    getMaxTimeMs: () => 180_000,
    isRunning: false,
    start: vi.fn(),
    stop: vi.fn(),
    resume: vi.fn(),
    reset: vi.fn(),
    formatTime: (ms: number) => {
      const s = ms / 1000;
      return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
    },
  }),
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  ArrowLeft: () => <span data-testid="icon-arrow-left" />,
}));

const defaultEntry: ScoresheetEntry = {
  id: '1',
  armband: 42,
  dogName: 'Pepper',
  handlerName: 'Alex Johnson',
  className: 'UKC Nosework',
  element: 'Container',
  level: 'Novice',
};

const defaultClassInfo: ScoresheetClassInfo = { element: 'Container', level: 'Novice' };

const singleRules: ResolvedClassRules = {
  areaCount: 1,
  timerMode: 'single',
  maxTimeSeconds: 120,
  hideCount: 1,
  hidesKnown: true,
  distractionCount: 0,
};

const dualRules: ResolvedClassRules = {
  areaCount: 2,
  timerMode: 'dual',
  maxTimeSeconds: 180,
  hideCount: 3,
  hidesKnown: false,
  distractionCount: 0,
};

const defaultProps = {
  entry: defaultEntry,
  classInfo: defaultClassInfo,
  rules: singleRules,
  onSubmit: vi.fn(),
  onBack: vi.fn(),
};

describe('UKCNoseworkLiveScoresheet', () => {
  afterEach(() => {
    Object.assign(stopwatchState, { isRunning: false, time: 0, exactMs: 0 });
  });

  it('Stop records the exact time pause returns, not the last painted frame', () => {
    // The display repaints every 100ms, so `time` can trail the real clock.
    Object.assign(stopwatchState, { isRunning: true, time: 83380, exactMs: 83470 });
    render(<UKCNoseworkLiveScoresheet {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));

    expect(screen.getByTestId('ukc-recorded-time')).toHaveValue('1:23.47');
  });

  it('renders entry info (dog name, armband, handler)', () => {
    render(<UKCNoseworkLiveScoresheet {...defaultProps} />);

    expect(screen.getByText('Pepper')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText(/Alex Johnson/)).toBeInTheDocument();
  });

  it('single timer: only search timer renders when rules.timerMode is single', () => {
    render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={singleRules} />);

    // Search timer display is present
    expect(screen.getByTestId('search-timer-display')).toBeInTheDocument();
    // Element timer row should NOT be present
    expect(screen.queryByTestId('element-timer-row')).not.toBeInTheDocument();
  });

  // MYK9-1086 (owner): pinned in the card corner, the old ring covered the element row's time
  // and Finish button. Dual mode carries the countdown inside that row; single mode puts it
  // under the clock in the timer card (MYK9-1501, now a bar: MYK9-3806).
  it('places the max-time bar in the element row in dual mode and in the timer card otherwise', () => {
    const { unmount } = render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={dualRules} />);
    const dualBars = screen.getAllByTestId('max-time-bar');
    expect(dualBars).toHaveLength(1);
    expect(screen.getByTestId('element-timer-row')).toContainElement(dualBars[0]!);
    unmount();

    render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={singleRules} />);
    const singleBars = screen.getAllByTestId('max-time-bar');
    expect(singleBars).toHaveLength(1);
    expect(screen.getByTestId('scoresheet-timer-card')).toContainElement(singleBars[0]!);
    expect(singleBars[0]!.getAttribute('class')).not.toContain('absolute');
  });

  it('dual timer: both search and element timer render when rules.timerMode is dual', () => {
    render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={dualRules} />);

    expect(screen.getByTestId('search-timer-display')).toBeInTheDocument();
    expect(screen.getByTestId('element-timer-row')).toBeInTheDocument();
  });

  // MYK9-3611: a Finish that appears from nowhere reflows the row and moves the
  // search button the judge just tapped.
  it("dual timer: holds Finish's place while the clocks are idle", () => {
    const { rerender } = render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={dualRules} />);

    const slot = screen.getByTestId('finish-slot');
    expect(slot).toBeEmptyDOMElement();
    // Reserved at the button's size, or the row still grows when Start is tapped.
    expect(slot).toHaveClass('h-11', 'w-20');

    // Running: Finish appears inside the slot, not beside it.
    stopwatchState.isRunning = true;
    rerender(<UKCNoseworkLiveScoresheet {...defaultProps} rules={dualRules} />);
    expect(slot).toContainElement(screen.getByRole('button', { name: 'Finish' }));
  });

  // MYK9-2068 (live check 2026-11-25): Correct reopened the sheet reading
  // "Element Time: 0:00.00" though the saved element time was 0:09.26.
  it('Correct this score shows the saved element time, not a zeroed clock', () => {
    const corrected: ScoresheetEntry = {
      ...defaultEntry,
      existingScore: {
        resultText: 'Q',
        searchTime: '0:30.00',
        areas: { 'area 1': '0:30.00 NOT FOUND INCORRECT' },
        areaTimes: ['0:30.00'],
        correctCount: 0,
        incorrectCount: 0,
        faultCount: 0,
        finishCallErrors: 0,
        points: 0,
        element: '0:09.26',
      },
    };
    render(<UKCNoseworkLiveScoresheet {...defaultProps} entry={corrected} rules={dualRules} />);

    expect(screen.getByTestId('element-timer-display')).toHaveTextContent('0:09.26');
  });

  it('a fresh dual-timer run shows the element clock', () => {
    render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={dualRules} />);

    expect(screen.getByTestId('element-timer-display')).toHaveTextContent('0:00.00');
  });

  // MYK9-1086 (owner): UKC Nosework is always one search area, and UKC judges
  // never record found/correct. A class record claiming 3 areas still gets one.
  it('shows one recorded time and no found/correct, even for a multi-area class record', () => {
    const threeAreaRules: ResolvedClassRules = { ...singleRules, areaCount: 3 };
    render(<UKCNoseworkLiveScoresheet {...defaultProps} rules={threeAreaRules} />);

    expect(screen.getAllByTestId('ukc-recorded-time')).toHaveLength(1);
    expect(screen.getByLabelText('Recorded time')).toBeInTheDocument();
    expect(screen.queryByLabelText(/found/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/correct$/i)).not.toBeInTheDocument();
  });

  it('saves no find counts and no FOUND/CORRECT words for a UKC score', async () => {
    const onSubmit = vi.fn();
    render(<UKCNoseworkLiveScoresheet {...defaultProps} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByTestId('ukc-recorded-time'), { target: { value: '1:12.48' } });
    fireEvent.click(screen.getByTestId('result-Q'));
    fireEvent.click(screen.getByTestId('submit-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('confirmation-dialog')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('confirm-submit-btn'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          resultText: 'Q',
          correctCount: 0,
          incorrectCount: 0,
          areas: { 'area 1': '1:12.48' },
          areaTimes: ['1:12.48'],
        })
      );
    });
  });

  it('result chips render (Q, NQ, ABS, EX)', () => {
    render(<UKCNoseworkLiveScoresheet {...defaultProps} />);

    expect(screen.getByTestId('result-Q')).toBeInTheDocument();
    expect(screen.getByTestId('result-NQ')).toBeInTheDocument();
    expect(screen.getByTestId('result-ABS')).toBeInTheDocument();
    expect(screen.getByTestId('result-EX')).toBeInTheDocument();
  });

  it('calls onSubmit with ScoreData when confirmed', async () => {
    const onSubmit = vi.fn();
    render(<UKCNoseworkLiveScoresheet {...defaultProps} onSubmit={onSubmit} />);

    // A Qualified needs a time (MYK9-2004): one tap on Use max time gives it one.
    fireEvent.click(screen.getByRole('button', { name: /use max time/i }));
    fireEvent.click(screen.getByTestId('result-Q'));
    fireEvent.click(screen.getByTestId('submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('confirmation-dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('confirm-submit-btn'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          resultText: 'Q',
        })
      );
    });
  });

  it('calls onBack when back button is clicked', () => {
    const onBack = vi.fn();
    render(<UKCNoseworkLiveScoresheet {...defaultProps} onBack={onBack} />);

    fireEvent.click(screen.getByRole('button', { name: 'Entries' }));
    expect(onBack).toHaveBeenCalled();
  });

  // MYK9-3847: the app passes the level from the class name, section included
  // ("Container Master B" reads as level "Master B").
  it.each(['Master A', 'Master B', 'Elite A', 'Elite B', 'Master', 'Elite'])(
    'shows the alert on a %s scoresheet',
    level => {
      render(
        <UKCNoseworkLiveScoresheet
          {...defaultProps}
          entry={{ ...defaultEntry, alertBehavior: 'Sits and looks at me' }}
          classInfo={{ element: 'Container', level }}
        />
      );

      expect(screen.getByTestId('scoresheet-alert')).toHaveTextContent(
        'Alert: Sits and looks at me'
      );
    }
  );

  it.each(['Novice A', 'Advanced B', 'Superior A'])('shows no alert on a %s scoresheet', level => {
    render(
      <UKCNoseworkLiveScoresheet
        {...defaultProps}
        entry={{ ...defaultEntry, alertBehavior: 'Sits and looks at me' }}
        classInfo={{ element: 'Container', level }}
      />
    );

    expect(screen.queryByTestId('scoresheet-alert')).not.toBeInTheDocument();
  });
});
