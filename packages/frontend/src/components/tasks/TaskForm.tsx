import { zodResolver } from "@hookform/resolvers/zod";
import { type FormEvent, useCallback, useEffect, useId, useRef } from "react";
import { useForm } from "react-hook-form";
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
  TASK_STATUSES,
} from "../../config";
import { useSubmitGuard } from "../../hooks";
import { formatTaskMarkdown } from "../../lib/export";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { parseTags } from "../../lib/utils";
import { type TaskFormSchema, taskFormSchema } from "../../lib/validation";
import { EntityFormDialog, FIELD_ERROR_CLASS } from "../shared";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

interface TaskFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: TaskFormSchema) => void | Promise<void>;
  initialData?: Partial<TaskFormSchema>;
  title: string;
  isLoading?: boolean;
  fallbackFocus?: OverlayFocusTarget;
}

const DEFAULT_VALUES: TaskFormSchema = {
  title: "",
  description: "",
  status: TASK_STATUSES.PENDING,
  priority: TASK_PRIORITIES.NORMAL,
  dueDate: "",
  tags: "",
};

export function TaskForm({
  open,
  onOpenChange,
  onSubmit,
  initialData,
  title,
  isLoading,
  fallbackFocus,
}: TaskFormProps) {
  const formId = useId();
  const wasOpenRef = useRef(open);
  const runGuardedSubmit = useSubmitGuard({ open, isLoading });

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    formState: { errors },
  } = useForm<TaskFormSchema>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: { ...DEFAULT_VALUES, ...initialData },
  });

  // Reset only on closed -> open transition so parent re-renders never wipe unsaved edits
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      reset({ ...DEFAULT_VALUES, ...initialData });
    } else if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, initialData, reset]);

  const getMarkdown = useCallback(() => {
    const values = getValues();
    const now = new Date().toISOString();
    return formatTaskMarkdown({
      id: "",
      title: values.title,
      description: values.description.trim() ? values.description : null,
      status: values.status,
      priority: values.priority,
      dueDate: values.dueDate || null,
      tags: parseTags(values.tags),
      createdAt: now,
      updatedAt: now,
    });
  }, [getValues]);

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    void handleSubmit((data) => {
      runGuardedSubmit(() => onSubmit(data));
    })(event);
  };

  const titleErrorId = `${formId}-title-error`;
  const descriptionErrorId = `${formId}-description-error`;
  const dueDateErrorId = `${formId}-dueDate-error`;
  const tagsErrorId = `${formId}-tags-error`;
  const isEditing = Boolean(initialData);

  return (
    <EntityFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      submitLabel="Save Task"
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
          placeholder="What needs to be done?"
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
        <label htmlFor={`${formId}-description`} className="text-sm font-medium">
          Description <span className="text-gray-500 font-normal">(optional)</span>
        </label>
        <Textarea
          {...register("description")}
          id={`${formId}-description`}
          placeholder="Add more details…"
          rows={3}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? descriptionErrorId : undefined}
          className={errors.description ? FIELD_ERROR_CLASS : ""}
        />
        {errors.description && (
          <p id={descriptionErrorId} role="alert" className="text-xs text-red-600">
            {errors.description.message}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-status`} className="text-sm font-medium">
            Status
          </label>
          <Select {...register("status")} id={`${formId}-status`}>
            {TASK_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-priority`} className="text-sm font-medium">
            Priority
          </label>
          <Select {...register("priority")} id={`${formId}-priority`}>
            {TASK_PRIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-dueDate`} className="text-sm font-medium">
          Due Date <span className="text-gray-500 font-normal">(optional)</span>
        </label>
        <Input
          {...register("dueDate")}
          id={`${formId}-dueDate`}
          type="date"
          max="9999-12-31"
          aria-invalid={Boolean(errors.dueDate)}
          aria-describedby={errors.dueDate ? dueDateErrorId : undefined}
          className={errors.dueDate ? FIELD_ERROR_CLASS : ""}
        />
        {errors.dueDate && (
          <p id={dueDateErrorId} role="alert" className="text-xs text-red-600">
            {errors.dueDate.message}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-tags`} className="text-sm font-medium">
          Tags <span className="text-gray-500 font-normal">(comma-separated)</span>
        </label>
        <Input
          {...register("tags")}
          id={`${formId}-tags`}
          placeholder="e.g. urgent, work, personal"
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
    </EntityFormDialog>
  );
}
