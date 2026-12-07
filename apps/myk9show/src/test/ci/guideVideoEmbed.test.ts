// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { embedGuideVideos } from '../../../../docs/scripts/videoEmbed.mts';

/**
 * A guide marks a how-to video with a plain "Watch:" line holding a youtu.be link (MYK9-2189).
 * The help site turns that line into the player; everywhere else it stays a link. These tests
 * hold the rewrite to exactly that line, and hold each guide's video to its own section.
 */
const guide = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../../../../../docs/user-guides', name), 'utf8');

describe('embedGuideVideos', () => {
  it('turns a Watch line into the player and keeps the link under it', () => {
    const html = embedGuideVideos(
      '## Enter\n\n> **Watch:** [How to enter a show (1 min 24 s)](https://youtu.be/J2gw-w8I2gE)\n\nText.'
    );
    expect(html).toBe(
      [
        '## Enter',
        '',
        '<figure class="guide-video">',
        '<iframe src="https://www.youtube-nocookie.com/embed/J2gw-w8I2gE" title="How to enter a show" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>',
        '<figcaption>Watch: <a href="https://youtu.be/J2gw-w8I2gE">How to enter a show (1 min 24 s)</a></figcaption>',
        '</figure>',
        '',
        'Text.',
      ].join('\n')
    );
  });

  it('keeps the words after the link as the caption note, escaped', () => {
    const html = embedGuideVideos(
      '> **Watch before show day:** [Score a dog](https://youtu.be/1d6sVXNVDak) Needs a signal & <5 min.'
    );
    expect(html).toContain(
      '<figcaption>Watch before show day: <a href="https://youtu.be/1d6sVXNVDak">Score a dog</a> Needs a signal &amp; &lt;5 min.</figcaption>'
    );
  });

  it.each([
    ['a link in a sentence', 'See [the video](https://youtu.be/J2gw-w8I2gE) for more.'],
    ['a link that is not a video', '> **Watch:** [Guide](https://help.myk9show.com/guides)'],
    ['another kind of note', '> **Tip:** [Video](https://youtu.be/J2gw-w8I2gE)'],
    ['an id of the wrong length', '> **Watch:** [Video](https://youtu.be/short)'],
    ['a playlist', '[Playlist](https://www.youtube.com/playlist?list=PLf1-NSG71E4o)'],
    ['a Watch line inside a list', '- > **Watch:** [Video](https://youtu.be/J2gw-w8I2gE)'],
    ['a nested blockquote', '> > **Watch:** [Video](https://youtu.be/J2gw-w8I2gE)'],
    ['an http link', '> **Watch:** [Video](http://youtu.be/J2gw-w8I2gE)'],
    ['a title holding a bracket', '> **Watch:** [Video [new]](https://youtu.be/J2gw-w8I2gE)'],
  ])('leaves %s as written', (_case, markdown) => {
    expect(embedGuideVideos(markdown)).toBe(markdown);
  });
});

