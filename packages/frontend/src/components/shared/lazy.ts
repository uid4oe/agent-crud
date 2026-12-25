import { type ComponentType, lazy } from "react";

export function createPrefetchableLazy<TModule, TProps extends object>(
  loader: () => Promise<TModule>,
  pick: (module: TModule) => ComponentType<TProps>,
) {
  let cachedPromise: Promise<TModule> | null = null;

  const load = (): Promise<TModule> => {
    if (!cachedPromise) {
      cachedPromise = loader().catch((err) => {
        cachedPromise = null;
        throw err;
      });
    }
    return cachedPromise;
  };

  const Component = lazy(() => load().then((mod) => ({ default: pick(mod) })));

  const prefetch = (): void => {
    void load().catch(() => {});
  };

  return { Component, prefetch };
}
