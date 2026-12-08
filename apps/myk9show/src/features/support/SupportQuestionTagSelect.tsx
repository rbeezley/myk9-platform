import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  NEW_QUESTION_TAG,
  QUESTION_BANK,
} from '../../../../../supabase/functions/_shared/support/questionBank';

const UNTAGGED = 'untagged';

interface SupportQuestionTagSelectProps {
  value: string | null | undefined;
  disabled?: boolean;
  onChange: (tag: string | null) => void;
}

/**
 * MYK9-2398: the one choice that says which question-bank entry a ticket is an instance of
 * ("new question" when the bank has none). The weekly digest counts these.
 */
export function SupportQuestionTagSelect({
  value,
  disabled = false,
  onChange,
}: SupportQuestionTagSelectProps) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium" id="support-question-tag-label">
        Question
      </label>
      <Select
        value={value ?? UNTAGGED}
        disabled={disabled}
        onValueChange={next => onChange(next === UNTAGGED || next === null ? null : next)}
      >
        <SelectTrigger aria-labelledby="support-question-tag-label" className="min-h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNTAGGED}>Not tagged yet</SelectItem>
          <SelectItem value={NEW_QUESTION_TAG}>New question (not in the bank)</SelectItem>
          {QUESTION_BANK.map(entry => (
            <SelectItem key={entry.id} value={entry.id}>
              {entry.id}: {entry.question}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
