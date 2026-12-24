import { createRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ArmbandLabelsReport } from '../ArmbandLabelsReport';
import type { ArmbandLabelEntry } from '@/lib/labels/armbandLabelTypes';

const readState = vi.hoisted(() => ({
  isError: false,
  usingCachedCopy: false,
  usingDeviceCopy: false,
  online: true,
}));

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => readState.online }));

vi.mock('@/hooks/queries/useArmbandLabelData', () => ({
  useArmbandLabelData: () => ({
    entries: [
      {
        id: '1',
        dogId: 'dog-1',
        trialId: 'trial-1',
        classId: 'class-1',
        calendarDay: '2025-06-11',
        armband: 101,
        callName: 'Storm',
        handler: 'Jane',
        trialDate: '6/11/2025',
        isDayOfShow: false,
      },
      {
        id: '2',
        dogId: 'dog-2',
        trialId: 'trial-1',
        classId: 'class-1',
        calendarDay: '2025-06-11',
        armband: 102,
        callName: 'Max',
        handler: 'Bob',
        trialDate: '6/11/2025',
        isDayOfShow: false,
      },
    ] as ArmbandLabelEntry[],
    wifiNetwork: null,
    wifiPassword: null,
    isLoading: false,
    isError: readState.isError,
    usingCachedCopy: readState.usingCachedCopy,
    usingDeviceCopy: readState.usingDeviceCopy,
  }),
}));

vi.mock('@/features/show-map/cockpit/useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({ data: [] }),
}));

vi.mock('@/hooks/useLabelPreferences', () => ({
  useLabelPreferences: () => [
    {
      templateId: '18262',
      contentConfig: {
        callName: true,
        trialDate: true,
        handlerName: false,
        clubLogo: false,
        showAccessCode: true,
        venueWifi: false,
      },
      skip: 0,
      pitchAdjustment: 0,
      offsetTop: 0,
      offsetLeft: 0,
    },
    vi.fn(),
  ],
}));

const passcodeState = vi.hoisted(() => ({
  code: 'eh2p9' as string | undefined,
  isReading: false,
}));

vi.mock('@/components/reports/useExhibitorPasscode', () => ({
  useExhibitorPasscode: () => passcodeState,
}));

