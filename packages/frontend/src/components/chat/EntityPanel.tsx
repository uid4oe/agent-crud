import { memo } from "react";
import { EntityPanelContent } from "./EntityPanelContent";
import { useEntityPanel } from "./EntityPanelContext";

export const EntityPanel = memo(function EntityPanel() {
  const { isOpen, activeDomain } = useEntityPanel();

  if (!isOpen || !activeDomain) {
    return null;
  }

  return (
    <aside
      aria-label="Workspace panel"
      className="h-full bg-white border-l border-gray-100 flex flex-col overflow-hidden w-full md:w-[54%] lg:w-[62%] xl:w-[65%] min-w-0 lg:min-w-[440px] animate-panel-fade"
    >
      <EntityPanelContent />
    </aside>
  );
});
