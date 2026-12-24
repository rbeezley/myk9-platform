/**
 * The look of one Needs your attention item, shared by balances and wait-list offers.
 *
 * @module MyEntriesPage/modules/attentionItemStyle
 */

/**
 * Version D (MYK9-3433, owner 2026-12-23): every item is white with an amber outline, lighter than
 * a filled panel, so Today stays the strongest thing on a show day. The first item keeps the
 * filled button, which is what marks it as the one to do first.
 */
export const ATTENTION_ITEM =
  'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/60 bg-card px-4 py-3';
