import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { onDemandOnline } from '../onDemandOnline';

const network = vi.hoisted(() => ({ online: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => network.online }));

function Hello({ name }: { name: string }) {
  return <p>Hello {name}</p>;
}

describe('onDemandOnline', () => {
  beforeEach(() => {
    network.online = true;
  });

  it('downloads and shows the section online', async () => {
    const Section = onDemandOnline('Hello', async () => Hello);
    render(<Section name="Laura" />);
    expect(await screen.findByText('Hello Laura')).toBeInTheDocument();
  });

  it('offline, shows nothing and does not ask for the code', () => {
    network.online = false;
    const load = vi.fn(async () => Hello);
    const Section = onDemandOnline('Hello', load);
    const { container } = render(<Section name="Laura" />);
    expect(container).toBeEmptyDOMElement();
    expect(load).not.toHaveBeenCalled();
  });

  it('once shown, stays mounted when the signal drops', async () => {
    const Section = onDemandOnline('Hello', async () => Hello);
    const { rerender } = render(<Section name="Laura" />);
    expect(await screen.findByText('Hello Laura')).toBeInTheDocument();
    network.online = false;
    rerender(<Section name="Laura" />);
    expect(screen.getByText('Hello Laura')).toBeInTheDocument();
  });

  it('a failed download shows nothing instead of breaking the page', async () => {
    const Section = onDemandOnline<{ name: string }>('Hello', () =>
      Promise.reject(new Error('Failed to fetch'))
    );
    render(
      <div>
        <p>Rest of the page</p>
        <Section name="Laura" />
      </div>
    );
    expect(await screen.findByText('Rest of the page')).toBeInTheDocument();
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });
    expect(screen.queryByText('Hello Laura')).not.toBeInTheDocument();
  });
});
