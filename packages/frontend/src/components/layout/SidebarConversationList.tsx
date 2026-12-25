import { AlertCircle, Loader2, MessageSquare, Pencil, Search, Trash2, X } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../../app/providers/ToastProvider";
import { trpc } from "../../lib/trpc";
import { cn } from "../../lib/utils";
import type { Conversation } from "../../types";

export interface SidebarConversationListProps {
  expanded: boolean;
  conversations: Conversation[] | undefined;
  isLoading: boolean;
  error: unknown;
  activeConversationId: string | undefined;
  deletingConversationId: string | null;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  onSelectConversation: (id: string) => void;
  onRequestDelete: (conversation: Conversation) => void;
  mobileDrawerRef: RefObject<HTMLDivElement | null>;
}

export function SidebarConversationList({
  expanded,
  conversations,
  isLoading,
  error,
  activeConversationId,
  deletingConversationId,
  searchQuery,
  onSearchQueryChange,
  onSelectConversation,
  onRequestDelete,
  mobileDrawerRef,
}: SidebarConversationListProps) {
  const utils = trpc.useUtils();
  const { addToast } = useToast();

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameSubmittedRef = useRef(false);
  const restoreFocusConvIdRef = useRef<string | null>(null);
  const conversationButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const renameConversation = trpc.agent.updateConversationTitle.useMutation({
    onSuccess: (_, variables) => {
      utils.agent.listConversations.invalidate();
      setRenamingId((curr) => (curr === variables.id ? null : curr));
    },
    onError: () => {
      renameSubmittedRef.current = false;
      addToast("Failed to rename conversation. Please try again.", "error");
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
      });
    },
  });

  useEffect(() => {
    if (renamingId) {
      renameSubmittedRef.current = false;
      const timer = setTimeout(() => renameInputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }

    if (restoreFocusConvIdRef.current) {
      const targetId = restoreFocusConvIdRef.current;
      restoreFocusConvIdRef.current = null;
      const rafId = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || active === mobileDrawerRef.current) {
          conversationButtonRefs.current[targetId]?.focus();
        }
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [renamingId, mobileDrawerRef]);

  const trimmedSearch = searchQuery.trim();
  const filteredConversations = useMemo(
    () =>
      conversations?.filter((conv) => {
        if (!trimmedSearch) return true;
        const q = trimmedSearch.toLowerCase();
        return (conv.title || "").toLowerCase().includes(q);
      }),
    [conversations, trimmedSearch],
  );

  const handleStartRename = (e: React.MouseEvent, id: string, currentTitle: string) => {
    e.stopPropagation();
    restoreFocusConvIdRef.current = null;
    setRenamingId(id);
    setRenameValue(currentTitle || "");
  };

  const handleRenameSubmit = (id: string) => {
    if (renameConversation.isPending || renameSubmittedRef.current) return;
    renameSubmittedRef.current = true;
    const trimmed = renameValue.trim();
    if (trimmed) {
      renameConversation.mutate({ id, title: trimmed });
    } else {
      setRenamingId(null);
    }
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (e.key === "Enter") {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      restoreFocusConvIdRef.current = id;
      handleRenameSubmit(id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      if (renameConversation.isPending) return;
      renameSubmittedRef.current = true;
      restoreFocusConvIdRef.current = id;
      setRenamingId(null);
    }
  };

  return (
    <>
      {expanded && conversations && (conversations.length > 3 || searchQuery !== "") && (
        <div className="relative px-1">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-faded pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            name="search-conversations"
            aria-label="Search conversations"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchQuery) {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopPropagation();
                onSearchQueryChange("");
              }
            }}
            placeholder="Search chats…"
            className="w-full pl-8 pr-11 [@media(pointer:fine)]:pr-8 py-2 [@media(pointer:fine)]:py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-0 text-base md:text-xs bg-white/70 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-text/80 placeholder:text-ink-faded transition-[background-color,border-color,box-shadow] duration-200 focus:bg-white [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange("")}
              aria-label="Clear conversation search"
              className="absolute right-1 top-1/2 -translate-y-1/2 h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-full text-gray-600 hover:text-ink hover:bg-black/5 transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-hide px-1 py-0.5">
        {expanded && (
          <>
            <div className="mb-2 px-1">
              <span className="text-[12px] font-medium text-ink-faded">Recent</span>
            </div>

            {isLoading && (
              <div className="space-y-1.5 px-1" role="status">
                <span className="sr-only">Loading conversations…</span>
                <div className="h-8 rounded-full bg-black/5 animate-pulse" />
                <div className="h-8 rounded-full bg-black/5 animate-pulse w-5/6" />
              </div>
            )}

            {Boolean(error) && (
              <div
                role="alert"
                className="mx-1 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-500" aria-hidden="true" />
                <span>Could not load conversations.</span>
              </div>
            )}

            {!isLoading &&
              !error &&
              (!filteredConversations || filteredConversations.length === 0) && (
                <div
                  role={trimmedSearch ? "status" : undefined}
                  aria-live={trimmedSearch ? "polite" : undefined}
                  className="flex flex-col items-center justify-center py-8 px-3 text-center"
                >
                  <MessageSquare className="h-7 w-7 text-gray-300 mb-2" aria-hidden="true" />
                  <p className="text-xs text-ink-faded leading-relaxed">
                    {trimmedSearch ? "No matching conversations" : "No conversations yet"}
                  </p>
                </div>
              )}

            <div className="space-y-0.5">
              {filteredConversations?.map((conv) => {
                const isActive = activeConversationId === conv.id;
                const isDeleting = deletingConversationId === conv.id;
                const isRenaming = renamingId === conv.id;
                const title = conv.title || "New chat";

                if (isRenaming) {
                  return (
                    <div
                      key={conv.id}
                      className="flex items-center gap-3 py-2 px-3 min-h-[44px] [@media(pointer:fine)]:min-h-[36px] rounded-full bg-white ring-1 ring-gray-300 focus-within:ring-2 focus-within:ring-purple-text/80"
                    >
                      {renameConversation.isPending ? (
                        <Loader2
                          className="h-4 w-4 shrink-0 text-gray-500 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <MessageSquare
                          className="h-4 w-4 shrink-0 text-gray-500"
                          aria-hidden="true"
                        />
                      )}
                      <input
                        ref={renameInputRef}
                        name="rename-conversation"
                        aria-label="Conversation title"
                        maxLength={200}
                        disabled={renameConversation.isPending}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => handleRenameKeyDown(e, conv.id)}
                        onBlur={(e) => {
                          if (renameConversation.isPending) return;
                          if (e.relatedTarget !== null) {
                            restoreFocusConvIdRef.current = null;
                          }
                          handleRenameSubmit(conv.id);
                        }}
                        className="text-base md:text-sm flex-1 min-w-0 bg-transparent border-b border-gray-400 focus:border-gray-800 focus:outline-none py-0 px-0 disabled:opacity-60"
                      />
                    </div>
                  );
                }

                return (
                  <div key={conv.id} className="relative group">
                    <button
                      ref={(el) => {
                        conversationButtonRefs.current[conv.id] = el;
                      }}
                      type="button"
                      onClick={() => onSelectConversation(conv.id)}
                      aria-label={title}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 py-2 px-3 min-h-[44px] [@media(pointer:fine)]:min-h-[36px] rounded-full transition-colors duration-150 shrink-0 w-full",
                        isActive
                          ? "bg-sidebar-active text-sidebar-active-foreground font-medium"
                          : "hover:bg-black/5 text-gray-700",
                      )}
                    >
                      <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span
                        className="text-sm truncate text-left flex-1 pr-[5.75rem] [@media(hover:hover)]:pr-2 [@media(hover:hover)]:group-hover:pr-14 [@media(hover:hover)]:group-focus-within:pr-14"
                        dir="auto"
                      >
                        {title}
                      </span>
                    </button>

                    <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => handleStartRename(e, conv.id, conv.title || "")}
                        className="h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 inline-flex items-center justify-center hover:bg-black/10 rounded-full text-gray-600 hover:text-ink transition-colors"
                        title="Rename chat"
                        aria-label={`Rename ${title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDelete(conv);
                        }}
                        disabled={isDeleting}
                        className="h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 inline-flex items-center justify-center hover:bg-black/10 rounded-full text-gray-600 hover:text-red-600 transition-colors"
                        title="Delete chat"
                        aria-label={`Delete ${title}`}
                      >
                        {isDeleting ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin text-red-500"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}
