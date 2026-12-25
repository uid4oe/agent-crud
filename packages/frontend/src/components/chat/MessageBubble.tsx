import { QueryClientContext } from "@tanstack/react-query";
import { Check, Copy, FileText, ListTodo, Target } from "lucide-react";
import { memo, useCallback, useContext, useMemo } from "react";
import { useOptionalToast } from "../../app/providers/ToastProvider";
import { useCopyFeedback } from "../../hooks";
import type { DisplayMessage } from "../../hooks/useChat";
import { type MessageSegment, parseMessage } from "../../lib/message-parser";
import { cn } from "../../lib/utils";
import type { Goal, Note, Task } from "../../types";
import { AgentIcon } from "./AgentIcon";
import { AgentTraceCard } from "./AgentTraceCard";
import { getAgentDisplayMeta } from "./agent-display";
import { type PanelDomain, useEntityPanelActions } from "./EntityPanelContext";
import { LoadingDots } from "./LoadingDots";
import { preloadWorkspacePanel } from "./lazy-chat-modules";
import MarkdownRenderer from "./MarkdownRenderer";
import {
  lookupCachedWorkspaceEntity,
  useWorkspaceCacheRevision,
  type WorkspaceEntityDomain,
} from "./workspace-entity-cache";

interface MessageBubbleProps {
  msg: DisplayMessage;
  turnKey?: string;
  traceExpanded?: boolean | null;
  onTraceExpandedChange?: (turnKey: string, expanded: boolean) => void;
}

type CardSegment = Exclude<MessageSegment, { type: "text" }>;

const MAX_INLINE_CHIPS = 4;

interface EntityChipButtonProps {
  icon: typeof ListTodo;
  iconColorClassName: string;
  title: string;
  badgeLabel: string;
  badgeClassName: string;
  ariaLabel: string;
  isRemoved: boolean;
  onClick: () => void;
}

function EntityChipButton({
  icon: Icon,
  iconColorClassName,
  title,
  badgeLabel,
  badgeClassName,
  ariaLabel,
  isRemoved,
  onClick,
}: EntityChipButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={preloadWorkspacePanel}
      onFocus={preloadWorkspacePanel}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-2 px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-[34px] rounded-xl border text-left transition-colors duration-150 active:scale-[0.98] max-w-full",
        isRemoved
          ? "bg-surface/40 border-dashed border-gray-300 hover:bg-surface/60"
          : "bg-surface/80 hover:bg-surface-hover border-gray-200/70",
      )}
    >
      <Icon
        className={cn("h-3.5 w-3.5 shrink-0", isRemoved ? "text-ink-faded" : iconColorClassName)}
        aria-hidden="true"
      />
      <span
        className={cn(
          "text-xs font-medium truncate max-w-[180px]",
          isRemoved ? "text-ink-faded line-through" : "text-ink",
        )}
      >
        {title}
      </span>
      <span
        className={cn(
          "text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 capitalize",
          badgeClassName,
        )}
      >
        {badgeLabel}
      </span>
    </button>
  );
}

