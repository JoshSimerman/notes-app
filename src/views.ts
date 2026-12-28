import { priorityLabels, type NoteView } from "../shared/notes";

// Headings for each view; All Notes has none.
export const viewTitles: Record<Exclude<NoteView, "active">, string> = {
  archived: "Archive",
  trashed: "Trash",
  low: `${priorityLabels.low.label} priority`,
  medium: `${priorityLabels.medium.label} priority`,
  high: `${priorityLabels.high.label} priority`,
  critical: `${priorityLabels.critical.label} priority`,
  "due-soon": "Due soon",
  "past-due": "Past due",
};
