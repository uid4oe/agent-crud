import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastContainer } from "../../components/feedback/ToastContainer";
import { ToastProvider, useToast, useToastState } from "./ToastProvider";
import { ToastStateContext } from "./toast-state-context";

describe("ToastProvider split contexts", () => {
  it("keeps action context separate from toast state and exposes toasts via useToastState", () => {
    let capturedActionKeys: string[] = [];
    let capturedStateLength = -1;

    function Inspector() {
      const actions = useToast();
      const state = useToastState();
      capturedActionKeys = Object.keys(actions).sort();
      capturedStateLength = state.length;
      return null;
    }

    renderToStaticMarkup(
      <ToastProvider>
        <Inspector />
      </ToastProvider>,
    );

    expect(capturedActionKeys).toEqual(["addToast", "pauseToast", "removeToast", "resumeToast"]);
    expect(capturedActionKeys).not.toContain("toasts");
    expect(capturedStateLength).toBe(0);
  });

  it("renders toasts in ToastContainer from ToastStateContext without requiring toasts on useToast", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <ToastStateContext.Provider
          value={[
            { id: "toast-1", message: "Goal saved", type: "success" },
            { id: "toast-2", message: "Network offline", type: "error" },
          ]}
        >
          <ToastContainer />
        </ToastStateContext.Provider>
      </ToastProvider>,
    );

    expect(html).toContain("Goal saved");
    expect(html).toContain("Network offline");
    expect(html).toContain('role="status"');
    expect(html).toContain('role="alert"');
  });
});
