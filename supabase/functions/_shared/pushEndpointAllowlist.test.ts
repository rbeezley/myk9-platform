// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { isAllowedPushEndpoint } from './pushEndpointAllowlist.ts';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://web.push.apple.com/QGm1abc',
    'https://api.push.apple.com/3/device/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYAAA',
    'HTTPS://FCM.GOOGLEAPIS.COM/fcm/send/upper',
  ])('accepts a browser push service endpoint: %s', endpoint => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    { label: 'plain http', endpoint: 'http://fcm.googleapis.com/fcm/send/abc' },
    { label: 'another host', endpoint: 'https://push.example.test/abc' },
    { label: 'an internal address', endpoint: 'https://127.0.0.1/abc' },
    { label: 'a look-alike suffix', endpoint: 'https://fcm.googleapis.com.evil.test/abc' },
    { label: 'a bare wildcard parent', endpoint: 'https://push.services.mozilla.com/abc' },
    { label: 'userinfo before an allowed host', endpoint: 'https://user@fcm.googleapis.com/abc' },
    { label: 'an allowed host as userinfo', endpoint: 'https://fcm.googleapis.com@evil.test/abc' },
    { label: 'a port', endpoint: 'https://fcm.googleapis.com:8443/fcm/send/abc' },
    {
      label: 'a look-alike with the allowed host as a prefix',
      endpoint: 'https://fcm.googleapis.com.evil.com/abc',
    },
    {
      label: 'a look-alike with a homoglyph (IDN)',
      endpoint: 'https://fcm.googleapis.com/abc'.replace('o', '\u043e'),
    },
    { label: 'plain http on an allowed host', endpoint: 'http://web.push.apple.com/abc' },
    { label: 'an allowed host with a trailing dot', endpoint: 'https://fcm.googleapis.com./abc' },
    { label: 'not a URL', endpoint: 'fcm.googleapis.com/abc' },
    { label: 'empty', endpoint: '' },
  ])('refuses $label', ({ endpoint }) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
  });
});
