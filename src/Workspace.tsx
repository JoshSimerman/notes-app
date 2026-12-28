import { useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import type { Session } from "./api";
import type { Snapshot } from "./offline";
import { useNotes } from "./useNotes";
import { useLatest, useStable, useTemporary, useToday } from "./hooks";
import { useSearch } from "./useSearch";
import { useBackupStatus } from "./backupStatus";
import { signOut } from "./signOut";
import { viewTitles } from "./views";
import {
  isBlank,
  makeNote,
  matchesNoteView,
  sortNotes,
  TRASH_DAYS,
  type Note,
  type NoteView,
} from "../shared/notes";
import type { EditorFocus } from "./editorFocus";
import { Header } from "./components/Header";
import { ViewNav } from "./components/ViewNav";
import { Notices } from "./components/Notices";
import { NoteCard } from "./components/NoteCard";
import { NotesGrid } from "./components/NotesGrid";
import { EmptyState, LoadingState } from "./components/EmptyState";
import { Editor } from "./components/Editor";
import { SettingsDialog } from "./components/SettingsDialog";
import { EmptyTrashDialog } from "./components/EmptyTrashDialog";
import { IconButton } from "./components/Primitives";

const noteCount = (count: number) =>
  `${count} ${count === 1 ? "note" : "notes"}`;
function statusMessage(from: Note["status"], to: Note["status"]) {
  if (to === "trashed") return "Note moved to trash";
  if (to === "archived") return "Note archived";
  return from === "trashed" ? "Note restored" : "Note unarchived";
}

export function Workspace({
  session,
  saved,
  onExpired,
}: {
  session: Session;
  saved: Snapshot | null;
  onExpired: (message: string) => void;
}) {
  // `draft` is a new note with nothing written in it yet, which isn't saved.
  const [editing, setEditing] = useState<{
    id: string;
    focus?: EditorFocus;
    draft?: Note;
  } | null>(null);
  const store = useNotes(session, saved, onExpired, (from, to) =>
    setEditing((current) =>
      current?.id === from ? { ...current, id: to } : current,
    ),
  );
  const syncLabel = store.offline ? "Offline" : store.status;
  // Set while signing out or emptying the trash, when edits must not start.
  const interactionLock = useRef(false);
  const [view, setView] = useState<NoteView>("active");
  const today = useToday();
  const search = useSearch();
  const backup = useBackupStatus(today);
  const [settings, setSettings] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [undo, setUndo] = useTemporary<{
    id: string;
    message: string;
    status: Note["status"];
  }>(6000);

  const query = search.text.trim().toLocaleLowerCase();
  const filtered = sortNotes(
    store.notes.filter(
      (n) =>
        matchesNoteView(n, view, today) &&
        (!query ||
          `${n.title}\n${n.content}\n${n.items.map((i) => i.text).join("\n")}`
            .toLocaleLowerCase()
            .includes(query)),
    ),
  );
  const trash = store.notes.filter((n) => n.status === "trashed");
  const current =
    store.notes.find((n) => n.id === editing?.id) ?? editing?.draft;
  // The open note was deleted on another device.
  if (editing && !current) setEditing(null);

  function selectView(value: NoteView) {
    setView(value);
    search.close();
  }
  function create() {
    if (interactionLock.current) return;
    setView("active");
    search.setText("");
    const draft = makeNote();
    setEditing({ id: draft.id, draft });
  }
  function change(note: Note) {
    if (interactionLock.current) return;
    const previous = store.notes.find((n) => n.id === note.id);
    if (!previous) {
      const draft = isBlank(note) ? note : undefined;
      setEditing((open) => (open?.id === note.id ? { ...open, draft } : open));
      if (draft) return;
    }
    if (previous && previous.status !== note.status)
      setUndo({
        id: note.id,
        status: previous.status,
        message: statusMessage(previous.status, note.status),
      });
    store.change(note);
  }
  const changeCard = useStable(change);
  const openCard = useStable((id: string, focus?: EditorFocus) =>
    setEditing({ id, focus }),
  );
  function undoStatus() {
    const note = undo && store.notes.find((n) => n.id === undo.id);
    setUndo(null);
    if (note && !interactionLock.current)
      store.change({
        ...note,
        status: undo.status,
        deletedAt: undo.status === "trashed" ? note.deletedAt : null,
      });
  }
  async function emptyTrash() {
    interactionLock.current = true;
    await store.emptyTrash(trash.map((n) => n.id));
    interactionLock.current = false;
  }
  async function leave() {
    interactionLock.current = true;
    setSigningOut(true);
    const stopped = await signOut(store.flush);
    if (stopped === null) return;
    if (stopped) store.setMessage(stopped);
    interactionLock.current = false;
    setSigningOut(false);
  }

  // Single-key shortcuts, ignored while typing or while a dialog is open.
  const shortcuts = useLatest((e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      current ||
      settings ||
      confirmEmpty ||
      target.closest("input, textarea, select, [contenteditable]")
    )
      return;
    const views: Record<string, NoteView> = {
      "1": "active",
      "2": "archived",
      "3": "trashed",
    };
    if (e.key === "c" || e.key === "n") {
      e.preventDefault();
      if (store.ready) create();
    } else if (e.key === "/") {
      e.preventDefault();
      search.show();
    } else if (views[e.key]) selectView(views[e.key]);
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => shortcuts.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [shortcuts]);

  function section(label: string, notes: Note[]) {
    return (
      notes.length > 0 && (
        <section className="notes-section" aria-label={label}>
          <div className="section-heading">
            <h2>{label}</h2>
            <span>{notes.length}</span>
          </div>
          <NotesGrid
            style={
              { "--note-width": `${store.noteWidth}px` } as React.CSSProperties
            }
          >
            {notes.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                today={today}
                onChange={changeCard}
                onOpen={openCard}
              />
            ))}
          </NotesGrid>
        </section>
      )
    );
  }
  return (
    <div className="app" inert={signingOut}>
      <Header
        email={session.email}
        search={search}
        syncLabel={syncLabel}
        offline={store.offline}
        ready={store.ready}
        signingOut={signingOut}
        onHome={() => selectView("active")}
        onNew={create}
        onSettings={() => setSettings(true)}
        onSignOut={() => void leave()}
      >
        <ViewNav
          view={view}
          notes={store.notes}
          today={today}
          ready={store.ready}
          onSelect={selectView}
        />
      </Header>
      <main className="workspace">
        <Notices store={store} backup={backup} today={today} />
        {view !== "active" && (
          <div className="view-intro">
            <h1>{viewTitles[view]}</h1>
            {view === "trashed" ? (
              <div className="view-intro-actions">
                <span>
                  Notes are permanently removed after {TRASH_DAYS} days.
                </span>
                {trash.length > 0 && (
                  <button
                    className="text-button empty-trash"
                    onClick={() => setConfirmEmpty(true)}
                  >
                    <Trash2 size={16} />
                    Empty trash
                  </button>
                )}
              </div>
            ) : (
              <span>{noteCount(filtered.length)}</span>
            )}
          </div>
        )}
        {query && (
          <div className="search-results">
            {filtered.length} {filtered.length === 1 ? "result" : "results"} for{" "}
            <strong>{search.text}</strong>
          </div>
        )}
        {!store.ready ? (
          <LoadingState
            loading={syncLabel === "Loading"}
            onRetry={() => void store.refresh()}
          />
        ) : !filtered.length ? (
          <EmptyState view={view} searching={!!query} onNew={create} />
        ) : view === "trashed" ? (
          section("Deleted notes", filtered)
        ) : (
          <>
            {section(
              "Pinned",
              filtered.filter((n) => n.pinned),
            )}
            {section(
              "Others",
              filtered.filter((n) => !n.pinned),
            )}
          </>
        )}
      </main>
      {undo && (
        <div className="undo-toast" role="status">
          <span>{undo.message}</span>
          <button className="text-button" onClick={undoStatus}>
            Undo
          </button>
          <IconButton label="Dismiss" onClick={() => setUndo(null)}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      {current && (
        <Editor
          note={current}
          initialFocus={editing?.focus}
          status={store.offline && store.waiting ? "Saved offline" : syncLabel}
          onChange={change}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmEmpty && (
        <EmptyTrashDialog
          count={trash.length}
          onEmpty={emptyTrash}
          onClose={() => setConfirmEmpty(false)}
        />
      )}
      {settings && (
        <SettingsDialog
          noteWidth={store.noteWidth}
          backup={backup}
          onWidth={(width) => void store.changeWidth(width)}
          onClose={() => setSettings(false)}
        />
      )}
    </div>
  );
}
