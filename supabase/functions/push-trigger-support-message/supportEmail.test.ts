// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { supportEmailHtml } from './supportEmail';

describe('supportEmailHtml', () => {
  it('names the ticket subject, escaped', () => {
    const html = supportEmailHtml({
      name: 'Pat',
      senderName: 'Support',
      subject: 'Refund <b>help</b> & "more"',
      preview: 'We looked into it.',
      url: 'https://example.com/support?ticketId=1',
    });
    expect(html).toContain(
      'Support replied to <strong>Refund &lt;b&gt;help&lt;/b&gt; &amp; &quot;more&quot;</strong>:'
    );
    expect(html).not.toContain('<b>help</b>');
    expect(html).toContain('Open ticket');
  });
});
