import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { VenueContact } from '@/types/premium-types';

interface Props {
  /** Singular, as read in a field label: "Hospital". */
  noun: string;
  /** Plural, as the group heading: "Hospitals and after-hours clinics". */
  heading: string;
  items: VenueContact[];
  onChange: (items: VenueContact[]) => void;
}

const BLANK: VenueContact = { name: '', address: '', phone: '' };

/** MYK9-3128: a list of places with a name, address and phone (hospitals, hotels, campgrounds, places to eat). */
export function ContactListEditor({ noun, heading, items, onChange }: Props) {
  const slug = noun.toLowerCase().replace(/\s+/g, '-');
  function update(index: number, field: keyof VenueContact, value: string) {
    onChange(items.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">{heading}</legend>
      {items.map((item, index) => {
        const n = index + 1;
        return (
          <div key={index} className="border rounded-md p-3 space-y-2">
            <div className="space-y-1">
              <Label htmlFor={`${slug}-${n}-name`} className="text-xs">
                {noun} {n} name
              </Label>
              <Input
                id={`${slug}-${n}-name`}
                value={item.name}
                onChange={e => update(index, 'name', e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${slug}-${n}-address`} className="text-xs">
                  {noun} {n} address
                </Label>
                <Input
                  id={`${slug}-${n}-address`}
                  value={item.address}
                  onChange={e => update(index, 'address', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${slug}-${n}-phone`} className="text-xs">
                  {noun} {n} phone
                </Label>
                <Input
                  id={`${slug}-${n}-phone`}
                  type="tel"
                  value={item.phone}
                  onChange={e => update(index, 'phone', e.target.value)}
                />
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              <Trash2 className="w-4 h-4 mr-1" /> Remove {noun.toLowerCase()} {n}
            </Button>
          </div>
        );
      })}
      <Button type="button" variant="outline" onClick={() => onChange([...items, BLANK])}>
        <Plus className="w-4 h-4 mr-1" /> Add {noun.toLowerCase()}
      </Button>
    </fieldset>
  );
}
