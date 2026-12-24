import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ExhibitorTabs } from '../ExhibitorTabs';

const tabs = [
  { id: 'schedule', label: 'Schedule' },
  { id: 'info', label: 'Show Info' },
];

const rect = (top: number) => ({ top }) as DOMRect;

/** `stripTop` below the block's own top means the page is scrolled and the strip is pinned. */
function placeStrip(stripTop: number, blockTop: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    return rect(this.hasAttribute('data-tab-layout') ? stripTop : blockTop);
  });
}

function renderTabs(initialRoute = '/shows/show-1?tab=schedule') {
  const onValueChange = vi.fn();
  render(
    <ExhibitorTabs tabs={tabs} value="schedule" onValueChange={onValueChange}>
      <div>panel</div>
    </ExhibitorTabs>,
    { initialRoute }
  );
  return onValueChange;
}

async function chooseShowInfo(stripTop: number, blockTop: number) {
  placeStrip(stripTop, blockTop);
  const onValueChange = renderTabs();
  await userEvent.setup().click(screen.getByRole('tab', { name: 'Show Info' }));
  expect(onValueChange).toHaveBeenCalledWith('info');
}

describe('ExhibitorTabs', () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    vi.restoreAllMocks();
    scrollIntoView.mockClear();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  it('starts the chosen tab at its top when the strip is pinned', async () => {
    await chooseShowInfo(48, -900);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  });

  it('leaves the page where it is while the tabs are still in place', async () => {
    await chooseShowInfo(300, 300);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('brings Classes into view for a link to them from further down', () => {
    placeStrip(48, -900);
    renderTabs('/shows/show-1?tab=schedule#classes');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  });

  it('does not move a freshly loaded page for that link', () => {
    placeStrip(300, 300);
    renderTabs('/shows/show-1?tab=schedule#classes');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
