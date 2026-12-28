import { Hono, type Context } from "hono";
import { z } from "zod";
import { noteSchema, TRASH_DAYS, type Note } from "../shared/notes";
import type { Bindings, Env } from "./env";

const RETENTION = TRASH_DAYS * 86400000;
type Row = { document: string; version: number; last_mutation: string };

// Every note except expired trash.
const selectNotes = <T>(env: Env, columns: string) =>
  env.DB.prepare(
    `SELECT ${columns} FROM notes WHERE deleted_at IS NULL OR deleted_at > ? ORDER BY id`,
  )
    .bind(Date.now() - RETENTION)
    .all<T>();
async function readWidth(env: Env) {
  const settings = await env.DB.prepare(
    "SELECT note_width FROM settings WHERE id = 1",
  ).first<{ note_width: number }>();
  return settings?.note_width ?? 300;
}
// Identifies what readNotes returns: every save has its own mutation ID, so any
// saved, deleted, expired, or restored note gives a different tag.
type Saved = { id: string; last_mutation: string };
async function contentTag(rows: Saved[], noteWidth: number) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([noteWidth, rows.map((r) => [r.id, r.last_mutation])]),
    ),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
async function currentTag(env: Env) {
  const [rows, noteWidth] = await Promise.all([
    selectNotes<Saved>(env, "id, last_mutation"),
    readWidth(env),
  ]);
  return contentTag(rows.results, noteWidth);
}
// A stored note that isn't valid JSON is set aside so the others still load.
export async function readNotes(env: Env) {
  const [rows, noteWidth] = await Promise.all([
    selectNotes<Saved & { document: string }>(
      env,
      "id, last_mutation, document",
    ),
    readWidth(env),
  ]);
  const notes: Note[] = [];
  const unreadable: { id: string; document: string }[] = [];
  for (const { id, document } of rows.results)
    try {
      notes.push(JSON.parse(document));
    } catch {
      console.error("Unreadable note", id);
      unreadable.push({ id, document });
    }
  const tag = await contentTag(rows.results, noteWidth);
  return { notes, unreadable, noteWidth, tag };
}
// Malformed JSON fails validation like any other bad input.
const readBody = (c: Context<Bindings>): Promise<unknown> =>
  c.req.json().catch((error) => {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  });

export const notes = new Hono<Bindings>();
// The app polls this, naming the tag of the notes it already has.
notes.get("/notes", async (c) => {
  const known = c.req.header("X-Keep-Tag");
  if (known && known === (await currentTag(c.env)))
    return c.json({ unchanged: true });
  const { unreadable, ...data } = await readNotes(c.env);
  return c.json({ ...data, unreadable: unreadable.length });
});
notes.put("/notes/:id", async (c) => {
  const parsed = z
    .object({ note: noteSchema, mutationId: z.uuid() })
    .safeParse(await readBody(c));
  if (!parsed.success || parsed.data.note.id !== c.req.param("id"))
    return c.json(
      { error: "This note contains invalid or oversized fields." },
      400,
    );
  const { note, mutationId } = parsed.data;
  const existing = await c.env.DB.prepare(
    "SELECT document, version, last_mutation FROM notes WHERE id = ?",
  )
    .bind(note.id)
    .first<Row>();
  const previous: Note | null = existing ? JSON.parse(existing.document) : null;
  if (previous?.deletedAt && previous.deletedAt <= Date.now() - RETENTION)
    return c.json({ error: "This note has expired from trash." }, 410);
  if (existing?.last_mutation === mutationId) return c.json({ note: previous });
  if (existing ? existing.version !== note.version : note.version !== 0)
    return c.json(
      { error: "This note changed on another device.", current: previous },
      409,
    );
  const now = Date.now();
  const saved: Note = {
    ...note,
    version: note.version + 1,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    deletedAt: note.status === "trashed" ? (previous?.deletedAt ?? now) : null,
  };
  const result = existing
    ? await c.env.DB.prepare(
        "UPDATE notes SET document = ?, version = ?, status = ?, deleted_at = ?, updated_at = ?, last_mutation = ? WHERE id = ? AND version = ?",
      )
        .bind(
          JSON.stringify(saved),
          saved.version,
          saved.status,
          saved.deletedAt,
          now,
          mutationId,
          note.id,
          note.version,
        )
        .run()
    : await c.env.DB.prepare(
        "INSERT INTO notes(id, document, version, status, deleted_at, updated_at, last_mutation) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      )
        .bind(
          note.id,
          JSON.stringify(saved),
          saved.version,
          saved.status,
          saved.deletedAt,
          now,
          mutationId,
        )
        .run();
  if (!result.meta.changes) {
    const current = await c.env.DB.prepare(
      "SELECT document, last_mutation FROM notes WHERE id = ?",
    )
      .bind(note.id)
      .first<Row>();
    if (current?.last_mutation === mutationId)
      return c.json({ note: JSON.parse(current.document) });
    return c.json(
      {
        error: "This note changed on another device.",
        current: current ? JSON.parse(current.document) : null,
      },
      409,
    );
  }
  return c.json({ note: saved });
});
// Empty trash: permanently deletes the listed notes, but only ones that are
// still in the trash (another device may have restored one meanwhile).
notes.delete("/trash", async (c) => {
  const parsed = z
    .object({ ids: z.array(z.uuid()).max(10000) })
    .safeParse(await readBody(c));
  if (!parsed.success)
    return c.json({ error: "Choose the notes to delete." }, 400);
  const result = await c.env.DB.prepare(
    "DELETE FROM notes WHERE status = 'trashed' AND id IN (SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(parsed.data.ids))
    .run();
  return c.json({ deleted: result.meta.changes });
});
notes.put("/settings", async (c) => {
  const parsed = z
    .object({ noteWidth: z.number().int().min(240).max(440) })
    .safeParse(await readBody(c));
  if (!parsed.success)
    return c.json({ error: "Choose a note width between 240 and 440." }, 400);
  await c.env.DB.prepare("UPDATE settings SET note_width = ? WHERE id = 1")
    .bind(parsed.data.noteWidth)
    .run();
  return c.json(parsed.data);
});
export async function cleanup(env: Env) {
  await env.DB.prepare("DELETE FROM notes WHERE deleted_at <= ?")
    .bind(Date.now() - RETENTION)
    .run();
}
