import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, PenLine } from "lucide-react";
import { type FormEvent, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { NOTE_CATEGORIES, NOTE_CATEGORY_OPTIONS } from "../../config";
import { useSubmitGuard } from "../../hooks";
import { formatNoteMarkdown } from "../../lib/export";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { cn, parseTags } from "../../lib/utils";
import { type NoteFormSchema, noteFormSchema } from "../../lib/validation";
import { createPrefetchableLazy, EntityFormDialog, FIELD_ERROR_CLASS } from "../shared";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

const { Component: LazyNoteMarkdownPreview, prefetch: prefetchNoteMarkdownPreview } =
  createPrefetchableLazy(
    () => import("./NoteMarkdownPreview"),
    (module) => module.NoteMarkdownPreview,
  );

interface NoteFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: NoteFormSchema) => void | Promise<void>;
  initialData?: Partial<NoteFormSchema>;
  title: string;
  isLoading?: boolean;
  fallbackFocus?: OverlayFocusTarget;
}

const DEFAULT_VALUES: NoteFormSchema = {
  title: "",
  content: "",
  category: NOTE_CATEGORIES.GENERAL,
  tags: "",
};

export function NoteForm({
  open,
  onOpenChange,
  onSubmit,
  initialData,
  title,
  isLoading,
  fallbackFocus,
}: NoteFormProps) {
  const formId = useId();
  const writeTabRef = useRef<HTMLButtonElement>(null);
  const previewTabRef = useRef<HTMLButtonElement>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const wasOpenRef = useRef(open);
  const runGuardedSubmit = useSubmitGuard({ open, isLoading });
  const [contentTab, setContentTab] = useState<"write" | "preview">("write");
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open && contentTab !== "write") {
      setContentTab("write");
    }
  }

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    control,
    formState: { errors },
  } = useForm<NoteFormSchema>({
    resolver: zodResolver(noteFormSchema),
    defaultValues: { ...DEFAULT_VALUES, ...initialData },
  });

  const contentValue = useWatch({ control, name: "content" }) ?? "";

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      reset({ ...DEFAULT_VALUES, ...initialData });
    } else if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, initialData, reset]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setContentTab("write");
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange],
  );

  const handleTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const nextTab =
        e.key === "Home"
          ? "write"
          : e.key === "End"
            ? "preview"
            : contentTab === "write"
              ? "preview"
              : "write";
      setContentTab(nextTab);
      (nextTab === "write" ? writeTabRef : previewTabRef).current?.focus();
    }
  };

  const getMarkdown = useCallback(() => {
    const values = getValues();
    const now = new Date().toISOString();
    return formatNoteMarkdown({
      id: "",
      title: values.title,
      content: values.content,
      category: values.category,
      tags: parseTags(values.tags),
      createdAt: now,
      updatedAt: now,
    });
  }, [getValues]);

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    void handleSubmit(
      (data) => {
        runGuardedSubmit(() => onSubmit(data));
      },
      (fieldErrors) => {
        if (fieldErrors.content && contentTab === "preview") {
          setContentTab("write");
          if (!fieldErrors.title) {
            requestAnimationFrame(() => {
              contentTextareaRef.current?.focus();
            });
          }
        }
      },
    )(event);
  };

  const { ref: contentFieldRef, ...contentRegister } = register("content");

  const titleErrorId = `${formId}-title-error`;
  const contentErrorId = `${formId}-content-error`;
  const tagsErrorId = `${formId}-tags-error`;
  const writeTabId = `${formId}-tab-write`;
  const previewTabId = `${formId}-tab-preview`;
  const writePanelId = `${formId}-panel-write`;
  const previewPanelId = `${formId}-panel-preview`;
  const isEditing = Boolean(initialData);

  return (
    <EntityFormDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={title}
      submitLabel="Save Note"
      isLoading={isLoading}
      isEditing={isEditing}
      onSubmit={onFormSubmit}
      getMarkdown={getMarkdown}
      fallbackFocus={fallbackFocus}
    >
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-title`} className="text-sm font-medium">
          Title{" "}
          <span className="text-red-600" aria-hidden="true">
            *
          </span>
        </label>
        <Input
          {...register("title")}
          id={`${formId}-title`}
          placeholder="Note title…"
          aria-required="true"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? titleErrorId : undefined}
          className={errors.title ? FIELD_ERROR_CLASS : ""}
        />
        {errors.title && (
          <p id={titleErrorId} role="alert" className="text-xs text-red-600">
            {errors.title.message}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          {contentTab === "write" ? (
            <label htmlFor={`${formId}-content`} className="text-sm font-medium">
              Content
            </label>
          ) : (
            <span className="text-sm font-medium">Content</span>
          )}
          <div
            role="tablist"
            aria-label="Note content mode"
            className="inline-flex items-center gap-0.5 bg-surface rounded-full p-0.5"
          >
            <button
              ref={writeTabRef}
              id={writeTabId}
              type="button"
              role="tab"
              tabIndex={contentTab === "write" ? 0 : -1}
              aria-selected={contentTab === "write"}
              aria-controls={contentTab === "write" ? writePanelId : undefined}
              onClick={() => setContentTab("write")}
              onKeyDown={handleTabKeyDown}
              className={cn(
                "inline-flex items-center justify-center gap-1 min-h-[44px] [@media(pointer:fine)]:min-h-[28px] px-3 [@media(pointer:fine)]:px-2.5 py-1 rounded-full text-xs font-medium transition-colors",
                contentTab === "write"
                  ? "bg-white text-ink shadow-sm"
                  : "text-ink-faded hover:text-ink",
              )}
            >
              <PenLine className="h-3 w-3" aria-hidden="true" />
              Write
            </button>
            <button
              ref={previewTabRef}
              id={previewTabId}
              type="button"
              role="tab"
              tabIndex={contentTab === "preview" ? 0 : -1}
              aria-selected={contentTab === "preview"}
              aria-controls={contentTab === "preview" ? previewPanelId : undefined}
              onClick={() => setContentTab("preview")}
              onPointerEnter={prefetchNoteMarkdownPreview}
              onFocus={prefetchNoteMarkdownPreview}
              onKeyDown={handleTabKeyDown}
              className={cn(
                "inline-flex items-center justify-center gap-1 min-h-[44px] [@media(pointer:fine)]:min-h-[28px] px-3 [@media(pointer:fine)]:px-2.5 py-1 rounded-full text-xs font-medium transition-colors",
                contentTab === "preview"
                  ? "bg-white text-ink shadow-sm"
                  : "text-ink-faded hover:text-ink",
              )}
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              Preview
            </button>
          </div>
        </div>

        <div
          id={writePanelId}
          role="tabpanel"
          aria-labelledby={writeTabId}
          hidden={contentTab !== "write"}
        >
          <Textarea
            {...contentRegister}
            ref={(el) => {
              contentFieldRef(el);
              contentTextareaRef.current = el;
            }}
            id={`${formId}-content`}
            placeholder="Write your note in Markdown…"
            rows={8}
            aria-invalid={Boolean(errors.content)}
            aria-describedby={errors.content ? contentErrorId : undefined}
            className={cn("resize-none", errors.content && FIELD_ERROR_CLASS)}
          />
        </div>

        {contentTab === "preview" && (
          <div
            id={previewPanelId}
            role="tabpanel"
            aria-labelledby={previewTabId}
            className="min-h-[196px] max-h-[300px] overflow-y-auto rounded-2xl bg-surface/60 border border-gray-200/80 px-4 py-3"
          >
            <Suspense fallback={<p className="text-[13px] text-ink-faded">Loading preview…</p>}>
              <LazyNoteMarkdownPreview content={contentValue} />
            </Suspense>
          </div>
        )}

        {errors.content && (
          <p id={contentErrorId} role="alert" className="text-xs text-red-600">
            {errors.content.message}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-category`} className="text-sm font-medium">
            Category
          </label>
          <Select {...register("category")} id={`${formId}-category`}>
            {NOTE_CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-tags`} className="text-sm font-medium">
            Tags <span className="text-gray-500 font-normal">(comma-separated)</span>
          </label>
          <Input
            {...register("tags")}
            id={`${formId}-tags`}
            placeholder="e.g. work, personal, ideas"
            aria-invalid={Boolean(errors.tags)}
            aria-describedby={errors.tags ? tagsErrorId : undefined}
            className={errors.tags ? FIELD_ERROR_CLASS : ""}
          />
          {errors.tags && (
            <p id={tagsErrorId} role="alert" className="text-xs text-red-600">
              {errors.tags.message}
            </p>
          )}
        </div>
      </div>
    </EntityFormDialog>
  );
}
