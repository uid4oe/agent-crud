import { useQueryClient } from "@tanstack/react-query";
import { Download, Menu, Plus, RotateCcw, X } from "lucide-react";
import { memo, useCallback, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { useToast } from "../../app/providers/ToastProvider";
import { APP_NAME, env, ROUTES } from "../../config";
import { resetDemoStore } from "../../demo/demo-store";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useModalOverlay } from "../../lib/overlay";
import { trpc } from "../../lib/trpc";
import { withPreservedDemoParam } from "../../lib/url-state";
import { cn } from "../../lib/utils";
import type { Conversation } from "../../types";
import { DeleteDialog } from "../feedback/DeleteDialog";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  isWorkspaceRouteActive,
  shouldNavigateToChatOnDemoReset,
  WORKSPACE_NAV_LINKS,
} from "./nav-items";
import { SidebarConversationList } from "./SidebarConversationList";
import { WorkspaceExportDialog } from "./WorkspaceExportDialog";

export const Sidebar = memo(function Sidebar() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { conversationId } = useParams();
  const location = useLocation();
  const utils = trpc.useUtils();
  const queryClient = useQueryClient();
  const { addToast } = useToast();

  const resetDescriptionId = useId();
  const [isExpanded, setIsExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [prevIsMobile, setPrevIsMobile] = useState(isMobile);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const newChatButtonRef = useRef<HTMLButtonElement>(null);

  if (isMobile !== prevIsMobile) {
    setPrevIsMobile(isMobile);
    if (!isMobile && mobileOpen) {
      setMobileOpen(false);
    }
  }

  const {
    data: conversations,
    isLoading: isLoadingConversations,
    error: conversationsError,
  } = trpc.agent.listConversations.useQuery();

  const deleteConversation = trpc.agent.deleteConversation.useMutation({
    onSuccess: (_, deletedVariables) => {
      utils.agent.listConversations.invalidate();
      setDeleteTarget(null);
      addToast("Conversation deleted", "success");
      if (conversationId === deletedVariables.id) {
        navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
      }
    },
    onError: () => {
      addToast("Failed to delete conversation. Please try again.", "error");
    },
  });

  const closeMobileDrawer = useCallback(() => {
    if (isMobile) setMobileOpen(false);
  }, [isMobile]);

  useModalOverlay({
    open: isMobile && mobileOpen,
    containerRef: mobileDrawerRef,
    onClose: () => setMobileOpen(false),
    lockScroll: true,
  });

  const handleNewChat = () => {
    navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
    closeMobileDrawer();
  };

  const handleConversationClick = useCallback(
    (id: string) => {
      navigate(withPreservedDemoParam(`${ROUTES.CHAT}/${id}`, location.search));
      closeMobileDrawer();
    },
    [navigate, location.search, closeMobileDrawer],
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteConversation.mutateAsync({ id: deleteTarget.id });
    } catch {
      // Error toast is handled by deleteConversation.onError
    }
  };

  const handleResetDemo = () => {
    resetDemoStore();
    queryClient.invalidateQueries();
    setSearchQuery("");
    setResetDialogOpen(false);
    addToast("Demo workspace reset", "success");

    if (shouldNavigateToChatOnDemoReset(location.pathname)) {
      navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
    }
    closeMobileDrawer();
  };

  const expanded = isMobile ? true : isExpanded;
  const deletingConversationId = deleteConversation.isPending
    ? (deleteConversation.variables?.id ?? null)
    : null;

  const sidebarContent = (
    <div
      className={cn(
        "flex flex-col bg-surface h-full",
        isMobile ? "w-72" : "transition-[width] duration-200 ease-in-out",
        !isMobile && (isExpanded ? "w-64" : "w-[68px]"),
      )}
    >
      <div className="flex flex-col flex-1 overflow-hidden p-3 gap-4">
        <div
          className={cn(
            "flex items-center",
            isMobile ? "justify-between px-1" : expanded ? "gap-2 px-0.5" : "justify-center",
          )}
        >
          {isMobile ? (
            <>
              <span className="font-semibold text-sm text-ink tracking-tight">{APP_NAME}</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="h-11 w-11 inline-flex items-center justify-center rounded-full hover:bg-black/5 transition-[background-color,transform] duration-150 active:scale-90"
              >
                <X className="h-5 w-5 text-gray-600" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                aria-label={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
                aria-expanded={isExpanded}
                className="h-11 w-11 [@media(pointer:fine)]:h-10 [@media(pointer:fine)]:w-10 rounded-full hover:bg-black/5 transition-[background-color,transform] duration-150 active:scale-90 flex items-center justify-center shrink-0"
              >
                <Menu className="h-5 w-5 text-gray-700" aria-hidden="true" />
              </button>
              {expanded && (
                <span className="font-semibold text-sm text-ink tracking-tight pr-2 truncate">
                  {APP_NAME}
                </span>
              )}
            </>
          )}
        </div>

        <button
          ref={newChatButtonRef}
          type="button"
          onClick={handleNewChat}
          title={!expanded ? "New chat" : undefined}
          aria-label="New chat"
          className={cn(
            "flex items-center gap-3 bg-purple text-purple-foreground hover:bg-purple-hover transition-[background-color,transform] duration-200 active:scale-[0.97] shadow-sm shrink-0 overflow-hidden",
            expanded
              ? "px-4 py-3 rounded-2xl"
              : "w-[44px] h-[44px] justify-center mx-auto rounded-xl",
          )}
        >
          <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
          {expanded && <span className="font-medium text-sm whitespace-nowrap">New chat</span>}
        </button>

        <SidebarConversationList
          expanded={expanded}
          conversations={conversations}
          isLoading={isLoadingConversations}
          error={conversationsError}
          activeConversationId={conversationId}
          deletingConversationId={deletingConversationId}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onSelectConversation={handleConversationClick}
          onRequestDelete={setDeleteTarget}
          mobileDrawerRef={mobileDrawerRef}
        />
      </div>

      <div className={cn("border-t border-black/5 space-y-2", expanded ? "p-3" : "px-3 py-3.5")}>
        <nav aria-label="Workspace navigation" className="space-y-0.5">
          {WORKSPACE_NAV_LINKS.map(({ id, path, label, icon: Icon }) => {
            const isActive = isWorkspaceRouteActive(location.pathname, path);
            return (
              <NavLink
                key={id}
                to={withPreservedDemoParam(path, location.search)}
                onClick={closeMobileDrawer}
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 py-2 min-h-[44px] [@media(pointer:fine)]:min-h-[40px] rounded-full transition-colors duration-150 shrink-0",
                  expanded
                    ? "w-full px-3"
                    : "w-11 h-11 [@media(pointer:fine)]:w-10 [@media(pointer:fine)]:h-10 px-0 justify-center mx-auto",
                  isActive
                    ? "bg-sidebar-active text-sidebar-active-foreground"
                    : "hover:bg-black/5 text-gray-700",
                )}
                title={!expanded ? label : undefined}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {expanded && <span className="text-sm font-medium">{label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="pt-2 border-t border-black/5 space-y-0.5">
          <button
            type="button"
            onClick={() => setExportDialogOpen(true)}
            aria-label="Export workspace"
            title={!expanded ? "Export workspace" : undefined}
            className={cn(
              "flex items-center gap-3 min-h-[44px] [@media(pointer:fine)]:min-h-[40px] rounded-full text-xs font-medium text-ink-faded hover:text-ink hover:bg-black/5 transition-colors",
              expanded
                ? "w-full px-3 py-2"
                : "w-11 h-11 [@media(pointer:fine)]:w-10 [@media(pointer:fine)]:h-10 px-0 justify-center mx-auto",
            )}
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            {expanded && <span>Export workspace</span>}
          </button>

          {env.DEMO_MODE && (
            <button
              type="button"
              onClick={() => setResetDialogOpen(true)}
              aria-label="Reset demo"
              title={!expanded ? "Reset demo" : undefined}
              className={cn(
                "flex items-center gap-3 min-h-[44px] [@media(pointer:fine)]:min-h-[40px] rounded-full text-xs font-medium text-ink-faded hover:text-ink hover:bg-black/5 transition-colors",
                expanded
                  ? "w-full px-3 py-2"
                  : "w-11 h-11 [@media(pointer:fine)]:w-10 [@media(pointer:fine)]:h-10 px-0 justify-center mx-auto",
              )}
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              {expanded && <span>Reset demo</span>}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const dialogs = (
    <>
      <DeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        isLoading={deleteConversation.isPending}
        resourceType="Conversation"
        resourceName={deleteTarget?.title || "New chat"}
        fallbackFocus={() => newChatButtonRef.current ?? document.getElementById("main-content")}
      />

      <WorkspaceExportDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        onExportComplete={closeMobileDrawer}
      />

      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent size="sm" aria-describedby={resetDescriptionId}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <div className="bg-surface p-2 rounded-full">
                <RotateCcw className="h-5 w-5 text-gray-700" aria-hidden="true" />
              </div>
              Reset demo workspace
            </DialogTitle>
          </DialogHeader>
          <p id={resetDescriptionId} className="text-[15px] leading-relaxed text-gray-600">
            Restore all sample tasks, notes, goals, and conversations to their initial state? Local
            changes in this browser will be replaced.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setResetDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleResetDemo}>
              Reset demo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  if (isMobile) {
    return (
      <>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] left-[calc(0.75rem+env(safe-area-inset-left))] z-40 h-11 w-11 inline-flex items-center justify-center rounded-full bg-white shadow-md hover:bg-gray-50 transition-[background-color,transform] duration-200 active:scale-90 md:hidden"
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
        >
          <Menu className="h-5 w-5 text-gray-700" aria-hidden="true" />
        </button>

        {mobileOpen &&
          typeof document !== "undefined" &&
          createPortal(
            <>
              <div
                aria-hidden="true"
                className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] animate-in fade-in duration-200 md:hidden"
                onClick={() => setMobileOpen(false)}
              />
              <div
                ref={mobileDrawerRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label="Navigation menu"
                className="fixed inset-y-0 left-0 z-50 bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] animate-in slide-in-from-left duration-200 md:hidden shadow-xl focus:outline-none"
              >
                {sidebarContent}
              </div>
            </>,
            document.body,
          )}
        {dialogs}
      </>
    );
  }

  return (
    <>
      <aside aria-label="Conversations and navigation" className="h-full shrink-0">
        {sidebarContent}
      </aside>
      {dialogs}
    </>
  );
});
