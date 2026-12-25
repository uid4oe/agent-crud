import { Pencil, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { KanbanDragHandle } from "./KanbanBoard";

interface CardActionPillProps {
  resourceNoun: string;
  itemTitle: string;
  onEdit?: () => void;
  onDelete?: () => void;
  onEditIntent?: () => void;
}

export function CardActionPill({
  resourceNoun,
  itemTitle,
  onEdit,
  onDelete,
  onEditIntent,
}: CardActionPillProps) {
  return (
    <div className="card-action-pill">
      <KanbanDragHandle label={`Drag ${resourceNoun} ${itemTitle}`} />
      {onEdit && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Edit ${resourceNoun} ${itemTitle}`}
          onClick={onEdit}
          onPointerEnter={onEditIntent}
          onFocus={onEditIntent}
          className="text-gray-500 hover:text-gray-900 hover:bg-surface rounded-full h-11 w-11 [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:w-6"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
      {onDelete && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Delete ${resourceNoun} ${itemTitle}`}
          onClick={onDelete}
          className="text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-full h-11 w-11 [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:w-6"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
