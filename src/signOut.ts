import { api, ApiError } from "./api";
import { blockedNotes, discardBlocked, forgetDevice } from "./offline";

// Signing out removes the notes from this device, so first make sure Access
// can be reached and every edit is saved. Returns why it stopped, if it did;
// that is empty when the owner chose to stay.
export async function signOut(flush: () => Promise<boolean>) {
  const reachable = await api("/session").then(
    () => true,
    (error) => error instanceof ApiError,
  );
  if (!reachable) return "You're offline. Sign out once you're connected.";
  if (!(await flush()))
    return "Your latest edits have not synced. Stay connected and try signing out again.";
  const stuck = blockedNotes();
  const names =
    stuck.length === 1
      ? `“${stuck[0].title || "Untitled"}”`
      : `${stuck.length} notes`;
  if (
    stuck.length &&
    !window.confirm(
      `The latest changes to ${names} can't be saved, usually because the note is too long. Sign out anyway and lose those changes?`,
    )
  )
    return "";
  discardBlocked();
  if (!(await forgetDevice()))
    window.alert(
      "Some notes may still be stored on this device. Close any other Notes tabs, then clear this site's data in your browser settings.",
    );
  window.location.assign("/cdn-cgi/access/logout");
  return null;
}
