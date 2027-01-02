import { Input } from '@/components/ui/input';
import type { TrainingDetails } from '@/types/training';
import { DISTRACTION_CHOICES, toggled } from './trainingDetails';
import { ToggleChips } from './ToggleChips';

interface TrainingSearchDetailsFieldsProps {
  value: TrainingDetails;
  onChange: (value: TrainingDetails) => void;
}

const COUNT_FIELDS = [
  { key: 'hides', label: 'Hides (0 = blank)' },
  { key: 'found', label: 'Found' },
  { key: 'falseAlerts', label: 'False alerts' },
] as const;

const TEXT_FIELDS = [
  { key: 'odor', label: 'Odor' },
  { key: 'hideAge', label: 'Hide sat for' },
  { key: 'weather', label: 'Weather' },
] as const;

const selectClass = 'w-full px-3 py-2 border rounded-md min-h-11';

/** Optional record of one scent search (MYK9-3915). */
export function TrainingSearchDetailsFields({ value, onChange }: TrainingSearchDetailsFieldsProps) {
  const set = (patch: Partial<TrainingDetails>) => onChange({ ...value, ...patch });

  return (
    <details open={Object.keys(value).length > 0} className="rounded-md border p-3">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
        Search details (optional)
      </summary>
      <div className="space-y-4 pt-2">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {COUNT_FIELDS.map(({ key, label }) => (
            <label key={key} className="text-sm">
              <span className="mb-1 block">{label}</span>
              <Input
                type="number"
                min={0}
                max={99}
                value={value[key] ?? ''}
                onChange={e => {
                  const n = parseInt(e.target.value, 10);
                  set({ [key]: Number.isNaN(n) ? undefined : Math.max(0, Math.min(99, n)) });
                }}
                className="min-h-11"
              />
            </label>
          ))}
          {TEXT_FIELDS.map(({ key, label }) => (
            <label key={key} className="text-sm">
              <span className="mb-1 block">{label}</span>
              <Input
                maxLength={80}
                value={value[key] ?? ''}
                onChange={e => set({ [key]: e.target.value })}
                className="min-h-11"
              />
            </label>
          ))}
          <label className="text-sm">
            <span className="mb-1 block">Did you know where the hides were?</span>
            <select
              value={value.blind === undefined ? '' : String(value.blind)}
              onChange={e =>
                set({ blind: e.target.value === '' ? undefined : e.target.value === 'true' })
              }
              className={selectClass}
            >
              <option value="">Not said</option>
              <option value="false">Yes, I knew</option>
              <option value="true">No, blind search</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block">Difficulty</span>
            <select
              value={value.difficulty ?? ''}
              onChange={e => set({ difficulty: Number(e.target.value) || undefined })}
              className={selectClass}
            >
              <option value="">Not said</option>
              <option value="1">1, very easy</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
              <option value="5">5, very hard</option>
            </select>
          </label>
        </div>
        <div>
          <p className="mb-2 text-sm">Distractions</p>
          <ToggleChips
            choices={DISTRACTION_CHOICES}
            selected={value.distractions ?? []}
            onToggle={choice => set({ distractions: toggled(value.distractions ?? [], choice) })}
          />
        </div>
      </div>
    </details>
  );
}
