import { Navigate, useLocation, useParams } from 'react-router-dom';

/** Router state key set when a secretary link is redirected to the canonical show page (MYK9-2716). */
export const SECRETARY_LINK_STATE_KEY = 'fromSecretaryLink';

interface LegacySecretaryShowRedirectProps {
  subPath?: string;
}

export function LegacySecretaryShowRedirect({ subPath }: LegacySecretaryShowRedirectProps) {
  const params = useParams<{ showId: string; '*': string }>();
  const { showId } = params;
  const { search } = useLocation();

  if (!showId) {
    return <Navigate to="/shows" replace />;
  }

  const searchParams = new URLSearchParams(search);
  const legacyPhase = searchParams.get('phase');
  // `?phase=show-desk` is a legacy query we still honour; Show Desk, then Show
  // Day, is the show home now (MYK9-957), as is the old default, Setup.
  const shouldHonorLegacyShowDeskPhase = !subPath && !params['*'] && legacyPhase === 'show-desk';
  const redirectSubPath = shouldHonorLegacyShowDeskPhase ? '' : (subPath ?? params['*'] ?? '');
  if (shouldHonorLegacyShowDeskPhase) {
    searchParams.delete('phase');
  }
  const nextSearch = searchParams.toString();
  const normalizedSubPath = redirectSubPath ? `/${redirectSubPath.replace(/^\/+/, '')}` : '';
  const normalizedSearch = nextSearch ? `?${nextSearch}` : '';
  return (
    <Navigate
      to={`/shows/${showId}${normalizedSubPath}${normalizedSearch}`}
      replace
      state={{ [SECRETARY_LINK_STATE_KEY]: true }}
    />
  );
}

export const ShowEditRedirect = () => {
  const { showId } = useParams<{ showId: string }>();
  const { search } = useLocation();

  if (!showId) {
    return <Navigate to="/shows" replace />;
  }

  const searchParams = new URLSearchParams(search);
  searchParams.set('edit', 'true');

  return (
    <Navigate
      to={`/shows/${showId}?${searchParams.toString()}`}
      replace
      state={{ [SECRETARY_LINK_STATE_KEY]: true }}
    />
  );
};
