import { WIZARD_STEP } from '@/store/wizardSteps';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import ShowCreationWizardPage from '../ShowCreationWizardPage';

// Page-level pins for steps 2 (Trial Configuration) and 3 (Classes): a failed Next puts each
// error beside its own field, marks the control invalid, focuses the first failing control,
// speaks one sentence in the live region, and each callout clears once its field is fixed.
// Step 1 is covered in ShowCreationWizardPage.validationFeedback.test.tsx.

// These tests are about the wizard itself; draft ownership is ShowCreationWizardPage.draftOwner.
vi.mock('@/pages/secretary/ShowCreationWizard/useOwnedWizardDraft', () => ({
  useOwnedWizardDraft: () => true,
}));

vi.mock('@/pages/secretary/ShowCreationWizard/useShowCreationWizardActions', () => ({
  useShowCreationWizardActions: () => ({ handleCreateShow: vi.fn(), handleSaveProgress: vi.fn() }),
}));
vi.mock('@/hooks/useTemplates', () => ({
  useTemplates: () => ({ templates: [], isLoading: false, isInitialized: true }),
}));
vi.mock('qrcode.react', () => ({ QRCodeSVG: () => <svg data-testid="qr-code" /> }));
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual('react-router-dom')),
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams()],
}));

const initial = useWizardStore.getState();
const restoreStore = () =>
  useWizardStore.setState({
    show: initial.show,
    trials: [],
    currentStep: 0,
    completedSteps: initial.completedSteps,
  });

const validShow = {
  name: 'Spring Trial',
  organization: 'AKC',
  startDate: '2026-11-07T12:00:00.000Z',
  endDate: '2026-11-08T12:00:00.000Z',
  location: 'Austin, TX',
  clubId: 'club-1',
  officials: { chairman: ['p1'], secretary: ['p2'], steward: [] },
};

const klass = {
  templateId: 'tmpl-akc',
  customizations: {
    className: 'Container Novice A',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    displayOrder: 1,
    fieldOverrides: {},
  },
};

const trial = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  nameOverride: name,
  trialDate: '2026-11-07',
  startTimeDraft: '9:00 AM',
  eventNumber: '2026101',
  trialType: 'Scent Work',
  classes: [],
  ...over,
});

function startAt(step: number, trials: ReturnType<typeof trial>[]) {
  useWizardStore.setState({ show: { ...initial.show, ...validShow }, trials, currentStep: step });
}

const region = () => screen.getByTestId('wizard-failed-next-status');
const next = () => screen.getByRole('button', { name: /next/i });

describe('ShowCreationWizardPage: failed Next on steps 2 and 3', () => {
  beforeEach(() => {
    restoreStore();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    restoreStore();
    vi.restoreAllMocks();
  });

  it('step 2: two callouts, first one focused, each cleared alone; no event number needed', async () => {
    startAt(WIZARD_STEP.TRIALS, [
      trial('t1', 'Saturday', { trialType: undefined, trialDate: '', eventNumber: '' }),
    ]);
    const { user } = render(<ShowCreationWizardPage />);
    await user.click(next());

    const dateCallout = await screen.findByText('Please select a trial date');
    const typeCallout = screen.getByText('Please select a trial type');
    const dateControl = document.getElementById('trial-t1-dateTime')!;
    const typeControl = screen.getByRole('combobox', { name: /trial type/i });
    expect(dateControl.closest('[data-testid="trial-date-field"]')).toContainElement(dateCallout);
    expect(typeControl.parentElement).toContainElement(typeCallout);
    expect(dateControl).toHaveAttribute('aria-invalid', 'true');
    expect(dateControl).toHaveAttribute('aria-describedby', 'trial-t1-dateTime-error');
    expect(typeControl).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: /event number/i })).not.toHaveAttribute(
      'aria-invalid',
      'true'
    );
    // The trial type sits above the date in the card, so it is the first failing control.
    await waitFor(() => expect(typeControl).toHaveFocus());
    await waitFor(() =>
      expect(region()).toHaveTextContent(
        /^2 items need attention\. Please select a type for Saturday/
      )
    );
    expect(useWizardStore.getState().currentStep).toBe(WIZARD_STEP.TRIALS);

    act(() => useWizardStore.getState().updateTrial('t1', { trialType: 'Scent Work' }));
    await waitFor(() =>
      expect(screen.queryByText('Please select a trial type')).not.toBeInTheDocument()
    );
    expect(typeControl).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Please select a trial date')).toBeInTheDocument();
    expect(dateControl).toHaveAttribute('aria-invalid', 'true');
  });

  it('step 3: the empty trial is flagged on its own tab, focused, announced, then cleared', async () => {
    startAt(WIZARD_STEP.CLASSES, [
      trial('a', 'Saturday', { classes: [klass] }),
      trial('b', 'Sunday'),
    ]);
    const { user } = render(<ShowCreationWizardPage />);
    await user.click(next());

    const callout = await screen.findByText('Sunday needs at least one class');
    const sundayTab = screen.getByRole('tab', { name: /sunday/i });
    const saturdayTab = screen.getByRole('tab', { name: /saturday/i });
    expect(sundayTab).toHaveAttribute('aria-invalid', 'true');
    expect(sundayTab).toHaveAttribute('aria-describedby', 'class-trial-b-error');
    expect(saturdayTab).not.toHaveAttribute('aria-invalid', 'true');
    // Under ITS tab: same column index in the shared grid.
    const cells = Array.from(screen.getByTestId('trial-callout-row').children);
    const tabs = screen.getAllByRole('tab');
    expect(cells.findIndex(cell => cell.contains(callout))).toBe(tabs.indexOf(sundayTab));
    await waitFor(() => expect(sundayTab).toHaveFocus());
    await waitFor(() =>
      expect(region()).toHaveTextContent('1 item needs attention. Sunday needs at least one class')
    );
    expect(useWizardStore.getState().currentStep).toBe(WIZARD_STEP.CLASSES);

    await act(async () => {
      useWizardStore.getState().updateTrial('b', { classes: [klass] as never });
    });
    await waitFor(() =>
      expect(screen.queryByText('Sunday needs at least one class')).not.toBeInTheDocument()
    );
    expect(sundayTab).not.toHaveAttribute('aria-invalid', 'true');
  });
});
