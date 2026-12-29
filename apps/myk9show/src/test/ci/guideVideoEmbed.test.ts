// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
      '## Enter\n\n> **Watch:** [Enter a Show (3 min 29 s)](https://youtu.be/OYdbnxXp3iI)\n\nText.'
    );
    expect(html).toBe(
      [
        '## Enter',
        '',
        '<figure class="guide-video">',
        '<iframe src="https://www.youtube-nocookie.com/embed/OYdbnxXp3iI" title="Enter a Show" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>',
        '<figcaption>Watch: <a href="https://youtu.be/OYdbnxXp3iI">Enter a Show (3 min 29 s)</a></figcaption>',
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

  it('turns a clip kept in the repo into a video player with a link to the published file', () => {
    const html = embedGuideVideos(
      '> **Watch:** [Set up a show (1 min 18 s)](../videos/secretary-set-up-a-show.mp4) Four steps & a review.'
    );
    expect(html).toBe(
      [
        '<figure class="guide-video">',
        '<video src="/videos/secretary-set-up-a-show.mp4" title="Set up a show" controls preload="metadata" playsinline></video>',
        '<figcaption>Watch: <a href="https://help.myk9show.com/videos/secretary-set-up-a-show.mp4">Set up a show (1 min 18 s)</a> Four steps &amp; a review.</figcaption>',
        '</figure>',
      ].join('\n')
    );
  });

  it.each([
    ['a link in a sentence', 'See [the video](https://youtu.be/OYdbnxXp3iI) for more.'],
    ['a link that is not a video', '> **Watch:** [Guide](https://help.myk9show.com/guides)'],
    ['another kind of note', '> **Tip:** [Video](https://youtu.be/OYdbnxXp3iI)'],
    ['an id of the wrong length', '> **Watch:** [Video](https://youtu.be/short)'],
    ['a playlist', '[Playlist](https://www.youtube.com/playlist?list=PLf1-NSG71E4o)'],
    ['a Watch line inside a list', '- > **Watch:** [Video](https://youtu.be/OYdbnxXp3iI)'],
    ['a nested blockquote', '> > **Watch:** [Video](https://youtu.be/OYdbnxXp3iI)'],
    ['an http link', '> **Watch:** [Video](http://youtu.be/OYdbnxXp3iI)'],
    ['a clip link in a sentence', 'See [the clip](../videos/secretary-set-up-a-show.mp4).'],
    ['a clip outside docs/videos', '> **Watch:** [Clip](../screenshots/clip.mp4)'],
    ['a clip with a path in its name', '> **Watch:** [Clip](../videos/../x.mp4)'],
    ['a title holding a bracket', '> **Watch:** [Video [new]](https://youtu.be/OYdbnxXp3iI)'],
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
    ['exhibitor-guide.md', '## Section 1 — Find a Show', 'EC3A-p0fKKA'],
    ['exhibitor-guide.md', '## Section 5 — Track Your Entry', '0RPgyrJiI_E'],
    ['exhibitor-guide.md', '## Section 9 — Leave a Class: Withdraw or Pull', 'fw6e7EVlJgA'],
    ['exhibitor-guide.md', '## Section 3 — Add Your Dog', 'aJTnJVpCst4'],
    ['exhibitor-guide.md', '## Section 6 — See Your Place in the Run Order', 'rGb8WP-eKAU'],
    ['exhibitor-guide.md', '## Section 8 — View Your Results', 's0hyc3A2DsQ'],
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

  it.each([
    ['## What this guide covers', ['r0-2kpqiC1A']],
    ['## Section 2 — Create an Account', ['3N-LrhOH7A4', '7D1r3RwrYDM']],
    ['## Section 4 — Enter a Show', ['OYdbnxXp3iI', 'KOSBQGKS6go', 'EJcUHUFA2ds', '2nCfhMbN-vM']],
    ['## Section 10 — Payments and Receipts', ['qpgTOQX9S_I']],
  ] as const)('places the exhibitor videos in task order in %s', (heading, expected) => {
    const section = sectionOf(guide('exhibitor-guide.md'), heading);
    const html = embedGuideVideos(section);
    const videos = [...html.matchAll(/youtube-nocookie\.com\/embed\/([\w-]+)/g)].map(
      match => match[1]
    );
    expect(videos).toEqual(expected);
  });

  it.each([
    ['### Reset your password', '7D1r3RwrYDM'],
    ['### If you cannot select a class', 'KOSBQGKS6go'],
    ['### If you entered the wrong class', 'EJcUHUFA2ds'],
    ['### Waitlists are free', '2nCfhMbN-vM'],
  ])('keeps the support video beside its instructions in %s', (heading, id) => {
    const section = sectionOf(guide('exhibitor-guide.md'), heading).trimStart().split('\n### ')[0];
    expect(section).toContain(`youtu.be/${id}`);
    expect(embedGuideVideos(section).match(/<iframe /g)).toHaveLength(1);
  });

  // A video about show day cannot play at a ring with no internet, so its own Watch line says so.
  it.each([
    ['judge-steward-quickstart.md', 'p9M9B5H0MFs'],
    ['judge-steward-quickstart.md', 'CsHZN1TiX-A'],
    ['judge-steward-quickstart.md', '9Ye1rObsRRo'],
    ['exhibitor-guide.md', 'rGb8WP-eKAU'],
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
    ['exhibitor-guide.md', 'wgYrtroHLEA'],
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
    expect(print).toMatch(
      /\.guide-video iframe,\s*\.prose \.guide-video video \{\s*display: none;/
    );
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

// A clip kept in the repo (docs/videos) is published beside the guides, so a guide may only link a
// clip that exists, and a clip nobody links is dead weight in the repo.
describe('the guides link the clips kept in docs/videos', () => {
  const root = resolve(import.meta.dirname, '../../../../../docs');
  const guides = readdirSync(resolve(root, 'user-guides')).filter(name => name.endsWith('.md'));
  const linked = guides.flatMap(name =>
    [...guide(name).matchAll(/\]\(\.\.\/videos\/([^)]+)\)/g)].map(match => match[1])
  );

  // The caption sits in a raw HTML block, where Markdown is not parsed: a ** would print as is.
  it('keeps Markdown out of every embedded caption', () => {
    for (const name of guides) {
      for (const caption of embedGuideVideos(guide(name)).matchAll(
        /<figcaption>(.*)<\/figcaption>/g
      )) {
        expect(caption[1].replace(/<[^>]*>/g, ''), `${name}: ${caption[1]}`).not.toMatch(/[*`]/);
      }
    }
  });

  it('links only clips that exist', () => {
    for (const clip of linked) {
      expect(existsSync(resolve(root, 'videos', clip)), clip).toBe(true);
    }
  });

  it('keeps no clip that no guide links', () => {
    const kept = readdirSync(resolve(root, 'videos')).filter(name => name.endsWith('.mp4'));
    expect(kept.sort()).toEqual([...new Set(linked)].sort());
  });

  it.each([
    ['## 1 · Create a show, its trials, and its classes', 'secretary-set-up-a-show.mp4'],
    ['## 4 · Approve or accept online entries', 'secretary-approve-entries-and-run-order.mp4'],
    ['## 18 · Check dogs in', 'secretary-check-in-to-results.mp4'],
  ])('secretary-guide.md, "%s" embeds %s once', (heading, clip) => {
    const start = guide('secretary-guide.md').indexOf(`\n${heading}\n`);
    expect(start).toBeGreaterThan(-1);
    const markdown = guide('secretary-guide.md');
    const section = markdown.slice(start, markdown.indexOf('\n## ', start + 1));
    expect(embedGuideVideos(section).split(`src="/videos/${clip}"`)).toHaveLength(2);
  });
});
