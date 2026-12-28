import type { Env } from "./env";
import { cleanup, readNotes } from "./notes";

export const BACKUP_DAYS = 30;
const PREFIX = "backups/notes-";

// One JSON document holds everything needed to rebuild the workspace:
// every note still in the database (including unexpired trash) and settings.
// A stored note that isn't valid JSON is kept as its original text.
export async function snapshot(env: Env) {
  const { notes, unreadable, noteWidth } = await readNotes(env);
  return {
    format: "notes-app-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    noteWidth,
    notes,
    ...(unreadable.length ? { unreadable } : {}),
  };
}

export const backupKey = (date: Date) =>
  `${PREFIX}${date.toISOString().slice(0, 10)}.json`;

async function backupKeys(bucket: R2Bucket) {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor });
    keys.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys.sort();
}

// Writes today's snapshot to R2 and prunes copies older than BACKUP_DAYS.
// Installations without the BACKUPS binding simply skip this step.
export async function backup(env: Env, now = new Date()) {
  if (!env.BACKUPS) return;
  await env.BACKUPS.put(backupKey(now), JSON.stringify(await snapshot(env)), {
    httpMetadata: { contentType: "application/json" },
  });
  const oldest = backupKey(new Date(now.getTime() - BACKUP_DAYS * 86400000));
  const expired = (await backupKeys(env.BACKUPS)).filter((key) => key < oldest);
  if (expired.length) await env.BACKUPS.delete(expired);
}

// The date of the newest backup, so the app can warn when they stop.
export async function backupStatus(env: Env) {
  if (!env.BACKUPS) return { enabled: false, latest: null };
  const newest = (await backupKeys(env.BACKUPS)).at(-1);
  return {
    enabled: true,
    latest: newest?.slice(PREFIX.length, -".json".length) ?? null,
  };
}

// The jobs don't depend on each other, so one failing must not stop the other.
// Throwing afterwards marks the run as failed in the Cloudflare dashboard.
export async function nightly(env: Env) {
  const results = await Promise.allSettled([cleanup(env), backup(env)]);
  const errors = results.flatMap((r) =>
    r.status === "rejected" ? [r.reason] : [],
  );
  for (const error of errors) console.error("Nightly job failed", error);
  if (errors.length) throw new AggregateError(errors, "Nightly job failed");
}
