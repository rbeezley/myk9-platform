import React, { useContext } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { EDIT_REGISTRATION_ATTR } from '@/components/dogs/registrationAttrs';
import { DogEditContext } from './DogEditPanel';

/**
 * Each saved registered name with its own Edit, on Basic Info (MYK9-3536): a typo seen on
 * the Add entry review has to be fixable where the secretary looks for it. Renders only
 * for a host that passes `registrationEditing`.
 */
export const DogEditRegisteredNames: React.FC = () => {
  const { registrationEditing } = useContext(DogEditContext);
  if (!registrationEditing?.rows.length) return null;

  return (
    <div className="space-y-3">
      {registrationEditing.rows.map(row => {
        const registeredName = row.registeredName || row.registered_name || '';
        return (
          <div key={row.id} className="space-y-1">
            <Label className="text-xs font-medium text-muted-foreground tracking-wide uppercase">
              {row.organization} registered name
            </Label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium break-words">{registeredName || 'Not set'}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                {...{ [EDIT_REGISTRATION_ATTR]: row.id }}
                aria-label={`Edit ${row.organization} registered name`}
                onClick={() => registrationEditing.onEdit(row)}
              >
                Edit registered name
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
