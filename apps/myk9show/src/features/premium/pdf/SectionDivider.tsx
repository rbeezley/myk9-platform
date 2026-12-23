import { View } from '@react-pdf/renderer';
import type { PremiumStyle } from '../../../types/premium-types';
import type { StyleTokens } from './pdfStyles';

interface Props {
  style: PremiumStyle;
  tokens: StyleTokens;
}

/** Per-style space or rule between sections. */
export function SectionDivider({ style, tokens }: Props) {
  // The Magazine, Monogram and Heritage headings carry their own rule, so their divider is only space.
  if (style === 'magazine' || style === 'monogram' || style === 'heritage') {
    return <View style={{ marginVertical: 8 }} />;
  }
  return (
    <View
      style={{
        borderBottomWidth: 1,
        borderBottomColor: tokens.accentColor,
        marginVertical: 16,
      }}
    />
  );
}
