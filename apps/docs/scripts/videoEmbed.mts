// A guide marks a how-to video with one plain Markdown line:
//
//   > **Watch:** [How to enter a show (1 min 24 s)](https://youtu.be/J2gw-w8I2gE)
//
// That line reads as an ordinary link in the repo, on GitHub and in the copy AskQ answers
// from. On the help site it becomes the player, with the link kept underneath for anyone whose
// browser blocks the player. Any words after the link stay as the caption's note.
//
// A clip kept in this repo (docs/videos/, beside docs/screenshots/) is marked the same way, with a
// relative link to the file. It becomes a <video> player; the link under it points at the
// published file for anyone whose browser will not play it, and for the printed page:
//
//   > **Watch:** [Set up a show (1 min 18 s)](../videos/secretary-set-up-a-show.mp4)
//
// Only a youtu.be link, or a ../videos/<name>.mp4 link, on a "Watch…" line of its own is
// rewritten. Every other link is left exactly as written.

const WATCH_LINE =
  /^> \*\*(Watch[^*:\n]*):\*\* \[([^\]\n]+)\]\(https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})\)[ \t]*([^\n]*)$/gm;

const CLIP_LINE =
  /^> \*\*(Watch[^*:\n]*):\*\* \[([^\]\n]+)\]\(\.\.\/videos\/([a-z0-9-]+\.mp4)\)[ \t]*([^\n]*)$/gm;

/** Where the help site serves docs/videos (prepare-content.mjs copies them to /videos). */
export const HELP_SITE_ORIGIN = 'https://help.myk9show.com';

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The player's accessible name: the link text without its "(1 min 24 s)" length. */
const withoutLength = (text: string): string => text.replace(/\s*\([^)]*\)\s*$/, '');

const captionOf = (label: string, href: string, text: string, note: string): string =>
  [
    `${escapeHtml(label)}: <a href="${href}">${escapeHtml(text)}</a>`,
    note.trim() ? ` ${escapeHtml(note.trim())}` : '',
  ].join('');

export function embedGuideVideos(markdown: string): string {
  return markdown
    .replace(CLIP_LINE, (_line: string, label: string, text: string, file: string, note: string) =>
      [
        '<figure class="guide-video">',
        `<video src="/videos/${file}" title="${escapeHtml(withoutLength(text))}" controls preload="metadata" playsinline></video>`,
        `<figcaption>${captionOf(label, `${HELP_SITE_ORIGIN}/videos/${file}`, text, note)}</figcaption>`,
        '</figure>',
      ].join('\n')
    )
    .replace(WATCH_LINE, (_line: string, label: string, text: string, id: string, note: string) => {
      const caption = [
        `${escapeHtml(label)}: <a href="https://youtu.be/${id}">${escapeHtml(text)}</a>`,
        note.trim() ? ` ${escapeHtml(note.trim())}` : '',
      ].join('');
      return [
        '<figure class="guide-video">',
        `<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${escapeHtml(withoutLength(text))}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`,
        `<figcaption>${caption}</figcaption>`,
        '</figure>',
      ].join('\n');
    });
}
