import { Plus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { FieldArrayWithId, FieldErrors, UseFormRegister } from "react-hook-form";
import { cn } from "../../lib/utils";
import type { GoalFormSchema } from "../../lib/validation";
import { FIELD_ERROR_CLASS } from "../shared";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

interface MilestoneFormListProps {
  idPrefix?: string;
  fields: FieldArrayWithId<GoalFormSchema, "milestones", "fieldKey">[];
  register: UseFormRegister<GoalFormSchema>;
  onAdd: () => void;
  onRemove: (index: number) => void;
  errors?: FieldErrors<GoalFormSchema>["milestones"];
}

export function MilestoneFormList({
  idPrefix = "milestone",
  fields,
  register,
  onAdd,
  onRemove,
  errors,
}: MilestoneFormListProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    if (pendingFocusIndexRef.current !== null) {
      const targetIndex = pendingFocusIndexRef.current;
      pendingFocusIndexRef.current = null;
      inputRefs.current[targetIndex]?.focus();
    }
  }, [fields.length]);

  const handleAdd = () => {
    if (fields.length >= 100) return;
    pendingFocusIndexRef.current = fields.length;
    onAdd();
  };

  const rootError =
    typeof errors?.root?.message === "string"
      ? errors.root.message
      : typeof errors?.message === "string"
        ? errors.message
        : undefined;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Milestones</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleAdd}
          disabled={fields.length >= 100}
          className="text-xs h-auto min-h-[44px] [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:min-h-[28px] px-3 [@media(pointer:fine)]:px-2"
        >
          <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          Add
        </Button>
      </div>
      {rootError && (
        <p id={`${idPrefix}-milestones-error`} role="alert" className="text-xs text-red-600">
          {rootError}
        </p>
      )}
      {fields.length === 0 && (
        <p className="text-xs text-gray-500">
          No milestones yet. Add steps to track your progress.
        </p>
      )}
      <div className="space-y-2">
        {fields.map((field, index) => {
          const errorMessage = errors?.[index]?.title?.message;
          const errorId = `${idPrefix}-milestone-${index}-error`;
          const { ref: fieldRef, ...fieldRegister } = register(`milestones.${index}.title`);
          return (
            <div key={field.fieldKey} className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 w-5 text-right tabular-nums flex-shrink-0">
                  {index + 1}.
                </span>
                <Input
                  {...fieldRegister}
                  ref={(el) => {
                    fieldRef(el);
                    inputRefs.current[index] = el;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      const nextInput = inputRefs.current[index + 1];
                      if (nextInput) {
                        nextInput.focus();
                      } else if (fields.length < 100) {
                        pendingFocusIndexRef.current = fields.length;
                        onAdd();
                      }
                    }
                  }}
                  aria-label={`Milestone ${index + 1}`}
                  aria-invalid={Boolean(errorMessage)}
                  aria-describedby={errorMessage ? errorId : undefined}
                  placeholder={`Milestone ${index + 1}…`}
                  className={cn(
                    "flex-1 h-11 [@media(pointer:fine)]:h-9 text-base md:text-sm rounded-xl",
                    errorMessage && FIELD_ERROR_CLASS,
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove milestone ${index + 1}`}
                  onClick={() => onRemove(index)}
                  className="h-11 w-11 min-h-[44px] [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:min-h-[28px] [@media(pointer:fine)]:w-7 text-gray-600 hover:text-red-600 flex-shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
              {errorMessage && (
                <p id={errorId} role="alert" className="text-xs text-red-600 pl-7">
                  {errorMessage}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
