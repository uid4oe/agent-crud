import { FileText, ListTodo, type LucideIcon, MessageSquare, Target } from "lucide-react";
import { ROUTES, WORKSPACE_NAV_ITEMS, type WorkspaceNavId } from "../../config";

const WORKSPACE_NAV_ICONS: Record<WorkspaceNavId, LucideIcon> = {
  chat: MessageSquare,
  tasks: ListTodo,
  notes: FileText,
  goals: Target,
};

export const WORKSPACE_NAV_LINKS = WORKSPACE_NAV_ITEMS.map((item) => ({
  ...item,
  icon: WORKSPACE_NAV_ICONS[item.id],
}));

export function isWorkspaceRouteActive(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function shouldNavigateToChatOnDemoReset(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const staysOnCurrentRoute =
    isWorkspaceRouteActive(normalized, ROUTES.TASKS) ||
    isWorkspaceRouteActive(normalized, ROUTES.NOTES) ||
    isWorkspaceRouteActive(normalized, ROUTES.GOALS) ||
    normalized === ROUTES.CHAT;
  return !staysOnCurrentRoute;
}
