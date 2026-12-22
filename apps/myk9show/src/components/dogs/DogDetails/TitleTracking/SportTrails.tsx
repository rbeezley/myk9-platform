import React from 'react';
import type { TitleProgressResult } from '@/services/titleEngine';
import type { SportTemplateRow, SportTitleRow } from '@/types/sport-template-types';
import TitleTrail from './TitleTrail';
import { buildSportTrails, otherTitleLine } from './titleTrails';

interface SportTrailsProps {
  template: SportTemplateRow;
  progress: TitleProgressResult[];
  titles: SportTitleRow[];
}

const SportTrails: React.FC<SportTrailsProps> = ({ template, progress, titles }) => {
  const { tracks, others } = buildSportTrails(progress, titles);
  const sport = `${template.organization} ${template.sport_name}`;

  return (
    <>
      {tracks.map(track => (
        <TitleTrail key={track.element} heading={`${sport}: ${track.element}`} track={track} />
      ))}
      {others.length > 0 && (
        <div>
          <h4 className="text-base font-semibold">{sport}: more titles</h4>
          <ul>
            {others.map(title => (
              <li key={title.titleId} className="mt-2 border-t pt-2">
                <p className="break-words font-medium">
                  {title.abbreviation} {title.fullName}
                </p>
                <p className="text-sm text-muted-foreground">{otherTitleLine(title)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
};

export default SportTrails;
