import type { ComponentProps, ReactNode } from 'react';
import { Text, View } from '@react-pdf/renderer';

export interface BlankTheme {
  body: string;
  display: string;
  /** Trial numbers, headings and the agreement rule. */
  accent: string;
  headingColor: string;
  /** Sets the section headings in the display face's italic. */
  headingItalic?: boolean;
  headingWeight?: 700 | 800;
  ruleColor: string;
  ruleWidth: number;
  panelStyle: ComponentProps<typeof View>['style'];
}

export function Section({
  theme,
  title,
  note,
  children,
}: {
  theme: BlankTheme;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <View style={{ marginTop: 5 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          borderBottomWidth: theme.ruleWidth,
          borderBottomColor: theme.ruleColor,
          paddingBottom: 1,
        }}
      >
        <Text
          style={{
            fontFamily: theme.display,
            fontStyle: theme.headingItalic ? 'italic' : 'normal',
            ...(theme.headingWeight && { fontWeight: theme.headingWeight }),
            fontSize: 11.5,
            color: theme.headingColor,
          }}
        >
          {title}
        </Text>
        {note && (
          <Text style={{ flex: 1, fontSize: 7.5, textAlign: 'right', marginLeft: 10 }}>{note}</Text>
        )}
      </View>
      {children}
    </View>
  );
}

/** A 21pt writing line with its label under it. */
export function Field({
  label,
  value,
  width,
}: {
  label: string;
  value?: string | null;
  width: string;
}) {
  return (
    <View style={{ width, paddingHorizontal: 2 }}>
      <View style={{ height: 21, borderBottomWidth: 0.75, justifyContent: 'flex-end' }}>
        {value ? <Text style={{ fontSize: 10 }}>{value}</Text> : null}
      </View>
      <Text style={{ fontWeight: 700, marginTop: 1 }}>{label}</Text>
    </View>
  );
}

export function Box({ checked = false }: { checked?: boolean }) {
  return (
    <View
      style={{
        width: 8.5,
        height: 8.5,
        borderWidth: 0.75,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked && <View style={{ width: 4.5, height: 4.5, backgroundColor: '#000000' }} />}
    </View>
  );
}
