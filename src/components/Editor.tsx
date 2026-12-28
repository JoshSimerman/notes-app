import { useRef } from "react";
import { flushSync } from "react-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ListTodo,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  convertNote,
  listRows,
  maxItems,
  normalizeItems,
  noteColor,
  trimTrailingEmpty,
  withParent,
  type Item,
  type ItemEdit,
  type ItemRow,
  type Note,
} from "../../shared/notes";
import { useTemporary } from "../hooks";
import { useItemDrag } from "../useItemDrag";
import type { EditorFocus } from "../editorFocus";
import { ColorMenu } from "./ColorMenu";
import { EditorItem } from "./EditorItem";
import { LinkChips } from "./Linkified";
import { IconButton, Modal } from "./Primitives";
import { PriorityPicker } from "./PriorityPicker";

export function Editor({
  note,
  status,
  initialFocus,
  onChange,
  onClose,
}: {
  note: Note;
  status: string;
  initialFocus?: EditorFocus;
  onChange: (note: Note) => void;
  onClose: () => void;
}) {
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useTemporary<string>(10000);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useTemporary<{
    item: Item;
    index: number;
    children: string[];
  }>(10000);
  const trashed = note.status === "trashed";
  const background = noteColor(note.color);
  const { active, completed } = listRows(note.items);
  const setItems = (items: Item[]) => onChange({ ...note, items });
  const drag = useItemDrag({
    items: note.items,
    active,
    body: bodyRef,
    onMove: setItems,
  });
  // Closing drops empty items left at the bottom of the list, in the same
  // save as any change that closes the note (archive, trash, restore).
  function close(next: Note = note) {
    const items = trimTrailingEmpty(next.items);
    if (next !== note || items !== next.items) onChange({ ...next, items });
    onClose();
  }
  function focusOnOpen() {
    const target =
      initialFocus?.field === "item"
        ? refs.current.get(initialFocus.itemId)
        : initialFocus?.field === "content"
          ? contentRef.current
          : titleRef.current;
    const input = target ?? titleRef.current;
    if (!input) return;
    const offset = Math.min(initialFocus?.offset ?? 0, input.value.length);
    input.focus({ preventScroll: true });
    input.setSelectionRange(offset, offset);
    input.scrollIntoView({ block: "nearest" });
  }
  // The server refuses a longer list, so nothing after that would be saved.
  function isFull() {
    if (note.items.length < maxItems) return false;
    setMessage(
      `This list is full. A note can have ${maxItems.toLocaleString()} items.`,
    );
    return true;
  }
  function add() {
    if (isFull()) return;
    const item: Item = { id: crypto.randomUUID(), text: "", done: false };
    applyEdit({ items: [...note.items, item], focusId: item.id, offset: 0 });
  }
  // Render synchronously so fast typing after Enter or paste lands in the
  // focused item rather than the one it came from.
  function applyEdit({ items, focusId, offset }: ItemEdit) {
    flushSync(() => onChange({ ...note, items }));
    const input = refs.current.get(focusId);
    input?.focus();
    input?.setSelectionRange(offset, offset);
  }
  // Deleting a parent lifts its children to the top level; Undo nests them
  // back under it.
  function remove(id: string) {
    const index = note.items.findIndex((i) => i.id === id);
    const previous = active[active.findIndex((r) => r.item.id === id) - 1];
    const item = note.items[index];
    const children = note.items
      .filter((i) => i.parentId === id)
      .map((i) => i.id);
    onChange({
      ...note,
      items: note.items
        .filter((i) => i.id !== id)
        .map((i) => (i.parentId === id ? withParent(i, undefined) : i)),
    });
    if (item.text.trim() || children.length)
      setRemoved({ item, index, children });
    if (previous && !item.done)
      setTimeout(() => refs.current.get(previous.item.id)?.focus(), 0);
  }
  function restore() {
    if (!removed || isFull()) return;
    const children = new Set(removed.children);
    const items = note.items.map((i) =>
      children.has(i.id) ? withParent(i, removed.item.id) : i,
    );
    items.splice(removed.index, 0, removed.item);
    setRemoved(null);
    onChange({ ...note, items: normalizeItems(items) });
  }
  function switchKind(kind: Note["kind"]) {
    const converted = convertNote(note, kind);
    if (converted) {
      onChange(converted);
      setMessage(null);
    } else
      setMessage(
        "This note is too long to convert. Its current format has been kept.",
      );
  }
  const itemRow = (row: ItemRow, index: number) => (
    <EditorItem
      key={row.item.id}
      row={row}
      index={index}
      items={note.items}
      active={active}
      trashed={trashed}
      drag={drag}
      fieldRef={(el) => {
        if (el) refs.current.set(row.item.id, el);
        else refs.current.delete(row.item.id);
      }}
      isFull={isFull}
      onItems={setItems}
      onEdit={applyEdit}
      onRemove={remove}
    />
  );
  return (
    <Modal
      title="Note editor"
      onClose={() => close()}
      onOpen={focusOnOpen}
      className="editor-modal"
    >
      <div
        className="editor-surface"
        style={
          {
            background,
            "--note-background": background,
          } as React.CSSProperties
        }
      >
        <div className="editor-top">
          <span className="save-indicator" role="status">
            <span
              className={
                status === "All saved" ? "status-dot saved" : "status-dot"
              }
            />
            {status}
          </span>
          <div className="editor-top-actions">
            {!trashed && (
              <IconButton
                label={note.pinned ? "Unpin note" : "Pin note"}
                aria-pressed={note.pinned}
                onClick={() => onChange({ ...note, pinned: !note.pinned })}
              >
                <Pin size={19} fill={note.pinned ? "currentColor" : "none"} />
              </IconButton>
            )}
            <IconButton
              label="Close"
              className="icon-button editor-close"
              onClick={() => close()}
            >
              <X size={20} className="close-x" />
              <ArrowLeft size={22} className="close-back" />
            </IconButton>
          </div>
        </div>
        <div className="editor-body" ref={bodyRef}>
          <textarea
            ref={titleRef}
            className="editor-title"
            aria-label="Note title"
            placeholder="Title"
            rows={1}
            maxLength={300}
            value={note.title}
            readOnly={trashed}
            onChange={(e) => onChange({ ...note, title: e.target.value })}
          />
          {note.kind === "list" ? (
            <div className="editor-list">
              {active.map(itemRow)}
              {!trashed && (
                <button className="add-item" onClick={() => add()}>
                  <Plus size={19} />
                  List item
                </button>
              )}
              {!!completed.length && (
                <>
                  <button
                    className="completed-toggle"
                    onClick={() =>
                      onChange({ ...note, showCompleted: !note.showCompleted })
                    }
                    disabled={trashed}
                    aria-expanded={note.showCompleted}
                  >
                    {note.showCompleted ? (
                      <ChevronDown size={16} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                    {completed.length} of {note.items.length} completed
                  </button>
                  {note.showCompleted && completed.map(itemRow)}
                </>
              )}
            </div>
          ) : (
            <textarea
              ref={contentRef}
              className="editor-text"
              aria-label="Note content"
              placeholder="Note..."
              value={note.content}
              readOnly={trashed}
              maxLength={100000}
              onChange={(e) => onChange({ ...note, content: e.target.value })}
            />
          )}
          <LinkChips
            texts={[note.title, note.content, ...note.items.map((i) => i.text)]}
          />
        </div>
        {removed && (
          <div className="undo-toast" role="status">
            <span>Item deleted</span>
            <button className="text-button" onClick={restore}>
              Undo
            </button>
            <IconButton label="Dismiss" onClick={() => setRemoved(null)}>
              <X size={16} />
            </IconButton>
          </div>
        )}
        {message && (
          <p className="editor-message" role="status">
            {message}
          </p>
        )}
        {!trashed && (
          <div className="editor-properties">
            <div className="property">
              <span>Priority</span>
              <PriorityPicker
                value={note.priority}
                onChange={(priority) => onChange({ ...note, priority })}
              />
            </div>
            <label className="property due-property">
              <span>
                <CalendarDays size={14} />
                Due date
              </span>
              <div>
                <input
                  type="date"
                  aria-label="Due date"
                  value={note.dueDate ?? ""}
                  onChange={(e) =>
                    onChange({ ...note, dueDate: e.target.value || null })
                  }
                />
                {note.dueDate && (
                  <IconButton
                    label="Clear due date"
                    onClick={() => onChange({ ...note, dueDate: null })}
                  >
                    <X size={14} />
                  </IconButton>
                )}
              </div>
            </label>
          </div>
        )}
        <div className="editor-toolbar">
          {trashed ? (
            <button
              className="text-button"
              onClick={() =>
                close({ ...note, status: "active", deletedAt: null })
              }
            >
              <RotateCcw size={18} />
              Restore note
            </button>
          ) : (
            <>
              <div className="segmented" role="group" aria-label="Note type">
                <IconButton
                  label="Checklist"
                  aria-pressed={note.kind === "list"}
                  onClick={() => switchKind("list")}
                >
                  <ListTodo size={19} />
                </IconButton>
                <IconButton
                  label="Plain text"
                  aria-pressed={note.kind === "text"}
                  onClick={() => switchKind("text")}
                >
                  <Type size={19} />
                </IconButton>
              </div>
              <ColorMenu
                color={background}
                onPick={(color) => onChange({ ...note, color })}
              />
              <div className="toolbar-spacer" />
              <IconButton
                label={
                  note.status === "archived" ? "Unarchive note" : "Archive note"
                }
                onClick={() =>
                  close({
                    ...note,
                    status: note.status === "archived" ? "active" : "archived",
                  })
                }
              >
                {note.status === "archived" ? (
                  <ArchiveRestore size={19} />
                ) : (
                  <Archive size={19} />
                )}
              </IconButton>
              <IconButton
                label="Move to trash"
                onClick={() => close({ ...note, status: "trashed" })}
              >
                <Trash2 size={19} />
              </IconButton>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
