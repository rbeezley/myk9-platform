import { Text, View } from '@react-pdf/renderer';
import type { ComponentProps } from 'react';

type Style = NonNullable<ComponentProps<typeof Text>['style']> & object;
import type { PremiumJudgeGrid } from '../premiumJudgeGrid';

interface Props {
  grid: PremiumJudgeGrid;
  /** The style's own body text; the grid takes its font, size and colour from it. */
  textStyle: Style;
  borderColor: string;
  /** 'lines' for a narrow column: one line per level instead of a table. */
  variant?: 'table' | 'lines';
}

/**
 * MYK9-3129: the judge grid every premium style prints under a trial's judges. Rows split across pages (each
 * row is its own unbreakable box, the table is not), so a grid never runs off the page.
 */
export function JudgeGridTable({ grid, textStyle, borderColor, variant = 'table' }: Props) {
  const cell = { ...textStyle, marginBottom: 0, paddingVertical: 2, paddingHorizontal: 3 };
  const bold = { ...cell, fontWeight: 700 as const };
  const rule = { borderBottomWidth: 0.5, borderBottomColor: borderColor };
  const showElement = (element: string, judges: string) => (judges ? `${element}: ${judges}` : '');

  return (
    <View style={{ marginTop: 4, marginBottom: 6 }}>
      {variant === 'table' && (
        <View style={{ flexDirection: 'row', ...rule }} wrap={false} minPresenceAhead={60}>
          <Text style={{ ...bold, flex: 1.1 }}>Level</Text>
          {grid.elements.map(element => (
            <Text key={element} style={{ ...bold, flex: 1.4 }}>
              {element}
            </Text>
          ))}
        </View>
      )}
      {grid.rows.map(row =>
        variant === 'table' ? (
          <View key={row.level} style={{ flexDirection: 'row', ...rule }} wrap={false}>
            <Text style={{ ...bold, flex: 1.1 }}>{row.level}</Text>
            {row.cells.map((judges, i) => (
              <Text key={grid.elements[i]} style={{ ...cell, flex: 1.4 }}>
                {judges || '-'}
              </Text>
            ))}
          </View>
        ) : (
          <Text key={row.level} style={{ ...cell, paddingHorizontal: 0 }} wrap={false}>
            {row.level} -{' '}
            {row.cells
              .map((judges, i) => showElement(grid.elements[i] ?? '', judges))
              .filter(Boolean)
              .join(' | ')}
          </Text>
        )
      )}
      {grid.others.map(other => (
        <Text key={other.label} style={{ ...cell, paddingHorizontal: variant === 'table' ? 3 : 0 }}>
          {other.label}: {other.judges}
        </Text>
      ))}
    </View>
  );
}
