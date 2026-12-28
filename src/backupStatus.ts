import { useEffect, useState } from "react";
import { api } from "./api";

export type BackupStatus = { enabled: boolean; latest: string | null };

export function useBackupStatus(today: Date) {
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  useEffect(() => {
    api<BackupStatus>("/backup").then(setBackup, () => {
      /* Offline or signed out, which the workspace reports itself. */
    });
  }, [today]);
  return backup;
}
// Backups are dated in UTC and run at 5:17, so this is two missed nights.
export const backupsStopped = (backup: BackupStatus | null, today: Date) =>
  !!backup?.latest &&
  today.getTime() - Date.parse(backup.latest) > 54 * 3600000;
export const backupDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
