import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentTrace } from "../../types";
import { AgentTraceCard } from "./AgentTraceCard";

const BASE_TRACE: AgentTrace = {
  version: 1,
  routedAgent: "TaskAgent",
  rationale: "Task creation intent routed to TaskAgent",
  crossDomain: false,
  totalDurationMs: 42,
  tools: [
    {
      id: "tool-1",
      toolName: "create_task",
      agentName: "TaskAgent",
      domain: "task",
      access: "write",
      crossDomain: false,
      argsSummary: 'title="Finalize launch checklist", priority=high',
      resultSummary: "Created task Finalize launch checklist",
      status: "ok",
      durationMs: 18,
    },
    {
      id: "tool-2",
      toolName: "list_tasks",
      agentName: "TaskAgent",
      domain: "task",
      access: "read",
      crossDomain: false,
      argsSummary: "status=pending",
      resultSummary: "5 pending tasks",
      status: "ok",
      durationMs: 16,
    },
  ],
};

describe("AgentTraceCard", () => {
  it("renders a single quiet collapsed disclosure pill with no fabricated millisecond latency", () => {
    const html = renderToStaticMarkup(<AgentTraceCard trace={BASE_TRACE} />);

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Tasks");
    expect(html).toContain("2 tools");
    expect(html).not.toContain("42ms");
    expect(html).not.toContain("Router →");
    // Body rationale & tool rows stay hidden while collapsed
    expect(html).not.toContain("create_task");
    expect(html).not.toContain("Task creation intent routed to TaskAgent");
  });

  it("renders expanded route rationale and tool rows only when expanded, without fake latencies", () => {
    const html = renderToStaticMarkup(<AgentTraceCard trace={BASE_TRACE} defaultExpanded />);

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Task creation intent routed to TaskAgent");
    expect(html).toContain("create_task");
    expect(html).toContain("write");
    expect(html).toContain("Created task Finalize launch checklist");
    expect(html).toContain("list_tasks");
    expect(html).toContain("read");
    expect(html).toContain('aria-label="Succeeded"');
    expect(html).not.toContain("18ms");
    expect(html).not.toContain("16ms");
  });

  it("renders cross-domain badge inside expanded tool row when enabled", () => {
    const trace: AgentTrace = {
      ...BASE_TRACE,
      isFollowUp: true,
      crossDomain: true,
      tools: [
        BASE_TRACE.tools[0],
        {
          id: "tool-cross",
          toolName: "create_other_note",
          agentName: "TaskAgent",
          domain: "note",
          access: "write",
          crossDomain: true,
          argsSummary: 'title="Stockholm trip"',
          resultSummary: "Created cross-domain note",
          status: "ok",
          durationMs: 21,
        },
      ],
    };

    const html = renderToStaticMarkup(<AgentTraceCard trace={trace} defaultExpanded />);

    expect(html).toContain("Cross-domain");
    expect(html).toContain("create_other_note");
  });

  it("stays collapsed during streaming without jarring auto-expand while showing live Running… indicator", () => {
    const runningTrace: AgentTrace = {
      ...BASE_TRACE,
      tools: [
        {
          ...BASE_TRACE.tools[0],
          status: "running",
          durationMs: 0,
          resultSummary: undefined,
        },
      ],
    };

    const html = renderToStaticMarkup(<AgentTraceCard trace={runningTrace} isStreaming />);

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Running…");
  });

  it("shows Routing… label when streaming with zero tools yet", () => {
    const routingTrace: AgentTrace = {
      version: 1,
      routedAgent: "RouterAgent",
      rationale: "Analyzing intent",
      crossDomain: false,
      totalDurationMs: 4,
      tools: [],
    };

    const html = renderToStaticMarkup(<AgentTraceCard trace={routingTrace} isStreaming />);

    expect(html).toContain("Workspace");
    expect(html).toContain("Routing…");
  });

  it("maps specialist agents and RouterAgent to clean domain names and renders error state", () => {
    const noteHtml = renderToStaticMarkup(
      <AgentTraceCard trace={{ ...BASE_TRACE, routedAgent: "NoteAgent" }} />,
    );
    expect(noteHtml).toContain("Notes");

    const goalHtml = renderToStaticMarkup(
      <AgentTraceCard trace={{ ...BASE_TRACE, routedAgent: "GoalAgent" }} />,
    );
    expect(goalHtml).toContain("Goals");

    const routerHtml = renderToStaticMarkup(
      <AgentTraceCard
        trace={{
          ...BASE_TRACE,
          routedAgent: "RouterAgent",
          tools: [{ ...BASE_TRACE.tools[0], status: "error" }],
        }}
        defaultExpanded
      />,
    );
    expect(routerHtml).toContain("Workspace");
    expect(routerHtml).toContain('aria-label="Error"');
    expect(routerHtml).toContain('role="img"');
  });

  it("wires aria-controls only when expanded, polite live region, accessible contrast, and 44px touch target", () => {
    const collapsedHtml = renderToStaticMarkup(<AgentTraceCard trace={BASE_TRACE} />);
    expect(collapsedHtml).not.toContain("aria-controls=");
    expect(collapsedHtml).toContain("text-ink-faded");
    expect(collapsedHtml).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[26px]");

    const longArgs =
      'title="Prepare comprehensive quarterly engineering review presentation", tags=[work, presentation, leadership, okrs]';
    const html = renderToStaticMarkup(
      <AgentTraceCard
        trace={{
          ...BASE_TRACE,
          tools: [{ ...BASE_TRACE.tools[0], argsSummary: longArgs }],
        }}
        isStreaming
        expanded
      />,
    );

    const controlsMatch = /aria-controls="([^"]+)"/.exec(html);
    expect(controlsMatch).not.toBeNull();
    expect(html).toContain(`id="${controlsMatch![1]}"`);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="img"');
    expect(html).toContain("py-1");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("focus-visible:ring-purple-text");
    expect(html).toMatch(/<button type="button" aria-expanded="false"[^>]*>title=&quot;Prepare/);
  });
});
