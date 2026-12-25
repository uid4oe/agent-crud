import type { NoteFormSchema } from "../../lib/validation";
import type { Note } from "../../types";
import { ResourceDialogs, type ResourceDialogsBaseProps } from "../shared";
import { LazyNoteForm, noteToFormData } from "./note-dialogs.data";

export type NoteDialogsProps = ResourceDialogsBaseProps<Note, NoteFormSchema>;

export function NoteDialogs(props: NoteDialogsProps) {
  return (
    <ResourceDialogs
      {...props}
      FormComponent={LazyNoteForm}
      toFormData={noteToFormData}
      resourceType="Note"
      createTitle="Create Note"
      editTitle="Edit Note"
    />
  );
}
