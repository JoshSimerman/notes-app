import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, ApiError, type Session } from "./api";
import {
  adoptJournals,
  blockedNotes,
  onTabClosed,
  othersPending,
  pending,
  readSnapshot,
  saveJournal,
  saveSnapshot,
  type Snapshot,
} from "./offline";
import { useLatest, useStable } from "./hooks";
import { mergeNotes, type Note } from "../shared/notes";

type Reply =
  | { unchanged: true }
  | {
      unchanged?: undefined;
      notes: Note[];
      noteWidth: number;
      tag?: string;
      unreadable?: number;
    };

const withPending = (notes: Note[]) => [
  ...notes.filter((n) => !pending[n.id]),
  ...Object.values(pending).map((e) => e.desired),
];
const waiting = () => Object.keys(pending).length;
const unsent = () => Object.values(pending).some((entry) => !entry.blocked);
// Keeps the same object for a note that hasn't changed, so its card isn't
// drawn again.
function reuse(next: Note[], shown: Note[]) {
  const before = new Map(shown.map((n) => [n.id, n]));
  return next.map((note) => {
    const old = before.get(note.id);
    return old?.version === note.version && old.updatedAt === note.updatedAt
      ? old
      : note;
  });
}
export type NotesStore = ReturnType<typeof useNotes>;
export function useNotes(
  session: Session,
  saved: Snapshot | null,
  onExpired: (message: string) => void,
  onRecovered: (from: string, to: string) => void,
) {
  const [notes, setNotes] = useState(() => withPending(saved?.notes ?? []));
  const [ready, setReady] = useState(!!saved);
  const [noteWidth, setNoteWidth] = useState(saved?.noteWidth ?? 300);
  const [syncedAt, setSyncedAt] = useState(saved?.syncedAt ?? 0);
  const [status, setStatus] = useState("Loading");
  const [offline, setOffline] = useState(!navigator.onLine);
  const [expired, setExpired] = useState("");
  const [message, setMessage] = useState("");
  // The current values for code that runs after a request, between renders.
  const latest = useRef({
    session,
    notes,
    noteWidth,
    syncedAt,
    tag: saved?.tag ?? "",
  });
  useEffect(() => {
    latest.current.session = session;
  }, [session]);
  const active = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const alive = useRef(true);
  const epoch = useRef(0);
  const editGeneration = useRef(0);
  const missedRefresh = useRef(false);
  const refreshing = useRef<{ at: number; done: Promise<void> } | null>(null);
  const refreshes = useRef({ started: 0, applied: 0 });
  const snapshotAt = useRef(0);
  const unreadable = useRef(0);
  const journaled = useRef(true);
  const stalled = useLatest(offline || !!expired);
  const expiry = useLatest(onExpired);
  const recovery = useLatest(onRecovered);
  const show = (next: Note[]) => {
    latest.current.notes = next;
    setNotes(next);
  };
  // For notes that arrive from the server. They are drawn before the next
  // keystroke, which would otherwise build on the older copy and conflict.
  const showNow = (update: () => void) => flushSync(update);
  const settle = () =>
    setStatus(
      unsent() ? "Saving" : waiting() ? "Needs attention" : "All saved",
    );
  const updateOne = (note: Note) => {
    const all = latest.current.notes;
    show(
      all.some((n) => n.id === note.id)
        ? all.map((n) => (n.id === note.id ? note : n))
        : [note, ...all],
    );
  };
  const journal = () => {
    journaled.current = saveJournal();
    if (!journaled.current)
      setMessage(
        "This browser cannot keep unsaved edits. Keep this tab open until they are saved.",
      );
  };
  const remember = async () => {
    if (!latest.current.syncedAt) return;
    snapshotAt.current = Date.now();
    const tag = waiting() ? "" : latest.current.tag;
    await saveSnapshot({ ...latest.current, tag });
  };
  // Stays on the saved notes when Access wants a new sign-in, unless they were
  // removed by signing out in another tab.
  const expire = async (reason: string) => {
    setStatus("Sign in to sync");
    if (await readSnapshot()) setExpired(reason);
    else expiry.current(reason);
  };
  const pump = useStable(send);
  const schedule = (id: string, delay: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(() => {
        void pump(id);
      }, delay),
    );
  };
  // Sends one note's edit, unless it is already being sent.
  async function send(id: string) {
    const entry = pending[id];
    if (!alive.current || active.current.has(id) || !entry || entry.blocked)
      return;
    active.current.add(id);
    const startedEpoch = epoch.current;
    const flight = entry.flight ?? {
      note: structuredClone(entry.desired),
      mutationId: crypto.randomUUID(),
      generation: entry.generation,
    };
    entry.flight = flight;
    journal();
    setStatus("Saving");
    try {
      const { note } = await api<{ note: Note }>(`/notes/${id}`, "PUT", {
        note: flight.note,
        mutationId: flight.mutationId,
      });
      if (!alive.current || startedEpoch !== epoch.current) return;
      setOffline(false);
      editGeneration.current++;
      const newer = pending[id];
      if (newer.generation === flight.generation) {
        delete pending[id];
        showNow(() => updateOne(note));
      } else {
        newer.desired = {
          ...newer.desired,
          version: note.version,
          createdAt: note.createdAt,
          deletedAt: newer.desired.status === "trashed" ? note.deletedAt : null,
        };
        newer.base = note;
        newer.flight = undefined;
        showNow(() => updateOne(newer.desired));
        schedule(id, 50);
      }
      // The edit leaves the journal only once the snapshot has it. If the app
      // is closed in between, it is sent again with the same mutation ID.
      void remember().then(journal);
      settle();
      catchUp();
    } catch (error) {
      if (!alive.current || startedEpoch !== epoch.current) return;
      setOffline(!(error instanceof ApiError));
      if (error instanceof ApiError && [409, 410].includes(error.status)) {
        const current = error.data.current as Note | null | undefined;
        const { base, desired, generation } = pending[id];
        const merged = current && base && mergeNotes(base, desired, current);
        if (merged) {
          pending[id] = {
            desired: merged,
            base: current,
            generation: generation + 1,
          };
          journal();
          editGeneration.current++;
          showNow(() => updateOne(merged));
          schedule(id, 50);
          return;
        }
        const copy: Note = {
          ...desired,
          id: crypto.randomUUID(),
          version: 0,
          title: `${desired.title || "Untitled"} (recovered)`.slice(0, 300),
          status: "active",
          deletedAt: null,
        };
        delete pending[id];
        pending[copy.id] = { desired: copy, generation: 1 };
        showNow(() => {
          show([
            copy,
            ...latest.current.notes.filter((n) => n.id !== id),
            ...(current ? [current] : []),
          ]);
          recovery.current(id, copy.id);
        });
        journal();
        schedule(copy.id, 50);
        editGeneration.current++;
        setMessage(
          "This note changed elsewhere. Your edits are preserved in a recovered copy.",
        );
      } else if (error instanceof ApiError && error.status === 401) {
        void expire(error.message);
      } else if (
        error instanceof ApiError &&
        [400, 413].includes(error.status)
      ) {
        pending[id].blocked = true;
        setStatus("Needs attention");
        setMessage(error.message);
        journal();
      } else {
        setStatus("Waiting to sync");
        schedule(id, 5000);
      }
    } finally {
      if (startedEpoch === epoch.current) active.current.delete(id);
    }
  }
  async function load() {
    const startedEpoch = epoch.current;
    const turn = ++refreshes.current.started;
    // An answer that arrives after a newer one says nothing new.
    const outdated = () =>
      !alive.current ||
      startedEpoch !== epoch.current ||
      turn < refreshes.current.applied;
    const { tag } = latest.current;
    if ((await adoptJournals()) && alive.current)
      show(withPending(latest.current.notes));
    onTabClosed(takeOver);
    const startedGeneration = editGeneration.current;
    try {
      const data = await api<Reply>(
        "/notes",
        "GET",
        undefined,
        tag ? { "X-Keep-Tag": tag } : {},
      );
      if (outdated()) return;
      refreshes.current.applied = turn;
      refreshing.current = null;
      setOffline(false);
      setExpired("");
      Object.keys(pending).forEach((id) => schedule(id, 100));
      if (startedGeneration !== editGeneration.current) {
        missedRefresh.current = true;
        catchUp();
        return;
      }
      latest.current.syncedAt = Date.now();
      setSyncedAt(latest.current.syncedAt);
      if (!unsent()) settle();
      if (data.unchanged) {
        // Only the time is new; storing every note again for it can wait.
        if (Date.now() - snapshotAt.current > 300000) void remember();
        return;
      }
      showNow(() => show(withPending(reuse(data.notes, latest.current.notes))));
      latest.current.noteWidth = data.noteWidth;
      latest.current.tag = data.tag ?? "";
      setNoteWidth(data.noteWidth);
      setReady(true);
      if (data.unreadable && data.unreadable !== unreadable.current)
        setMessage(
          `${data.unreadable} stored ${data.unreadable === 1 ? "note is" : "notes are"} damaged and can't be shown. Exports and backups include the original text.`,
        );
      unreadable.current = data.unreadable ?? 0;
      void remember();
    } catch (error) {
      if (outdated()) return;
      refreshing.current = null;
      setOffline(!(error instanceof ApiError));
      if (error instanceof ApiError && error.status === 401)
        void expire(error.message);
      else setStatus("Waiting to sync");
    }
  }
  // Returning to the app can send several events at once; they share a request.
  const refresh = useStable(() => {
    const now = Date.now();
    if (!refreshing.current || now - refreshing.current.at > 2000)
      refreshing.current = { at: now, done: load() };
    return refreshing.current.done;
  });
  function takeOver() {
    void refresh();
  }
  // A refresh that overlapped an edit is dropped; fetch again once the edits
  // are saved, so notes opened from the device don't stay out of date.
  function catchUp() {
    if (!missedRefresh.current || unsent()) return;
    missedRefresh.current = false;
    void refresh();
  }
  const start = useStable(() => {
    alive.current = true;
    epoch.current++;
    void refresh();
  });
  // Answers still on their way are ignored from here on.
  const stop = useStable(() => {
    alive.current = false;
    epoch.current++;
    refreshing.current = null;
    active.current.clear();
    timers.current.forEach(clearTimeout);
  });
  useEffect(() => {
    start();
    const focus = () => {
      void refresh();
    };
    // Phones don't always send a focus event when the app is reopened.
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(visible, 20000);
    const disconnected = () => setOffline(true);
    // While offline or signed out there is no save to wait for, and the edits
    // are kept on the device.
    const before = (event: BeforeUnloadEvent) => {
      if (waiting() && !(stalled.current && journaled.current)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("online", focus);
    window.addEventListener("offline", disconnected);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", focus);
    window.addEventListener("beforeunload", before);
    return () => {
      stop();
      clearInterval(timer);
      window.removeEventListener("online", focus);
      window.removeEventListener("offline", disconnected);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", focus);
      window.removeEventListener("beforeunload", before);
    };
  }, [refresh, start, stop, stalled]);
  function change(note: Note) {
    editGeneration.current++;
    const previous = pending[note.id];
    const shown = latest.current.notes.find((n) => n.id === note.id);
    pending[note.id] = {
      desired: { ...note, updatedAt: Date.now() },
      base: previous
        ? previous.base
        : shown?.version === note.version
          ? shown
          : undefined,
      generation: (previous?.generation ?? 0) + 1,
      flight: previous?.blocked ? undefined : previous?.flight,
    };
    updateOne(pending[note.id].desired);
    journal();
    setStatus("Saving");
    schedule(note.id, 500);
  }
  // Sends every unsent edit, waiting for other open tabs to send theirs. Edits
  // the server refused can't be sent; blockedNotes lists them.
  async function flush() {
    const start = Date.now();
    const remaining = async () => {
      if (await adoptJournals()) show(withPending(latest.current.notes));
      return unsent() || othersPending();
    };
    while (await remaining()) {
      if (Date.now() - start > 17000) return false;
      await Promise.all(Object.keys(pending).map((id) => pump(id)));
      if (unsent() || othersPending())
        await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return true;
  }
  // Saves pending edits first so a queued save can't bring a deleted note
  // back as a "recovered" copy.
  async function emptyTrash(ids: string[]) {
    if (offline) {
      setMessage("You're offline. Empty the trash once you're connected.");
      return false;
    }
    if (!(await flush())) {
      setMessage(
        "Your latest edits have not synced. Stay connected and try again.",
      );
      return false;
    }
    const stuck = blockedNotes().find((n) => ids.includes(n.id));
    if (stuck) {
      setMessage(
        `The latest changes to “${stuck.title || "Untitled"}” can't be saved, so it can't be deleted. Restore it and shorten it first.`,
      );
      return false;
    }
    try {
      await api("/trash", "DELETE", { ids });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expire(error.message);
      else setMessage("Could not empty the trash. Please try again.");
      return false;
    }
    // Drop any refresh that started before the delete.
    editGeneration.current++;
    const deleted = new Set(ids);
    show(
      latest.current.notes.filter(
        (n) => !deleted.has(n.id) || n.status !== "trashed",
      ),
    );
    void remember();
    return true;
  }
  async function changeWidth(value: number) {
    try {
      await api("/settings", "PUT", { noteWidth: value });
      // Drop any refresh that started before the change.
      editGeneration.current++;
      latest.current.noteWidth = value;
      setNoteWidth(value);
      void remember();
    } catch {
      setMessage("Could not save the note width. Please try again.");
    }
  }
  return {
    notes,
    ready,
    status,
    offline,
    expired,
    syncedAt,
    waiting: waiting(),
    message,
    setMessage,
    noteWidth,
    changeWidth,
    emptyTrash,
    change,
    flush,
    refresh,
  };
}
