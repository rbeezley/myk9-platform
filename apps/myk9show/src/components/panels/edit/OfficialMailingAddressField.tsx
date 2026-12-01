import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface OfficialMailingAddressFieldProps {
  /** "Secretary" or "Chair": the name the editor already uses for the role. */
  roleLabel: string;
  role: 'secretary' | 'chairman';
  /** What the field shows: the draft, else what the server holds now. */
  value: string;
  /** The draft text; the parent decides whether it differs from what is saved. */
  onChange: (text: string) => void;
  /** Why this address did not save at the last Save Changes. */
  error?: string | undefined;
}

const MAX_LENGTH = 500;

/**
 * MYK9-2065: the mailing address the premium prints under the Secretary or the Chair (AKC Ch. 3
 * §15). It starts empty and is typed here; a person's profile address never prints. MYK9-2642:
 * a draft like every other field in Edit Show; Save Changes writes it. The parent keys this by
 * the official, so replacing the person starts a new, empty field.
 */
export function OfficialMailingAddressField({
  roleLabel,
  role,
  value,
  onChange,
  error,
}: OfficialMailingAddressFieldProps) {
  const inputId = `premium-mailing-address-${role}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>{`${roleLabel}: Mailing address for the premium`}</Label>
      <Textarea
        id={inputId}
        rows={3}
        maxLength={MAX_LENGTH}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={event => onChange(event.target.value)}
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        This prints on the public premium. It can be a PO box or the club&apos;s address. Leave it
        empty and no address prints.
      </p>
    </div>
  );
}