const InlineEntityChips = memo(function InlineEntityChips({ cards }: { cards: CardSegment[] }) {
  const { openPanel, highlightEntity, clearFilter, setFilteredEntityIds } = useEntityPanelActions();
  const toast = useOptionalToast();
  const queryClient = useContext(QueryClientContext);

  const visible = useMemo(() => cards.slice(0, MAX_INLINE_CHIPS), [cards]);
  const visibleDomains = useMemo<WorkspaceEntityDomain[]>(
    () =>
      visible.map((card) =>
        card.type === "task-card" ? "task" : card.type === "note-card" ? "note" : "goal",
      ),
    [visible],
  );
  useWorkspaceCacheRevision(queryClient, visibleDomains);

  if (cards.length === 0) return null;

  const remaining = cards.length - visible.length;

  const handleOpenEntity = (domain: PanelDomain, entityId: string, isRemoved: boolean) => {
    const notifyMissing = () => {
      toast?.addToast("That item is no longer in your workspace.", "info");
    };
    if (isRemoved) {
      notifyMissing();
      return;
    }
    clearFilter();
    openPanel(domain);
    highlightEntity(entityId, notifyMissing);
  };

  const handleOpenAll = () => {
    const grouped: Partial<Record<PanelDomain, string[]>> = {};
    let primaryDomain: PanelDomain = "tasks";
    let firstSet = false;

    for (const card of cards) {
      const domain: PanelDomain =
        card.type === "task-card" ? "tasks" : card.type === "note-card" ? "notes" : "goals";
      if (!firstSet) {
        primaryDomain = domain;
        firstSet = true;
      }
      if (!grouped[domain]) grouped[domain] = [];
      grouped[domain]?.push(card.data.id);
    }

    setFilteredEntityIds(grouped);
    openPanel(primaryDomain);
  };

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {visible.map((card) => {
        if (card.type === "task-card") {
          const { entity: liveTask, isRemoved } = lookupCachedWorkspaceEntity<Task>(
            queryClient,
            "task",
            card.data.id,
            card.data.updatedAt,
          );
          const task = liveTask ?? card.data;
          const statusLabel = isRemoved
            ? "removed"
            : task.status === "completed"
              ? "done"
              : task.priority === "high"
                ? "high"
                : typeof task.status === "string"
                  ? task.status.replace("_", " ")
                  : "pending";
          const badgeClassName = isRemoved
            ? "bg-gray-100 text-gray-600"
            : task.status === "completed"
              ? "bg-emerald-50 text-emerald-700"
              : task.priority === "high"
                ? "bg-red-50 text-red-700"
                : "bg-gray-100 text-gray-600";
          return (
            <EntityChipButton
              key={`task-${task.id}`}
              icon={ListTodo}
              iconColorClassName="text-blue-600"
              title={task.title}
              badgeLabel={isRemoved ? "Removed" : statusLabel}
              badgeClassName={badgeClassName}
              ariaLabel={`Task: ${task.title} (${statusLabel})`}
              isRemoved={isRemoved}
              onClick={() => handleOpenEntity("tasks", task.id, isRemoved)}
            />
          );
        }

        if (card.type === "note-card") {
          const { entity: liveNote, isRemoved } = lookupCachedWorkspaceEntity<Note>(
            queryClient,
            "note",
            card.data.id,
            card.data.updatedAt,
          );
          const note = liveNote ?? card.data;
          return (
            <EntityChipButton
              key={`note-${note.id}`}
              icon={FileText}
              iconColorClassName="text-violet-600"
              title={note.title}
              badgeLabel={isRemoved ? "Removed" : note.category}
              badgeClassName="bg-gray-100 text-gray-600"
              ariaLabel={`Note: ${note.title} (${isRemoved ? "removed" : note.category})`}
              isRemoved={isRemoved}
              onClick={() => handleOpenEntity("notes", note.id, isRemoved)}
            />
          );
        }

        const { entity: liveGoal, isRemoved } = lookupCachedWorkspaceEntity<Goal>(
          queryClient,
          "goal",
          card.data.id,
          card.data.updatedAt,
        );
        const goal = liveGoal ?? card.data;
        const doneCount = goal.milestones?.filter((m) => m.completed).length ?? 0;
        const totalCount = goal.milestones?.length ?? 0;
        const ariaSummary = isRemoved
          ? "removed"
          : totalCount > 0
            ? `${doneCount} of ${totalCount} milestones`
            : goal.category;
        return (
          <EntityChipButton
            key={`goal-${goal.id}`}
            icon={Target}
            iconColorClassName="text-emerald-600"
            title={goal.title}
            badgeLabel={
              isRemoved ? "Removed" : totalCount > 0 ? `${doneCount}/${totalCount}` : goal.category
            }
            badgeClassName={cn(
              "tabular-nums",
              isRemoved ? "bg-gray-100 text-gray-600" : "bg-emerald-50 text-emerald-700",
            )}
            ariaLabel={`Goal: ${goal.title} (${ariaSummary})`}
            isRemoved={isRemoved}
            onClick={() => handleOpenEntity("goals", goal.id, isRemoved)}
          />
        );
      })}

      {remaining > 0 && (
        <button
          type="button"
          onClick={handleOpenAll}
          onPointerEnter={preloadWorkspacePanel}
          onFocus={preloadWorkspacePanel}
          className="inline-flex items-center px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-[34px] rounded-xl bg-surface hover:bg-surface-hover border border-gray-200/70 text-ink-secondary hover:text-ink text-xs font-medium transition-colors active:scale-[0.98] tabular-nums"
        >
          +{remaining} more
        </button>
      )}
    </div>
  );
});

