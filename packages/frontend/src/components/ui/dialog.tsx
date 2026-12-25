import { X } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { type OverlayFocusTarget, useModalOverlay } from "../../lib/overlay";
import { cn } from "../../lib/utils";

interface DialogContextValue {
  titleId: string;
  dismissible: boolean;
  onClose: () => void;
  registerDialogElement: (el: HTMLDivElement | null) => void;
}

const DialogContext = React.createContext<DialogContextValue | null>(null);

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dismissible?: boolean;
  fallbackFocus?: OverlayFocusTarget;
  children: React.ReactNode;
}

const Dialog = ({
  open,
  onOpenChange,
  dismissible = true,
  fallbackFocus,
  children,
}: DialogProps) => {
  const titleId = React.useId();
  const dialogElementRef = React.useRef<HTMLDivElement | null>(null);
  const wrapperRef = React.useRef<HTMLDivElement | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = React.useRef(onOpenChange);

  React.useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  const registerDialogElement = React.useCallback((el: HTMLDivElement | null) => {
    dialogElementRef.current = el;
    containerRef.current = el ?? wrapperRef.current;
  }, []);

  const registerWrapperElement = React.useCallback((el: HTMLDivElement | null) => {
    wrapperRef.current = el;
    if (!dialogElementRef.current) {
      containerRef.current = el;
    }
  }, []);

  const handleClose = React.useCallback(() => {
    if (!dismissible) return;
    onOpenChangeRef.current(false);
  }, [dismissible]);

  useModalOverlay({
    open,
    containerRef,
    onClose: handleClose,
    dismissible,
    lockScroll: true,
    fallbackFocus,
  });

  // When buttons inside the dialog become disabled during async work, browsers drop focus
  // to document.body; keep focus anchored on the role="dialog" container instead.
  React.useEffect(() => {
    if (!open || dismissible || typeof document === "undefined") return;
    const container = containerRef.current;
    if (container && !container.contains(document.activeElement)) {
      container.focus();
    }
  }, [open, dismissible]);

  const contextValue = React.useMemo(
    () => ({
      titleId,
      dismissible,
      onClose: handleClose,
      registerDialogElement,
    }),
    [titleId, dismissible, handleClose, registerDialogElement],
  );

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <DialogContext.Provider value={contextValue}>
      <div className="fixed inset-0 z-[100] flex items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={handleClose}
        />
        <div
          ref={registerWrapperElement}
          className="relative z-[100] animate-in fade-in zoom-in-95 duration-200 max-w-full"
        >
          {children}
        </div>
      </div>
    </DialogContext.Provider>,
    document.body,
  );
};

const dialogSizes = {
  sm: "w-[460px]",
  md: "w-[580px]",
  lg: "w-[720px]",
};

interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: keyof typeof dialogSizes;
}

const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  ({ className, children, size = "md", tabIndex = -1, ...props }, ref) => {
    const ctx = React.useContext(DialogContext);
    const registerDialogElement = ctx?.registerDialogElement;

    const mergedRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        registerDialogElement?.(node);
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref, registerDialogElement],
    );

    return (
      <div
        ref={mergedRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ctx?.titleId}
        tabIndex={tabIndex}
        className={cn(
          "relative max-w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto bg-white p-6 sm:p-8 rounded-[2rem] shadow-2xl focus:outline-none",
          dialogSizes[size],
          className,
        )}
        {...props}
      >
        {ctx && (
          <button
            type="button"
            data-dialog-close=""
            aria-label="Close dialog"
            disabled={!ctx.dismissible}
            onClick={ctx.onClose}
            className="absolute top-4 right-4 sm:top-7 sm:right-7 h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-full text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {children}
      </div>
    );
  },
);
DialogContent.displayName = "DialogContent";

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("space-y-2 mb-6 pr-10", className)} {...props} />
);

const DialogTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, id, ...props }, ref) => {
    const ctx = React.useContext(DialogContext);
    return (
      <h2
        ref={ref}
        id={id ?? ctx?.titleId}
        className={cn(
          "text-[24px] sm:text-[26px] leading-tight font-medium tracking-tight text-gray-900",
          className,
        )}
        {...props}
      />
    );
  },
);
DialogTitle.displayName = "DialogTitle";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex justify-end gap-3 mt-8", className)} {...props} />
);

export { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle };
