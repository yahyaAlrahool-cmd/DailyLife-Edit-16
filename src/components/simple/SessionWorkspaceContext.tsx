import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type DependencyList,
  type ReactNode,
} from "react";

export interface SessionFooterState {
  backLabel?: string;
  onBack?: (() => void) | null;
  backDisabled?: boolean;
  primaryLabel?: string;
  onPrimary?: (() => void) | null;
  primaryDisabled?: boolean;
  hidePrimary?: boolean;
  pageIndex?: number;
  totalPages?: number;
  onJumpPage?: ((index: number) => void) | null;
  onStepArrowNav?: ((dir: "prev" | "next") => boolean) | null;
  centerStat?: string | null;
  centerStatNode?: ReactNode;
  hideCenterStat?: boolean;
  hideArrowHint?: boolean;
  typingInProgress?: boolean;
  modalOpen?: boolean;
}

export interface SessionFooterStore {
  getSnapshot: () => SessionFooterState;
  setFooterState: (state: SessionFooterState) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createSessionFooterStore(
  initialState: SessionFooterState = {},
): SessionFooterStore {
  let current: SessionFooterState = initialState;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    setFooterState: (next: SessionFooterState) => {
      current = next;
      listeners.forEach((cb) => cb());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const EMPTY_FOOTER_STATE: SessionFooterState = {};
const NOOP_SUBSCRIBE = () => () => {};
const GET_EMPTY_SNAPSHOT = () => EMPTY_FOOTER_STATE;

export function useSessionFooterSnapshot(store?: SessionFooterStore): SessionFooterState {
  return useSyncExternalStore(
    store ? store.subscribe : NOOP_SUBSCRIBE,
    store ? store.getSnapshot : GET_EMPTY_SNAPSHOT,
    store ? store.getSnapshot : GET_EMPTY_SNAPSHOT,
  );
}

const SessionWorkspaceContext = createContext<{
  setFooterState: (state: SessionFooterState) => void;
} | null>(null);

export const SessionWorkspaceProvider = SessionWorkspaceContext.Provider;

export function useHasSessionFooter(): boolean {
  return useContext(SessionWorkspaceContext) !== null;
}

export function useRegisterSessionFooter(state: SessionFooterState, deps: DependencyList): void {
  const ctx = useContext(SessionWorkspaceContext);
  const setFooterState = ctx?.setFooterState;
  useEffect(() => {
    if (!setFooterState) return;
    setFooterState(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setFooterState, ...deps]);
}
