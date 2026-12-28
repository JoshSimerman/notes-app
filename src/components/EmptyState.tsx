import type { ReactNode } from "react";
import {
  AlarmClock,
  Archive,
  Bell,
  LoaderCircle,
  NotebookPen,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { NoteView } from "../../shared/notes";

const noPriority = {
  icon: <NotebookPen size={38} />,
  title: "No notes at this priority",
};
const views: Record<NoteView, { icon: ReactNode; title: string }> = {
  active: {
    icon: <NotebookPen size={38} />,
    title: "A little space for your thoughts.",
  },
  archived: { icon: <Archive size={36} />, title: "Nothing in the archive" },
  trashed: { icon: <Trash2 size={36} />, title: "The trash is empty" },
  low: noPriority,
  medium: noPriority,
  high: noPriority,
  critical: noPriority,
  "due-soon": { icon: <Bell size={36} />, title: "Nothing due soon" },
  "past-due": { icon: <AlarmClock size={36} />, title: "Nothing past due" },
};

// Shown in place of cards when a view or search has no notes.
export function EmptyState({
  view,
  searching,
  onNew,
}: {
  view: NoteView;
  searching: boolean;
  onNew: () => void;
}) {
  const { icon, title } = searching
    ? { icon: <Search size={36} />, title: "No matching notes" }
    : views[view];
  return (
    <div className="empty-state">
      <div className="empty-art">{icon}</div>
      <h1>{title}</h1>
      {searching ? (
        <p>Try another word or phrase.</p>
      ) : (
        view === "active" && (
          <>
            <p>What would you like to remember?</p>
            <button className="primary" onClick={onNew}>
              <Plus size={18} />
              New note
            </button>
          </>
        )
      )}
    </div>
  );
}
export function LoadingState({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="empty-state">
      <LoaderCircle size={28} className="spin" />
      <h1>{loading ? "Loading your notes" : "Waiting for a connection"}</h1>
      <button className="text-button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
