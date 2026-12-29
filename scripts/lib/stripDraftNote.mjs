/**
 * Removes the internal "do not publish" note a QA-draft guide carries. Every
 * other "Note" is customer text (the club-wide access warning is one) and stays.
 */
export function stripDraftNote(markdown) {
  return markdown.replace(/^>\s*\*\*Note:\*\*\s*This is a QA-draft[\s\S]*?\n\n/m, '');
}
