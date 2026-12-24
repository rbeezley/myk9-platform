// @vitest-environment node
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import ogShow from './og-show';
import ogShowImage from './og-show-image';

const image = vi.hoisted(() => ({ element: null as unknown }));
vi.mock('@vercel/og', () => ({
  ImageResponse: class {
    constructor(element: unknown) {
      image.element = element;
    }
  },
}));

const SHOW_ID = '11111111-1111-4111-8111-111111111111';

// PostgREST returns these timestamptz columns at midnight UTC of the calendar day.
function stubShow(dates: {
  status?: string;
  start_date: string;
  end_date: string;
  entry_close_date: string | null;
}) {
  const show = {
    id: SHOW_ID,
    name: 'Heartland Trial',
    organization: 'ASCA',
    location: 'Topeka, KS',
    status: 'published',
    clubs: { name: 'Heartland Club' },
    ...dates,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.includes('/trials?') ? [] : [show]),
    }))
  );
}

async function sharedPageHtml(): Promise<string> {
  let body = '';
  const res = {
    status: () => res,
    setHeader: () => res,
    send: (value: string) => {
      body = value;
      return res;
    },
  };
  await ogShow(
    { query: { id: SHOW_ID } } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return body;
}

async function sharedImageMarkup(): Promise<string> {
  await ogShowImage(new Request(`https://myk9show.com/api/og-show-image?id=${SHOW_ID}`));
  return renderToStaticMarkup(image.element as ReactElement);
}

describe('shared show link previews', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    image.element = null;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('names a two-day show by its own dates', async () => {
    stubShow({
      start_date: '2027-02-13T00:00:00+00:00',
      end_date: '2027-02-14T00:00:00+00:00',
      entry_close_date: '2027-01-30T00:00:00+00:00',
    });

    const html = await sharedPageHtml();
    expect(html).toContain('<title>Heartland Trial — February 13–14, 2027</title>');
    expect(html).toContain('Entries close January 30');
    expect(html).not.toContain('Invalid Date');

    const markup = await sharedImageMarkup();
    expect(markup).toContain('February 13–14, 2027');
    expect(markup).toContain('Entries close January 30');
    expect(markup).not.toContain('Invalid Date');
  });

  it('shows one date for a one-day show', async () => {
    stubShow({
      start_date: '2027-02-13T00:00:00+00:00',
      end_date: '2027-02-13T00:00:00+00:00',
      entry_close_date: '2027-01-30T00:00:00+00:00',
    });

    expect(await sharedPageHtml()).toContain('<title>Heartland Trial — February 13, 2027</title>');
    expect(await sharedImageMarkup()).toContain('February 13, 2027');
  });

  const dates = {
    start_date: '2027-02-13T00:00:00+00:00',
    end_date: '2027-02-13T00:00:00+00:00',
    entry_close_date: '2027-01-30T00:00:00+00:00',
  };

  it('still gives the close date late on the closing day in the US', async () => {
    // Jan 31 in UTC, still Jan 30 everywhere in the US.
    vi.setSystemTime(new Date('2027-01-31T06:00:00Z'));
    stubShow(dates);

    expect(await sharedPageHtml()).toContain('Entries close January 30');
    expect(await sharedImageMarkup()).toContain('Entries close January 30');
  });

  it('says entries are closed once the closing day is over', async () => {
    vi.setSystemTime(new Date('2027-01-31T18:00:00Z'));
    stubShow(dates);

    expect(await sharedPageHtml()).toContain('Entries closed');
    const markup = await sharedImageMarkup();
    expect(markup).toContain('Heartland Trial');
    expect(markup).not.toContain('Entries close');
  });

  it('says the entry dates are not set when there is no close date', async () => {
    stubShow({ ...dates, entry_close_date: null });

    expect(await sharedPageHtml()).toContain('Entry dates TBA');
    const markup = await sharedImageMarkup();
    expect(markup).toContain('Heartland Trial');
    expect(markup).not.toContain('Entries close');
  });

  it('gives the close date for an upcoming show too', async () => {
    stubShow({ ...dates, status: 'upcoming' });

    expect(await sharedPageHtml()).toContain('Entries close January 30');
    expect(await sharedImageMarkup()).toContain('Entries close January 30');
  });
});
