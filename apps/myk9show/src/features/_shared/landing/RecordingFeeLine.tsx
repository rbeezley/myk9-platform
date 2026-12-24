/**
 * MYK9-2044: the registry recording fee (AKC Scent Work Regulations Ch. 3 §15, "AKC recording
 * fee shall be stated"), printed on the public landing in the words the published premium PDF
 * prints. MYK9-3482: one line inside each style's entry information, under the entry fees, like
 * ServiceFeeLineInline; it inherits the host's colour and fonts.
 */
export function RecordingFeeLine({ statement }: { statement: string | null | undefined }) {
  if (!statement) return null;

  return (
    <p data-testid="landing-recording-fee" style={{ marginTop: '1.25em', color: 'currentColor' }}>
      {statement}
    </p>
  );
}
