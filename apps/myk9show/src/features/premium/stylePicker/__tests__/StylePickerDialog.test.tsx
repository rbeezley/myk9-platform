import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowStyleSaveError } from '@/features/premium/showStylePersistence';
import StylePickerDialog, { type StylePickerDialogProps } from '../StylePickerDialog';

const publish = vi.hoisted(() => vi.fn());
const online = vi.hoisted(() => ({ current: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => online.current }));

vi.mock('@/features/premium/usePremiumPublishControl', () => ({
  usePremiumPublishControl: () => ({
    run: publish,
    isBusy: false,
    publishFailed: false,
    failureMessage: '',
    action: { label: 'Publish changes', disabledReason: undefined },
  }),
}));
vi.mock('../StylePreview', () => ({
  StylePreview: ({ style }: { style: string }) => <div>previewing {style}</div>,
}));

function renderPicker(overrides: Partial<StylePickerDialogProps> = {}) {
  const props: StylePickerDialogProps = {
    onClose: vi.fn(),
    showName: 'Heartland Classic',
    showId: 'show-1',
    value: 'headline',
    published: 'headline',
    scentWork: true,
    mode: 'save',
    onChoose: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  const view = render(<StylePickerDialog {...props} />);
  const rerenderPicker = () => view.rerender(<StylePickerDialog {...props} />);
  return { props, rerenderPicker, ...view };
}

const focused = () => document.activeElement as HTMLElement;
const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('StylePickerDialog (MYK9-3405)', () => {
  beforeEach(() => {
    publish.mockReset();
    online.current = true;
  });

  it('offers all eight styles in the approved order, Field Guide recommended for scent work', () => {
    renderPicker();

    const items = screen.getAllByRole('listitem').map(item => item.textContent);
    expect(items).toHaveLength(8);
    expect(items[0]).toContain('Monogram');
    expect(items[0]).toContain('Default for new clubs');
    expect(items[1]).toContain('Field Guide');
    expect(items[1]).toContain('Recommended for scent work');
    expect(items[7]).toContain('Headline');
    expect(items[7]).toContain('Published');
    // Every style is free: nothing offers an upgrade.
    expect(screen.queryByText(/Premium access|entitlement|Upgrade/i)).not.toBeInTheDocument();
  });

  it('moves with the arrow keys from the focused card, not the selected one', async () => {
    const { user } = renderPicker();

    // Headline is selected; Tab can leave focus on another card.
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(focused()));
    card('Monogram').focus();
    await user.keyboard('{ArrowRight}');

    expect(card('Field Guide')).toHaveFocus();
    expect(screen.getByText('previewing fieldGuide')).toBeInTheDocument();
  });

  it('recommends nothing on a show without scent work', () => {
    renderPicker({ scentWork: false });
    expect(screen.queryByText('Recommended for scent work')).not.toBeInTheDocument();
  });

  it('warns before saving, saves the picked style, then offers to publish', async () => {
    const { props, user } = renderPicker();

    await user.click(card('Heritage'));
    expect(screen.getByText('Exhibitors currently see Headline.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(props.onChoose).toHaveBeenCalledWith('heritage');
    expect(await screen.findByText('Heritage is saved')).toBeInTheDocument();
    expect(publish).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Publish changes now' }));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalled();
  });

  it('leaves the published page alone on Publish later', async () => {
    const { props, user } = renderPicker();

    await user.click(card('Heritage'));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));
    await user.click(await screen.findByRole('button', { name: 'Publish later' }));

    expect(publish).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it('closes after saving a show that is not published', async () => {
    const { props, user } = renderPicker({ published: null });

    await user.click(card('Heritage'));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(props.onClose).toHaveBeenCalled();
    expect(screen.queryByText('Heritage is saved')).not.toBeInTheDocument();
  });

  it('hands the style to a form without publishing', async () => {
    const { props, user } = renderPicker({ mode: 'form', published: null });

    await user.click(card('Poster'));
    await user.click(screen.getByRole('button', { name: 'Use Poster' }));

    expect(props.onChoose).toHaveBeenCalledWith('poster');
    expect(props.onClose).toHaveBeenCalled();
  });

  it('does not offer to save while offline', async () => {
    online.current = false;
    const { user } = renderPicker();

    await user.click(card('Heritage'));

    expect(screen.getByRole('button', { name: 'Save Heritage' })).toBeDisabled();
    expect(screen.getByText('Reconnect to save a style.')).toBeInTheDocument();
  });

  it('does not claim nothing changed after an ambiguous save error', async () => {
    const { user } = renderPicker({
      onChoose: vi.fn().mockRejectedValue(new Error('server response was lost')),
    });

    await user.click(card('Heritage'));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not confirm whether the style was saved.'
    );
  });

  it('previews the chosen style before anything is saved, and Cancel saves nothing', async () => {
    const { props, user } = renderPicker();
    expect(screen.getByText('previewing headline')).toBeInTheDocument();

    await user.click(card('Heritage'));
    expect(screen.getByText('previewing heritage')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(props.onChoose).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it('offers to save again once reconnected', async () => {
    online.current = false;
    const { props, rerenderPicker, user } = renderPicker();
    await user.click(card('Heritage'));
    expect(screen.getByRole('button', { name: 'Save Heritage' })).toBeDisabled();

    online.current = true;
    rerenderPicker();
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(props.onChoose).toHaveBeenCalledWith('heritage');
  });

  it('holds the choice still while it is being saved', async () => {
    const { user } = renderPicker({ onChoose: vi.fn(() => new Promise<void>(() => {})) });

    await user.click(card('Heritage'));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(card('Poster')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
  });

  it('keeps the picker open and repeats the guidance when the save is refused', async () => {
    const message = 'Reconnect to save this style.';
    const { props, user } = renderPicker({
      onChoose: vi.fn().mockRejectedValue(new ShowStyleSaveError(message)),
    });

    await user.click(card('Heritage'));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
