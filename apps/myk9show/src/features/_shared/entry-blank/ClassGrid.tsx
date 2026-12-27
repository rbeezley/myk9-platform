import { Text, View } from '@react-pdf/renderer';
import type { EntryBlankClassGrid } from '@/features/heritage/entry-blank/types';
import { Box, type BlankTheme } from './primitives';
import { judgeLineFontSize } from '@/utils/classJudgeDisplay';

const TRIAL_WIDTH = 140;
const cellBorder = { borderRightWidth: 0.75, borderBottomWidth: 0.75 } as const;
const boxSlot = { flex: 1, alignItems: 'center' } as const;

export function ClassGrid({ theme, grid }: { theme: BlankTheme; grid: EntryBlankClassGrid }) {
  return (
    <View style={{ marginTop: 3 }}>
      <View style={{ borderTopWidth: 0.75, borderLeftWidth: 0.75 }}>
        <View style={{ flexDirection: 'row', fontWeight: 700 }} wrap={false}>
          <View style={{ ...cellBorder, width: TRIAL_WIDTH, padding: 3, justifyContent: 'center' }}>
            <Text>Trial and judge</Text>
          </View>
          {grid.columns.map(column => (
            <View key={column.title} style={{ ...cellBorder, flex: 1, paddingVertical: 2 }}>
              <Text style={{ textAlign: 'center' }}>{column.title}</Text>
              <View style={{ flexDirection: 'row', paddingHorizontal: 2 }}>
                {column.letters.map(letter => (
                  <View key={letter} style={boxSlot}>
                    <Text>{letter}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>

        {grid.rows.map((row, rowIndex) => (
          <View key={`${row.numeral}-${rowIndex}`} style={{ flexDirection: 'row' }} wrap={false}>
            <View
              style={{
                ...cellBorder,
                width: TRIAL_WIDTH,
                paddingHorizontal: 4,
                paddingVertical: 2,
              }}
            >
              <Text style={{ fontWeight: 700 }}>
                <Text style={{ fontFamily: theme.display, color: theme.accent, fontSize: 11 }}>
                  {row.numeral}
                </Text>
                {'  '}
                {row.dateLabel}
              </Text>
              <Text style={{ fontSize: judgeLineFontSize(row.judgeName, 8.5) }}>
                {row.judgeName}
              </Text>
              {row.eventNumberLabel && <Text>{row.eventNumberLabel}</Text>}
            </View>
            {row.cells.map((boxes, column) => {
              const offered = boxes.some(box => box.offered);
              return (
                <View
                  key={grid.columns[column]!.title}
                  style={{
                    ...cellBorder,
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 2,
                    backgroundColor: offered ? '#ffffff' : '#dddddd',
                  }}
                >
                  {offered &&
                    boxes.map((box, i) => (
                      <View key={i} style={boxSlot}>
                        {box.offered &&
                          (box.sections ? (
                            <View style={{ gap: 1 }}>
                              {box.sections.map(section => (
                                <View
                                  key={section.label}
                                  style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}
                                >
                                  <Box checked={section.checked} />
                                  <Text style={{ fontSize: 6.5 }}>{section.label}</Text>
                                </View>
                              ))}
                            </View>
                          ) : (
                            <Box checked={box.checked} />
                          ))}
                      </View>
                    ))}
                </View>
              );
            })}
          </View>
        ))}
      </View>
      {grid.unlisted.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
          <Text>Also offered (write in):</Text>
          {grid.unlisted.map((line, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 3 }}>
              <Box checked={line.checked} />
              <Text>{line.label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
