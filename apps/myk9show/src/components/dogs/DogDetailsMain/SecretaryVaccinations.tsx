/**
 * The secretary's read-only vaccinations (MYK9-3362): each vaccine's latest expiry,
 * with the state in words.
 *
 * The server shows a trial secretary only the vaccinations of dogs entered in their
 * shows, so an empty read cannot tell "none on file" from "not visible to you" and
 * never says there are none.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { useVaccinationsQuery } from '@/hooks/queries/useHealthDatabase';
import {
  formatHealthDate,
  parseHealthDate,
} from '@/components/dogs/DogDetails/HealthRecords/healthDateOnly';
import { latestByVaccine, vaccinationState } from './vaccinationState';

const SecretaryVaccinations: React.FC<{ dogId: string }> = ({ dogId }) => {
  const { data, isPending, fetchStatus, refetch } = useVaccinationsQuery(dogId);

  let body: React.ReactNode;
  if (!data && isPending && fetchStatus === 'fetching') {
    body = (
      <div
        role="status"
        aria-label="Loading vaccinations"
        className="h-12 animate-pulse rounded bg-muted"
      />
    );
  } else if (!data) {
    // Failed or paused offline: unknown, not empty.
    body = (
      <>
        <p className="text-sm text-muted-foreground">
          Vaccinations could not be loaded. Check your connection.
        </p>
        <Button variant="outline" className="mt-3 min-h-11" onClick={() => void refetch()}>
          Try again
        </Button>
      </>
    );
  } else if (data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No vaccination records are visible to you here. You can see them for dogs entered in your
        shows.
      </p>
    );
  } else {
    const now = new Date();
    body = (
      <ul>
        {latestByVaccine(data).map(record => (
          <li
            key={record.id}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border py-3 first:border-t-0"
          >
            <span className="text-muted-foreground">{record.vaccine_name}</span>
            <span className="text-sm font-semibold">
              {record.expiration_date &&
              !Number.isNaN(parseHealthDate(record.expiration_date).getTime())
                ? `${vaccinationState(record.expiration_date, now)}, expires ${formatHealthDate(record.expiration_date)}`
                : 'No expiry date on file'}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="myk9-section-card">
      <h2 className="mb-2 text-lg font-semibold">Vaccinations</h2>
      {body}
    </section>
  );
};

export default SecretaryVaccinations;
