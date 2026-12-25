import { ArrowLeft, Home } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { ROUTES, WORKSPACE_NAV_ITEMS } from "../config";
import { useDocumentTitle } from "../hooks";
import { withPreservedDemoParam } from "../lib/url-state";

export function NotFoundPage() {
  useDocumentTitle("Not Found");
  const navigate = useNavigate();
  const location = useLocation();
  const chatHome = withPreservedDemoParam(ROUTES.CHAT, location.search);

  const handleGoBack = () => {
    const historyState =
      typeof window !== "undefined" ? (window.history.state as { idx?: number } | null) : null;
    if (typeof historyState?.idx === "number" && historyState.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(chatHome);
  };

  return (
    <div className="h-full overflow-y-auto flex flex-col items-center text-center px-4 pt-16 pb-8 md:pt-0 md:pb-0">
      <div className="my-auto space-y-4 max-w-md w-full md:py-6">
        <p className="text-6xl font-bold text-gray-200 select-none" aria-hidden="true">
          404
        </p>
        <h1 className="text-xl font-semibold text-gray-900">Page not found</h1>
        <p className="text-gray-500 text-sm leading-relaxed">
          No workspace view exists at{" "}
          <code className="px-1.5 py-0.5 rounded-md bg-surface text-ink text-xs break-all">
            {location.pathname}
          </code>
          .
        </p>
        <div className="flex gap-3 justify-center pt-2">
          <Button type="button" variant="outline" onClick={handleGoBack}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
            Go Back
          </Button>
          <Button type="button" onClick={() => navigate(chatHome)}>
            <Home className="h-4 w-4 mr-2" aria-hidden="true" />
            Home
          </Button>
        </div>
        <nav
          aria-label="Workspace sections"
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-3 border-t border-gray-100"
        >
          {WORKSPACE_NAV_ITEMS.map(({ id, path, label }) => (
            <Link
              key={id}
              to={withPreservedDemoParam(path, location.search)}
              className="inline-flex items-center min-h-[44px] [@media(pointer:fine)]:min-h-0 px-2 text-xs font-medium text-gray-500 hover:text-ink transition-colors"
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
