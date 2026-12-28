import type { Session } from "./api";
import type { Note } from "../shared/notes";

// Everything the app keeps on this device: a snapshot of the last synced
// notes, so it can open without a connection, and a journal of unsent edits.
export type Snapshot = {
  session: Session;
  notes: Note[];
  noteWidth: number;
  syncedAt: number;
  // The server's name for these notes, while they include no unsent edits.
  tag?: string;
};
export type Pending = {
  desired: Note;
  // The saved note this edit started from, for merging with other changes.
  base?: Note;
  generation: number;
  flight?: { note: Note; mutationId: string; generation: number };
  // The server refused this edit, so it isn't sent again until it changes.
  blocked?: boolean;
};

const SNAPSHOT = "keep.notes.v1";
const SNAPSHOT_URL = "/snapshot";

// Signing out changes this value. A tab opened before that sees a different
// one from then on, and must not store anything again.
const SIGN_OUT = "keep.signout";
const readSignOut = () => {
  try {
    return localStorage.getItem(SIGN_OUT);
  } catch {
    return null;
  }
};
const signOutAtStart = readSignOut();
let forgotten = false; // This tab is the one that signed out.
const signedOut = () => forgotten || readSignOut() !== signOutAtStart;
// Calls back when another tab signs out.
export function onSignOut(callback: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === SIGN_OUT && signedOut()) callback();
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export async function readSnapshot(): Promise<Snapshot | null> {
  try {
    const saved = await caches.match(SNAPSHOT_URL, { cacheName: SNAPSHOT });
    return saved ? await saved.json() : null;
  } catch {
    return null;
  }
}
// The lock runs writes from all tabs one at a time, so an older snapshot can't
// land last and none can land after signing out has removed it.
export async function saveSnapshot(snapshot: Snapshot) {
  try {
    await navigator.locks.request(SNAPSHOT, async () => {
      if (signedOut()) return;
      const cache = await caches.open(SNAPSHOT);
      await cache.put(SNAPSHOT_URL, new Response(JSON.stringify(snapshot)));
    });
  } catch {
    /* Storage is full or blocked; the app still works online. */
  }
}

// Each open tab has its own journal and holds a lock with the same name. When
// the tab closes, or the phone shuts the app down, the lock is released and
// the next tab to look takes over whatever was left unsent.
const JOURNAL = "keep.pending.v2.";
const TAB = "keep.tab";
const key = JOURNAL + crypto.randomUUID();
export const pending: Record<string, Pending> = {};
void navigator.locks?.request(key, () => new Promise(() => {}));
try {
  // After a reload, pick up this tab's own journal without waiting for its
  // old lock to clear.
  const previous = sessionStorage.getItem(TAB);
  sessionStorage.setItem(TAB, key);
  if (previous) {
    Object.assign(pending, readJournal(previous));
    if (saveJournal()) localStorage.removeItem(previous);
  }
} catch {
  /* Storage is blocked; saveJournal reports it on the first edit. */
}

function readJournal(name: string): Record<string, Pending> {
  try {
    return JSON.parse(localStorage.getItem(name) ?? "{}");
  } catch {
    return {};
  }
}
export function saveJournal() {
  try {
    if (Object.keys(pending).length && !signedOut())
      localStorage.setItem(key, JSON.stringify(pending));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
// Takes over edits left by closed tabs. An edit to a note this tab is also
// changing waits in place until this tab's own edit has synced. Returns
// whether anything was taken over.
export async function adoptJournals() {
  let adopted = false;
  try {
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith(JOURNAL) || name === key) continue;
      await navigator.locks.request(name, { ifAvailable: true }, (lock) => {
        if (!lock) return;
        const left = readJournal(name);
        for (const [id, entry] of Object.entries(left)) {
          if (pending[id]) continue;
          pending[id] = entry;
          delete left[id];
          adopted = true;
        }
        if (!saveJournal()) return;
        if (Object.keys(left).length)
          localStorage.setItem(name, JSON.stringify(left));
        else localStorage.removeItem(name);
      });
    }
  } catch {
    /* Storage is blocked, so there is nothing to take over. */
  }
  return adopted;
}

function otherJournals() {
  try {
    return Object.keys(localStorage)
      .filter((name) => name.startsWith(JOURNAL) && name !== key)
      .map((name) => ({ name, entries: readJournal(name) }));
  } catch {
    return [];
  }
}
// Calls back when a tab that has unsent edits closes, so they can be taken over
// right away. A tab's lock can also outlast it briefly after it closes.
const watched = new Set<string>();
export function onTabClosed(callback: () => void) {
  for (const { name } of otherJournals()) {
    if (watched.has(name)) continue;
    watched.add(name);
    // Called once this lock is free again, so the callback can take it.
    navigator.locks
      ?.request(name, () => {})
      .then(callback, () => {
        /* The next refresh takes the edits over instead. */
      });
  }
}
// Whether another open tab has edits it has not sent yet.
export function othersPending() {
  return otherJournals().some(({ entries }) =>
    Object.values(entries).some((entry) => !entry.blocked),
  );
}
// Notes, in any tab, with edits the server refused.
export function blockedNotes() {
  return [pending, ...otherJournals().map(({ entries }) => entries)]
    .flatMap((entries) => Object.values(entries))
    .filter((entry) => entry.blocked)
    .map((entry) => entry.desired);
}
export function discardBlocked() {
  const drop = (entries: Record<string, Pending>) => {
    for (const [id, entry] of Object.entries(entries))
      if (entry.blocked) delete entries[id];
    return Object.keys(entries).length;
  };
  drop(pending);
  saveJournal();
  try {
    for (const { name, entries } of otherJournals())
      if (drop(entries)) localStorage.setItem(name, JSON.stringify(entries));
      else localStorage.removeItem(name);
  } catch {
    /* Storage is blocked, so nothing was kept there. */
  }
}

// Sign out: removes the notes and the installed app from this browser, so the
// next visit goes to the Access login. Every tab's edits must be sent first.
// Each step runs even if another fails. Returns false if notes may remain.
export async function forgetDevice() {
  let removed = true;
  forgotten = true;
  try {
    localStorage.setItem(SIGN_OUT, crypto.randomUUID());
  } catch {
    removed = false; // Other open tabs don't know, and could store notes again.
  }
  saveJournal();
  try {
    await navigator.locks.request(SNAPSHOT, async () => {
      const names = await caches.keys().catch(() => {
        removed = false;
        return [SNAPSHOT]; // Still try the notes themselves.
      });
      const results = await Promise.allSettled(
        names.map((name) => caches.delete(name)),
      );
      if (results.some((result) => result.status === "rejected"))
        removed = false;
    });
  } catch {
    removed = false;
  }
  try {
    const workers = await navigator.serviceWorker?.getRegistrations();
    for (const worker of workers ?? []) await worker.unregister();
  } catch {
    /* Without its cache, the worker holds no notes and uses the network. */
  }
  return removed;
}
