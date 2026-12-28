import { test, expect, type Page } from "@playwright/test";
import { makeNote, maxItems, type Note } from "../shared/notes";

const headers = { Origin: "http://127.0.0.1:5174", "X-Keep-Request": "1" };
const named = (title: string, patch: Partial<Note> = {}): Note => ({
  ...makeNote(),
  title: `${title} ${crypto.randomUUID().slice(0, 8)}`,
  ...patch,
});
const items = (...texts: string[]) =>
  texts.map((text) => ({ id: crypto.randomUUID(), text, done: false }));
async function save(page: Page, note: Note): Promise<Note> {
  const response = await page.request.put(`/api/notes/${note.id}`, {
    headers,
    data: { note, mutationId: crypto.randomUUID() },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).note;
}
async function stored(page: Page): Promise<Note[]> {
  return (await (await page.request.get("/api/notes")).json()).notes;
}
async function open(page: Page, note?: Note) {
  await page.goto("/");
  await expect(page.locator(".new-note")).toBeEnabled();
  if (note)
    await page.getByRole("button", { name: note.title, exact: true }).click();
}
const refocus = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("focus")));
const editorOf = (page: Page) =>
  page.getByRole("dialog", { name: "Note editor" });
const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Notes views" })
    .getByRole("button", { name: new RegExp(`^${name}`) });

test("a new note is saved once something is written in it", async ({
  page,
}) => {
  await open(page);
  const before = (await stored(page)).length;
  const saves: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT") saves.push(r.url());
  });
  const editor = editorOf(page);
  await page.locator(".new-note").click();
  await editor.getByRole("button", { name: "High priority" }).click();
  await editor.getByRole("button", { name: "List item", exact: true }).click();
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(saves).toEqual([]);
  expect(await stored(page)).toHaveLength(before);

  // What was set before the first words is kept.
  const { title } = named("Written");
  await page.locator(".new-note").click();
  await editor.getByRole("button", { name: "High priority" }).click();
  await editor.getByLabel("Note title").pressSequentially(title);
  await expect(editor.getByRole("status")).toHaveText("All saved");
  const written = (await stored(page)).filter((n) => n.title === title);
  expect(written.map((n) => n.priority)).toEqual(["high"]);
});

test("a full checklist says so instead of adding an item that can't be saved", async ({
  page,
}) => {
  test.slow();
  const note = named("Full", {
    items: items(...Array.from({ length: maxItems }, (_, i) => `Item ${i}`)),
  });
  await save(page, note);
  await open(page, note);
  const editor = editorOf(page);
  const fields = editor.getByLabel("List item", { exact: true });
  await fields.last().click();
  await page.keyboard.press("Enter");
  await expect(editor.getByText("This list is full.")).toBeVisible();
  await expect(fields).toHaveCount(maxItems);
  await expect(editor.locator(".save-indicator")).toHaveText("All saved");
});

test("a note the server refuses doesn't trap the owner in the app", async ({
  page,
}) => {
  const note = named("Too long");
  await save(page, note);
  await open(page, note);
  await page.route(`**/api/notes/${note.id}`, (route) =>
    route.fulfill({ status: 413, json: { error: "This note is too large." } }),
  );
  await page.route("**/cdn-cgi/access/logout", (route) =>
    route.fulfill({ contentType: "text/html", body: "Signed out of Access" }),
  );
  const editor = editorOf(page);
  await editor.getByLabel("Note title").fill(`${note.title} more`);
  await expect(editor.getByRole("status")).toHaveText("Needs attention");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  // Other notes still save, and the status keeps pointing at the problem.
  const other = named("Other");
  await page.locator(".new-note").click();
  await editor.getByLabel("Note title").fill(other.title);
  await expect
    .poll(async () => (await stored(page)).map((n) => n.title))
    .toContain(other.title);
  await expect(editor.getByRole("status")).toHaveText("Needs attention");
  await editor.getByRole("button", { name: "Close", exact: true }).click();

  let answer = false;
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void (answer ? dialog.accept() : dialog.dismiss());
  });
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await signOut.click();
  await expect.poll(() => questions.length, { timeout: 5000 }).toBe(1);
  expect(questions[0]).toContain(`${note.title} more`);
  await expect(signOut).toBeEnabled();
  answer = true;
  await signOut.click();
  await expect(page.getByText("Signed out of Access")).toBeVisible();
  expect(questions).toHaveLength(2);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("keep.pending")),
    ),
  ).toEqual([]);
});

test("shortcuts wait while the Empty trash dialog is open", async ({
  page,
}) => {
  await save(page, named("Trashed", { status: "trashed" }));
  await open(page);
  await page.keyboard.press("3");
  await page.getByRole("button", { name: "Empty trash" }).click();
  await page.keyboard.press("n");
  await page.keyboard.press("1");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(tab(page, "Trash")).toHaveAttribute("aria-current", "page");
});

