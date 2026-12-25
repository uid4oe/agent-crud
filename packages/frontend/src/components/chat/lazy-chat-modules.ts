import type * as MessageListModuleNamespace from "./MessageList";
import type * as WorkspacePanelHostModuleNamespace from "./WorkspacePanelHost";

type WorkspacePanelHostModule = typeof WorkspacePanelHostModuleNamespace;
type MessageListModule = typeof MessageListModuleNamespace;

let workspacePanelPromise: Promise<WorkspacePanelHostModule> | null = null;
let messageListPromise: Promise<MessageListModule> | null = null;

export function loadWorkspacePanelHost(): Promise<WorkspacePanelHostModule> {
  if (!workspacePanelPromise) {
    workspacePanelPromise = import("./WorkspacePanelHost").catch((err: unknown) => {
      workspacePanelPromise = null;
      throw err;
    });
  }
  return workspacePanelPromise;
}

export function preloadWorkspacePanel(): void {
  void loadWorkspacePanelHost().catch(() => {
    // Surface load failures when the workspace panel actually renders
  });
}

export function loadMessageListModule(): Promise<MessageListModule> {
  if (!messageListPromise) {
    messageListPromise = import("./MessageList").catch((err: unknown) => {
      messageListPromise = null;
      throw err;
    });
  }
  return messageListPromise;
}

export function preloadMessageList(): void {
  void loadMessageListModule().catch(() => {
    // Surface load failures when messages actually render
  });
}
