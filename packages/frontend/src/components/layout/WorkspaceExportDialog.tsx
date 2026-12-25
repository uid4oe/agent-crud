import { Download, FileJson, FileText, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "../../app/providers/ToastProvider";
import { toDateInputValue } from "../../lib/date";
import { trpc } from "../../lib/trpc";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

export interface WorkspaceExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExportComplete?: () => void;
}

export function WorkspaceExportDialog({
  open,
  onOpenChange,
  onExportComplete,
}: WorkspaceExportDialogProps) {
  const utils = trpc.useUtils();
  const { addToast } = useToast();
  const exportDescriptionId = useId();
  const [exportingFormat, setExportingFormat] = useState<"markdown" | "json" | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleExportWorkspace = async (format: "markdown" | "json") => {
    if (exportingFormat !== null) return;
    setExportingFormat(format);
    try {
      const { downloadTextFile, fetchAllPages, formatWorkspaceJson, formatWorkspaceMarkdown } =
        await import("../../lib/export");
      const [tasks, notes, goals] = await Promise.all([
        fetchAllPages(({ limit, offset }) =>
          utils.task.list.fetch({ limit, offset }, { staleTime: 0 }),
        ),
        fetchAllPages(({ limit, offset }) =>
          utils.note.list.fetch({ limit, offset }, { staleTime: 0 }),
        ),
        fetchAllPages(({ limit, offset }) =>
          utils.goal.list.fetch({ limit, offset }, { staleTime: 0 }),
        ),
      ]);
      if (!isMountedRef.current) return;
      const payload = { tasks, notes, goals };
      const dateStamp = toDateInputValue(new Date().toISOString()) || "export";
      if (format === "markdown") {
        downloadTextFile(
          `workspace-${dateStamp}.md`,
          formatWorkspaceMarkdown(payload),
          "text/markdown;charset=utf-8",
        );
        addToast("Workspace exported as Markdown", "success");
      } else {
        downloadTextFile(
          `workspace-${dateStamp}.json`,
          formatWorkspaceJson(payload),
          "application/json;charset=utf-8",
        );
        addToast("Workspace exported as JSON", "success");
      }
      onOpenChange(false);
      onExportComplete?.();
    } catch {
      if (isMountedRef.current) {
        addToast("Failed to export workspace. Please try again.", "error");
      }
    } finally {
      if (isMountedRef.current) {
        setExportingFormat(null);
      }
    }
  };

  return (
    <Dialog
      open={open}
      dismissible={exportingFormat === null}
      onOpenChange={(nextOpen) => !exportingFormat && onOpenChange(nextOpen)}
    >
      <DialogContent size="sm" aria-describedby={exportDescriptionId}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <div className="bg-surface p-2 rounded-full shrink-0">
              <Download className="h-5 w-5 text-gray-700" aria-hidden="true" />
            </div>
            Export workspace
          </DialogTitle>
        </DialogHeader>
        <p id={exportDescriptionId} className="text-[15px] leading-relaxed text-gray-600">
          Download your tasks, notes, and goals as a readable Markdown document or structured JSON
          backup.
        </p>
        <div className="flex flex-col gap-2.5 mt-6">
          <Button
            type="button"
            variant="outline"
            disabled={exportingFormat !== null}
            onClick={() => {
              void handleExportWorkspace("markdown");
            }}
            className="w-full justify-start h-11 rounded-2xl px-4"
          >
            {exportingFormat === "markdown" ? (
              <Loader2 className="h-4 w-4 mr-2.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4 mr-2.5 text-gray-600" aria-hidden="true" />
            )}
            Download Markdown (.md)
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={exportingFormat !== null}
            onClick={() => {
              void handleExportWorkspace("json");
            }}
            className="w-full justify-start h-11 rounded-2xl px-4"
          >
            {exportingFormat === "json" ? (
              <Loader2 className="h-4 w-4 mr-2.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileJson className="h-4 w-4 mr-2.5 text-gray-600" aria-hidden="true" />
            )}
            Download JSON (.json)
          </Button>
        </div>
        <DialogFooter className="mt-6">
          <Button
            type="button"
            variant="ghost"
            disabled={exportingFormat !== null}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
