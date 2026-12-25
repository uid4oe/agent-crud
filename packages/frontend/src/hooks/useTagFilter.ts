import { useCallback, useEffect, useMemo } from "react";

export function extractAvailableTags(
  items: ReadonlyArray<{ tags?: readonly string[] }> | undefined,
): string[] {
  if (!items) return [];
  const seen = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) seen.set(key, tag);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function resolveCanonicalTag(
  availableTags: readonly string[],
  selectedTag: string | undefined,
): string | undefined {
  if (!selectedTag) return undefined;
  const target = selectedTag.toLowerCase();
  return availableTags.find((tag) => tag.toLowerCase() === target) ?? selectedTag;
}

export function computeToggledTag(
  availableTags: readonly string[],
  selectedTag: string | undefined,
  clickedTag: string,
): string | undefined {
  const target = clickedTag.toLowerCase();
  const canonical = availableTags.find((tag) => tag.toLowerCase() === target) ?? clickedTag;
  return selectedTag?.toLowerCase() === target ? undefined : canonical;
}

export interface UseTagFilterOptions<T extends { tags?: readonly string[] }> {
  items: readonly T[] | undefined;
  selectedTag: string | undefined;
  isFetching: boolean;
  isPlaceholderData: boolean;
  error: unknown;
  onTagChange: (tag: string | undefined, options?: { replace?: boolean }) => void;
}

export function useTagFilter<T extends { tags?: readonly string[] }>({
  items,
  selectedTag,
  isFetching,
  isPlaceholderData,
  error,
  onTagChange,
}: UseTagFilterOptions<T>) {
  const availableTags = useMemo(() => extractAvailableTags(items), [items]);
  const loadedCount = items?.length ?? 0;

  useEffect(() => {
    if (
      items === undefined ||
      isFetching ||
      isPlaceholderData ||
      error ||
      loadedCount === 0 ||
      !selectedTag
    ) {
      return;
    }
    const target = selectedTag.toLowerCase();
    if (!availableTags.some((tag) => tag.toLowerCase() === target)) {
      onTagChange(undefined, { replace: true });
    }
  }, [
    items,
    isFetching,
    isPlaceholderData,
    error,
    loadedCount,
    selectedTag,
    availableTags,
    onTagChange,
  ]);

  const canonicalSelectedTag = useMemo(
    () => resolveCanonicalTag(availableTags, selectedTag),
    [availableTags, selectedTag],
  );

  const handleToggleTag = useCallback(
    (tag: string) => {
      onTagChange(computeToggledTag(availableTags, selectedTag, tag));
    },
    [availableTags, selectedTag, onTagChange],
  );

  return {
    availableTags,
    canonicalSelectedTag,
    handleToggleTag,
  };
}
