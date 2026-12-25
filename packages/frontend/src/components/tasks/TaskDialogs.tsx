import type { TaskFormSchema } from "../../lib/validation";
import type { Task } from "../../types";
import { ResourceDialogs, type ResourceDialogsBaseProps } from "../shared";
import { LazyTaskForm, taskToFormData } from "./task-dialogs.data";

export type TaskDialogsProps = ResourceDialogsBaseProps<Task, TaskFormSchema>;

export function TaskDialogs(props: TaskDialogsProps) {
  return (
    <ResourceDialogs
      {...props}
      FormComponent={LazyTaskForm}
      toFormData={taskToFormData}
      resourceType="Task"
      createTitle="Create Task"
      editTitle="Edit Task"
    />
  );
}
