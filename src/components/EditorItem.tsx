import type { Ref } from "react";
import { GripVertical, X } from "lucide-react";
import {
  dragBlock,
  indentItem,
  mergeIntoPrevious,
  moveItem,
  pasteIntoItem,
  splitItem,
  textInsertion,
  toggleItem,
  type Item,
  type ItemEdit,
  type ItemRow,
} from "../../shared/notes";
import type { ItemDrag } from "../useItemDrag";
import { IconButton } from "./Primitives";

// One checklist row in the editor: drag handle, checkbox, and text.
export function EditorItem({
  row: { item, level },
  index,
  items,
  active,
  trashed,
  drag,
  fieldRef,
  isFull,
  onItems,
  onEdit,
  onRemove,
}: {
  row: ItemRow;
  // The row's place among the unchecked rows, or among the checked ones.
  index: number;
  items: Item[];
  active: ItemRow[];
  trashed: boolean;
  drag: ItemDrag;
  fieldRef: Ref<HTMLTextAreaElement>;
  isFull: () => boolean;
  onItems: (items: Item[]) => void;
  // A change that also moves the caret.
  onEdit: (edit: ItemEdit) => void;
  onRemove: (id: string) => void;
}) {
  const draggable = !trashed && !item.done;
  return (
    <div
      ref={drag.rowRef(item.id)}
      className={`editor-item check-row ${item.done ? "checked" : ""} ${
        level ? "nested" : ""
      } ${!item.done && drag.isDragged(index) ? "dragging" : ""} ${drag.dragging ? "reordering" : ""}`}
      style={item.done ? undefined : drag.rowStyle(index)}
    >
      {draggable ? (
        <button
          type="button"
          className="drag-handle"
          aria-label={`Reorder ${item.text || "item"}`}
          title="Drag to reorder, or sideways to nest (or use arrow keys)"
          onPointerDown={(e) => drag.startDrag(e, item.id)}
          onKeyDown={(e) => {
            let moved: Item[] | null = null;
            if (e.key === "ArrowRight" || e.key === "ArrowLeft")
              moved = indentItem(
                items,
                item.id,
                e.key === "ArrowRight" ? 1 : 0,
              );
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              const { from, size } = dragBlock(active, item.id);
              const to = e.key === "ArrowUp" ? from - 1 : from + 1;
              if (to >= 0 && to <= active.length - size)
                moved = moveItem(items, item.id, to, level);
            } else return;
            e.preventDefault();
            if (moved) onItems(moved);
            setTimeout(() => drag.focusHandle(item.id), 0);
          }}
        >
          <GripVertical size={18} />
        </button>
      ) : (
        !trashed && <span className="drag-handle-spacer" />
      )}
      <input
        type="checkbox"
        aria-label={`Complete ${item.text || "item"}`}
        checked={item.done}
        disabled={trashed}
        onChange={() => onItems(toggleItem(items, item.id))}
      />
      <textarea
        ref={fieldRef}
        rows={1}
        aria-label="List item"
        placeholder="List item"
        maxLength={5000}
        value={item.text}
        readOnly={trashed}
        onPaste={(e) => {
          if (trashed) return;
          const input = e.currentTarget;
          const edit = pasteIntoItem(
            items,
            item.id,
            input.selectionStart,
            input.selectionEnd,
            e.clipboardData.getData("text/plain"),
          );
          if (!edit) return;
          e.preventDefault();
          onEdit(edit);
        }}
        onChange={(e) => {
          // Some Android keyboards insert clipboard text without a paste
          // event; line breaks typed with Shift+Enter stay in the item.
          const type = (e.nativeEvent as InputEvent).inputType ?? "";
          if (/^insert(?!LineBreak|Paragraph)/.test(type)) {
            const { start, end, text } = textInsertion(
              item.text,
              e.target.value,
            );
            const edit = pasteIntoItem(items, item.id, start, end, text);
            if (edit) return onEdit(edit);
          }
          onItems(
            items.map((i) =>
              i.id === item.id ? { ...i, text: e.target.value } : i,
            ),
          );
        }}
        onKeyDown={(e) => {
          if (trashed || e.nativeEvent.isComposing) return;
          const input = e.currentTarget;
          const caret = input.selectionStart;
          // Tab nests the item under the one above; Shift+Tab lifts it out.
          if (
            e.key === "Tab" &&
            !item.done &&
            !e.altKey &&
            !e.ctrlKey &&
            !e.metaKey
          ) {
            e.preventDefault();
            const indented = indentItem(items, item.id, e.shiftKey ? 0 : 1);
            if (indented)
              onEdit({ items: indented, focusId: item.id, offset: caret });
            return;
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (isFull()) return;
            onEdit(
              splitItem(
                items,
                item.id,
                input.selectionStart,
                input.selectionEnd,
              ),
            );
          }
          if (
            e.key === "Backspace" &&
            input.selectionStart === 0 &&
            input.selectionEnd === 0
          ) {
            // At the start of a nested item, Backspace first un-nests it.
            const lifted = level ? indentItem(items, item.id, 0) : null;
            if (lifted) {
              e.preventDefault();
              onEdit({ items: lifted, focusId: item.id, offset: 0 });
              return;
            }
            const edit = mergeIntoPrevious(items, item.id);
            if (edit) {
              e.preventDefault();
              onEdit(edit);
            } else if (!item.text) {
              e.preventDefault();
              onRemove(item.id);
            }
          }
        }}
      />
      {!trashed && (
        <IconButton label="Remove item" onClick={() => onRemove(item.id)}>
          <X size={16} />
        </IconButton>
      )}
    </div>
  );
}
