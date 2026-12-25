import { zodResolver } from "@hookform/resolvers/zod";
import { type FormEvent, useCallback, useEffect, useId, useRef } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import {
  GOAL_CATEGORIES,
  GOAL_CATEGORY_OPTIONS,
  GOAL_STATUS_OPTIONS,
  GOAL_STATUSES,
} from "../../config";
import { useSubmitGuard } from "../../hooks";
import { formatGoalMarkdown } from "../../lib/export";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { cn } from "../../lib/utils";
import { type GoalFormSchema, goalFormSchema } from "../../lib/validation";
import { EntityFormDialog, FIELD_ERROR_CLASS } from "../shared";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { MilestoneFormList } from "./MilestoneFormList";

interface GoalFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: GoalFormSchema) => void | Promise<void>;
  initialData?: Partial<GoalFormSchema>;
  title: string;
  isLoading?: boolean;
  fallbackFocus?: OverlayFocusTarget;
}

const DEFAULT_VALUES: GoalFormSchema = {
  title: "",
  description: "",
  status: GOAL_STATUSES.ACTIVE,
  category: GOAL_CATEGORIES.OTHER,
  targetDate: "",
  milestones: [],
};

export function GoalForm({
  open,
  onOpenChange,
  onSubmit,
  initialData,
  title,
  isLoading,
  fallbackFocus,
}: GoalFormProps) {
  const formId = useId();
  const wasOpenRef = useRef(open);
  const runGuardedSubmit = useSubmitGuard({ open, isLoading });

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    control,
    formState: { errors },
  } = useForm<GoalFormSchema>({
    resolver: zodResolver(goalFormSchema),
    defaultValues: { ...DEFAULT_VALUES, ...initialData },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "milestones",
    keyName: "fieldKey",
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
    return formatGoalMarkdown({
      id: "",
      title: values.title,
      description: values.description.trim() ? values.description : null,
      status: values.status,
      category: values.category,
      targetDate: values.targetDate || null,
      milestones: values.milestones
        .filter((m) => m.title.trim().length > 0)
        .map((m, idx) => ({
          id: m.id ?? `m-${idx}`,
          goalId: "",
          title: m.title,
          completed: Boolean(m.completed),
          sortOrder: idx,
          createdAt: now,
        })),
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
  const targetDateErrorId = `${formId}-targetDate-error`;
  const isEditing = Boolean(initialData);

  return (
    <EntityFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      submitLabel="Save Goal"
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
          placeholder="Goal title…"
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
          placeholder="Describe your goal…"
          rows={3}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? descriptionErrorId : undefined}
          className={cn("resize-none", errors.description && FIELD_ERROR_CLASS)}
        />
        {errors.description && (
          <p id={descriptionErrorId} role="alert" className="text-xs text-red-600">
            {errors.description.message}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-category`} className="text-sm font-medium">
            Category
          </label>
          <Select {...register("category")} id={`${formId}-category`}>
            {GOAL_CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${formId}-status`} className="text-sm font-medium">
            Status
          </label>
          <Select {...register("status")} id={`${formId}-status`}>
            {GOAL_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${formId}-targetDate`} className="text-sm font-medium">
          Target Date <span className="text-gray-500 font-normal">(optional)</span>
        </label>
        <Input
          {...register("targetDate")}
          id={`${formId}-targetDate`}
          type="date"
          max="9999-12-31"
          aria-invalid={Boolean(errors.targetDate)}
          aria-describedby={errors.targetDate ? targetDateErrorId : undefined}
          className={errors.targetDate ? FIELD_ERROR_CLASS : ""}
        />
        {errors.targetDate && (
          <p id={targetDateErrorId} role="alert" className="text-xs text-red-600">
            {errors.targetDate.message}
          </p>
        )}
      </div>

      <MilestoneFormList
        idPrefix={formId}
        fields={fields}
        register={register}
        onAdd={() => append({ title: "", completed: false })}
        onRemove={remove}
        errors={errors.milestones}
      />
    </EntityFormDialog>
  );
}
