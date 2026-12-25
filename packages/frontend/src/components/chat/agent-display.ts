export interface AgentDisplayMeta {
  label: string;
  dotClassName: string;
}

const DOMAIN_PILL_STYLES: Record<string, AgentDisplayMeta> = {
  TaskAgent: { label: "Tasks", dotClassName: "bg-blue-500" },
  NoteAgent: { label: "Notes", dotClassName: "bg-violet-500" },
  GoalAgent: { label: "Goals", dotClassName: "bg-emerald-500" },
  RouterAgent: { label: "Workspace", dotClassName: "bg-slate-500" },
};

export function getAgentDisplayMeta(agent: string): AgentDisplayMeta {
  return (
    DOMAIN_PILL_STYLES[agent] ?? {
      label: agent.replace(/Agent$/, "") || "Assistant",
      dotClassName: "bg-slate-400",
    }
  );
}
