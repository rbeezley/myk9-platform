import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SectionCardHeaderProps {
  title: string;
  addLabel: string;
  /** Absent for a viewer who cannot add: the heading stands alone. */
  onAdd?: (() => void) | undefined;
}

/** The heading row of a dog page card, with its "Add external ..." action. */
const SectionCardHeader: React.FC<SectionCardHeaderProps> = ({ title, addLabel, onAdd }) => (
  <div className="myk9-section-header">
    <h2 className="myk9-section-title">{title}</h2>
    {onAdd && (
      <Button
        variant="outline"
        className="h-auto min-h-11 gap-1.5 whitespace-normal"
        onClick={onAdd}
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
        {addLabel}
      </Button>
    )}
  </div>
);

export default SectionCardHeader;