export const MessageBubble = memo(function MessageBubble({
  msg,
  turnKey,
  traceExpanded,
  onTraceExpandedChange,
}: MessageBubbleProps) {
  const toast = useOptionalToast();
  const handleCopyError = useCallback(() => {
    toast?.addToast("Couldn't copy to clipboard. Please copy manually.", "error");
  }, [toast]);
  const { copied, copy } = useCopyFeedback({
    timeoutMs: 1800,
    onError: handleCopyError,
  });
  const isModel = msg.role === "model";

  const handleTraceExpandedChange = useMemo(() => {
    if (!onTraceExpandedChange || !turnKey) return undefined;
    return (nextExpanded: boolean) => onTraceExpandedChange(turnKey, nextExpanded);
  }, [onTraceExpandedChange, turnKey]);

  const parsed = useMemo(
    () => (isModel ? parseMessage(msg.content) : null),
    [isModel, msg.content],
  );

  const plainText = parsed ? parsed.cleanText : msg.content;
  const routingAgent = parsed ? parsed.routingAgent : null;
  const trace = isModel ? (msg.trace ?? parsed?.trace ?? null) : null;

  // Deduplicate entity chips by both ID and normalized (domain + title)
  const entityCards = useMemo<CardSegment[]>(() => {
    if (!parsed || msg.isStreaming) return [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const cards: CardSegment[] = [];

    const pushUnique = (card: CardSegment) => {
      const idKey = `${card.type}:${card.data.id}`;
      const titleKey = `${card.type}:${card.data.title.trim().toLowerCase()}`;
      if (seenIds.has(idKey) || seenTitles.has(titleKey)) return;
      seenIds.add(idKey);
      seenTitles.add(titleKey);
      cards.push(card);
    };

    for (const task of parsed.tasks) pushUnique({ type: "task-card", data: task });
    for (const note of parsed.notes) pushUnique({ type: "note-card", data: note });
    for (const goal of parsed.goals) pushUnique({ type: "goal-card", data: goal });
    return cards;
  }, [parsed, msg.isStreaming]);

  const canCopy = !msg.isStreaming && Boolean(plainText.trim());

  const handleCopyMessage = () => {
    if (!plainText) return;
    void copy(plainText);
  };

  const copyButton = canCopy ? (
    <button
      type="button"
      onClick={handleCopyMessage}
      aria-label={copied ? "Copied" : "Copy message"}
      title={copied ? "Copied" : isModel ? "Copy response" : "Copy message"}
      className={cn(
        "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 inline-flex items-center justify-center p-1.5 rounded-md text-gray-500 hover:text-gray-700 hover:bg-surface transition-[opacity,color,background-color] duration-150 shrink-0",
        isModel ? "ml-auto" : "mt-2",
      )}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </button>
  ) : null;

  const staticAgentMeta = !trace && routingAgent ? getAgentDisplayMeta(routingAgent) : null;

  if (!isModel) {
    return (
      <div className="flex w-full group animate-message-in justify-end items-start gap-1.5">
        {copyButton}
        <div className="max-w-[82%] sm:max-w-[76%] bg-surface text-ink rounded-[24px] px-4 sm:px-5 py-3 text-[15px] leading-relaxed min-w-0">
          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
        </div>
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {copied ? "Copied to clipboard" : ""}
        </span>
      </div>
    );
  }

  return (
    <div className="flex w-full group animate-message-in justify-start">
      <AgentIcon className="flex-shrink-0 mr-3 mt-0.5" pulse={msg.isStreaming} />

      <div className="flex-1 min-w-0 pt-0.5 text-[15px] leading-relaxed text-ink">
        {/* Single quiet metadata line per assistant message */}
        {trace ? (
          <AgentTraceCard
            trace={trace}
            isStreaming={msg.isStreaming}
            expanded={traceExpanded}
            onExpandedChange={handleTraceExpandedChange}
            trailingAction={copyButton}
          />
        ) : staticAgentMeta || copyButton ? (
          <div className="mb-2 flex items-center justify-between gap-2">
            {staticAgentMeta ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-surface text-ink-secondary">
                <span
                  className={cn("h-1.5 w-1.5 rounded-full shrink-0", staticAgentMeta.dotClassName)}
                  aria-hidden="true"
                />
                {staticAgentMeta.label}
              </span>
            ) : (
              <span />
            )}
            {copyButton}
          </div>
        ) : null}

        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {copied ? "Copied to clipboard" : ""}
        </span>

        {plainText ? (
          <div className="relative min-w-0">
            <MarkdownRenderer content={plainText} isStreaming={msg.isStreaming} />
            {!msg.isStreaming && entityCards.length > 0 && (
              <InlineEntityChips cards={entityCards} />
            )}
          </div>
        ) : msg.isStreaming ? (
          <LoadingDots />
        ) : (
          <p className="text-ink-faded italic">No response</p>
        )}
      </div>
    </div>
  );
});
