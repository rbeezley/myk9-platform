/**
 * MYK9-3486: entry blanks are printed and mailed as loose sheets, so every page after the first says which show
 * and dog it belongs to. A missing name or number prints a line to write it on.
 */
import { Text, View } from '@react-pdf/renderer';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';

const NAME_LINE = '______________________________';
const NUMBER_LINE = '________________';

export function LaterPageLabel({
  showTitle,
  registryId,
  dog,
}: Pick<EntryBlankProps, 'showTitle' | 'registryId' | 'dog'>) {
  return (
    <View
      fixed
      render={({ pageNumber }) =>
        pageNumber > 1 ? (
          <View style={{ borderBottomWidth: 0.75, paddingBottom: 4, marginBottom: 6 }}>
            <Text style={{ fontSize: 9 }}>{showTitle}</Text>
            <Text style={{ fontSize: 9, marginTop: 3 }}>
              Dog: {dog.registeredName ?? dog.callName ?? NAME_LINE}
              {`     ${registryId} reg. no.: ${dog.registrationNumber ?? NUMBER_LINE}`}
            </Text>
          </View>
        ) : null
      }
    />
  );
}
