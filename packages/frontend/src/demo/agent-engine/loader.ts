import type * as AgentEngineNamespace from "./index";

type AgentEngineModule = typeof AgentEngineNamespace;

let agentEnginePromise: Promise<AgentEngineModule> | null = null;

export function loadAgentEngine(): Promise<AgentEngineModule> {
  if (!agentEnginePromise) {
    agentEnginePromise = import("./index").catch((err: unknown) => {
      agentEnginePromise = null;
      throw err;
    });
  }
  return agentEnginePromise;
}

export function preloadDemoAgentEngine(): void {
  void loadAgentEngine().catch(() => {
    // Surface load failures when an agent turn actually runs
  });
}
