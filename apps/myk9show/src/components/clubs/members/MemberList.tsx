import React from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { ClubMember } from '@/types/club-membership-types';
import { Mail } from 'lucide-react';

// Helper to get initials from name
const getInitials = (name: string): string => {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part.charAt(0).toUpperCase())
    .join('');
  return initials || '?';
};

interface MemberListProps {
  members: ClubMember[];
}

export const MemberList: React.FC<MemberListProps> = ({ members }) => {
  if (members.length === 0) {
    return null; // Empty state is handled by parent component
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {members.map(member => {
          const personName = member.personName || 'Unknown member';

          return (
            <div
              key={member.id}
              className="bg-card border border-border rounded-xl p-4 hover:shadow-md transition-all duration-200"
            >
              <div className="flex items-start gap-3">
                <Avatar className="h-12 w-12 flex-shrink-0">
                  <AvatarImage alt={personName} />
                  <AvatarFallback className="bg-primary/10 text-primary text-sm font-semibold">
                    {getInitials(personName)}
                  </AvatarFallback>
                </Avatar>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="font-semibold text-foreground truncate">{personName}</h4>
                  </div>
                  {member.personEmail && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1 truncate">
                      <Mail className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">{member.personEmail}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
