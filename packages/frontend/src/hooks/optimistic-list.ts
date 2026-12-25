import type { ToastType } from "../components/feedback/Toast";
import { formatActionError } from "../lib/utils";

export interface ListPage<TItem = { id: string }> {
  data: TItem[];
}

export type ListPageItem<TPage extends ListPage<{ id: string }>> = TPage["data"][number];

export interface ListCacheHandle<TQueryArg, TPage> {
  cancel: (queryArg: TQueryArg) => Promise<void>;
  getData: (queryArg: TQueryArg) => TPage | undefined;
  setData: (queryArg: TQueryArg, data: TPage) => void;
}

export class InFlightCounter {
  private count = 0;

  get isIdle(): boolean {
    return this.count === 0;
  }

  increment(): void {
    this.count += 1;
  }

  decrement(): boolean {
    this.count = Math.max(0, this.count - 1);
    return this.count === 0;
  }
}

export function patchListItem<TPage extends ListPage<{ id: string }>>(
  page: TPage,
  id: string,
  updater: (item: ListPageItem<TPage>) => ListPageItem<TPage>,
): TPage {
  return {
    ...page,
    data: page.data.map((item) => (item.id === id ? updater(item) : item)),
  };
}

export function createCrudMutationCallbacks(options: {
  invalidate: () => void;
  addToast: (message: string, type?: ToastType) => void;
  successMessage: string;
  errorAction: string;
}) {
  return {
    onSuccess: () => {
      options.invalidate();
      options.addToast(options.successMessage, "success");
    },
    onError: (err: { message?: string } | null | undefined) => {
      options.addToast(formatActionError(err, options.errorAction), "error");
    },
  };
}

export interface OptimisticRowMutationConfig<
  TPage extends ListPage<{ id: string }>,
  TQueryArg,
  TVariables extends { id: string },
> {
  getQueryArg: () => TQueryArg;
  cache: ListCacheHandle<TQueryArg, TPage>;
  counter: InFlightCounter;
  getPatchAndRollback: (
    prevItem: ListPageItem<TPage>,
    variables: TVariables,
  ) => {
    patch: Partial<ListPageItem<TPage>>;
    rollback: Partial<ListPageItem<TPage>>;
  } | null;
  getErrorAction: (variables: TVariables) => string;
  addToast: (message: string, type?: ToastType) => void;
  onIdle: () => void;
}

export function createOptimisticRowMutationOptions<
  TPage extends ListPage<{ id: string }>,
  TQueryArg,
  TVariables extends { id: string },
>({
  getQueryArg,
  cache,
  counter,
  getPatchAndRollback,
  getErrorAction,
  addToast,
  onIdle,
}: OptimisticRowMutationConfig<TPage, TQueryArg, TVariables>) {
  return {
    onMutate: async (variables: TVariables) => {
      const capturedQueryArg = getQueryArg();
      await cache.cancel(capturedQueryArg);
      counter.increment();
      const current = cache.getData(capturedQueryArg);
      const prevItem = current?.data.find((item) => item.id === variables.id);
      const transition = prevItem ? getPatchAndRollback(prevItem, variables) : null;

      if (current && prevItem && transition) {
        cache.setData(
          capturedQueryArg,
          patchListItem(current, variables.id, (item) => ({ ...item, ...transition.patch })),
        );
      }

      return {
        capturedQueryArg,
        rollbackFields: transition?.rollback ?? null,
      };
    },
    onError: (
      err: { message?: string } | null | undefined,
      variables: TVariables,
      context:
        | { capturedQueryArg: TQueryArg; rollbackFields: Partial<ListPageItem<TPage>> | null }
        | undefined,
    ) => {
      if (context?.rollbackFields) {
        const current = cache.getData(context.capturedQueryArg);
        if (current) {
          cache.setData(
            context.capturedQueryArg,
            patchListItem(current, variables.id, (item) => ({
              ...item,
              ...context.rollbackFields,
            })),
          );
        }
      }
      addToast(formatActionError(err, getErrorAction(variables)), "error");
    },
    onSettled: () => {
      if (counter.decrement()) {
        onIdle();
      }
    },
  };
}
