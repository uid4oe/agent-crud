import type { PaginatedResult, PaginationInput } from "./types.js";

const DEFAULT_BATCH_SIZE = 500;

export async function fetchAllPages<T>(
  fetchPage: (pagination: PaginationInput) => Promise<PaginatedResult<T>>,
  batchSize = DEFAULT_BATCH_SIZE,
): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;

  while (true) {
    const page = await fetchPage({ limit: batchSize, offset });
    items.push(...page.data);
    if (items.length >= page.total || page.data.length === 0) {
      break;
    }
    offset += page.data.length;
  }

  return items;
}
