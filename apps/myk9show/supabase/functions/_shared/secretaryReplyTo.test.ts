import { describe, expect, it } from 'vitest';
import { secretaryReplyTo } from './secretaryReplyTo.ts';

describe('secretaryReplyTo', () => {
  it('sets reply_to to the show secretary address, trimmed', () => {
    expect(secretaryReplyTo('  sec@club.org ')).toEqual({ reply_to: 'sec@club.org' });
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    'not-an-address',
    'a@b',
    'a@b.com, c@d.com',
    'Sec <a@b.com>',
  ])('sets nothing for %j', value => {
    expect(secretaryReplyTo(value)).toEqual({});
  });
});
