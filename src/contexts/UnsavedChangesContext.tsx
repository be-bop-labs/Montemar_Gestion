"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

export type NavigationAttemptHandler = (proceed: () => void) => void;

interface UnsavedChangesContextValue {
  hasUnsavedChanges: () => boolean;
  attemptNavigation: (proceed: () => void) => boolean;
  registerGuard: (
    isDirty: boolean,
    onAttempt: NavigationAttemptHandler | null,
  ) => void;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue | null>(
  null,
);

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const dirtyRef = useRef(false);
  const handlerRef = useRef<NavigationAttemptHandler | null>(null);

  const registerGuard = useCallback(
    (isDirty: boolean, onAttempt: NavigationAttemptHandler | null) => {
      dirtyRef.current = isDirty;
      handlerRef.current = onAttempt;
    },
    [],
  );

  const hasUnsavedChanges = useCallback(() => dirtyRef.current, []);

  const attemptNavigation = useCallback((proceed: () => void): boolean => {
    if (dirtyRef.current && handlerRef.current) {
      handlerRef.current(proceed);
      return false;
    }
    proceed();
    return true;
  }, []);

  const value = useMemo<UnsavedChangesContextValue>(
    () => ({
      hasUnsavedChanges,
      attemptNavigation,
      registerGuard,
    }),
    [attemptNavigation, hasUnsavedChanges, registerGuard],
  );

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedChanges(): UnsavedChangesContextValue {
  const ctx = useContext(UnsavedChangesContext);
  if (!ctx) {
    return {
      hasUnsavedChanges: () => false,
      attemptNavigation: (proceed) => {
        proceed();
        return true;
      },
      registerGuard: () => {},
    };
  }
  return ctx;
}

export function useRegisterNavigationGuard(
  isDirty: boolean,
  onAttempt: NavigationAttemptHandler | null,
): void {
  const { registerGuard } = useUnsavedChanges();
  const latestHandlerRef = useRef<NavigationAttemptHandler | null>(onAttempt);

  useEffect(() => {
    latestHandlerRef.current = onAttempt;
  }, [onAttempt]);

  useEffect(() => {
    if (!isDirty) {
      registerGuard(false, null);
      return;
    }

    registerGuard(true, (proceed) => {
      if (latestHandlerRef.current) {
        latestHandlerRef.current(proceed);
      } else {
        proceed();
      }
    });

    return () => {
      registerGuard(false, null);
    };
  }, [isDirty, registerGuard]);
}
