// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';

// MYK9-2950: error reports must not keep query or fragment values from the page
// or from failed requests, in either browser storage key.
const SECRET_PAGE = 'https://myk9show.test/shows/1?invite=SECRET-QUERY#access_token=SECRET-FRAG';

const stored = () =>
  `${localStorage.getItem('errorBoundaryLogs') ?? ''}${localStorage.getItem('myk9show_logs') ?? ''}`;

function Boom(): never {
  throw new Error('render failed at https://myk9show.test/x?token=SECRET-QUERY');
}

function ThrowString(): never {
  throw 'plain string thrown';
}

describe('error reports exclude query and fragment values', () => {
  const realFetch = window.fetch;

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/shows/1?invite=SECRET-QUERY#access_token=SECRET-FRAG');
  });

  afterEach(() => {
    window.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('render failure: ErrorBoundary storage drops the page query and fragment', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary context="test">
        <Boom />
      </ErrorBoundary>
    );
    const raw = localStorage.getItem('errorBoundaryLogs') ?? '';
    expect(raw).toContain('/shows/1');
    expect(raw).toContain('errorId');
    expect(raw).not.toContain('SECRET');
    expect(stored()).not.toContain('SECRET');
    expect(SECRET_PAGE).toContain('SECRET');
  });

  it('rejected fetch and non-OK response: log storage keeps status and method, not URL secrets', async () => {
    const { GlobalErrorHandler } = await import('./GlobalErrorHandler');
    const calls: Response[] = [new Response('no', { status: 500, statusText: 'Server Error' })];
    window.fetch = vi.fn().mockImplementation(async (input: string) => {
      if (input.includes('reject')) throw new TypeError('Failed to fetch');
      return calls[0];
    });
    GlobalErrorHandler.getInstance().initialize();

    await window.fetch('/rest/v1/entries?reject=1&token=SECRET-QUERY#SECRET-FRAG').catch(() => {});
    await window.fetch('https://api.test/rest/v1/entries?apikey=SECRET-QUERY', { method: 'POST' });

    const logs = JSON.parse(localStorage.getItem('myk9show_logs') ?? '[]') as Array<{
      metadata?: { requestUrl?: string; method?: string; statusCode?: number; url?: string };
    }>;
    const net = logs.filter(l => l.metadata?.requestUrl);
    expect(net.length).toBeGreaterThanOrEqual(2);
    expect(net.some(l => l.metadata?.statusCode === 500 && l.metadata?.method === 'POST')).toBe(
      true
    );
    expect(net.map(l => l.metadata?.requestUrl)).toContain('/rest/v1/entries');
    expect(stored()).not.toContain('SECRET');
  });

  it('a non-Error thrown during render still reaches the fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container } = render(
      <ErrorBoundary context="test">
        <ThrowString />
      </ErrorBoundary>
    );
    expect(container.textContent).not.toBe('');
    expect(localStorage.getItem('errorBoundaryLogs')).toContain('errorId');
  });
});
