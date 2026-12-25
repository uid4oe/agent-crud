import { memo } from "react";
import { EntityPanel } from "./EntityPanel";
import { EntityPanelDrawer } from "./EntityPanelDrawer";

export interface WorkspacePanelHostProps {
  isMobile: boolean;
}

export const WorkspacePanelHost = memo(function WorkspacePanelHost({
  isMobile,
}: WorkspacePanelHostProps) {
  return isMobile ? <EntityPanelDrawer /> : <EntityPanel />;
});

export default WorkspacePanelHost;
