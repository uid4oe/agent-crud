import { keepPreviousData } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "../app/providers/ToastProvider";
import { WORKSPACE_LIST_LIMIT } from "../config";
import { trpc } from "../lib/trpc";
import { parseTags } from "../lib/utils";
import type { NoteFormSchema } from "../lib/validation";
import type { Note, NoteCategory } from "../types";
import {
  createCrudMutationCallbacks,
  createOptimisticRowMutationOptions,
  InFlightCounter,
} from "./optimistic-list";

interface UseNotesOptions {
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export function useNotes(options: UseNotesOptions = {}) {
  const utils = trpc.useUtils();
  const { addToast } = useToast();
  const [pendingMoves] = useState(() => new InFlightCounter());

  const queryArg = {
    limit: WORKSPACE_LIST_LIMIT,
    ...(options.sortBy
      ? {
          sortBy: options.sortBy as "updatedAt" | "createdAt" | "title",
          ...(options.sortOrder && { sortOrder: options.sortOrder }),
        }
      : {}),
  };

  const {
    data: response,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
  } = trpc.note.list.useQuery(queryArg, { placeholderData: keepPreviousData });

  const notes: Note[] | undefined = response?.data;
  const loadedCount = notes?.length ?? 0;
  const totalCount = response?.total ?? loadedCount;

  const invalidateNotes = () => {
    utils.note.list.invalidate();
  };

  const createMutation = trpc.note.create.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateNotes,
      addToast,
      successMessage: "Note created",
      errorAction: "Failed to create note",
    }),
  );

  const updateMutation = trpc.note.update.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateNotes,
      addToast,
      successMessage: "Note updated",
      errorAction: "Failed to update note",
    }),
  );

  const moveMutation = trpc.note.update.useMutation(
    createOptimisticRowMutationOptions({
      getQueryArg: () => queryArg,
      cache: utils.note.list,
      counter: pendingMoves,
      getPatchAndRollback: (prevNote, variables) => {
        if (!variables.category) return null;
        return {
          patch: {
            category: variables.category,
            updatedAt: new Date().toISOString(),
          },
          rollback: {
            category: prevNote.category,
            updatedAt: prevNote.updatedAt,
          },
        };
      },
      getErrorAction: () => "Failed to move note",
      addToast,
      onIdle: invalidateNotes,
    }),
  );

  const deleteMutation = trpc.note.delete.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateNotes,
      addToast,
      successMessage: "Note deleted",
      errorAction: "Failed to delete note",
    }),
  );

  const createNote = (data: NoteFormSchema) =>
    createMutation.mutateAsync({
      title: data.title,
      content: data.content,
      category: data.category,
      tags: parseTags(data.tags),
    });

  const updateNote = (id: string, data: NoteFormSchema) =>
    updateMutation.mutateAsync({
      id,
      title: data.title,
      content: data.content,
      category: data.category,
      tags: parseTags(data.tags),
    });

  const { mutate: mutateMove } = moveMutation;
  const moveNote = useCallback(
    (id: string, category: NoteCategory) => mutateMove({ id, category }),
    [mutateMove],
  );
  const deleteNote = (id: string) => deleteMutation.mutateAsync({ id });

  return {
    notes,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
    createNote,
    updateNote,
    moveNote,
    deleteNote,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
