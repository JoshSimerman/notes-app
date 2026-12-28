import { CloudOff, X } from "lucide-react";
import { signIn } from "../api";
import { backupDate, backupsStopped, type BackupStatus } from "../backupStatus";
import type { NotesStore } from "../useNotes";
import { IconButton } from "./Primitives";

// Connection, sign-in, save, and backup problems, above the notes.
export function Notices({
  store,
  backup,
  today,
}: {
  store: NotesStore;
  backup: BackupStatus | null;
  today: Date;
}) {
  return (
    <>
      {store.offline && store.ready ? (
        <p className="notice offline-notice">
          <CloudOff size={16} />
          <span>
            You're offline. Showing notes from{" "}
            {new Date(store.syncedAt).toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
            .
            {store.waiting > 0 &&
              ` Changes to ${store.waiting} ${store.waiting === 1 ? "note" : "notes"} will sync when you're back online.`}
          </span>
        </p>
      ) : (
        store.expired && (
          <div className="notice" role="alert">
            <span>{store.expired}</span>
            <button className="text-button" onClick={signIn}>
              Sign in again
            </button>
          </div>
        )
      )}
      {store.message && (
        <div className="notice" role="alert">
          <span>{store.message}</span>
          <IconButton
            label="Dismiss message"
            onClick={() => store.setMessage("")}
          >
            <X size={16} />
          </IconButton>
        </div>
      )}
      {backupsStopped(backup, today) && (
        <div className="notice" role="alert">
          <span>
            Nightly backups have stopped. The last one was on{" "}
            {backupDate(backup!.latest!)}. Check the Worker's logs in the
            Cloudflare dashboard.
          </span>
        </div>
      )}
    </>
  );
}