describe('ArmbandLabelsReport', () => {
  const showScope = { kind: 'show' as const, showId: 'test-show-id' };

  it('prints the server passcode on every label (MYK9-3465)', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    const codes = screen.getAllByTestId('armband-label-show-code');
    expect(codes).toHaveLength(2);
    codes.forEach(line => expect(line).toHaveTextContent('Show code: eh2p9'));
  });

  it('prints no code line, and says why, when the passcode cannot be read (MYK9-3465)', () => {
    passcodeState.code = undefined;
    try {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      expect(screen.queryByTestId('armband-label-show-code')).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('these labels print without it');
    } finally {
      passcodeState.code = 'eh2p9';
    }
  });

  it('gives the print frame nothing while the passcode is still being read (MYK9-3465)', () => {
    passcodeState.isReading = true;
    passcodeState.code = undefined;
    try {
      const iframeRef = createRef<HTMLIFrameElement>();
      const onDescriptorChange = vi.fn();
      render(
        <>
          <iframe ref={iframeRef} title="Label Print" />
          <ArmbandLabelsReport
            showId="test-show-id"
            scope={showScope}
            iframeRef={iframeRef}
            onDescriptorChange={onDescriptorChange}
          />
        </>
      );
      expect(iframeRef.current?.contentDocument?.querySelectorAll('.label-cell')).toHaveLength(0);
      expect(onDescriptorChange).toHaveBeenLastCalledWith(null);
      // The screen does not wait: preview and count stay, and it says why Print is not ready.
      expect(screen.getAllByTestId('label-preview-cell').length).toBeGreaterThan(0);
      expect(screen.getByText(/2 labels on 1 page/)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Checking the show code');
    } finally {
      passcodeState.isReading = false;
      passcodeState.code = 'eh2p9';
    }
  });

  it('shows an error state, not an empty list or labels, when the entries read failed (MYK9-2739)', () => {
    readState.isError = true;
    try {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not check the latest entries, so labels cannot print right now.'
      );
      expect(screen.queryByTestId('label-preview-cell')).toBeNull();
      expect(screen.queryByText('No entries with armbands assigned for this show')).toBeNull();
    } finally {
      readState.isError = false;
    }
  });

  it('says the labels come from this device when offline, and keeps them printable (MYK9-3138)', () => {
    readState.online = false;
    readState.usingDeviceCopy = true;
    try {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      expect(screen.getByRole('status')).toHaveTextContent(
        "No internet. These labels come from this device's copy of the show's entries."
      );
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getAllByTestId('label-preview-cell').length).toBeGreaterThan(0);
    } finally {
      readState.online = true;
      readState.usingDeviceCopy = false;
    }
  });

  it('offline with no saved copy, names the missing copy instead of blaming the connection (MYK9-3138)', () => {
    readState.online = false;
    readState.isError = true;
    try {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        "No internet, and this device has no saved copy of the show's entries yet."
      );
      expect(screen.queryByTestId('label-preview-cell')).toBeNull();
    } finally {
      readState.online = true;
      readState.isError = false;
    }
  });

  it('keeps the labels and shows a notice when the check failed but a cached copy was used', () => {
    readState.usingCachedCopy = true;
    try {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      expect(screen.getByText(/Could not check for changes from other devices/)).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getAllByTestId('label-preview-cell').length).toBeGreaterThan(0);
    } finally {
      readState.usingCachedCopy = false;
    }
  });

  it('renders the preview on paper colours regardless of theme (MYK9-1722)', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    const cells = screen.getAllByTestId('label-preview-cell');
    expect(cells.length).toBeGreaterThan(0);
    for (const el of [...cells, screen.getByTestId('label-preview-page')]) {
      expect(el).toHaveStyle({ backgroundColor: '#fff', color: '#000' });
    }
  });

  it('renders the inline config panel', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    expect(screen.getByText(/Label Size/i)).toBeInTheDocument();
  });

  it('renders armband numbers from entries', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    expect(screen.getByText('101')).toBeInTheDocument();
    expect(screen.getByText('102')).toBeInTheDocument();
  });

  it('renders call names with default config', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    expect(screen.getByText('Storm')).toBeInTheDocument();
    expect(screen.getByText('Max')).toBeInTheDocument();
  });

  it('shows label count summary', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    expect(screen.getByText(/2 label/i)).toBeInTheDocument();
  });

  it('shows WiFi as not configured when no WiFi data', () => {
    render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
    expect(screen.getByText(/not configured/i)).toBeInTheDocument();
  });

  describe('mobile touch targets', () => {
    it('uses shadcn primitives, not raw native radio/checkbox inputs', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      // Base UI's Radio/Checkbox render accessible non-input controls (span /
      // button); the native <input> they keep for form integration is hidden
      // from the a11y tree. A raw native control would expose an <input> in the
      // a11y tree instead — so asserting "not INPUT" proves the shadcn
      // primitives are in use.
      const controls = [...screen.getAllByRole('radio'), ...screen.getAllByRole('checkbox')];
      expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
      for (const control of controls) {
        expect(control.tagName).not.toBe('INPUT');
      }
    });

    it('gives every radio and checkbox row a 44px-tall hit area', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      const controls = [...screen.getAllByRole('radio'), ...screen.getAllByRole('checkbox')];
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        const row = control.closest('label');
        expect(row).not.toBeNull();
        expect(row?.className).toContain('min-h-[44px]');
      }
    });
  });

  describe('specific-armband number input', () => {
    it('is not nested inside the checkbox label, so tapping it cannot toggle the checkbox', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);

      const specificCheckbox = screen.getByRole('checkbox', {
        name: /specific armbands/i,
      });
      // Reveal the number field.
      fireEvent.click(specificCheckbox);
      expect(specificCheckbox).toHaveAttribute('aria-checked', 'true');

      const numberInput = screen.getByLabelText('Armband numbers');
      const checkboxLabel = specificCheckbox.closest('label');
      expect(checkboxLabel).not.toBeNull();
      // The regression: the input must be a SIBLING of the label, never a
      // descendant — otherwise a tap on the field re-dispatches to the checkbox.
      expect(checkboxLabel?.contains(numberInput)).toBe(false);

      // And typing leaves the checkbox checked.
      fireEvent.change(numberInput, { target: { value: '42' } });
      expect(specificCheckbox).toHaveAttribute('aria-checked', 'true');
      expect(numberInput).toHaveValue('42');
    });

    it('prints a listed armband with Early and Day of Show unticked, and locks those boxes', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      const early = screen.getByRole('checkbox', { name: /early entries/i });
      const dayOf = screen.getByRole('checkbox', { name: /day of show entries/i });
      fireEvent.click(early);
      fireEvent.click(dayOf);
      expect(screen.queryByText('Storm')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('checkbox', { name: /specific armbands/i }));
      fireEvent.change(screen.getByLabelText('Armband numbers'), { target: { value: '101' } });
      expect(screen.getByText('Storm')).toBeInTheDocument();
      expect(screen.queryByText('Max')).not.toBeInTheDocument();
      expect(early).toHaveAttribute('aria-disabled', 'true');
      expect(dayOf).toHaveAttribute('aria-disabled', 'true');
      expect(
        screen.getByText('These armbands print whether or not Early or Day of Show is ticked.')
      ).toBeInTheDocument();
    });

    it('prints only the armbands listed, as numbers, lists or ranges', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      fireEvent.click(screen.getByRole('checkbox', { name: /specific armbands/i }));
      const field = screen.getByLabelText('Armband numbers');

      fireEvent.change(field, { target: { value: '102' } });
      expect(screen.queryByText('Storm')).not.toBeInTheDocument();
      expect(screen.getByText('Max')).toBeInTheDocument();

      fireEvent.change(field, { target: { value: '101, 102' } });
      expect(screen.getByText('Storm')).toBeInTheDocument();
      expect(screen.getByText('Max')).toBeInTheDocument();

      fireEvent.change(field, { target: { value: '100-101' } });
      expect(screen.getByText('Storm')).toBeInTheDocument();
      expect(screen.queryByText('Max')).not.toBeInTheDocument();
    });

    it('names text it cannot read and prints nothing for it', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      fireEvent.click(screen.getByRole('checkbox', { name: /specific armbands/i }));
      const field = screen.getByLabelText('Armband numbers');
      fireEvent.change(field, { target: { value: '101, abc' } });
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByText('"abc" is not an armband number or range.')).toBeInTheDocument();
      expect(screen.getByText('Fix the armband numbers above to see labels')).toBeInTheDocument();
      expect(screen.queryByText('Storm')).not.toBeInTheDocument();
      expect(screen.queryByText('Max')).not.toBeInTheDocument();
    });

    it('hides the number field and clears it when the checkbox is unchecked', () => {
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} />);
      const specificCheckbox = screen.getByRole('checkbox', {
        name: /specific armbands/i,
      });
      fireEvent.click(specificCheckbox);
      fireEvent.change(screen.getByLabelText('Armband numbers'), { target: { value: '101' } });
      fireEvent.click(specificCheckbox);
      expect(screen.queryByLabelText('Armband numbers')).not.toBeInTheDocument();
      fireEvent.click(specificCheckbox);
      expect(screen.getByLabelText('Armband numbers')).toHaveValue('');
    });
  });

  describe('empty-page iframe clearing', () => {
    it('clears the hidden iframe when filters produce zero label pages', async () => {
      const iframeRef = createRef<HTMLIFrameElement>();
      render(<iframe ref={iframeRef} />);
      render(<ArmbandLabelsReport showId="test-show-id" scope={showScope} iframeRef={iframeRef} />);

      // Sanity: with the default (unfiltered) entries, the iframe gets a sheet.
      await waitFor(() => {
        expect(iframeRef.current?.contentDocument?.body.innerHTML).toContain('label-sheet');
      });

      // Filter down to an armband number that matches no entry -> zero pages.
      const specificCheckbox = screen.getByRole('checkbox', {
        name: /specific armbands/i,
      });
      fireEvent.click(specificCheckbox);
      const numberInput = screen.getByLabelText('Armband numbers');
      fireEvent.change(numberInput, { target: { value: '999' } });

      await waitFor(() => {
        expect(iframeRef.current?.contentDocument?.body.innerHTML ?? '').not.toContain(
          'label-sheet'
        );
      });
    });
  });
});
