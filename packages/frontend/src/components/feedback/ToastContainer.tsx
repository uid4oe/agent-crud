import { useToast, useToastState } from "../../app/providers/ToastProvider";
import { cn } from "../../lib/utils";
import { Toast } from "./Toast";

export function ToastContainer() {
  const { removeToast, pauseToast, resumeToast } = useToast();
  const toasts = useToastState();
  const assertiveToasts = toasts.filter((toast) => toast.type === "error");
  const politeToasts = toasts.filter((toast) => toast.type !== "error");

  return (
    <div
      className={cn(
        "fixed top-[calc(1rem+env(safe-area-inset-top))] left-[calc(1rem+env(safe-area-inset-left))] right-[calc(1rem+env(safe-area-inset-right))] sm:left-auto sm:w-full sm:max-w-sm z-[110] flex flex-col gap-2",
        toasts.length > 0 ? "pointer-events-auto" : "pointer-events-none",
      )}
    >
      <div
        role="alert"
        aria-live="assertive"
        aria-relevant="additions text"
        className={assertiveToasts.length > 0 ? "flex flex-col gap-2" : undefined}
      >
        {assertiveToasts.map((toast) => (
          <Toast
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={removeToast}
            onPause={pauseToast}
            onResume={resumeToast}
          />
        ))}
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-relevant="additions text"
        className={politeToasts.length > 0 ? "flex flex-col gap-2" : undefined}
      >
        {politeToasts.map((toast) => (
          <Toast
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={removeToast}
            onPause={pauseToast}
            onResume={resumeToast}
          />
        ))}
      </div>
    </div>
  );
}
