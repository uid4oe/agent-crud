import { AlertCircle, CheckCircle2, ChevronDown, Loader2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "../../lib/utils";
import type { AgentTrace, AgentTraceToolCall } from "../../types";
import { getAgentDisplayMeta } from "./agent-display";

export interface AgentTraceCardProps {
  trace: AgentTrace;
  isStreaming?: boolean;
  defaultExpanded?: boolean;
  expanded?: boolean | null;
  onExpandedChange?: (expanded: boolean) => void;
  trailingAction?: ReactNode;
}

function ToolStatusIcon({ status }: { status: AgentTraceToolCall["status"] }) {
  if (status === "running") {
    return (
      <Loader2
        role="img"
        aria-label="Running"
        className="h-3.5 w-3.5 text-gray-500 animate-spin shrink-0"
      />
    );
  }
  if (status === "error") {
    return (
      <AlertCircle role="img" aria-label="Error" className="h-3.5 w-3.5 text-red-600 shrink-0" />
    );
  }
  return (
    <CheckCircle2
      role="img"
      aria-label="Succeeded"
      className="h-3.5 w-3.5 text-emerald-600 shrink-0"
    />
  );
}

const ARGS_EXPAND_THRESHOLD = 72;

function ToolArgsSummary({ summary }: { summary: string }) {
  const [argsExpanded, setArgsExpanded] = useState(false);

  if (summary.length <= ARGS_EXPAND_THRESHOLD) {
    return <p className="text-[11px] text-gray-500 font-mono break-words">{summary}</p>;
  }

  return (
    <button
      type="button"
      aria-expanded={argsExpanded}
      onClick={() => setArgsExpanded((prev) => !prev)}
      className={cn(
        "block w-full text-left text-[11px] text-gray-500 hover:text-ink font-mono rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-text transition-colors",
        argsExpanded ? "whitespace-pre-wrap break-all" : "truncate",
      )}
    >
      {summary}
    </button>
  );
}

export function AgentTraceCard({
  trace,
  isStreaming = false,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onExpandedChange,
  trailingAction,
}: AgentTraceCardProps) {
  const panelId = useId();
  const [internalExpanded, setInternalExpanded] = useState<boolean | null>(null);

  const userExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const hasRunningTool = trace.tools.some((tool) => tool.status === "running");
  const expanded = userExpanded !== null ? userExpanded : Boolean(defaultExpanded);

  const handleToggle = () => {
    const next = !expanded;
    if (onExpandedChange) {
      onExpandedChange(next);
    } else {
      setInternalExpanded(next);
    }
  };

  const meta = getAgentDisplayMeta(trace.routedAgent);
  const toolCount = trace.tools.length;
  const secondaryLabel = hasRunningTool
    ? "Running…"
    : toolCount === 0 && isStreaming
      ? "Routing…"
      : toolCount > 0
        ? `${toolCount} ${toolCount === 1 ? "tool" : "tools"}`
        : null;

  const runningToolNames = trace.tools
    .filter((t) => t.status === "running")
    .map((t) => t.toolName)
    .join(", ");

  const liveAnnouncement = isStreaming
    ? hasRunningTool
      ? `${meta.label}: running ${runningToolNames}`
      : toolCount === 0
        ? `${meta.label}: routing request`
        : `${meta.label}: completed ${toolCount} ${toolCount === 1 ? "tool" : "tools"}`
    : "";

  return (
    <div className="mb-2">
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={handleToggle}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[44px] [@media(pointer:fine)]:min-h-[26px] rounded-full text-[11px] font-medium bg-surface hover:bg-surface-hover text-ink-secondary hover:text-ink transition-colors"
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full shrink-0",
              meta.dotClassName,
              hasRunningTool && "animate-pulse",
            )}
            aria-hidden="true"
          />
          <span>{meta.label}</span>
          {secondaryLabel && (
            <>
              <span className="text-ink-faded" aria-hidden="true">
                ·
              </span>
              <span className="text-ink-faded font-normal tabular-nums">{secondaryLabel}</span>
            </>
          )}
          <ChevronDown
            className={cn(
              "h-3 w-3 text-ink-faded transition-transform duration-150",
              expanded && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>

        {trailingAction}
      </div>

      {expanded && (
        <div
          id={panelId}
          className="mt-2 rounded-xl border border-gray-200/80 bg-surface/50 px-3 py-2.5 space-y-2 text-xs"
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-faded shrink-0">
              Route
            </span>
            <p className="text-ink-secondary leading-snug break-words min-w-0">{trace.rationale}</p>
          </div>

          {trace.tools.length > 0 ? (
            <ol className="space-y-1.5">
              {trace.tools.map((tool) => (
                <li
                  key={tool.id}
                  className="rounded-lg border border-gray-200/70 bg-white px-2.5 py-1.5 space-y-0.5 min-w-0"
                >
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <ToolStatusIcon status={tool.status} />
                    <code className="font-mono text-[11px] font-semibold text-ink break-all">
                      {tool.toolName}
                    </code>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium tracking-wider uppercase bg-gray-100 text-gray-600">
                      {tool.access}
                    </span>
                    {tool.crossDomain && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-800">
                        Cross-domain
                      </span>
                    )}
                  </div>

                  {tool.argsSummary && <ToolArgsSummary summary={tool.argsSummary} />}

                  {tool.resultSummary && (
                    <p className="text-[11px] text-ink-secondary leading-snug break-words">
                      {tool.resultSummary}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[11px] text-ink-faded italic">
              {isStreaming
                ? "Selecting specialist agent…"
                : "Answered directly without tool calls."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
