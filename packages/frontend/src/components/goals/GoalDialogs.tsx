import type { GoalFormSchema } from "../../lib/validation";
import type { Goal } from "../../types";
import { ResourceDialogs, type ResourceDialogsBaseProps } from "../shared";
import { goalToFormData, LazyGoalForm } from "./goal-dialogs.data";

export type GoalDialogsProps = ResourceDialogsBaseProps<Goal, GoalFormSchema>;

export function GoalDialogs(props: GoalDialogsProps) {
  return (
    <ResourceDialogs
      {...props}
      FormComponent={LazyGoalForm}
      toFormData={goalToFormData}
      resourceType="Goal"
      createTitle="Create Goal"
      editTitle="Edit Goal"
    />
  );
}
