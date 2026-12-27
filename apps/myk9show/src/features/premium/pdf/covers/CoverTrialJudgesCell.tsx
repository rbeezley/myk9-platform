import { Text } from '@react-pdf/renderer';
import { judgeLineFontSize } from '@/utils/classJudgeDisplay';
import { coverTrialJudges, type CoverTrial } from './coverFacts';

/** MYK9-3644: the judges cell of a cover's trial row. */
export function CoverTrialJudgesCell({
  trial,
  style,
}: {
  trial: CoverTrial | undefined;
  style: { flex: number; textAlign: 'right'; fontStyle?: 'italic' };
}) {
  if (!trial) return <Text style={style} />;
  const line = coverTrialJudges(trial);
  return <Text style={{ ...style, fontSize: judgeLineFontSize(line, 10) }}>{line}</Text>;
}