test("shortcuts work again after the open note is deleted on another device", async ({
  page,
}) => {
  const note = await save(page, named("Deleted elsewhere"));
  await open(page, note);
  await save(page, { ...note, status: "trashed" });
  await page.request.delete("/api/trash", {
    headers,
    data: { ids: [note.id] },
  });
  await refocus(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("2");
  await expect(tab(page, "Archive")).toHaveAttribute("aria-current", "page");
});

test("selecting text past the edge of a note keeps it open", async ({
  page,
}) => {
  const note = named("Select", { kind: "text", content: "Words to select" });
  await save(page, note);
  await open(page, note);
  const editor = editorOf(page);
  const box = (await editor.getByLabel("Note content").boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(20, box.y + 12, { steps: 5 });
  await page.mouse.up();
  await expect(editor).toBeVisible();
  // A click that starts and ends outside still closes it.
  await page.mouse.click(20, box.y + 12);
  await expect(editor).toHaveCount(0);
});

for (const ending of ["closing the note", "losing the item"])
  test(`${ending} mid-drag stops the drag's animation`, async ({ page }) => {
    await page.addInitScript(() => {
      const real = window.requestAnimationFrame.bind(window);
      Object.assign(window, { frames: 0 });
      window.requestAnimationFrame = (run) => {
        (window as unknown as { frames: number }).frames++;
        return real(run);
      };
    });
    const note = await save(
      page,
      named("Dragged", { items: items("One", "Two", "Three") }),
    );
    await open(page, note);
    const editor = editorOf(page);
    const handle = editor.getByRole("button", { name: "Reorder One" });
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 5, box.y + 30, { steps: 3 });
    await expect(editor.locator(".dragging")).toHaveCount(1);
    if (ending === "closing the note") await page.keyboard.press("Escape");
    else {
      await save(page, { ...note, items: note.items.slice(1) });
      await refocus(page);
    }
    await expect(handle).toHaveCount(0);
    await expect(editor.locator(".reordering")).toHaveCount(0);
    const frames = () =>
      page.evaluate(() => (window as unknown as { frames: number }).frames);
    await page.waitForTimeout(300);
    const before = await frames();
    await page.waitForTimeout(500);
    expect((await frames()) - before).toBeLessThan(3);
    await page.mouse.up();
  });

test("a keystroke that lands just as a save finishes doesn't fork the note", async ({
  page,
}) => {
  // Types right after the app handles the save's answer, before React's next
  // scheduled render.
  await page.addInitScript(() => {
    const state = window as unknown as { typeNext?: string };
    const real = window.fetch;
    window.fetch = async (url, init) => {
      const response = await real(url, init);
      const text = state.typeNext;
      if (!text || init?.method !== "PUT") return response;
      state.typeNext = undefined;
      const json = response.json.bind(response);
      response.json = async () => {
        const data = await json();
        let turns = 60;
        const wait = () => {
          if (turns--) return void Promise.resolve().then(wait);
          const field = document.querySelector(".editor-title")!;
          Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
          )!.set!.call(field, text);
          field.dispatchEvent(new InputEvent("input", { bubbles: true }));
        };
        wait();
        return data;
      };
      return response;
    };
  });
  const note = await save(page, named("Race"));
  await open(page, note);
  await page.evaluate((text) => {
    (window as unknown as { typeNext: string }).typeNext = text;
  }, `${note.title} ab`);
  await editorOf(page).getByLabel("Note title").fill(`${note.title} a`);
  const titles = async () =>
    (await stored(page))
      .map((n) => n.title)
      .filter((title) => title.startsWith(note.title));
  await expect.poll(titles).toEqual([`${note.title} ab`]);
  await expect(editorOf(page).getByRole("status")).toHaveText("All saved");
  expect(await titles()).toEqual([`${note.title} ab`]);
});

test("returning to the app asks once, and only fetches notes that changed", async ({
  page,
}) => {
  const note = await save(page, named("Polled"));
  await open(page);
  const card = page.locator("article").filter({ hasText: note.title });
  await expect(card).toBeVisible();
  await page.waitForLoadState("networkidle");
  const answers: { unchanged?: boolean }[] = [];
  page.on("response", async (r) => {
    if (r.url().endsWith("/api/notes")) answers.push(await r.json());
  });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => answers.length).toBe(1);
  await page.waitForTimeout(300);
  expect(answers).toEqual([{ unchanged: true }]);
  await save(page, { ...note, title: `${note.title} renamed` });
  await refocus(page);
  await expect(card).toContainText("renamed");
});

test("a warning appears when nightly backups stop", async ({ page }) => {
  let latest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await page.route("**/api/backup", (route) =>
    route.fulfill({ json: { enabled: true, latest } }),
  );
  await open(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText(/Last nightly backup: /)).toBeVisible();
  await expect(page.getByText("Nightly backups have stopped.")).toHaveCount(0);
  latest = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10);
  await page.reload();
  await expect(page.getByText("Nightly backups have stopped.")).toBeVisible();
});
