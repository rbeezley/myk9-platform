import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { practiceSitePlugin } from '../../../vite-plugins/practiceSitePlugin';
import { PracticeSiteBanner } from './PracticeSiteBanner';

const heightVar = () => document.documentElement.style.getPropertyValue('--practice-banner-height');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('PracticeSiteBanner', () => {
  it('is absent from any build not marked as the practice site', () => {
    vi.stubEnv('VITE_SITE_ENV', '');
    render(<PracticeSiteBanner />);

    expect(screen.queryByText('Practice site.')).not.toBeInTheDocument();
    expect(heightVar()).toBe('');
  });

  it('says it is the practice site and reserves its height until it unmounts', () => {
    vi.stubEnv('VITE_SITE_ENV', 'practice');
    const { unmount } = render(<PracticeSiteBanner />);

    expect(screen.getByRole('note')).toHaveTextContent(
      'Practice site. The shows here are made up and no card is charged.'
    );
    expect(heightVar()).toBe('0px');

    unmount();
    expect(heightVar()).toBe('');
  });
});

describe('practiceSitePlugin', () => {
  const tagsFor = (env: Record<string, string>) => {
    const plugin = practiceSitePlugin();
    (plugin.configResolved as (config: unknown) => void)({ env });
    return (plugin.transformIndexHtml as () => unknown)();
  };

  it('keeps the practice site out of search, and only the practice site', () => {
    expect(tagsFor({ VITE_SITE_ENV: 'practice' })).toEqual([
      { tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head' },
    ]);
    expect(tagsFor({})).toEqual([]);
  });
});
