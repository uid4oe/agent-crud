import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useKeyboardShortcuts } from "../../hooks";
import { withPreservedDemoParam } from "../../lib/url-state";
import { cn } from "../../lib/utils";
import { isWorkspaceRouteActive, WORKSPACE_NAV_LINKS } from "./nav-items";
import { Sidebar } from "./Sidebar";

export function MainLayout() {
  useKeyboardShortcuts();
  const location = useLocation();

  return (
    <div className="flex h-dvh bg-surface text-ink font-sans overflow-hidden pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-[calc(0.75rem+env(safe-area-inset-top))] focus:left-[calc(0.75rem+env(safe-area-inset-left))] focus:z-[120] focus:px-4 focus:py-2 focus:rounded-full focus:bg-ink focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Sidebar />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 bg-white relative md:rounded-[1.5rem] shadow-sm flex flex-col min-w-0 overflow-hidden md:m-2 md:ml-0 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 focus:outline-none"
      >
        <Outlet />
      </main>

      <nav
        aria-label="Mobile workspace navigation"
        className="fixed inset-x-0 bottom-0 z-30 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] bg-white/95 backdrop-blur border-t border-gray-200/80 grid grid-cols-4 md:hidden"
      >
        {WORKSPACE_NAV_LINKS.map(({ id, path, label, icon: Icon }) => {
          const isActive = isWorkspaceRouteActive(location.pathname, path);
          return (
            <NavLink
              key={id}
              to={withPreservedDemoParam(path, location.search)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors relative",
                isActive ? "text-purple-text" : "text-gray-500 hover:text-gray-800",
              )}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-purple-text"
                />
              )}
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
