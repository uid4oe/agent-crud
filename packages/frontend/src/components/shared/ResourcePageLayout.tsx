import type { ReactNode } from "react";
import { PageError } from "../feedback";

const SKELETON_KEYS = ["sk-a", "sk-b", "sk-c", "sk-d", "sk-e"];
const ROW_CARD_KEYS = ["rc-a", "rc-b", "rc-c"];

interface ResourcePageLayoutProps {
  isLoading: boolean;
  error: { message: string } | null;
  resourceName: string;
  title?: string;
  skeletonColumns?: number;
  skeletonLayout?: "columns" | "rows";
  onRetry?: () => void;
  children: ReactNode;
}

export function ResourcePageLayout({
  isLoading,
  error,
  resourceName,
  title,
  skeletonColumns = 3,
  skeletonLayout = "columns",
  onRetry,
  children,
}: ResourcePageLayoutProps) {
  if (isLoading) {
    const displayTitle =
      title ??
      (resourceName ? `${resourceName.charAt(0).toUpperCase()}${resourceName.slice(1)}` : "");
    const loadingLabel = (title ?? resourceName).toLowerCase();
    const gridClasses =
      skeletonColumns > 3
        ? "grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-6"
        : "grid grid-cols-1 md:grid-cols-3 gap-6";

    return (
      <div className="h-full overflow-y-auto p-6 pt-16 md:pt-8 md:p-8 mx-auto w-full">
        {displayTitle && <h1 className="sr-only">{displayTitle}</h1>}
        <div role="status" aria-live="polite" aria-atomic="true">
          <span className="sr-only">Loading {loadingLabel}…</span>
          <div aria-hidden="true" className="space-y-6">
            <div className="flex items-center justify-between gap-3 pb-2">
              <div>
                <div className="h-8 w-28 bg-gray-100 rounded-lg animate-pulse" />
                <div className="h-4 w-20 bg-gray-100 rounded mt-2 animate-pulse" />
              </div>
              <div className="h-11 w-32 bg-gray-100 rounded-full animate-pulse shrink-0" />
            </div>
            {skeletonLayout === "rows" ? (
              <div className="flex flex-col gap-5">
                {SKELETON_KEYS.slice(0, Math.min(skeletonColumns, 3)).map((key) => (
                  <div key={key} className="space-y-3">
                    <div className="flex items-center gap-2 px-1">
                      <div className="h-4 w-20 bg-gray-100 rounded animate-pulse" />
                      <div className="h-5 w-7 bg-gray-100 rounded-full animate-pulse" />
                    </div>
                    <div className="rounded-2xl bg-gray-50 p-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {ROW_CARD_KEYS.map((cardKey) => (
                          <div
                            key={cardKey}
                            className="rounded-2xl bg-white border border-gray-100 p-4 space-y-3"
                          >
                            <div className="h-8 w-8 bg-gray-100 rounded-xl animate-pulse" />
                            <div className="h-4 w-3/4 bg-gray-100 rounded animate-pulse" />
                            <div className="h-3 w-full bg-gray-50 rounded animate-pulse" />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={gridClasses}>
                {SKELETON_KEYS.slice(0, skeletonColumns).map((key) => (
                  <div key={key} className="rounded-2xl bg-gray-50 p-3 min-h-[200px]">
                    <div className="h-4 w-16 bg-gray-100 rounded animate-pulse mb-3" />
                    <div className="rounded-2xl border border-gray-100 p-5 space-y-3">
                      <div className="h-8 w-8 bg-gray-100 rounded-xl animate-pulse" />
                      <div className="h-4 w-3/4 bg-gray-100 rounded animate-pulse" />
                      <div className="h-3 w-full bg-gray-50 rounded animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return <PageError resourceName={resourceName} message={error.message} onRetry={onRetry} />;
  }

  return (
    <div className="space-y-6 h-full overflow-y-auto p-6 pt-16 md:pt-8 md:p-8 mx-auto w-full">
      {children}
    </div>
  );
}
