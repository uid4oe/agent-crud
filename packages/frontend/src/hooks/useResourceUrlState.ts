import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import type { ParsedUrlState } from "../lib/url-state";

export interface UseResourceUrlStateOptions<T> {
  parse: (params: URLSearchParams) => ParsedUrlState<T>;
  serialize: (state: T, currentParams?: URLSearchParams) => URLSearchParams;
}

export function useResourceUrlState<T>({ parse, serialize }: UseResourceUrlStateOptions<T>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const parseRef = useRef(parse);
  const serializeRef = useRef(serialize);

  useEffect(() => {
    parseRef.current = parse;
    serializeRef.current = serialize;
  }, [parse, serialize]);

  const { state, hadInvalidParams } = useMemo(() => parse(searchParams), [parse, searchParams]);

  const updateUrlState = useCallback(
    (patch: Partial<T>, options?: { replace?: boolean }) => {
      setSearchParams(
        (prev) => {
          const { state: currentState } = parseRef.current(prev);
          return serializeRef.current({ ...currentState, ...patch }, prev);
        },
        { replace: options?.replace ?? false },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (!hadInvalidParams) return;
    setSearchParams(
      (prev) => {
        const { state: currentState } = parseRef.current(prev);
        return serializeRef.current(currentState, prev);
      },
      { replace: true },
    );
  }, [hadInvalidParams, setSearchParams]);

  return {
    state,
    hadInvalidParams,
    updateUrlState,
  };
}

export interface EmptyListFilterResetCheck {
  isLoaded: boolean;
  loadedCount: number;
  isFetching: boolean;
  isPlaceholderData: boolean;
  error: unknown;
  hasActiveFilter: boolean;
}

export function shouldResetEmptyListFilters({
  isLoaded,
  loadedCount,
  isFetching,
  isPlaceholderData,
  error,
  hasActiveFilter,
}: EmptyListFilterResetCheck): boolean {
  return (
    isLoaded && !isFetching && !isPlaceholderData && !error && loadedCount === 0 && hasActiveFilter
  );
}

export interface UseEmptyListFilterResetOptions<T> extends EmptyListFilterResetCheck {
  emptyPatch: Partial<T>;
  updateUrlState: (patch: Partial<T>, options?: { replace?: boolean }) => void;
}

export function useEmptyListFilterReset<T>({
  isLoaded,
  loadedCount,
  isFetching,
  isPlaceholderData,
  error,
  hasActiveFilter,
  emptyPatch,
  updateUrlState,
}: UseEmptyListFilterResetOptions<T>): void {
  const emptyPatchRef = useRef(emptyPatch);

  useEffect(() => {
    emptyPatchRef.current = emptyPatch;
  }, [emptyPatch]);

  const shouldReset = shouldResetEmptyListFilters({
    isLoaded,
    loadedCount,
    isFetching,
    isPlaceholderData,
    error,
    hasActiveFilter,
  });

  useEffect(() => {
    if (!shouldReset) return;
    updateUrlState(emptyPatchRef.current, { replace: true });
  }, [shouldReset, updateUrlState]);
}
