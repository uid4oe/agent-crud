import { memo, useRef } from "react";
import { createPortal } from "react-dom";
import { useModalOverlay } from "../../lib/overlay";
import { EntityPanelContent } from "./EntityPanelContent";
import { useEntityPanel } from "./EntityPanelContext";

export const EntityPanelDrawer = memo(function EntityPanelDrawer() {
  const { isOpen, activeDomain, closePanel } = useEntityPanel();
  const drawerRef = useRef<HTMLDivElement>(null);
  const open = isOpen && Boolean(activeDomain);

  useModalOverlay({
    open,
    containerRef: drawerRef,
    onClose: closePanel,
    lockScroll: true,
  });

  if (!open || !activeDomain || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] animate-in fade-in duration-200"
        onClick={closePanel}
      />

      <div
        ref={drawerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Workspace panel"
        className="fixed inset-x-0 bottom-0 z-50 animate-in slide-in-from-bottom duration-200 focus:outline-none"
      >
        <div className="bg-white rounded-t-2xl shadow-lg max-h-[85dvh] pb-[env(safe-area-inset-bottom)] flex flex-col">
          <div className="flex justify-center pt-2 pb-1 shrink-0">
            <div className="w-10 h-1 bg-gray-300 rounded-full" />
          </div>

          <EntityPanelContent headerClassName="px-4 pb-2" bodyClassName="min-h-[50dvh]" />
        </div>
      </div>
    </>,
    document.body,
  );
});
