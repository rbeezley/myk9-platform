import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ExhibitorTabs } from '../ExhibitorTabs';

const tabs = [
  { id: 'schedule', label: 'Schedule' },
  { id: 'info', label: 'Show Info' },
];

const rect = (top: number) => ({ top }) as DOMRect;

/** `stripTop` below the block's own top means the page is scrolled and the strip is pinned. */
async function chooseShowInfo(stripTop: number, blockTop: number) {
  const onValueChange = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    return rect(this.hasAttribute('data-tab-layout') ? stripTop : blockTop);
  });
  render(
    <ExhibitorTabs tabs={tabs} value="schedule" onValueChange={onValueChange}>
      <div>panel</div>
    </ExhibitorTabs>
  );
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
});
