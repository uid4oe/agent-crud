/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, useCallback, useState } from "react";
import { createBrowserRouter, Navigate, useLocation } from "react-router-dom";
import { ErrorBoundary } from "../../components/feedback/ErrorBoundary";
import { MainLayout } from "../../components/layout/MainLayout";
import { ROUTES } from "../../config";
import { withPreservedDemoParam } from "../../lib/url-state";
import { ChatPage } from "../../pages/ChatPage";

const TasksPage = lazy(() =>
  import("../../pages/TasksPage").then((m) => ({ default: m.TasksPage })),
);
const NotesPage = lazy(() =>
  import("../../pages/NotesPage").then((m) => ({ default: m.NotesPage })),
);
const GoalsPage = lazy(() =>
  import("../../pages/GoalsPage").then((m) => ({ default: m.GoalsPage })),
);
const NotFoundPage = lazy(() =>
  import("../../pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);

function RouteFallback() {
  return (
    <div
      className="flex-1 h-full w-full bg-white p-6 md:p-8"
      role="status"
      aria-label="Loading view"
    >
      <span className="sr-only">Loading page…</span>
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="h-8 w-36 rounded-xl bg-surface animate-pulse" />
        <div className="h-10 w-72 max-w-full rounded-2xl bg-surface/70 animate-pulse" />
      </div>
    </div>
  );
}

function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const [key, setKey] = useState(0);
  const handleReset = useCallback(() => setKey((k) => k + 1), []);

  return (
    <ErrorBoundary key={key} onReset={handleReset}>
      {children}
    </ErrorBoundary>
  );
}

function LazyRoute({ children }: { children: React.ReactNode }) {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<RouteFallback />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}

function RootRedirect() {
  const { search } = useLocation();
  return <Navigate to={withPreservedDemoParam(ROUTES.CHAT, search)} replace />;
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <MainLayout />,
    children: [
      {
        index: true,
        element: <RootRedirect />,
      },
      {
        path: "chat",
        element: (
          <RouteErrorBoundary>
            <ChatPage />
          </RouteErrorBoundary>
        ),
      },
      {
        path: "chat/:conversationId",
        element: (
          <RouteErrorBoundary>
            <ChatPage />
          </RouteErrorBoundary>
        ),
      },
      {
        path: "tasks",
        element: (
          <LazyRoute>
            <TasksPage />
          </LazyRoute>
        ),
      },
      {
        path: "notes",
        element: (
          <LazyRoute>
            <NotesPage />
          </LazyRoute>
        ),
      },
      {
        path: "goals",
        element: (
          <LazyRoute>
            <GoalsPage />
          </LazyRoute>
        ),
      },
      {
        path: "*",
        element: (
          <LazyRoute>
            <NotFoundPage />
          </LazyRoute>
        ),
      },
    ],
  },
]);
