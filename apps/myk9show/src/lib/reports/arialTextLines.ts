/**
 * How many lines a text takes in a printed column, from Arial's own glyph widths.
 * For static report markup, where there is no rendered page to measure.
 */

/** Advance widths of characters 32 to 126, per 1000 units of font size. */
// prettier-ignore
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
// prettier-ignore
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
/** Accented letters count as their plain letter; anything else as a wide capital. */
const OTHER = 889;

export interface TextFace {
  size: number;
  bold?: boolean;
}

/** A stretch of text printed in one face. */
export type TextRun = readonly [text: string, face: TextFace];

function charWidth(char: string, { size, bold }: TextFace): number {
  const widths = bold ? BOLD : REGULAR;
  return ((widths[char.charCodeAt(0) - 32] ?? OTHER) * size) / 1000;
}

const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);

/**
 * Lines the runs take, set end to end, in a column `width` pixels wide, breaking
 * between words and inside a word too long for a line, as `overflow-wrap:
 * anywhere` does.
 */
export function textLines(runs: readonly TextRun[], width: number): number {
  // Each word is its characters' widths; it may carry on from one run into the next.
  const words: Array<{ space: number; chars: number[] }> = [{ space: 0, chars: [] }];
  for (const [text, face] of runs) {
    for (const char of text.normalize('NFD').replace(/\p{M}/gu, '')) {
      if (/\s/.test(char)) words.push({ space: charWidth(' ', face), chars: [] });
      else words.at(-1)!.chars.push(charWidth(char, face));
    }
  }
  let count = 1;
  let used = 0;
  for (const { space, chars } of words) {
    if (chars.length === 0) continue;
    const whole = sum(chars);
    if (used > 0 && used + space + whole <= width) {
      used += space + whole;
      continue;
    }
    if (used > 0) count += 1;
    used = 0;
    if (whole <= width) {
      used = whole;
      continue;
    }
    for (const next of chars) {
      if (used > 0 && used + next > width) {
        count += 1;
        used = 0;
      }
      used += next;
    }
  }
  return count;
}
