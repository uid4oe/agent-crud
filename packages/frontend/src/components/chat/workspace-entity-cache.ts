import type { QueryCacheNotifyEvent, QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export type WorkspaceEntityDomain = "task" | "note" | "goal";

const DOMAIN_BIT: Record<WorkspaceEntityDomain, number> = {
  task: 1,
  note: 2,
  goal: 4,
};

export function computeWorkspaceDomainMask(domains: readonly WorkspaceEntityDomain[]): number {
  let mask = 0;
  for (const domain of domains) {
    mask |= DOMAIN_BIT[domain];
  }
  return mask;
}

function getWorkspaceListDomainBit(queryKey: readonly unknown[]): number {
  const head = queryKey[0];
  if (!Array.isArray(head) || head.length < 2 || head[1] !== "list") {
    return 0;
  }
  if (head[0] === "task") return DOMAIN_BIT.task;
  if (head[0] === "note") return DOMAIN_BIT.note;
  if (head[0] === "goal") return DOMAIN_BIT.goal;
  return 0;
}

export function isRelevantWorkspaceCacheEvent(
  event: QueryCacheNotifyEvent,
  domainMask: number,
): boolean {
  if (domainMask === 0) return false;
  const bit = getWorkspaceListDomainBit(event.query.queryKey);
  if ((bit & domainMask) === 0) return false;
  if (event.type === "removed") return true;
  return (
    event.type === "updated" &&
    (event.action.type === "success" || event.action.type === "setState")
  );
}

export function lookupCachedWorkspaceEntity<T extends { id: string; updatedAt?: string }>(
  queryClient: QueryClient | undefined,
  domainKey: WorkspaceEntityDomain,
  entityId: string,
  cardUpdatedAt?: string,
): { entity: T | null; isRemoved: boolean } {
  if (!queryClient) {
    return { entity: null, isRemoved: false };
  }

  const queries = queryClient.getQueryCache().findAll({
    queryKey: [[domainKey, "list"]],
  });

  const cardTs = cardUpdatedAt ? Date.parse(cardUpdatedAt) : Number.NaN;
  let hasCompleteUnfilteredCache = false;
  for (const query of queries) {
    if (
      query.state.status !== "success" ||
      query.state.isInvalidated ||
      query.state.fetchStatus === "fetching"
    ) {
      continue;
    }

    const payload = query.state.data as { data?: T[]; total?: number } | undefined;
    const items = payload?.data;
    if (!Array.isArray(items)) continue;
    const match = items.find((item) => item.id === entityId);
    if (match) {
      const matchTs = match.updatedAt ? Date.parse(match.updatedAt) : Number.NaN;
      if (!Number.isNaN(cardTs) && !Number.isNaN(matchTs) && cardTs > matchTs) {
        return { entity: null, isRemoved: false };
      }
      return { entity: match, isRemoved: false };
    }
    const meta = query.queryKey[1] as { input?: Record<string, unknown> } | undefined;
    const input = meta?.input;
    const isUnfiltered =
      !input ||
      (!input.status && !input.priority && !input.category && !input.tag && !input.offset);
    const isComplete = payload?.total === undefined || items.length >= payload.total;
    if (isUnfiltered && isComplete) {
      hasCompleteUnfilteredCache = true;
    }
  }

  return { entity: null, isRemoved: hasCompleteUnfilteredCache };
}

export function useWorkspaceCacheRevision(
  queryClient: QueryClient | undefined,
  domains: readonly WorkspaceEntityDomain[],
): number {
  const [revision, setRevision] = useState(0);
  const domainMask = computeWorkspaceDomainMask(domains);

  useEffect(() => {
    if (!queryClient || domainMask === 0) return;
    return queryClient.getQueryCache().subscribe((event) => {
      if (isRelevantWorkspaceCacheEvent(event, domainMask)) {
        setRevision((prev) => prev + 1);
      }
    });
  }, [queryClient, domainMask]);

  return revision;
}
