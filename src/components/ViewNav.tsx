import { AlarmClock, Archive, Bell, StickyNote, Trash2 } from "lucide-react";
import {
  dueAttention,
  priorities,
  priorityLabels,
  type Note,
  type NoteView,
} from "../../shared/notes";
import { viewTitles } from "../views";

export function ViewNav({
  view,
  notes,
  today,
  ready,
  onSelect,
}: {
  view: NoteView;
  notes: Note[];
  today: Date;
  ready: boolean;
  onSelect: (view: NoteView) => void;
}) {
  const dueCounts = { soon: 0, overdue: 0 };
  for (const note of notes) {
    const tone = dueAttention(note, today);
    if (tone) dueCounts[tone]++;
  }
  return (
    <>
      <nav aria-label="Notes views">
        <div className="nav-group view-links">
          {(
            [
              { value: "active", label: "All Notes", icon: StickyNote },
              { value: "archived", label: "Archive", icon: Archive },
              { value: "trashed", label: "Trash", icon: Trash2 },
            ] as const
          ).map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              onClick={() => onSelect(value)}
              aria-current={view === value ? "page" : undefined}
            >
              <Icon size={17} />
              {label}
              <span className="tab-count">
                {notes.filter((n) => n.status === value).length}
              </span>
            </button>
          ))}
        </div>
        <div
          className="nav-group priority-links"
          role="group"
          aria-label="Priority filters"
        >
          {priorities.map((value) => (
            <button
              key={value}
              onClick={() => onSelect(value)}
              aria-current={view === value ? "page" : undefined}
              title={viewTitles[value]}
            >
              <span className={`priority-dot ${value}`} aria-hidden="true" />
              {priorityLabels[value].short}
            </button>
          ))}
        </div>
        <div
          className="nav-group due-links"
          role="group"
          aria-label="Due date filters"
        >
          {(
            [
              {
                value: "due-soon",
                label: "Due Soon",
                tone: "soon",
                icon: Bell,
              },
              {
                value: "past-due",
                label: "Past Due",
                tone: "overdue",
                icon: AlarmClock,
              },
            ] as const
          ).map(({ value, label, tone, icon: Icon }) => (
            <button
              key={value}
              onClick={() => onSelect(value)}
              className={`due-filter ${tone} ${dueCounts[tone] ? "has-alert" : ""}`}
              aria-current={view === value ? "page" : undefined}
              title={`${dueCounts[tone]} ${dueCounts[tone] === 1 ? "note" : "notes"} with unfinished work ${tone === "soon" ? "due today or within 3 days" : "past due"}`}
            >
              <Icon size={17} />
              <span className="due-label">{label}</span>
              <span className="due-count">{dueCounts[tone]}</span>
            </button>
          ))}
        </div>
      </nav>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {ready
          ? `${dueCounts.overdue} notes past due. ${dueCounts.soon} notes due within 3 days.`
          : ""}
      </span>
    </>
  );
}
