import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { SelfNavigationRef } from '@/components/navigation/UnsavedChangesRouteGuard';
import type { Dog, User } from '@/types/dog-types';
import {
  addById,
  EMPTY_CREATED_IN_SESSION,
  replaceById,
  toCreatedDog,
  toCreatedOwner,
  type CreatedInSession,
} from './createdInSession';

interface CreatedInSessionValue {
  created: CreatedInSession;
  recordOwnerCreated: (owner: User) => void;
  recordDogCreated: (dog: Dog) => void;
  /** An edit changed an owner already recorded here: keep the prompt's name current. */
  refreshOwnerCreated: (owner: User) => void;
  refreshDogCreated: (dog: Dog) => void;
  /**
   * MYK9-3407: what was created here is now filed, and the wizard is about to navigate away
   * itself. Takes effect in the same tick, which the `created` state alone cannot.
   */
  markFiled: () => void;
  filedRef: SelfNavigationRef;
}

const CreatedInSessionContext = createContext<CreatedInSessionValue | null>(null);

/** Scopes "created in this session" to one mount of the wizard page. */
export function CreatedInSessionProvider({ children }: { children: ReactNode }) {
  const [created, setCreated] = useState<CreatedInSession>(EMPTY_CREATED_IN_SESSION);

  const filedRef = useRef(0);
  const markFiled = useCallback(() => {
    filedRef.current += 1;
    setCreated(EMPTY_CREATED_IN_SESSION);
  }, []);

  const recordOwnerCreated = useCallback((owner: User) => {
    setCreated(current => ({ ...current, owners: addById(current.owners, toCreatedOwner(owner)) }));
  }, []);
  const recordDogCreated = useCallback((dog: Dog) => {
    setCreated(current => ({ ...current, dogs: addById(current.dogs, toCreatedDog(dog)) }));
  }, []);
  const refreshOwnerCreated = useCallback((owner: User) => {
    setCreated(current => ({
      ...current,
      owners: replaceById(current.owners, toCreatedOwner(owner)),
    }));
  }, []);
  const refreshDogCreated = useCallback((dog: Dog) => {
    setCreated(current => ({ ...current, dogs: replaceById(current.dogs, toCreatedDog(dog)) }));
  }, []);

  const value = useMemo(
    () => ({
      created,
      recordOwnerCreated,
      recordDogCreated,
      refreshOwnerCreated,
      refreshDogCreated,
      markFiled,
      filedRef,
    }),
    [
      created,
      recordOwnerCreated,
      recordDogCreated,
      refreshOwnerCreated,
      refreshDogCreated,
      markFiled,
    ]
  );
  return (
    <CreatedInSessionContext.Provider value={value}>{children}</CreatedInSessionContext.Provider>
  );
}

/** Null outside the wizard: the create dialogs are reused elsewhere and must keep working. */
// eslint-disable-next-line react-refresh/only-export-components
export function useCreatedInSession(): CreatedInSessionValue | null {
  return useContext(CreatedInSessionContext);
}