describe('the guides carry each how-to video in its own section', () => {
  const sectionOf = (markdown: string, heading: string) => {
    const start = markdown.indexOf(`\n${heading}\n`);
    expect(start, `heading not found: ${heading}`).toBeGreaterThan(-1);
    const next = markdown.indexOf('\n## ', start + heading.length + 1);
    return markdown.slice(start, next === -1 ? undefined : next);
  };

  it.each([
    ['judge-steward-quickstart.md', '## See the run order', 'kIvEBQluTQY'],
    ['judge-steward-quickstart.md', '## When the internet drops', 'ObID-sB29v4'],
    ['secretary-guide.md', '## 1 · Create a show, its trials, and its classes', 'IAltmLZVG9A'],
    ['secretary-guide.md', '## 3 · Edit a show, or reassign a judge', '2Loklv39bVI'],
    ['secretary-guide.md', '## 11 · Set the run order', 'mKj5PIHfAmY'],
    ['secretary-guide.md', '## 18 · Check dogs in', 'mKj5PIHfAmY'],
    ['secretary-guide.md', '## 23 · Post results to exhibitors', '54jdeJxkvvI'],
    ['secretary-guide.md', '## 7 · Manage the waitlist', 'Lq2SBubcHnE'],
    ['secretary-guide.md', '## 8 · Handle pulls, withdrawals and refunds', '6CsxLHkM_xo'],
    ['secretary-guide.md', "## 19 · Change a dog's class", '40USxxUrKqw'],
    ['secretary-guide.md', '## 9 · Email your exhibitors', 'uyMa9jJRvGY'],
    ['secretary-guide.md', '## 12 · Print check-in sheets', 'oE4_EAOAz14'],
    ['secretary-guide.md', '## 13 · Print scoresheets', 'oE4_EAOAz14'],
    ['exhibitor-guide.md', '## Section 1 — Find a Show', 'zOYfTAR1ALM'],
    ['exhibitor-guide.md', '## Section 5 — Track Your Entry', 'pBGfCX3VTk4'],
    ['exhibitor-guide.md', '## Section 2 — Create an Account', 'pXJmCfBGYBo'],
    ['exhibitor-guide.md', '## Section 9 — Leave a Class: Withdraw or Pull', 'lqv1wwdIDmM'],
    ['exhibitor-guide.md', '## Section 3 — Add Your Dog', '3LBeFqQrNGg'],
    ['exhibitor-guide.md', '## Section 6 — See Your Place in the Run Order', 'fqcUTN1DS2I'],
    ['exhibitor-guide.md', '## Section 8 — View Your Results', 'QHuL0m1iJqw'],
    [
      'exhibitor-guide.md',
      '## Section 12 — Add a Club, Join One, or Ask for Secretary Access',
      'iDptdrYdkWk',
    ],
    ['club-admin-guide.md', '## Section 3 — Appoint a Show Secretary', 'BNQ7XEewrhw'],
    ['club-admin-guide.md', '## Section 1 — Club Profile Setup', 'EyuKI7pVhwQ'],
    ['club-admin-guide.md', '## Section 5 — Payout Timing and History', 'rVbhUuGNZTA'],
    ['club-admin-guide.md', '## Section 7 — Club Members', 'reReXPD9smM'],
    ['secretary-guide.md', '## 26 · Close out the show', 'U6u8_aCIte0'],
  ])('%s, "%s"', (file, heading, id) => {
    const html = embedGuideVideos(sectionOf(guide(file), heading));
    expect(html).toContain(`https://www.youtube-nocookie.com/embed/${id}`);
    expect(html.match(/<iframe /g)).toHaveLength(1);
  });

  // "Score a dog" holds four videos on purpose: scoring, then one under each subheading that
  // shows something different (an NQ, Absent, Excused or DQ; a class with several areas; fixing
  // a saved score), so each video sits beside what it shows.
  it('judge-steward-quickstart.md, "## Score a dog" holds the scoring video and one per subsection', () => {
    const section = sectionOf(guide('judge-steward-quickstart.md'), '## Score a dog');
    const html = embedGuideVideos(section);
    const ids = ['1d6sVXNVDak', 'CsHZN1TiX-A', '9Ye1rObsRRo', 'p9M9B5H0MFs'];
    for (const id of ids) {
      expect(html).toContain(`https://www.youtube-nocookie.com/embed/${id}`);
    }
    expect(html.match(/<iframe /g)).toHaveLength(ids.length);
    const subsection = (heading: string) => {
      const start = section.indexOf(heading);
      const next = section.indexOf('\n### ', start + 1);
      return section.slice(start, next === -1 ? undefined : next);
    };
    const own: [string, string][] = [
      ['### Record an NQ, Absent, Excused or DQ', 'CsHZN1TiX-A'],
      ['### Classes with more than one area', '9Ye1rObsRRo'],
      ['### Fix a score you already saved', 'p9M9B5H0MFs'],
    ];
    for (const [heading, id] of own) {
      const part = subsection(heading);
      expect(part).toContain(`youtu.be/${id}`);
      expect(part.match(/youtu\.be\//g)).toHaveLength(1);
    }
    expect(section.slice(0, section.indexOf('\n### '))).toContain('youtu.be/1d6sVXNVDak');
  });

  // "Enter a Show" holds two videos: entering, and joining a waitlist under its own subheading.
  it('exhibitor-guide.md, "## Section 4 — Enter a Show" holds the entry and waitlist videos', () => {
    const section = sectionOf(guide('exhibitor-guide.md'), '## Section 4 — Enter a Show');
    const split = section.indexOf('\n### Waitlists are free\n');
    expect(split).toBeGreaterThan(-1);
    const enter = section.slice(0, split);
    const waitlist = section.slice(split);
    expect(enter.match(/youtu\.be\//g)).toHaveLength(1);
    expect(enter).toContain('youtu.be/J2gw-w8I2gE');
    expect(waitlist.match(/youtu\.be\//g)).toHaveLength(1);
    expect(waitlist).toContain('youtu.be/0P69_JYFTTA');
    expect(embedGuideVideos(section).match(/<iframe /g)).toHaveLength(2);
  });

  // A video about show day cannot play at a ring with no internet, so its own Watch line says so.
  it.each([
    ['judge-steward-quickstart.md', 'p9M9B5H0MFs'],
    ['judge-steward-quickstart.md', 'CsHZN1TiX-A'],
    ['judge-steward-quickstart.md', '9Ye1rObsRRo'],
    ['exhibitor-guide.md', 'fqcUTN1DS2I'],
  ])('%s marks the %s video for before show day', (file, id) => {
    const line = guide(file)
      .split('\n')
      .find(l => l.includes(`youtu.be/${id}`));
    expect(line).toMatch(/^> \*\*Watch before show day:\*\*/);
    expect(line).toContain('The video needs an internet connection.');
  });

  // MYK9-2374: each role's overview video sits above its guide's first section.
  it.each([
    ['secretary-guide.md', 'BsFynPKdU7o'],
    ['judge-steward-quickstart.md', 'ArI51_l_2pg'],
    ['exhibitor-guide.md', 'oPArgY21hw4'],
    ['club-admin-guide.md', 'dW_Qd-ETZQg'],
  ])('%s opens with its overview video', (file, id) => {
    const markdown = guide(file);
    const top = markdown.slice(0, markdown.indexOf('\n## '));
    const html = embedGuideVideos(top);
    expect(html).toContain(`https://www.youtube-nocookie.com/embed/${id}`);
    expect(html.match(/<iframe /g)).toHaveLength(1);
    expect(markdown.split(`youtu.be/${id}`).length - 1).toBe(1);
  });

  it('prints the address in place of the player', () => {
    const css = readFileSync(
      resolve(import.meta.dirname, '../../../../docs/src/styles/global.css'),
      'utf8'
    );
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toMatch(/\.guide-video iframe \{\s*display: none;/);
    expect(print).toContain("content: ' (' attr(href) ')';");
  });

  // YouTube's newer playlist ids are short: PL plus 11 characters, not the older 34. Each of
  // these was opened signed out on 2026-11-18 and its page title is the playlist's name.
  it.each([
    ['judge-steward-quickstart.md', 'myK9Show - Judges and Stewards', 'PLNz_qO-RIZtg'],
    ['secretary-guide.md', 'myK9Show - Secretaries', 'PLPE_AEgvi2AU'],
    ['exhibitor-guide.md', 'myK9Show - Exhibitors', 'PLf1-NSG71E4o'],
    ['club-admin-guide.md', 'myK9Show - Clubs', 'PLaQC7JPEUmoE'],
  ])('%s links the "%s" playlist', (file, name, id) => {
    expect(sectionOf(guide(file), '## Still need help?')).toContain(
      `[${name}](https://www.youtube.com/playlist?list=${id})`
    );
  });

  it('tells a judge the scoring video is for before show day', () => {
    const section = sectionOf(guide('judge-steward-quickstart.md'), '## Score a dog');
    expect(section).toContain('**Watch before show day:**');
    expect(section).toContain(
      'The video needs an internet connection. Scoring at the ring does not.'
    );
  });
});
